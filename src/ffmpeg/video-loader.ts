/* =============================================================
VIDEO LOADER — Carregamento contínuo (SOMENTE direct + remux)
Vídeos incompatíveis NÃO são mais convertidos automaticamente.
O usuário é avisado para converter externamente.
============================================================= */

import { G } from '../globals.js';
import { DOM } from '../dom/refs.js';
import type { ProbeInfo } from '../types.js';
import { runSidecar } from './index.js';
import type { FfprobeStream } from '../tauri-types.js';

/* ── TIPOS ───────────────────────────────────────────────── */

/** ProbeInfo estendido com duration/bitrate (para não depender do types.ts principal) */
type ProbeInfoFull = import('../types.js').ProbeInfo & {
  duration: number;
  bitrate: number;
  pixFmt: string;
  hasAudio: boolean;
};

export type LoadStrategy = 'direct' | 'remux';

export type LoadResult = {
  success: boolean;
  sourcePath: string;
  originalPath: string;
  probe: ProbeInfo | null;
  isProxy: boolean;
  strategy: LoadStrategy;
  error?: string;
};

/** Recomendação de codec/container para o usuário converter externamente. */
export type CodecRecommendation = {
  reason: 'video' | 'audio' | 'both' | 'probe-failed';
  detectedVideoCodec: string;
  detectedAudioCodec: string;
  detectedContainer: string;
  recommendedVideoCodec: string;   // ex: "H.264 (AVC)"
  recommendedAudioCodec: string;   // ex: "AAC"
  recommendedContainer: string;    // ex: "MP4"
};

/* ── CONSTANTES ──────────────────────────────────────────── */

const html5ifiedPrefix = 'html5ified-';

const chromiumSilentlyFailCodecs = new Set([
  'mpeg4','msmpeg4v2','msmpeg4v3','wmv1','wmv2','wmv3','vc1',
  'mpeg2video','theora','flv1','svq1','svq3','cinepak','indeo',
  'prores','dnxhd','hap','qtrle','8bps','msrle','tscc','tscc2',
  'rpza','cram','smc','v210','v410','yuv4','v308','v408','ayuv',
  'r10k','r210','v216','m101','m102','png','tiff','gif','bmp',
  'targa','mjpeg','jpeg2000','jpegls','avrn','avrp','avs','avs2',
  'avs3','cavs','h261','h263','h263i','h263p','rv10','rv20','rv30','rv40',
  'vp6','vp6a','vp6f','flashsv','flashsv2','kmvc','zmbv','aasc',
  'fic','escape124','escape130','agm','cpia','dsicinvideo','flic',
  'idcin','interplayvideo','mad','mimic','mdec','motionpixels','mptv',
  'pictor','rl2','roq','sanm','sgi','smackvideo','srgc','sunrast',
  'tdsc','thp','tiertexseqvideo','tmv','truemotion1','truemotion2',
  'txd','ultimotion','vmdvideo','vmnc','wcmv','xan_wc3','xan_wc4',
  'xl','yop','zerocodec','zlib','zmbv','speedhq','pixlet','notchlc',
  'paf_video','clearvideo','dxv','rscc','bitpacked','mscc',
]);

const alwaysIncompatibleVideoCodecs = new Set([
  'hevc',
  'h265',
  'hvc1',
  'hev1',
]);

export function isHevcLike(codec?: string | null): boolean {
  if (!codec) return false;
  return alwaysIncompatibleVideoCodecs.has(String(codec).trim().toLowerCase());
}

/* ── PROBE ───────────────────────────────────────────────── */

export async function probeVideoFile(inputPath: string): Promise<ProbeInfoFull | null> {
  try {
    const res = await runSidecar('ffprobe', [
      '-v', 'error',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      '-show_entries',
      'format=format_name,duration,bit_rate:stream=codec_name,codec_type,r_frame_rate,avg_frame_rate,time_base,duration,bit_rate,width,height,pix_fmt,color_range,sample_aspect_ratio,display_aspect_ratio',
      inputPath,
    ]);

    if (res.code !== 0) {
      console.error(
        '[FFPROBE] ffprobe falhou:',
        (res as any).stderr || res.stdout || inputPath
      );
      return null;
    }

    const raw = String(res.stdout || '').trim();
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    const jsonText = start >= 0 && end > start ? raw.slice(start, end + 1) : '{}';
    const j = JSON.parse(jsonText);

    const streams = Array.isArray(j.streams) ? j.streams : [];
    const fmt = j.format || {};

    const v = streams.find((s: FfprobeStream) => s.codec_type === 'video');
    const a = streams.find((s: FfprobeStream) => s.codec_type === 'audio');

    const parseRate = (rawRate: unknown) => {
      const s = String(rawRate ?? '').trim();
      if (!s) return 0;
      if (s.includes('/')) {
        const [n, d] = s.split('/').map(Number);
        return d ? n / d : 0;
      }
      return Number(s) || 0;
    };

    const fps = parseRate(v?.r_frame_rate) || parseRate(v?.avg_frame_rate);

    if (!v && !a) {
      console.warn('[FFPROBE] JSON sem streams:', inputPath);
    }

    return {
      container: String(fmt.format_name ?? '').split(',')[0].trim(),
      vCodec: String(v?.codec_name ?? '').trim().toLowerCase(),
      aCodec: String(a?.codec_name ?? '').trim().toLowerCase(),
      width: Number(v?.width) || 0,
      height: Number(v?.height) || 0,
      fps,
      frameStepSeconds: fps > 0 ? 1 / fps : 0,
      duration: Number(fmt.duration) || Number(v?.duration) || Number(a?.duration) || 0,
      bitrate: Number(fmt.bit_rate) || 0,
      pixFmt: v?.pix_fmt ?? '',
      hasAudio: !!a,
    };
  } catch (err) {
    console.error('[FFPROBE] Exceção ao executar/procesar ffprobe:', err);
    return null;
  }
}

/* ── SUPORTE BROWSER ──────────────────────────────────────── */

export function canPlayDirectly(probe: ProbeInfoFull | null): boolean {
  if (!probe) return false;

  const v = (probe.vCodec || '').trim().toLowerCase();

  // Sem stream de vídeo: mantém comportamento atual (áudio-only).
  if (!v) return true;

  // HEVC/H.265 é sempre incompatível por decisão de produto.
  if (isHevcLike(v)) return false;

  if (chromiumSilentlyFailCodecs.has(v)) return false;

  if (['h264', 'vp9', 'vp8', 'av1'].includes(v)) return true;

  return false;
}

/* ── CACHE ───────────────────────────────────────────────── */

export async function getProxyDir(): Promise<string> {
  const [{ appDataDir }, { join }, { createDir }] = await Promise.all([
    import('@tauri-apps/api/path'),
    import('@tauri-apps/api/path'),
    import('@tauri-apps/api/fs'),
  ]);

  const appData = await appDataDir();
  const dir = await join(appData, 'decupagem-proxy');
  await createDir(dir, { recursive: true });
  return dir;
}

export async function findCachedProxy(proxyDir: string, inputPath: string): Promise<string | undefined> {
  const [{ basename, join }, { readDir }] = await Promise.all([
    import('@tauri-apps/api/path'),
    import('@tauri-apps/api/fs'),
  ]);

  const name = (await basename(inputPath)).replace(/\.[^.]+$/, '');
  const prefix = `${name}-${html5ifiedPrefix}`;

  try {
    const entries = await readDir(proxyDir);
    for (const entry of entries) {
      if (entry.name?.startsWith(prefix)) {
        return await join(proxyDir, entry.name);
      }
    }
  } catch {
    /* vazio */
  }

  return undefined;
}

export async function makeProxyPath(proxyDir: string, inputPath: string, strategy: string): Promise<string> {
  const [{ basename }, { join }] = await Promise.all([
    import('@tauri-apps/api/path'),
    import('@tauri-apps/api/path'),
  ]);

  const name = (await basename(inputPath)).replace(/\.[^.]+$/, '');
  return await join(proxyDir, `${name}-${html5ifiedPrefix}${strategy}_${Date.now()}.mp4`);
}

/* ── REMUX (cópia de stream, rápido, sem qualidade perdida) ──── */

export async function tryRemux(
  inputPath: string,
  outputPath: string,
  probe: ProbeInfoFull | null
): Promise<boolean> {
  try {
    const analysis = analyzeCompatibility(probe);

    // Remux só é válido quando NENHUM codec precisa reencodar (só o container muda)
    if (analysis.needsReencode) return false;

    const args = ['-y', '-hide_banner', '-loglevel', 'error', '-i', inputPath];
    args.push('-c:v', 'copy', '-c:a', 'copy', '-movflags', '+faststart', outputPath);

    const res = await runSidecar('ffmpeg', args);
    return res.code === 0;
  } catch {
    return false;
  }
}

/* ── LOADING UI ──────────────────────────────────────────── */

function showLoading(label: string) {
  const overlay = DOM.customLoadingOverlay;
  const filenameEl = document.getElementById('loadingFilename') as HTMLDivElement | null;
  const percentEl = document.getElementById('loadingPercent') as HTMLDivElement | null;
  const fillEl = document.getElementById('loadingBarFill') as HTMLDivElement | null;

  if (overlay) overlay.style.display = 'flex';
  if (filenameEl) filenameEl.textContent = label;
  if (percentEl) percentEl.textContent = '0%';
  if (fillEl) fillEl.style.width = '0%';
}

function updateLoading(label: string, percent: number) {
  const filenameEl = document.getElementById('loadingFilename') as HTMLDivElement | null;
  const percentEl = document.getElementById('loadingPercent') as HTMLDivElement | null;
  const fillEl = document.getElementById('loadingBarFill') as HTMLDivElement | null;

  const p = Math.max(0, Math.min(100, Math.round(percent)));

  if (filenameEl) filenameEl.textContent = label;
  if (percentEl) percentEl.textContent = `${p}%`;
  if (fillEl) fillEl.style.width = `${p}%`;
}

function hideLoading() {
  const overlay = DOM.customLoadingOverlay;
  if (overlay) overlay.style.display = 'none';
}

/* ── CHECK COMPATIBILITY (usado pelo load-video.ts) ─────────
Só retorna canDirect ou canRemux. Se nenhum dos dois for possível,
needsReencode volta true e o chamador deve mostrar o aviso de
"formato não suportado" — NUNCA mais convertemos automaticamente. */

export async function checkVideoCompatibility(inputPath: string): Promise<{
  canDirect: boolean;
  canRemux: boolean;
  needsReencode: boolean;
  probe: ProbeInfoFull | null;
  proxyPath?: string;
  recommendation?: CodecRecommendation;
}> {
  const probe = await probeVideoFile(inputPath);

  if (!probe) {
    return {
      canDirect: false,
      canRemux: false,
      needsReencode: true,
      probe: null,
      recommendation: buildCodecRecommendation(null),
    };
  }

  // HEVC/H.265 é sempre incompatível.
  // Isso também impede reaproveitar proxy/remux antigo.
  if (isHevcLike(probe.vCodec)) {
    return {
      canDirect: false,
      canRemux: false,
      needsReencode: true,
      probe,
      recommendation: buildCodecRecommendation(probe),
    };
  }

  // ✅ Compatível nativamente → usa o ARQUIVO ORIGINAL, sem proxy
  if (canPlayDirectly(probe)) {
    return {
      canDirect: true,
      canRemux: false,
      needsReencode: false,
      probe,
      proxyPath: inputPath,
    };
  }

  // Já existe um remux em cache para este arquivo? Reusa.
  const proxyDir = await getProxyDir();
  const cached = await findCachedProxy(proxyDir, inputPath);

  if (cached) {
    const cachedProbe = await probeVideoFile(cached);

    if (cachedProbe && canPlayDirectly(cachedProbe)) {
      return {
        canDirect: false,
        canRemux: true,
        needsReencode: false,
        probe,
        proxyPath: cached,
      };
    }

    // Cache inválido/corrompido → descarta
    try {
      const { removeFile } = await import('@tauri-apps/api/fs');
      await removeFile(cached);
    } catch {}
  }

  const analysis = analyzeCompatibility(probe);

  // Codecs já são compatíveis com o navegador, só o container não é → REMUX (rápido, sem perda)
  if (!analysis.needsReencode) {
    const remuxPath = await makeProxyPath(proxyDir, inputPath, 'remux');
    const remuxed = await tryRemux(inputPath, remuxPath, probe);

    if (remuxed) {
      const remuxProbe = await probeVideoFile(remuxPath);

      if (remuxProbe && canPlayDirectly(remuxProbe)) {
        return {
          canDirect: false,
          canRemux: true,
          needsReencode: false,
          probe,
          proxyPath: remuxPath,
        };
      }

      try {
        const { removeFile } = await import('@tauri-apps/api/fs');
        await removeFile(remuxPath);
      } catch {}
    }
  }

  // ❌ Precisa reencodar → NÃO fazemos mais isso automaticamente.
  // Retorna o probe para a UI mostrar o codec detectado e a recomendação.
  return {
    canDirect: false,
    canRemux: false,
    needsReencode: true,
    probe,
    recommendation: buildCodecRecommendation(probe),
  };
}

/* ── FUNÇÃO PRINCIPAL: loadVideoFile (SOMENTE direct/remux) ──── */

export async function loadVideoFile(
  inputPath: string,
  label?: string,
  autoLoad = true
): Promise<LoadResult & { recommendation?: CodecRecommendation }> {
  const [{ basename }] = await Promise.all([import('@tauri-apps/api/path')]);
  const displayLabel = label || (await basename(inputPath));

  // 1. PROBE (0% → 20%)
  showLoading(displayLabel);
  updateLoading(displayLabel, 5);

  const probe = await probeVideoFile(inputPath);
  updateLoading(displayLabel, 20);

  if (!probe) {
    hideLoading();
    return {
      success: false,
      sourcePath: inputPath,
      originalPath: inputPath,
      probe: null,
      isProxy: false,
      strategy: 'direct',
      error: 'Falha ao analisar vídeo',
      recommendation: buildCodecRecommendation(null),
    };
  }

  // HEVC/H.265 é sempre incompatível.
  if (isHevcLike(probe.vCodec)) {
    hideLoading();
    return {
      success: false,
      sourcePath: inputPath,
      originalPath: inputPath,
      probe,
      isProxy: false,
      strategy: 'direct',
      error: 'unsupported-codec',
      recommendation: buildCodecRecommendation(probe),
    };
  }

  // 2. DIRECT PLAY?
  if (canPlayDirectly(probe)) {
    updateLoading(displayLabel, 100);
    setTimeout(hideLoading, 250);

    if (autoLoad) await attachToPlayer(inputPath, probe);

    return {
      success: true,
      sourcePath: inputPath,
      originalPath: inputPath,
      probe,
      isProxy: false,
      strategy: 'direct',
    };
  }

  // 3. REMUX (container incompatível, mas codecs OK) — rápido, cópia de stream
  const analysis = analyzeCompatibility(probe);

  if (!analysis.needsReencode) {
    const proxyDir = await getProxyDir();
    const cached = await findCachedProxy(proxyDir, inputPath);

    if (cached) {
      updateLoading(displayLabel, 100);
      setTimeout(hideLoading, 250);

      if (autoLoad) await attachToPlayer(cached, probe);

      return {
        success: true,
        sourcePath: cached,
        originalPath: inputPath,
        probe,
        isProxy: true,
        strategy: 'remux',
      };
    }

    updateLoading(displayLabel, 40);

    const outputPath = await makeProxyPath(proxyDir, inputPath, 'remux');
    const ok = await tryRemux(inputPath, outputPath, probe);

    if (ok) {
      updateLoading(displayLabel, 100);
      setTimeout(hideLoading, 250);

      if (autoLoad) await attachToPlayer(outputPath, probe);

      return {
        success: true,
        sourcePath: outputPath,
        originalPath: inputPath,
        probe,
        isProxy: true,
        strategy: 'remux',
      };
    }

    // Remux falhou de forma inesperada → trata como incompatível abaixo
  }

  // 4. ❌ INCOMPATÍVEL — não convertemos mais. Devolve recomendação para a UI.
  hideLoading();

  return {
    success: false,
    sourcePath: inputPath,
    originalPath: inputPath,
    probe,
    isProxy: false,
    strategy: 'direct',
    error: 'unsupported-codec',
    recommendation: buildCodecRecommendation(probe),
  };
}

async function attachToPlayer(sourcePath: string, probe: ProbeInfoFull): Promise<void> {
  const { convertFileSrc } = await import('@tauri-apps/api/tauri');

  DOM.player.crossOrigin = 'anonymous';
  DOM.player.src = convertFileSrc(sourcePath);
  DOM.player.load();

  G.state.segments = [];
  G.state.currentTime = 0;
  G.state.duration = probe.duration;
  G.state.mergeMode = false;
  G.state.selectedForMerge.clear();

  await new Promise<void>((resolve) => {
    const onReady = () => {
      DOM.player.removeEventListener('canplay', onReady);
      resolve();
    };

    DOM.player.addEventListener('canplay', onReady, { once: true });
    setTimeout(resolve, 15000);
  });
}

/* ── ANÁLISE DE COMPATIBILIDADE (direct/remux apenas) ─────── */

export type VideoAction = 'copy' | 'incompatible';
export type AudioAction = 'copy' | 'incompatible';

export type CompatibilityResult = {
  videoAction: VideoAction;
  audioAction: AudioAction;
  needsRemux: boolean;      // true = só contêiner muda, codecs copiam
  needsReencode: boolean;    // true = pelo menos um codec é incompatível (NÃO convertemos mais)
};

const BROWSER_VIDEO_CODECS = new Set(['h264', 'vp9', 'vp8', 'av1']);
const BROWSER_AUDIO_CODECS = new Set(['aac', 'mp3', 'opus']);
const COPY_CONTAINERS = new Set(['mp4', 'mov', 'm4v', 'webm']);

export function analyzeCompatibility(probe: ProbeInfoFull | null): CompatibilityResult {
  if (!probe) {
    return {
      videoAction: 'incompatible',
      audioAction: 'incompatible',
      needsRemux: false,
      needsReencode: true,
    };
  }

  const vCodec = (probe.vCodec || '').trim().toLowerCase();
  const aCodec = (probe.aCodec || '').trim().toLowerCase();
  const container = (probe.container || '').toLowerCase();

  const videoCompatible =
    !!vCodec &&
    !isHevcLike(vCodec) &&
    BROWSER_VIDEO_CODECS.has(vCodec);

  const audioCompatible = !aCodec || BROWSER_AUDIO_CODECS.has(aCodec); // sem áudio = compatível
  const containerCompatible = COPY_CONTAINERS.has(container);

  // Ambos codecs compatíveis + container compatível → direct play
  if (videoCompatible && audioCompatible && containerCompatible) {
    return {
      videoAction: 'copy',
      audioAction: 'copy',
      needsRemux: false,
      needsReencode: false,
    };
  }

  // Ambos codecs compatíveis, só container muda → remux (copy/copy)
  if (videoCompatible && audioCompatible) {
    return {
      videoAction: 'copy',
      audioAction: 'copy',
      needsRemux: true,
      needsReencode: false,
    };
  }

  // Qualquer codec incompatível → não convertemos mais automaticamente
  return {
    videoAction: videoCompatible ? 'copy' : 'incompatible',
    audioAction: audioCompatible ? 'copy' : 'incompatible',
    needsRemux: false,
    needsReencode: true,
  };
}

/* ── RECOMENDAÇÃO DE CODEC PARA O USUÁRIO ──────────────────── */

export function buildCodecRecommendation(probe: ProbeInfoFull | null): CodecRecommendation {
  if (!probe) {
    return {
      reason: 'probe-failed',
      detectedVideoCodec: '',
      detectedAudioCodec: '',
      detectedContainer: '',
      recommendedVideoCodec: 'H.264 (AVC)',
      recommendedAudioCodec: 'AAC',
      recommendedContainer: 'MP4',
    };
  }

  const vCodec = (probe.vCodec || '').trim().toLowerCase();
  const aCodec = (probe.aCodec || '').trim().toLowerCase();

  const videoCompatible =
    !!vCodec &&
    !isHevcLike(vCodec) &&
    BROWSER_VIDEO_CODECS.has(vCodec);

  const audioCompatible = !aCodec || BROWSER_AUDIO_CODECS.has(aCodec);

  let reason: CodecRecommendation['reason'] = 'video';

  if (!videoCompatible && !audioCompatible) reason = 'both';
  else if (videoCompatible && !audioCompatible) reason = 'audio';
  else reason = 'video';

  return {
    reason,
    detectedVideoCodec: prettyCodecName(vCodec) || 'Desconhecido',
    detectedAudioCodec: aCodec ? prettyCodecName(aCodec) : '—',
    detectedContainer: (probe.container || 'desconhecido').toUpperCase(),
    recommendedVideoCodec: 'H.264 (AVC)',
    recommendedAudioCodec: 'AAC',
    recommendedContainer: 'MP4',
  };
}

function prettyCodecName(codec: string): string {
  const key = (codec || '').trim().toLowerCase();

  const map: Record<string, string> = {
    hevc: 'HEVC (H.265)',
    h265: 'HEVC (H.265)',
    hvc1: 'HEVC (H.265)',
    hev1: 'HEVC (H.265)',
    mpeg4: 'MPEG-4 Part 2',
    mpeg2video: 'MPEG-2',
    vc1: 'VC-1',
    wmv1: 'WMV',
    wmv2: 'WMV',
    wmv3: 'WMV',
    theora: 'Theora',
    prores: 'ProRes',
    dnxhd: 'DNxHD',
    flv1: 'FLV (Sorenson)',
    mjpeg: 'Motion JPEG',
    ac3: 'AC-3 (Dolby Digital)',
    eac3: 'E-AC-3',
    dts: 'DTS',
    wmav1: 'WMA',
    wmav2: 'WMA',
    flac: 'FLAC',
    pcm_s16le: 'PCM',
  };

  return map[key] || (codec ? codec.toUpperCase() : '');
}

/* =============================================================
NOVA FUNÇÃO: buildSmartFfmpegArgs — usada pela fila (queue/index.ts)
============================================================= */

/**
 * Monta os argumentos do ffmpeg para reencode ou remux com base na análise de compatibilidade.
 *
 * @param analysis Resultado de analyzeCompatibility
 * @param encoder Nome do codec de vídeo a ser usado (ex: 'libx264', 'h264_nvenc')
 * @param inputPath Caminho do arquivo de entrada
 * @param outputPath Caminho do arquivo de saída
 * @param qualityConfig Objeto com scale, crf e preset (ex: { scale: '-2:480', crf: '30', preset: 'ultrafast' })
 * @returns Array de strings com os argumentos prontos para o ffmpeg
 */
export function buildSmartFfmpegArgs(
  analysis: CompatibilityResult,
  encoder: string,
  inputPath: string,
  outputPath: string,
  qualityConfig: { scale: string; crf: string; preset: string }
): string[] {
  const args: string[] = ['-y', '-i', inputPath];

  // ── Vídeo ──
  if (analysis.videoAction === 'copy') {
    args.push('-c:v', 'copy');
  } else {
    // Reencode
    args.push('-c:v', encoder);

    if (encoder === 'libx264') {
      args.push('-preset', qualityConfig.preset);
      args.push('-crf', qualityConfig.crf);
    } else if (encoder === 'h264_videotoolbox') {
      args.push('-allow_sw', '1', '-realtime', '1', '-q:v', '60');
    } else if (encoder === 'h264_nvenc') {
      args.push('-preset', 'p1', '-tune', 'hq', '-rc', 'vbr', '-cq', '32');
    } else if (encoder === 'h264_qsv') {
      args.push('-preset', 'veryfast');
    } else if (encoder === 'h264_amf') {
      args.push('-quality', 'speed', '-rc', 'cqp', '-qp_p', '30', '-qp_i', '30');
    }

    // Escala e pixel format
    args.push('-vf', qualityConfig.scale);
    args.push('-pix_fmt', 'yuv420p');
  }

  // ── Áudio ──
  if (analysis.audioAction === 'copy') {
    args.push('-c:a', 'copy');
  } else {
    args.push('-c:a', 'aac', '-b:a', '128k');
  }

  // ── Movflags para streaming rápido ──
  args.push('-movflags', '+faststart');

  // ── Saída ──
  args.push(outputPath);

  return args;
}