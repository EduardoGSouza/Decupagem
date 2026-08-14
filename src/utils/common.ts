import { G } from '../globals.js';
import { SEGMENT_COLORS } from '../constants.js';

export function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

export function escapeHtml(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function isTauriRuntime() {
  return typeof (window as unknown as Record<string, unknown>).__TAURI__ !== "undefined";
}

export function safeBaseName(s: string) {
  return String(s ?? '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'arquivo';
}

export function nowId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function norm(s: unknown): string {
  return String(s ?? "").toLowerCase().trim();
}

export function containerSupported(container: string): boolean {
  if (!container || typeof container !== "string") return false;
  return container.includes("mp4") || container.includes("mov") || container.includes("m4v") || container.includes("webm") || container.includes("mkv");
}

export function videoCodecSupported(v: string): boolean {
  return ["h264", "vp9", "vp8", "av1"].includes(v);
}

export function videoCodecMaybeSupported(v: string): boolean {
  if (!v || typeof v !== "string") return false;
  return v === "hevc" || v === "h265" || v === "h266" || v === "av1";
}

export function audioCodecSupported(a: string): boolean {
  if (!a || typeof a !== "string") return false;
  return ["aac", "mp3", "opus", "vorbis", "flac"].includes(a);
}

export function audioCodecTranscodable(a: string): boolean {
  if (!a || typeof a !== "string") return false;
  return ["aac", "mp3", "opus", "vorbis", "flac", "ac3", "eac3", "a52", "dts", "pcm", "wav", "mp2", "mp2a"].includes(a);
}

export function getPlatformFromUA(): "darwin" | "win32" | "linux" | "unknown" {
  const ua = navigator.userAgent.toLowerCase();
  const platform = navigator.platform?.toLowerCase() || "";
  if (platform.includes("mac") || platform.includes("darwin") || ua.includes("mac os")) {
    return "darwin";
  }
  if (platform.includes("win") || ua.includes("windows")) {
    return "win32";
  }
  if (platform.includes("linux") || ua.includes("linux")) {
    return "linux";
  }
  return "unknown";
}

export function normalizeKey(k: string): string {
  return k.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function clamp01(n: number) {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

export function getWheelDeltaPixels(e: WheelEvent): number {
  if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) return e.deltaY * 16;
  if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE) return e.deltaY * 120;
  return e.deltaY;
}

export function getTagColor(tag: string): string {
  const idx = G.state.tags.findIndex((t) => t.tag === tag);
  const safeIdx = idx >= 0 ? idx : 0;
  return SEGMENT_COLORS[safeIdx % SEGMENT_COLORS.length];
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace("#", "").trim();
  const full = clean.length === 3
    ? clean.split("").map((c) => c + c).join("")
    : clean;

  const num = parseInt(full, 16);

  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getFileExtension(filename: string): string {
  const parts = filename.split('.');
  return parts.length > 1 ? (parts.pop() ?? "").toLowerCase() : "";
}

/* ═══════════════════════════════════════════════════════════
    codec decision + cache + HEVC
   ═══════════════════════════════════════════════════════════ */

export const html5ifiedPrefix = 'html5ified-';
export const html5dummySuffix = 'dummy';

export type Html5ifyMode = import('../types.js').Html5ifyMode;

export function isMac() {
  return getPlatformFromUA() === 'darwin';
}

// Codecs que o Chromium reproduz mas sem vídeo (silently fail)
export const chromiumSilentlyFailCodecs = ['prores', 'mpeg4', 'mpeg2video', 'tscc2', 'dvvideo', 'mjpeg', 'ffv1'];

export function willPlayerProperlyHandleVideo(probe: import('../types.js').ProbeInfo | null, hevcPlaybackSupported: boolean): boolean {
  if (!probe) return false;
  const vCodec = probe.vCodec;
  if (!vCodec) return true; // audio-only = OK

  // HEVC/H.265/HVC1: NUNCA reproduzir diretamente, sempre usar proxy/reencode
  if (['hevc', 'h265', 'hvc1'].includes(vCodec)) return false;

  const failCodecs = [...chromiumSilentlyFailCodecs];
  if (!hevcPlaybackSupported) failCodecs.push('hevc', 'h265', 'hvc1');

  if (failCodecs.includes(vCodec)) return false;

  // Codecs garantidos
  if (videoCodecSupported(vCodec)) return true;

  // AV1 é suportado nativamente pelo Chromium moderno
  if (vCodec === 'av1') return true;
  
  // H266 - futuro, assumimos suporte se não está na blacklist
  if (vCodec === 'h266') return true;

  return false;
}

export function isAudioDefinitelyNotSupported(aCodec: string | undefined): boolean {
  if (!aCodec) return false;
  return ['ac3', 'eac3', 'dts'].includes(aCodec);
}

export function doesPlayerSupportHevcPlaybackSync(): boolean {
  const v = document.createElement('video');
  const hevcCodecs = [
    'video/mp4; codecs="hvc1.1.6.L93.B0"',   // HEVC Main Profile (mais comum)
    'video/mp4; codecs="hev1.1.6.L93.B0"',
    'video/mp4; codecs="hvc1.2.4.L153.B0"',  // High tier
    'video/mp4; codecs="hvc1"',
    'video/mp4; codecs="hev1"',
  ];
  for (const codec of hevcCodecs) {
    const result = v.canPlayType(codec);
    if (result === 'probably' || result === 'maybe') {
      console.log('[HEVC] Suporte detectado via canPlayType:', codec, result);
      return true;
    }
  }
  return false;
}

interface MediaCapabilitiesApi {
  decodingInfo(config: unknown): Promise<unknown>;
}

function isMediaCapabilitiesResult(val: unknown): val is { supported: boolean } {
  return (
    typeof val === 'object' &&
    val !== null &&
    'supported' in val &&
    typeof (val as Record<string, unknown>).supported === 'boolean'
  );
}

export async function doesPlayerSupportHevcPlayback(): Promise<boolean> {
  if (doesPlayerSupportHevcPlaybackSync()) return true;

  const nav = navigator as unknown as { mediaCapabilities?: MediaCapabilitiesApi };
  const mc = nav.mediaCapabilities;

  if (!mc) return false;  // ← early return, TS fica feliz

  const result = await mc.decodingInfo({
    type: 'file',
    video: {
      contentType: 'video/mp4; codecs="hev1.1.6.L93.B0"',
      width: 1920,
      height: 1080,
      bitrate: 5000000,
      framerate: 30,
    },
  });

  if (isMediaCapabilitiesResult(result)) {  // ← type predicate prova para o TS
    return result.supported;  // ← TS sabe que existe e é boolean
  }

  return false;
}

export function getSuffixedFileName(fp: string, suffix: string): string {
  const base = fp.replace(/\\/g, '/').split('/').pop() || 'video';
  const nameWithoutExt = base.replace(/\.[^.]+$/, '');
  return `${nameWithoutExt}-${suffix}`;
}

/* ═══════════════════════════════════════════════════════════
   FORMAT MEMORY — evita tentar reproduzir formatos que já falharam
   ═══════════════════════════════════════════════════════════ */

const FORMAT_MEMORY_KEY = 'decupagem_format_memory_v1';

export function getFormatMemoryKey(probe: import('../types.js').ProbeInfo | null): string | null {
  if (!probe) return null;
  const platform = getPlatformFromUA();
  return `${probe.container || 'unknown'}|${probe.vCodec || 'none'}|${probe.aCodec || 'none'}|${platform}`;
}

export function isFormatInMemory(probe: import('../types.js').ProbeInfo | null): boolean {
  const key = getFormatMemoryKey(probe);
  if (!key) return false;
  try {
    const raw = localStorage.getItem(FORMAT_MEMORY_KEY);
    if (!raw) return false;
    const arr = JSON.parse(raw) as string[];
    return arr.includes(key);
  } catch {
    return false;
  }
}

export function addFormatToMemory(probe: import('../types.js').ProbeInfo | null): void {
  const key = getFormatMemoryKey(probe);
  if (!key) return;
  try {
    const raw = localStorage.getItem(FORMAT_MEMORY_KEY);
    const arr = raw ? (JSON.parse(raw) as string[]) : [];
    if (!arr.includes(key)) {
      arr.push(key);
      localStorage.setItem(FORMAT_MEMORY_KEY, JSON.stringify(arr));
      console.log('[FORMAT MEMORY] Memorizado formato problemático:', key);
    }
  } catch (e) {
    console.error('[FORMAT MEMORY] Erro ao salvar:', e);
  }
}

export function clearFormatMemory(): void {
  try {
    localStorage.removeItem(FORMAT_MEMORY_KEY);
  } catch {}
}