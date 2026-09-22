import { Command } from "@tauri-apps/api/shell";
import { G } from '../globals.js';
import { COMMENT_KEYS_PRIORITY, TIMECODE_RE, DEFAULT_FPS, DEFAULT_FRAME_STEP_SECONDS } from '../constants.js';
import { normalizeKey, norm, getPlatformFromUA, containerSupported, videoCodecSupported, videoCodecMaybeSupported, audioCodecSupported, audioCodecTranscodable, clamp01, safeBaseName, nowId, html5ifiedPrefix, html5dummySuffix, isMac } from '../utils/common.js';
import { formatTimeMs, parseHHMMSSToSeconds } from '../utils/time.js';
import { setExecutionLocked, showProgressBar, setLoadingProgress, hideProgressBar, getCurrentTimeRange } from '../player/index.js';
import { appendPatternLog, setLogProgress, resetLogProgress, clearPatternLog } from '../audio-models/index.js';
import { showLoadingOverlay, updateLoadingOverlay, hideLoadingOverlay } from '../ui/loading.js';
import { addSegmentFromDetection, pickDetectionTagId } from '../segments/index.js';
import { renderSegmentsList, renderTimelineBlocks, renderTagsList } from '../ui/renderers.js';
import { renderWaveformSegmentOverlay } from '../waveform/index.js';
import { detectBlackScenes, detectSilence, detectSceneChanges } from '../detectors.js';
import { invoke } from '@tauri-apps/api/tauri';
import { listen } from '@tauri-apps/api/event';

import type { FfprobeOutput, FfprobeStream } from '../tauri-types.js';

import type { TauriPath, TauriFs } from '../tauri-types.js';


interface DetectionSegment { start: number; end: number; }

export async function runSidecar(
  binary: string,
  args: string[]
): Promise<{ stdout: string; stderr: string; code: number }> {
  try {
    const result = await invoke<{
      stdout: string;
      stderr: string;
      code: number;
    }>('spawn_process', {
      name: binary,
      args,
    });
    return result;
  } catch (e) {
    return {
      stdout: '',
      stderr: String(e),
      code: -1,
    };
  }
}

export function pickFromTags(tags: Record<string, unknown> | undefined | null): string | null {
  if (!tags || typeof tags !== "object") return null;
  for (const key of COMMENT_KEYS_PRIORITY) {
    const nk = normalizeKey(key);
    for (const [k, v] of Object.entries(tags)) {
      if (normalizeKey(k) === nk && typeof v === "string" && v.trim()) {
        return v.trim();
      }
    }
  }
  for (const [k, v] of Object.entries(tags)) {
    const nk = normalizeKey(k);
    if ((nk.includes("comment") || nk.includes("description")) && typeof v === "string" && v.trim()) {
      return v.trim();
    }
  }
  let bestCandidate: string | null = null;
  for (const [, v] of Object.entries(tags)) {
    if (typeof v !== "string") continue;
    const trimmed = v.trim();
    if (trimmed.length > 30 && TIMECODE_RE.test(trimmed)) {
      if (!bestCandidate || trimmed.length > bestCandidate.length) {
        bestCandidate = trimmed;
      }
    }
  }
  return bestCandidate;
}

export async function tryFfprobe(videoPath: string): Promise<string | null> {
  const baseArgs = ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "-show_chapters"];
  for (const extraArgs of [[], ["-export_all", "1"]]) {
    const res = await runSidecar("ffprobe", [...baseArgs, ...extraArgs, videoPath]);
    if (res.code !== 0 || !res.stdout.trim()) continue;
    let json: FfprobeOutput | null = null;
    try { json = JSON.parse(res.stdout) as FfprobeOutput; } catch { continue; }
    const fromFormat = pickFromTags(json?.format?.tags);
    if (fromFormat) return fromFormat;
    if (Array.isArray(json?.streams)) {
      for (const stream of json.streams) {
        const fromStream = pickFromTags(stream?.tags);
        if (fromStream) return fromStream;
      }
    }
    if (Array.isArray(json?.chapters)) {
      for (const chapter of json.chapters) {
        const fromChapter = pickFromTags(chapter?.tags);
        if (fromChapter) return fromChapter;
      }
    }
  }
  return null;
}

export async function tryExiftool(videoPath: string): Promise<string | null> {
  const res = await runSidecar("exiftool", ["-json", "-G1", "-Comment", "-Description", "-UserData:all", "-ItemList:all", "-Keys:all", "-QuickTime:all", "-XMP:all", videoPath]);
  if (res.code !== 0 || !res.stdout.trim()) return null;
  let arr: unknown[];
  try { arr = JSON.parse(res.stdout); } catch { return null; }
  const tags: Record<string, unknown> = (arr?.[0] ?? {}) as Record<string, unknown>;
  const filtered: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(tags)) {
    if (k === "SourceFile" || k === "ExifTool:ExifToolVersion") continue;
    const shortKey = k.includes(":") ? k.split(":").pop()! : k;
    filtered[shortKey] = v;
    filtered[k] = v;
  }
  return pickFromTags(filtered);
}

export async function extractEmbeddedComment(videoPath: string): Promise<string | null> {
  const fromFfprobe = await tryFfprobe(videoPath);
  if (fromFfprobe) return fromFfprobe;
  const fromExiftool = await tryExiftool(videoPath);
  if (fromExiftool) return fromExiftool;
  return null;
}

export async function readEmbeddedCommentText(inputPath: string): Promise<string | null> {
  const runProbe = async (extraArgs: string[] = []) => {
    const res = await runSidecar("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "-show_chapters", ...extraArgs, inputPath]);
    if (res.code !== 0) return null;
    try { return JSON.parse(res.stdout || "{}"); } catch { return null; }
  };
  const collectAllTagStrings = (j: unknown): string[] => {
    const out: string[] = [];
    const wantedKey = (k: string) => /comment|description/i.test(k);
    const addFromTags = (tags: Record<string, unknown> | null | undefined) => {
      if (!tags || typeof tags !== "object") return;
      for (const k of Object.keys(tags)) {
        if (!wantedKey(k)) continue;
        const v = tags[k];
        if (typeof v === "string" && v.trim()) out.push(v.trim());
      }
    };
    const root = j as unknown as { format?: { tags?: Record<string, unknown> }; streams?: Array<{ tags?: Record<string, unknown> }>; chapters?: Array<{ tags?: Record<string, unknown> }> };
    addFromTags(root?.format?.tags);
    const streams = Array.isArray(root?.streams) ? root.streams : [];
    for (const s of streams) addFromTags(s?.tags);
    const chapters = Array.isArray(root?.chapters) ? root.chapters : [];
    for (const c of chapters) addFromTags(c?.tags);
    return out;
  };
  const base = await runProbe();
  if (!base) return null;
  let texts = collectAllTagStrings(base);
  const fmt = String(base?.format?.format_name || "").toLowerCase();
  const isMovFamily = fmt.includes("mp4") || fmt.includes("mov") || fmt.includes("m4a") || fmt.includes("3gp") || fmt.includes("mj2");
  if (isMovFamily) {
    const extra = await runProbe(["-export_all", "1", "-export_xmp", "1"]);
    if (extra) texts = texts.concat(collectAllTagStrings(extra));
  }
  const merged = Array.from(new Set(texts)).join("\n\n").trim();
  return merged || null;
}

export async function probeVideoCodecs(inputPath: string): Promise<import('../types.js').ProbeInfo | null> {
  try {
    const res = await runSidecar("ffprobe", [
      "-v", "error",
      "-print_format", "json",
      "-show_format",
      "-show_streams",
      inputPath
    ]);
    if (res.code !== 0) return null;

    const j = JSON.parse(res.stdout || "{}");
    const streams = Array.isArray(j.streams) ? j.streams : [];
    const container = norm(j.format?.format_name ?? "");
    const v = streams.find((s: FfprobeStream) => s.codec_type === "video");
    const a = streams.find((s: FfprobeStream) => s.codec_type === "audio");

    const parseRate = (raw: unknown): number => {
      const str = String(raw ?? "").trim();
      if (!str) return 0;
      if (str.includes("/")) {
        const [nRaw, dRaw] = str.split("/");
        const n = parseFloat(nRaw);
        const d = parseFloat(dRaw);
        if (Number.isFinite(n) && Number.isFinite(d) && d > 0) return n / d;
        return 0;
      }
      const n = parseFloat(str);
      return Number.isFinite(n) ? n : 0;
    };

    let fps = parseRate(v?.avg_frame_rate);
    if (!fps || fps <= 0) fps = parseRate(v?.r_frame_rate);
    if (!fps || fps <= 0) fps = DEFAULT_FPS;

    const frameStepSeconds = 1 / fps;

    return {
      container,
      vCodec: norm(v?.codec_name),
      aCodec: norm(a?.codec_name),
      fps,
      frameStepSeconds,
    };
  } catch (e) {
    console.error("ffprobe error:", e);
    return null;
  }
}

export async function detectBestVideoEncoder(): Promise<string> {
  if (G.cachedHwEncoder !== null) return G.cachedHwEncoder;

  const os = getPlatformFromUA();
  const candidates: string[] = [];

  if (os === "darwin") {
    candidates.push("h264_videotoolbox");
  } else if (os === "win32" || os === "linux") {
    candidates.push("h264_nvenc", "h264_qsv", "h264_amf");
  } else {
    candidates.push("h264_videotoolbox", "h264_nvenc", "h264_qsv", "h264_amf");
  }

  for (const enc of candidates) {
    try {
      const res = await runSidecar("ffmpeg", [
        "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", "color=c=black:s=64x64:d=0.05",
        "-c:v", enc, "-f", "null", "-"
      ]);
      if (res.code === 0) {
        G.cachedHwEncoder = enc;
        console.log(`✅ Hardware encoder detectado: ${enc}`);
        return enc;
      }
    } catch {
      // ignora e tenta próximo
    }
  }

  G.cachedHwEncoder = "libx264";
  console.log("🐢 Usando encoder software: libx264");
  return "libx264";
}

export async function createVideoProxy(
  inputPath: string,
  proxyPath: string,
  probe?: import('../types.js').ProbeInfo | null
): Promise<boolean> {
  const encoder = await detectBestVideoEncoder();

  /* ── ÁUDIO: copy quando já for compatível ── */
  const audioIsCompatible = probe?.aCodec && ['aac', 'mp3', 'opus'].includes(probe.aCodec);
  const audioArgs = audioIsCompatible
    ? ['-c:a', 'copy']
    : ['-c:a', 'aac', '-b:a', '128k'];

  /* ── VÍDEO: 480p é suficiente para anotação ── */
  const scaleFilter = 'scale=-2:480';

  if (encoder === "libx264") {
    console.log("⚠️ Vídeo incompatível. Fazendo reencoding (libx264)...");
    const res = await runSidecar("ffmpeg", [
      "-y", "-i", inputPath,
      "-c:v", "libx264",
      "-preset", "ultrafast",
      "-tune", "fastdecode",   // ← melhor para seeking/scrubbing
      "-crf", "30",            // ← mais rápido que 28, qualidade aceitável para proxy
      "-vf", scaleFilter,
      "-pix_fmt", "yuv420p",
      ...audioArgs,
      "-movflags", "+faststart",
      proxyPath
    ]);
    return res.code === 0;
  }

  console.log(`⚡ Usando aceleração de hardware: ${encoder}`);
  const args: string[] = ["-y", "-i", inputPath];

  if (encoder === "h264_videotoolbox") {
    args.push(
      "-c:v", "h264_videotoolbox",
      "-allow_sw", "1",
      "-realtime", "1",
      "-q:v", "60",            // ← mais baixo = mais rápido no VideoToolbox
      "-vf", scaleFilter,
      "-pix_fmt", "yuv420p"
    );
  } else if (encoder === "h264_nvenc") {
    args.push(
      "-c:v", "h264_nvenc",
      "-preset", "p1",         // ← P1 = mais rápido possível no NVENC
      "-tune", "hq",
      "-rc", "vbr",
      "-cq", "32",             // ← qualidade proxy (mais rápido que 23)
      "-vf", scaleFilter,
      "-pix_fmt", "yuv420p"
    );
  } else if (encoder === "h264_qsv") {
    args.push(
      "-c:v", "h264_qsv",
      "-preset", "veryfast",   // ← mais rápido que "fast"
      "-vf", scaleFilter,
      "-pix_fmt", "nv12"
    );
  } else if (encoder === "h264_amf") {
    args.push(
      "-c:v", "h264_amf",
      "-quality", "speed",     // ← modo velocidade
      "-rc", "cqp",
      "-qp_p", "30",           // ← mais rápido que 23
      "-qp_i", "30",
      "-vf", scaleFilter,
      "-pix_fmt", "yuv420p"
    );
  }

  args.push(...audioArgs, "-movflags", "+faststart", proxyPath);

  const res = await runSidecar("ffmpeg", args);

  if (res.code !== 0) {
    console.warn(`⚠️ ${encoder} falhou no vídeo real. Fallback para libx264...`);
    G.cachedHwEncoder = "libx264";
    return createVideoProxy(inputPath, proxyPath, null); // ← fallback sem probe para evitar loop
  }

  return true;
}

export async function tryRemuxProxy(
  inputPath: string,
  proxyPath: string,
  videoCodec: string = "copy",
  audioCodec: string = "copy"
): Promise<boolean> {
  try {
    const args = [
      "-y", "-hide_banner", "-loglevel", "error",
      "-i", inputPath,
    ];
    if (videoCodec === "copy") args.push("-c:v", "copy");
    else args.push("-c:v", videoCodec, "-preset", "ultrafast", "-crf", "28", "-vf", "scale=-2:720", "-pix_fmt", "yuv420p");
    if (audioCodec === "copy") args.push("-c:a", "copy");
    else args.push("-c:a", "aac", "-b:a", "128k", "-ac", "2");
    args.push("-movflags", "+faststart", proxyPath);
    const res = await runSidecar("ffmpeg", args);
    if (res.code === 0) return true;
    console.warn("[REMUX] ffmpeg falhou:", res.stderr?.slice(0, 500));
    return false;
  } catch (e) {
    console.warn("[REMUX] exceção:", e);
    return false;
  }
}

export async function ffprobeDurationSec(inputPath: string): Promise<number> {
  const res = await runSidecar('ffprobe', [
    '-v', 'error',
    '-print_format', 'json',
    '-show_format',
    '-i', inputPath,
  ]);
  if (res.code !== 0) return 0;
  try {
    const j = JSON.parse(res.stdout);
    const dur = parseFloat(j?.format?.duration);
    return Number.isFinite(dur) ? dur : 0;
  } catch {
    return 0;
  }
}

export async function ffprobeDurationSecReal(inputPath: string): Promise<number> {
  const res = await runSidecar('ffprobe', [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    inputPath,
  ]);
  if (res.code !== 0) throw new Error(res.stderr || 'ffprobe falhou ao obter duração');
  const n = Number(String(res.stdout || '').trim());
  if (!Number.isFinite(n) || n <= 0) throw new Error('Duração inválida retornada pelo ffprobe');
  return n;
}

export function resolveTauriCommandApi(shellMod: Record<string, unknown>) {
  return shellMod?.Command ?? shellMod?.default ?? shellMod;
}

export async function runFfmpegDetectLines(
  args: string[],
  onLine: (line: string) => void,
): Promise<void> {
  return new Promise(async (resolve, reject) => {
    let isDone = false;
    
    const pid = await invoke<number>('spawn_stream', {
      name: 'ffmpeg',
      args,
    });

    const unlistenChunk = await listen<string>('proxy-chunk', (event) => {
      String(event.payload).split(/\r?\n/).forEach((part) => {
        const clean = part.trim();
        if (clean) onLine(clean);
      });
    });

    const unlistenStderr = await listen<string>('proxy-stderr', (event) => {
      String(event.payload).split(/\r?\n/).forEach((part) => {
        const clean = part.trim();
        if (clean) onLine(clean);
      });
    });

    const unlistenEnd = await listen<number>('proxy-stream-end', () => {
      if (!isDone) {
        isDone = true;
        unlistenChunk();
        unlistenStderr();
        unlistenEnd();
        resolve();
      }
    });

    const unlistenError = await listen<string>('proxy-stream-error', (event) => {
      if (!isDone) {
        isDone = true;
        unlistenChunk();
        unlistenStderr();
        unlistenEnd();
        reject(new Error(event.payload));
      }
    });
  });
}

// ============================================================
// DETECÇÃO DE CENAS PRETAS
// ============================================================
export async function runBlackDetection() {
  if (!G.currentMediaOriginalPath) {
    alert('Abra um vídeo primeiro.');
    return;
  }
  const range = await getDetectionRangeWithFallback('blackDetectSelectRange', 'blackDetectFromSec', 'blackDetectToSec');
  if (range.duration <= 0) {
    alert('Intervalo inválido.');
    return;
  }
  const { start, end } = range;

  const minDuration = Number((document.getElementById('blackDetectMinDuration') as HTMLInputElement)?.value ?? 0.5);
  const picThreshold = Number((document.getElementById('blackDetectPicThreshold') as HTMLInputElement)?.value ?? 0.98);
  const pixThreshold = Number((document.getElementById('blackDetectPixThreshold') as HTMLInputElement)?.value ?? 0.10);

  clearPatternLog(document.getElementById('blackDetectLog') as HTMLDivElement | null);
  appendPatternLog(document.getElementById('blackDetectLog') as HTMLDivElement | null, '🔍 Detectando cenas pretas...');
  appendPatternLog(document.getElementById('blackDetectLog') as HTMLDivElement | null, `⚙️ Parâmetros: d=${minDuration}s, pic_th=${picThreshold}, pix_th=${pixThreshold}`);

  // --- CRONÔMETRO ---
  const startTime = performance.now();

  try {
    setExecutionLocked(true);
    showLoadingOverlay('⏳ Detectando cenas pretas...');
    
    // Ativa barra indeterminada
    const progressBar = document.getElementById('blackDetectProgressBar');
    if (progressBar) progressBar.classList.add('indeterminate');
    const progressText = document.getElementById('blackDetectProgressText');
    if (progressText) progressText.textContent = '⏳ Processando...';

    const tag = pickDetectionTagId('black');
    G.lastDetectionTags.black = tag;
    
    const segments = await detectBlackScenes({
      filePath: G.currentMediaOriginalPath,
      fromSec: start,
      toSec: end,
      minDurationSec: minDuration,
      picThreshold,
      pixThreshold,
      boundingMode: 'intervals',
      onSegment: (seg) => {
        appendPatternLog(document.getElementById('blackDetectLog') as HTMLDivElement | null, `  → ${formatTimeMs(seg.start)} – ${formatTimeMs(seg.end)}`);
        addSegmentFromDetection(seg.start, seg.end, tag);
      },
    });

    const endTime = performance.now();
    const elapsedSec = (endTime - startTime) / 1000;

    if (segments.length) {
      appendPatternLog(document.getElementById('blackDetectLog') as HTMLDivElement | null, `✅ ${segments.length} segmento(s) detectado(s) e adicionado(s).`);
      appendPatternLog(document.getElementById('blackDetectLog') as HTMLDivElement | null, `⏱️ Tempo total: ${elapsedSec.toFixed(1)} segundos para ${segments.length} referências.`);
    } else {
      appendPatternLog(document.getElementById('blackDetectLog') as HTMLDivElement | null, 'ℹ️ Nenhum segmento encontrado com os parâmetros atuais.');
      appendPatternLog(document.getElementById('blackDetectLog') as HTMLDivElement | null, `⏱️ Tempo total: ${elapsedSec.toFixed(1)} segundos para 0 referências.`);
    }
  } catch (err: unknown) {
    appendPatternLog(document.getElementById('blackDetectLog') as HTMLDivElement | null, `❌ ERRO: ${err instanceof Error ? err.message : String(err)}`);
    console.error(err);
  } finally {
    hideLoadingOverlay();
    setExecutionLocked(false);
    const progressBar = document.getElementById('blackDetectProgressBar');
    if (progressBar) progressBar.classList.remove('indeterminate');
    const progressText = document.getElementById('blackDetectProgressText');
    if (progressText) progressText.textContent = '100%';
  }
}

// ============================================================
// DETECÇÃO DE SILÊNCIO
// ============================================================
export async function runSilenceDetection() {
  if (!G.currentMediaOriginalPath) {
    alert('Abra um vídeo primeiro.');
    return;
  }
  const range = await getDetectionRangeWithFallback('silenceSelectRange', 'silenceFromSec', 'silenceToSec');
  if (range.duration <= 0) {
    alert('Intervalo inválido.');
    return;
  }
  const { start, end } = range;

  const noiseThreshold = Number((document.getElementById('silenceThreshold') as HTMLInputElement)?.value ?? -35);
  const minDuration = Number((document.getElementById('silenceDuration') as HTMLInputElement)?.value ?? 1.0);
  const mono = (document.getElementById('silenceDetectMono') as HTMLInputElement)?.checked ?? false;

  clearPatternLog(document.getElementById('silenceDetectLog') as HTMLDivElement | null);
  appendPatternLog(document.getElementById('silenceDetectLog') as HTMLDivElement | null, '🔍 Detectando silêncios...');
  appendPatternLog(document.getElementById('silenceDetectLog') as HTMLDivElement | null, `⚙️ Parâmetros: noise=${noiseThreshold}dB, d=${minDuration}s${mono ? ', mono=1' : ''}`);

  const startTime = performance.now();

  try {
    setExecutionLocked(true);
    showLoadingOverlay('⏳ Detectando silêncios...');
    
    const progressBar = document.getElementById('silenceDetectProgressBar');
    if (progressBar) progressBar.classList.add('indeterminate');
    const progressText = document.getElementById('silenceDetectProgressText');
    if (progressText) progressText.textContent = '⏳ Processando...';

    const tag = pickDetectionTagId('silence');
    G.lastDetectionTags.silence = tag;
    
    const segments = await detectSilence({
      filePath: G.currentMediaOriginalPath,
      fromSec: start,
      toSec: end,
      noiseThresholdDb: noiseThreshold,
      minDurationSec: minDuration,
      mono,
      boundingMode: 'intervals',
      onSegment: (seg) => {
        appendPatternLog(document.getElementById('silenceDetectLog') as HTMLDivElement | null, `  → ${formatTimeMs(seg.start)} – ${formatTimeMs(seg.end)}`);
        addSegmentFromDetection(seg.start, seg.end, tag);
      },
    });

    const endTime = performance.now();
    const elapsedSec = (endTime - startTime) / 1000;

    if (segments.length) {
      appendPatternLog(document.getElementById('silenceDetectLog') as HTMLDivElement | null, `✅ ${segments.length} segmento(s) detectado(s) e adicionado(s).`);
      appendPatternLog(document.getElementById('silenceDetectLog') as HTMLDivElement | null, `⏱️ Tempo total: ${elapsedSec.toFixed(1)} segundos para ${segments.length} referências.`);
    } else {
      appendPatternLog(document.getElementById('silenceDetectLog') as HTMLDivElement | null, 'ℹ️ Nenhum segmento encontrado. Tente ajustar o threshold.');
      appendPatternLog(document.getElementById('silenceDetectLog') as HTMLDivElement | null, `⏱️ Tempo total: ${elapsedSec.toFixed(1)} segundos para 0 referências.`);
    }
  } catch (err: unknown) {
    appendPatternLog(document.getElementById('silenceDetectLog') as HTMLDivElement | null, `❌ ERRO: ${err instanceof Error ? err.message : String(err)}`);
    console.error(err);
  } finally {
    hideLoadingOverlay();
    setExecutionLocked(false);
    const progressBar = document.getElementById('silenceDetectProgressBar');
    if (progressBar) progressBar.classList.remove('indeterminate');
    const progressText = document.getElementById('silenceDetectProgressText');
    if (progressText) progressText.textContent = '100%';
  }
}

// ============================================================
// DETECÇÃO DE MUDANÇA DE CENA
// ============================================================
export async function runSceneDetection() {
  if (!G.currentMediaOriginalPath) {
    alert('Abra um vídeo primeiro.');
    return;
  }

  const range = await getDetectionRangeWithFallback(
    'sceneSelectRange',
    'sceneFromSec',
    'sceneToSec'
  );

  if (range.duration <= 0) {
    alert('Intervalo inválido.');
    return;
  }

  const { start, end } = range;

  const minChange = Number(
    (document.getElementById('sceneMinChange') as HTMLInputElement)?.value ?? 0.40
  );

  const includeLast = (
    (document.getElementById('sceneIncludeLastSegment') as HTMLInputElement)?.checked ?? true
  );

  const fastMode = (
    (document.getElementById('sceneFastMode') as HTMLInputElement)?.checked ?? false
  );

  const parsedMinBlock = parseHHMMSSToSeconds(
    (document.getElementById('sceneMinBlockDuration') as HTMLInputElement)?.value || ''
  );

  const minBlockDurationSec = Math.max(
    0,
    Number.isFinite(parsedMinBlock) ? parsedMinBlock : 0
  );

  const logEl = document.getElementById('sceneDetectLog') as HTMLDivElement | null;

  clearPatternLog(logEl);
  appendPatternLog(
    logEl,
    fastMode
      ? '⚡ Detectando mudanças de cena (modo rápido)...'
      : '🔍 Detectando mudanças de cena...'
  );
  appendPatternLog(logEl, `⚙️ Sensibilidade: ${minChange}`);

  if (fastMode) {
    appendPatternLog(
      logEl,
      'ℹ️ Modo rápido: comparando apenas keyframes (resultado aproximado, para revisão).'
    );
  }

  if (minBlockDurationSec > 0) {
    appendPatternLog(
      logEl,
      `⏳ Duração mínima do bloco: ${formatTimeMs(minBlockDurationSec)}`
    );
  }

  const startTime = performance.now();

  // Tolerância pequena para evitar erro de arredondamento em blocos exatamente no limite.
  const MIN_BLOCK_TOLERANCE_SEC = 0.01;
  let acceptedCount = 0;

  try {
    setExecutionLocked(true);
    showLoadingOverlay(
      fastMode
        ? '⏳ Detectando mudanças de cena (modo rápido)...'
        : '⏳ Detectando mudanças de cena...'
    );

    const progressBar = document.getElementById('sceneDetectProgressBar');
    if (progressBar) progressBar.classList.add('indeterminate');
    const progressText = document.getElementById('sceneDetectProgressText');
    if (progressText) progressText.textContent = '⏳ Processando...';

    const tag = pickDetectionTagId('scene');
    G.lastDetectionTags.scene = tag;

    const segments = await detectSceneChanges({
      filePath: G.currentMediaOriginalPath,
      fromSec: start,
      toSec: end,
      minChange,
      includeLastSegment: includeLast,
      fastMode,
      onSegment: (seg) => {
        const blockDuration = seg.end - seg.start;

        // Se a duração mínima estiver ativa, blocos menores não são marcados.
        if (
          minBlockDurationSec > 0 &&
          blockDuration + MIN_BLOCK_TOLERANCE_SEC < minBlockDurationSec
        ) {
          return;
        }

        acceptedCount++;

        appendPatternLog(
          logEl,
          `  → ${formatTimeMs(seg.start)} – ${formatTimeMs(seg.end)}`
        );

        addSegmentFromDetection(seg.start, seg.end, tag);
      },
    });

    const endTime = performance.now();
    const elapsedSec = (endTime - startTime) / 1000;
    const skippedShortBlocks = Math.max(0, segments.length - acceptedCount);

    if (acceptedCount > 0) {
      appendPatternLog(
        logEl,
        `✅ ${acceptedCount} segmento(s) detectado(s) e adicionado(s).`
      );

      if (minBlockDurationSec > 0 && skippedShortBlocks > 0) {
        appendPatternLog(
          logEl,
          `ℹ️ ${skippedShortBlocks} bloco(s) menores que ${formatTimeMs(minBlockDurationSec)} foram ignorados.`
        );
      }

      appendPatternLog(
        logEl,
        `⏱️ Tempo total: ${elapsedSec.toFixed(1)} segundos para ${acceptedCount} referências.`
      );
    } else {
      appendPatternLog(logEl, 'ℹ️ Nenhum segmento encontrado.');

      if (minBlockDurationSec > 0 && segments.length > 0) {
        appendPatternLog(
          logEl,
          `Todos os ${segments.length} bloco(s) encontrados eram menores que ${formatTimeMs(minBlockDurationSec)}.`
        );
      }

      appendPatternLog(
        logEl,
        `⏱️ Tempo total: ${elapsedSec.toFixed(1)} segundos para 0 referências.`
      );
    }
  } catch (err: unknown) {
    appendPatternLog(
      logEl,
      `❌ ERRO: ${err instanceof Error ? err.message : String(err)}`
    );
    console.error(err);
  } finally {
    hideLoadingOverlay();
    setExecutionLocked(false);

    const progressBar = document.getElementById('sceneDetectProgressBar');
    if (progressBar) progressBar.classList.remove('indeterminate');
    const progressText = document.getElementById('sceneDetectProgressText');
    if (progressText) progressText.textContent = '100%';
  }
}

async function getDetectionRangeWithFallback(
  checkboxId: string,
  fromId: string,
  toId: string
): Promise<{ start: number; end: number; duration: number; useCustom: boolean }> {
  const checkbox = document.getElementById(checkboxId) as HTMLInputElement | null;
  if (checkbox?.checked) {
    const fromEl = document.getElementById(fromId) as HTMLInputElement | null;
    const toEl = document.getElementById(toId) as HTMLInputElement | null;
    const fromSec = parseHHMMSSToSeconds(fromEl?.value || "");
    const toSec = parseHHMMSSToSeconds(toEl?.value || "");
    const start = Math.max(0, fromSec);
    const end = Math.max(start, toSec);
    return { start, end, duration: end - start, useCustom: true };
  }
  const range = getCurrentTimeRange();
  return { ...range, useCustom: false };
}

/* ═══════════════════════════════════════════════════════════
   CACHE DE PROXY / REMUX
   ═══════════════════════════════════════════════════════════ */

export async function findExistingHtml5FriendlyFile(
  fp: string,
  proxyDir: string,
  pathApi: TauriPath,
  fsApi: TauriFs
): Promise<{ path: string; usingDummyVideo: boolean } | undefined> {
  const suffixes = ['slowest', 'slow-audio', 'slow', 'fast-audio-remux', 'fast-audio', 'fast', html5dummySuffix];
  const base = await pathApi.basename(fp);
  const nameWithoutExt = base.replace(/\.[^.]+$/, '');
  const prefix = `${nameWithoutExt}-${html5ifiedPrefix}`;

  try {
    const entries = await fsApi.readDir(proxyDir);
    const html5ifiedDirEntries = entries
      .filter((entry): entry is { path: string; name: string } => !!entry.name && entry.name.startsWith(prefix))
      .map((entry) => entry.name);

    for (const suffix of suffixes) {
      const entryWithSuffix = html5ifiedDirEntries.find((entry: string) =>
        new RegExp(`${suffix}\\..*$`).test(entry.replace(prefix, ''))
      );
      if (entryWithSuffix) {
        return {
          path: await pathApi.join(proxyDir, entryWithSuffix),
          usingDummyVideo: suffix === html5dummySuffix,
        };
      }
    }
  } catch (e) {
    // ignore
  }
  return undefined;
}

export async function getHtml5ifiedPath(
  proxyDir: string,
  fp: string,
  type: import('../types.js').Html5ifyMode,
  pathApi: TauriPath
): Promise<string> {
  const base = await pathApi.basename(fp);
  const nameWithoutExt = base.replace(/\.[^.]+$/, '');
  const ext = (type === 'fastest' || type === 'fast' || type === 'copy' || type === 'fast-audio' || type === 'fast-audio-remux') ? 'mp4' : 'mkv';
  const fileName = `${nameWithoutExt}-${html5ifiedPrefix}${type}.${ext}`;
  return await pathApi.join(proxyDir, fileName);
}

/* ═══════════════════════════════════════════════════════════
   CACHE ROBUSTO COM HASH (mtime + size)
   ═══════════════════════════════════════════════════════════ */

export async function getProxyCachePath(
  proxyDir: string,
  inputPath: string,
  pathApi: TauriPath,
  fsApi: TauriFs
): Promise<string> {
  const stat = await (fsApi as unknown as { stat: (path: string) => Promise<{ size: number; mtime: number }> }).stat(inputPath);
  const size = stat.size ?? 0;
  const mtime = stat.mtime ? new Date(stat.mtime).getTime() : 0;
  const uniqueId = `${size}_${mtime}`;

  const base = await pathApi.basename(inputPath);
  const safeBase = base.replace(/\.[^.]+$/, '');
  return await pathApi.join(proxyDir, `${safeBase}_${uniqueId}.proxy.mp4`);
}

export async function createMkvProxy(
  inputPath: string,
  outputPath: string
): Promise<boolean> {
  const res = await runSidecar('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-i', inputPath,
    '-c', 'copy',
    '-f', 'matroska',
    outputPath,
  ]);
  if (res.code !== 0) {
    console.warn('[MKV PROXY] ffmpeg falhou:', res.stderr?.slice(0, 500));
    return false;
  }
  return true;
}

export { generateThumbnails, generateThumbnail } from './thumbnails.js';