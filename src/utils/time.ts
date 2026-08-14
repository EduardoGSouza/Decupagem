export function formatTime(sec: number) {
    if (!Number.isFinite(sec)) sec = 0;
    sec = Math.max(0, sec);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  
  export function formatTimeMs(sec: number) {
    if (!Number.isFinite(sec)) sec = 0;
    sec = Math.max(0, sec);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    const ms = Math.round((sec % 1) * 1000);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
  }
  
  export function formatDuration(sec: number) {
    sec = Math.max(0, sec);
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const ms = Math.round((sec % 1) * 1000);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
  }
  
  export function parseTimeToMs(timeStr: string) {
    const parts = timeStr.trim().split(":");
    if (parts.length === 3) {
      const [h, m, s] = parts;
      const sec = parseInt(h, 10) * 3600 + parseInt(m, 10) * 60 + parseFloat(s);
      return Math.round(sec * 1000);
    }
    if (parts.length === 2) {
      const [m, s] = parts;
      const sec = parseInt(m, 10) * 60 + parseFloat(s);
      return Math.round(sec * 1000);
    }
    return -1;
  }
  
  export function formatRulerTime(sec: number) {
    if (!Number.isFinite(sec)) sec = 0;
    sec = Math.max(0, sec);
    const totalMinutes = Math.floor(sec / 60);
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00`;
  }
  
  export function formatTimeMsRuler(sec: number): string {
    sec = Math.max(0, sec);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
  }
  
  export function niceTimeStep(approxSec: number): number {
    const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
    for (const s of steps) if (s >= approxSec) return s;
    return 3600;
  }
  
  export function parseHHMMSSToSeconds(timeStr: string): number {
    const s = (timeStr || "").trim();
    if (!s) return 0;
    const parts = s.split(":").map((p) => parseFloat(p.replace(",", ".")));
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    if (parts.length === 2) {
      return parts[0] * 60 + parts[1];
    }
    return parts[0] || 0;
  }
  
  export function formatSecondsToHHMMSS(sec: number): string {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }