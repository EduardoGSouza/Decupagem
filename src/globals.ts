import type { WaveformBin } from './waveform-canvas2d.js';
import type { State, WaveformFollowMode, WaveformViewState, AudioModelV1 } from './types.js';
import { DEFAULT_FPS, DEFAULT_FRAME_STEP_SECONDS } from './constants.js';

export const G = {
  glEngine: null as import('./waveform-canvas2d.js').WaveformCanvas2D | null,
  state: {
    segments: [],
    segmentOrderMode: "time" as import('./types.js').SegmentOrderMode,
    currentSegmentId: null as string | null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    playbackRate: 1,
    volume: 80,
    currentAnnotatingSegmentId: null as string | null,
    openByTag: {} as Record<string, string | null>,
    tags: [] as import('./types.js').TagConfig[],
    nextTagId: 3,
    mergeMode: false,
    selectedForMerge: new Set<string>(),
    selectedForBatch: new Set<string>(),
  } as State,
  detectedVideoFps: DEFAULT_FPS,
  detectedFrameStepSeconds: DEFAULT_FRAME_STEP_SECONDS,
  currentObjectUrl: null as string | null,
  isLoadingVideo: false,
  currentMediaOriginalPath: null as string | null,
  lastProbe: null as import('./types.js').ProbeInfo | null,
  waveformMode: "segments" as "segments" | "waveform",
  waveformFollowMode: "wave-moves" as WaveformFollowMode,
  customAnchorRatio: null as number | null,
  isDraggingPlayhead: false,
  dragStartX: 0,
  dragStartTime: 0,
  waveformReady: false,
  waveformGenerating: false,
  waveformRafId: null as number | null,
  waveformBinsCache: null as WaveformBin[] | null,
  verticalZoom: 1.0,
  zoomPowerMultiplier: 1.0,
  waveformViewState: { cameraX: 0, zoom: 1, zoomPowerMultiplier: 1, verticalZoom: 1 } as WaveformViewState,
  execLocked: true,
  loadVideoCallId: 0,
  previousVolume: 60,
  customSeekBackSeconds: 5,
  customSeekNextSeconds: 5,
  rulerStepMinutes: 5,
  currentEditingTag: null as string | null,
  annotateEditMode: false,
  noteHistory: [] as string[],
  noteHistoryIndex: -1,
  noteHistoryDraft: "",
  currentEditingTimeSegmentId: null as string | null,
  timeEditPreviewStopTimer: null as number | null,
  audioModelEditingId: null as string | null,
  audioModelDraftPickedPath: null as string | null,
  pendingTxtImport: null as string | null,
  audioModelsCache: {} as Record<string, AudioModelV1>,
  cachedHwEncoder: null as string | null,
  timelineVisualRaf: 0,
  draggingTimeline: false,
  lastDetectionTags: {
    black: null as string | null,
    silence: null as string | null,
    scene: null as string | null,
    audio: null as string | null,
  },
  hevcPlaybackSupported: false as boolean,
  benchmarkCache: null as { inputPath: string; bestResult: import('./ffmpeg/benchmark.js').BenchmarkResult } | null,
  /**
   * Modo escolhido (manual/auto) para o atalho Ctrl+Shift+O, por tag.
   * Diferente de TagConfig.ocrAuto/ocrManual (que controla OCR automático
   * ao ABRIR/FECHAR o segmento pela tecla de atalho da tag). Este mapa é
   * exclusivo do fluxo do atalho de OCR direto no segmento selecionado.
   * A região em si é reaproveitada de TagConfig.ocrRegion (já existente).
   * Resetado sempre que um novo vídeo é aberto (ver resetAfterLoad).
   */
  ocrShortcutModeByTag: {} as Record<string, 'manual' | 'auto'>,
};