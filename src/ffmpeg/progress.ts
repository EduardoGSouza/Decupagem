import { Command } from '@tauri-apps/api/shell';


import type { Child } from '@tauri-apps/api/shell';

export type EncodePhase = 'analyzing' | 'converting' | 'finalizing';

export type EncodeJob = {
  id: string;
  processHandle: Child | null;
  outputPath: string;
  startTime: number;
  totalDuration: number;
  onProgress: (percent: number, phase: EncodePhase) => void;
  onComplete: (success: boolean) => void;
  onCancel: () => void;
};

let currentJob: EncodeJob | null = null;

export function getCurrentEncodeJob(): EncodeJob | null {
  return currentJob;
}

export function clearCurrentEncodeJob() {
  currentJob = null;
}

/**
 * Executa ffmpeg com streaming de stderr para reportar progresso real.
 * Usa Command.sidecar com spawn() para permitir kill() posterior.
 */
export async function runFfmpegWithProgress(
  args: string[],
  job: EncodeJob
): Promise<void> {
  currentJob = job;
  const shellMod = await import('@tauri-apps/api/shell');
  const Command = shellMod.Command;
  const cmd = Command.sidecar('binaries/ffmpeg', args);

  let lastProgress = -1;
  let lastPhase: EncodePhase = 'analyzing';

  cmd.stderr.on('data', (line: string) => {
    const text = String(line ?? '');
    text.split(/\r?\n/).forEach((part) => {
      const clean = part.trim();
      if (!clean) return;

      // Regex flexível: aceita 2 ou 3 casas decimais no time
      const timeMatch = clean.match(/time=(\d{2}):(\d{2}):(\d{2}\.\d+)/);
      if (timeMatch) {
        const h = parseInt(timeMatch[1], 10);
        const m = parseInt(timeMatch[2], 10);
        const s = parseFloat(timeMatch[3]);
        const currentTime = h * 3600 + m * 60 + s;
        const percent = Math.min(100, (currentTime / job.totalDuration) * 100);

        let phase: EncodePhase = 'converting';
        if (percent < 5) phase = 'analyzing';
        else if (percent > 95) phase = 'finalizing';

        // Chama onProgress a cada 1% de mudança ou mudança de fase
        if (Math.floor(percent) > Math.floor(lastProgress) || phase !== lastPhase) {
          lastProgress = percent;
          lastPhase = phase;
          job.onProgress(percent, phase);
        }
      }
    });
  });

  try {
    const child = await cmd.spawn();
    job.processHandle = child;

    await new Promise<void>((resolve, reject) => {
      cmd.on('close', (data: { code: number; signal: number | null }) => {
        if (data.code === 0) resolve();
        else reject(new Error(`ffmpeg retornou código ${data.code}`));
      });
      cmd.on('error', (err: string) => reject(new Error(err)));
    });

    if (currentJob?.id === job.id) {
      currentJob = null;
      job.onComplete(true);
    }
  } catch (e) {
    if (currentJob?.id === job.id) {
      currentJob = null;
      job.onComplete(false);
    } else {
      job.onCancel();
    }
  }
}