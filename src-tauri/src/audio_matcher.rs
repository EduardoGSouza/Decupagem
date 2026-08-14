use rustfft::{FftPlanner, num_complex::Complex};
use serde::Serialize;
use hound;
use rayon::prelude::*;

#[derive(Serialize, Clone, Debug)]
pub struct WaveformMatch {
    pub start_sec: f64,
    pub end_sec: f64,
    pub confidence: f64,
}

fn next_power_of_two(n: usize) -> usize {
    let mut p = 1usize;
    while p < n { p <<= 1; }
    p
}

/// Lê WAV 16-bit mono e normaliza para f32
fn read_wav_samples(path: &str) -> Result<Vec<f32>, String> {
    let mut reader = hound::WavReader::open(path)
        .map_err(|e| format!("Erro ao ler WAV: {}", e))?;
    let samples: Vec<f32> = reader
        .samples::<i16>()
        .map(|s| s.unwrap_or(0) as f32 / 32768.0)
        .collect();
    if samples.is_empty() {
        return Err("WAV vazio".into());
    }
    Ok(samples)
}

/// Correlação cruzada via FFT
fn fft_correlation(target: &[f32], reference: &[f32]) -> Vec<f32> {
    let n = target.len();
    let m = reference.len();
    let l = next_power_of_two(n + m);

    let mut planner = FftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(l);
    let ifft = planner.plan_fft_inverse(l);

    let mut target_buf: Vec<Complex<f32>> = target.iter()
        .map(|&x| Complex::new(x, 0.0))
        .chain(std::iter::repeat(Complex::new(0.0, 0.0)).take(l - n))
        .collect();

    let mut ref_buf: Vec<Complex<f32>> = reference.iter()
        .map(|&x| Complex::new(x, 0.0))
        .chain(std::iter::repeat(Complex::new(0.0, 0.0)).take(l - m))
        .collect();

    fft.process(&mut target_buf);
    fft.process(&mut ref_buf);

    let mut freq_domain: Vec<Complex<f32>> = target_buf.iter().zip(ref_buf.iter())
        .map(|(a, b)| a * b.conj()).collect();

    ifft.process(&mut freq_domain);

    let scale = 1.0 / l as f32;
    for x in &mut freq_domain { *x *= scale; }

    // Prefix sum para energia da janela
    let mut prefix_sq = vec![0.0f64; n + 1];
    for i in 0..n {
        prefix_sq[i + 1] = prefix_sq[i] + (target[i] as f64).powi(2);
    }

    let ref_energy: f64 = reference.iter().map(|&x| (x as f64).powi(2)).sum();
    let ref_energy_sqrt = ref_energy.sqrt().max(1e-12);

    let max_lag = n.saturating_sub(m);
    let mut corr = vec![0.0f32; max_lag + 1];

    for lag in 0..=max_lag {
        let numerator = freq_domain[lag].re as f64;
        let window_energy = prefix_sq[lag + m] - prefix_sq[lag];
        let denom = ref_energy_sqrt * window_energy.sqrt().max(1e-12);
        let c = numerator / denom;
        corr[lag] = c.clamp(-1.0, 1.0) as f32;
    }

    corr
}

fn find_peaks(
    corr: &[f32],
    threshold: f32,
    ref_samples: usize,
    sample_rate: u32,
    min_duration_sec: f64,
) -> Vec<WaveformMatch> {
    let mut peaks = Vec::new();
    let min_samples = (min_duration_sec * sample_rate as f64).max(1.0) as usize;

    let mut local_peaks: Vec<(usize, f32)> = Vec::new();
    for i in 1..corr.len().saturating_sub(1) {
        if corr[i] >= threshold && corr[i] > corr[i-1] && corr[i] > corr[i+1] {
            local_peaks.push((i, corr[i]));
        }
    }

    local_peaks.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

    let mut used_ranges: Vec<(usize, usize)> = Vec::new();

    for (lag, conf) in local_peaks {
        let start = lag;
        let end = (lag + ref_samples).max(start + min_samples);

        let mut overlaps = false;
        for (us, ue) in &used_ranges {
            if start < *ue && end > *us { overlaps = true; break; }
        }
        if overlaps { continue; }

        used_ranges.push((start, end));
        peaks.push(WaveformMatch {
            start_sec: start as f64 / sample_rate as f64,
            end_sec: end as f64 / sample_rate as f64,
            confidence: conf as f64,
        });
    }

    peaks.sort_by(|a, b| a.start_sec.partial_cmp(&b.start_sec).unwrap_or(std::cmp::Ordering::Equal));
    peaks
}

fn merge_nearby_matches(
    mut matches: Vec<WaveformMatch>,
    ref_duration_sec: f64,
) -> Vec<WaveformMatch> {
    if matches.len() <= 1 {
        return matches;
    }

    matches.sort_by(|a, b| {
        a.start_sec
            .partial_cmp(&b.start_sec)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let tolerance_sec = (ref_duration_sec * 1.5).clamp(3.0, 15.0);

    let mut merged: Vec<WaveformMatch> = Vec::new();
    let mut current = matches[0].clone();

    for m in matches.into_iter().skip(1) {
        let gap = m.start_sec - current.end_sec;

        if gap <= tolerance_sec {
            let dur1 = current.end_sec - current.start_sec;
            let dur2 = m.end_sec - m.start_sec;
            let total_dur = dur1 + dur2;
            if total_dur > 0.0 {
                current.confidence =
                    (current.confidence * dur1 + m.confidence * dur2) / total_dur;
            }
            current.end_sec = current.end_sec.max(m.end_sec);
        } else {
            merged.push(current);
            current = m;
        }
    }
    merged.push(current);
    merged
}

/// Versão otimizada com chunking paralelo e 8kHz (sem progresso)
fn match_waveform_sync(
    reference_path: String,
    target_path: String,
    threshold: f64,
    min_duration_sec: f64,
) -> Result<Vec<WaveformMatch>, String> {
    const SAMPLE_RATE: u32 = 8000;
    const CHUNK_DURATION_SEC: f64 = 60.0;

    let ref_pcm = read_wav_samples(&reference_path)?;
    let tgt_pcm = read_wav_samples(&target_path)?;

    if ref_pcm.is_empty() { return Err("Referência vazia".into()); }
    if tgt_pcm.is_empty() { return Err("Vídeo alvo vazio".into()); }
    if ref_pcm.len() > tgt_pcm.len() { return Err("Referência maior que o alvo".into()); }

    let ref_duration_sec = ref_pcm.len() as f64 / SAMPLE_RATE as f64;
    let total_target_samples = tgt_pcm.len();
    let chunk_samples = (CHUNK_DURATION_SEC * SAMPLE_RATE as f64) as usize;

    let chunks: Vec<(usize, usize)> = (0..total_target_samples)
        .step_by(chunk_samples)
        .map(|start| {
            let end = std::cmp::min(start + chunk_samples, total_target_samples);
            (start, end)
        })
        .filter(|(start, end)| end - start >= ref_pcm.len())
        .collect();

    let total_chunks = chunks.len();
    if total_chunks == 0 {
        return Err("Nenhum chunk com tamanho suficiente para a referência".into());
    }

    let chunk_results: Vec<Vec<WaveformMatch>> = chunks
        .par_iter()
        .map(|(start, end)| {
            let chunk = &tgt_pcm[*start..*end];
            let corr = fft_correlation(chunk, &ref_pcm);
            let mut matches = find_peaks(&corr, threshold as f32, ref_pcm.len(), SAMPLE_RATE, min_duration_sec);
            let offset_sec = (*start as f64) / SAMPLE_RATE as f64;
            for m in &mut matches {
                m.start_sec += offset_sec;
                m.end_sec += offset_sec;
            }
            matches
        })
        .collect();

    let all_matches: Vec<WaveformMatch> = chunk_results.into_iter().flatten().collect();
    let merged = merge_nearby_matches(all_matches, ref_duration_sec);

    Ok(merged)
}

#[tauri::command]
pub async fn match_waveform(
    reference_path: String,
    target_path: String,
    threshold: f64,
    min_duration_sec: f64,
) -> Result<Vec<WaveformMatch>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        match_waveform_sync(reference_path, target_path, threshold, min_duration_sec)
    })
    .await
    .map_err(|e| format!("Erro na thread de processamento: {e}"))?
}