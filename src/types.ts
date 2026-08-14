export type SegmentOrderMode = "time" | "manual";

export type Segment = {
  id: string;
  in: number; // ms
  out: number; // ms
  tag: string; // id da tag (BLOCO, TAG1...)
  notes: string;
  label: string;
  isSingle?: boolean; // true = marcação única
};

export type OcrRegion = {
  x: number;   // relativo ao #player.left
  y: number;   // relativo ao #player.top
  width: number;
  height: number;
};

export type TagConfig = {
  tag: string; // id interno (BLOCO, TAG1...)
  name: string; // nome exibido
  hotkey: string; // ex: F6, F7, KeyQ
  enabled: boolean;
  fixed: boolean; // BLOCO fixo
  type: "toggle" | "single";
  ocrAuto?: boolean;
  ocrManual?: boolean; 
  ocrRegion?: OcrRegion | null;
};

export type State = {
  segments: Segment[];
  segmentOrderMode: SegmentOrderMode;
  currentSegmentId: string | null;
  isPlaying: boolean;
  currentTime: number; // seconds
  duration: number; // seconds
  playbackRate: number;
  volume: number; // 0..100
  currentAnnotatingSegmentId: string | null;
  openByTag: Record<string, string | null>;
  tags: TagConfig[];
  nextTagId: number;
  mergeMode: boolean;
  selectedForMerge: Set<string>;
  selectedForBatch: Set<string>;
};

export type WaveformFollowMode = "wave-moves" | "needle-moves";

export type WaveformViewState = {
  cameraX: number;
  zoom: number;
  zoomPowerMultiplier: number;
  verticalZoom: number;
};

export type ProbeInfo = {
  container: string;
  vCodec: string;
  aCodec: string;
  fps: number;
  frameStepSeconds: number;
  width?: number;
  height?: number;
};

export type AudioModelAnchorV1 = {
  offsetSec: number;
  durationSec: number;
  fingerprintRaw: number[];
};

export type AudioModelV1 = {
  version: 2;
  id: string;
  name: string;
  defaultTagId: string;
  threshold: number;
  minDurationSec: number;
  createdAtIso: string;
  sourceLabel: string;
  normalizedWavRelPath: string;
  durationSec: number;
  storedAudioRelPath?: string;
};

export type AudioModelsIndexV1 = {
  version: 1;
  models: Array<{
    id: string;
    name: string;
    createdAtIso: string;
    durationSec: number;
  }>;
};

export type Html5ifyMode = 'fastest' | 'fast' | 'fast-audio' | 'fast-audio-remux' | 'slow' | 'slow-audio' | 'slowest' | 'copy' | 'dummy';

export type ImportedDraft = {
  tagName: string;
  type: "toggle" | "single";
  inMs: number;
  outMs: number;
  notes: string;
};

export type LogHandle = { update(pct: number): void; done(extra?: string): void };

export type DetectedSegment = {
  inMs: number;
  outMs: number;
};

/* ═══════════════════════════════════════════════════════════
   TIPOS PARA FILA DE TRANSCODIFICAÇÃO
   ═══════════════════════════════════════════════════════════ */

export type TranscodeQuality = '120p' | '240p' | '360p' | '480p' | '720p' | '1080p' | 'original';

export type QueueStatus = 'pending' | 'processing' | 'remuxing' | 'reencoding' | 'ready' | 'error';

export type QueueItem = {
  id: string;
  originalPath: string;
  fileName: string;
  status: QueueStatus;
  progress: number;
  proxyPath: string | null;
  error: string | null;
  probe: ProbeInfo | null;
  duration: number;
  quality: TranscodeQuality;
  hardwareUsed: string | null;
  processHandle: | null;
};

export type HardwareConfig = {
  decoder: string;
  encoder: string;
  hwaccel: string;
  name: string;
};

/* ═══════════════════════════════════════════════════════════
   TIPOS LEGADOS (deprecated - manter para compatibilidade)
   ═══════════════════════════════════════════════════════════ */

export type OpenVideoMode = 'fast' | 'reencode' | 'cancel';
export type ProxyQuality = 'fast' | 'medium' | 'good';
export type ProxyStreamState = {
  mediaSource: MediaSource | null;
  sourceBuffer: SourceBuffer | null;
  url: string | null;
  currentSeek: number;
  isActive: boolean;
};