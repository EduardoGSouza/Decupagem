export const SEGMENT_COLORS = [
    "#ff6b35", "#00d4ff", "#00ff99", "#ff00ff", "#ffff00",
    "#ff1744", "#ffd700", "#ff69b4", "#7fff00", "#00bfff",
  ];
  
  export const STORAGE_KEYS = {
    tags: "decupagem_tags_v3",
    nextTagId: "decupagem_nextTagId",
    seekBackSeconds: "decupagem_seek_back_seconds",
    seekNextSeconds: "decupagem_seek_next_seconds",
    rulerStepMinutes: "decupagem_ruler_step_minutes",
    volume: "decupagem_volume",
    playbackRate: "decupagem_playback_rate",
  };
  
  export const SHIFT_STEP_SECONDS = 1;
  export const DEFAULT_FPS = 30;
  export const DEFAULT_FRAME_STEP_SECONDS = 1 / DEFAULT_FPS;
  
  export const ZOOM_VERTICAL_MIN = 0.2;
  export const ZOOM_VERTICAL_MAX = 5.0;
  export const ZOOM_VERTICAL_STEP = 0.1;
  
  export const WAVEFORM_VIEW_STORAGE_KEY = 'decupagem_waveform_view_v1';
  
  export const COMMENT_KEYS_PRIORITY = [
    "comment", "comments", "description", "com.apple.quicktime.description",
    "©cmt", "cmt", "notes", "note", "subject",
  ];
  
  export const TIMECODE_RE = /\d{1,2}:\d{2}:\d{2}[.,]\d{2,3}/;