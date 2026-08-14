// === TIPOS TAURI (colar no types.ts ou novo arquivo) ===

export type TauriPath = typeof import('@tauri-apps/api/path');
export type TauriFs = typeof import('@tauri-apps/api/fs');
export type TauriShell = typeof import('@tauri-apps/api/shell');
export type TauriCommand = import('@tauri-apps/api/shell').Command;
export type TauriChild = import('@tauri-apps/api/shell').Child;
export type TauriEvent<T> = { payload: T };

// === EVENTOS DA FILA ===
export type TranscodeProgressEvent = { jobId: string; progress: number };
export type TranscodeCompletedEvent = { jobId: string; outputPath: string; hardware: string };
export type TranscodeErrorEvent = { jobId: string; error: string };

// === FFPROBE ===
export interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  time_base?: string;
  duration?: string;
  bit_rate?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  color_range?: string;
  sample_aspect_ratio?: string;
  display_aspect_ratio?: string;
  tags?: Record<string, string>;
}

export interface FfprobeFormat {
  format_name?: string;
  duration?: string;
  bit_rate?: string;
  tags?: Record<string, string>;
}

export interface FfprobeOutput {
  format?: FfprobeFormat;
  streams?: FfprobeStream[];
  chapters?: Array<{ tags?: Record<string, string> }>;
}

// === HELPERS ===
export type UnknownRecord = Record<string, unknown>;