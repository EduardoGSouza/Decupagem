import { runSidecar, ffprobeDurationSecReal } from './index.js';
import { getPlatformFromUA } from '../utils/common.js';

export type BenchmarkResult = {
  encoder: string;
  codec: string;
  args: string[];
  timeMs: number;
  success: boolean;
  error?: string;
};

let sessionCache: { inputPath: string; bestResult: BenchmarkResult } | null = null;

/**
 * Benchmarke hardware do usuário com 20 segundos do meio do vídeo.
 * Testa encoders disponíveis e retorna resultados.
 */
export async function benchmarkEncoders(
  inputPath: string,
  probe: import('../types.js').ProbeInfo | null
): Promise<BenchmarkResult[]> {
  // Cache por sessão: se já benchmarkou este vídeo, reusa
  if (sessionCache && sessionCache.inputPath === inputPath) {
    return [sessionCache.bestResult];
  }

  const duration = await ffprobeDurationSecReal(inputPath);
  const middle = Math.max(0, duration / 2 - 10);
  const testDuration = 20;

  const [{ appDataDir, join }, { createDir, removeFile }] = await Promise.all([
    import('@tauri-apps/api/path'),
    import('@tauri-apps/api/fs'),
  ]);

  const tempDir = await join(await appDataDir(), 'decupagem-temp');
  await createDir(tempDir, { recursive: true });

  const tempPath = await join(tempDir, `bench_${Date.now()}.mp4`);

  // Extrai 20s do meio do vídeo para arquivo temporário
  const extractRes = await runSidecar('ffmpeg', [
    '-y', '-ss', middle.toFixed(3), '-i', inputPath,
    '-t', String(testDuration), '-c', 'copy', '-avoid_negative_ts', 'make_zero',
    tempPath,
  ]);

  if (extractRes.code !== 0) {
    console.error('[BENCH] Falha ao extrair amostra:', extractRes.stderr);
    const fallback = fallbackCpuOnly(inputPath, duration);
    sessionCache = { inputPath, bestResult: fallback[0] };
    return fallback;
  }

  const platform = getPlatformFromUA();
  const candidates: Array<{ encoder: string; codec: string; args: string[] }> = [];

  // Hardware encoders por plataforma
  if (platform === 'win32' || platform === 'linux') {
    candidates.push(
      { encoder: 'h264_amf', codec: 'h264', args: ['-c:v', 'h264_amf', '-quality', 'speed', '-rc', 'cqp', '-qp_p', '30', '-qp_i', '30'] },
      { encoder: 'h264_nvenc', codec: 'h264', args: ['-c:v', 'h264_nvenc', '-preset', 'p1', '-tune', 'hq', '-rc', 'vbr', '-cq', '32'] },
      { encoder: 'h264_qsv', codec: 'h264', args: ['-c:v', 'h264_qsv', '-preset', 'veryfast'] },
    );
  } else if (platform === 'darwin') {
    candidates.push(
      { encoder: 'h264_videotoolbox', codec: 'h264', args: ['-c:v', 'h264_videotoolbox', '-allow_sw', '1', '-realtime', '1', '-q:v', '60'] },
    );
  }

  // Software encoders (sempre testados como fallback)
  candidates.push(
    { encoder: 'libx264 superfast', codec: 'h264', args: ['-c:v', 'libx264', '-preset', 'superfast', '-crf', '30'] },
    { encoder: 'libx264 ultrafast', codec: 'h264', args: ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '40'] },
  );

  const results: BenchmarkResult[] = [];

  for (const cand of candidates) {
    const outPath = await join(tempDir, `bench_out_${cand.encoder.replace(/\s/g, '_')}_${Date.now()}.mp4`);
    const start = performance.now();
    try {
      const res = await runSidecar('ffmpeg', [
        '-y', '-i', tempPath, ...cand.args,
        '-vf', 'scale=-2:480', '-pix_fmt', 'yuv420p',
        '-an', '-movflags', '+faststart', outPath,
      ]);

      const timeMs = performance.now() - start;
      const success = res.code === 0;

      if (success) {
        try { await removeFile(outPath); } catch {}
      }

      results.push({
        encoder: cand.encoder,
        codec: cand.codec,
        args: cand.args,
        timeMs: Math.round(timeMs),
        success,
        error: success ? undefined : (res.stderr || 'Erro desconhecido'),
      });
    } catch (e) {
      results.push({
        encoder: cand.encoder,
        codec: cand.codec,
        args: cand.args,
        timeMs: Math.round(performance.now() - start),
        success: false,
        error: String(e),
      });
    }
  }

  // Limpa amostra temporária
  try { await removeFile(tempPath); } catch {}

  const best = pickBestEncoder(results);
  if (best) {
    sessionCache = { inputPath, bestResult: best };
  }

  return results;
}

export function pickBestEncoder(results: BenchmarkResult[]): BenchmarkResult | null {
  const successful = results.filter(r => r.success);
  if (!successful.length) return null;
  return successful.reduce((a, b) => (a.timeMs < b.timeMs ? a : b));
}

// benchmark.ts (trecho relevante)
export function estimateTotalTime(bestResult: BenchmarkResult, totalDurationSec: number): number {
  if (!bestResult || !bestResult.success || bestResult.timeMs <= 0) return 0;
  // Proporção: (tempo do benchmark de 20s / 20) * duração total
  const estimatedMs = (bestResult.timeMs / 20) * totalDurationSec;
  return Math.round(estimatedMs / 1000); // retornar em SEGUNDOS, não ms
}

function fallbackCpuOnly(_inputPath: string, _duration: number): BenchmarkResult[] {
  return [{
    encoder: 'libx264 ultrafast',
    codec: 'h264',
    args: ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '40'],
    timeMs: 0,
    success: true,
  }];
}

export function getCachedBenchmark(inputPath: string): BenchmarkResult | null {
  if (sessionCache && sessionCache.inputPath === inputPath) {
    return sessionCache.bestResult;
  }
  return null;
}