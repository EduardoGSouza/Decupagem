// detectors.ts
// NOTA: Este arquivo mantém Command.sidecar (Tauri v1) porque os detectores
// precisam de streaming em tempo real (logs). O shell allowlist no
// tauri.conf.json continua habilitado para isso.
import { Command, Child } from '@tauri-apps/api/shell';

// Tauri v1 resolve automaticamente para ffmpeg-x86_64-pc-windows-msvc.exe
const FFMPEG_SIDECAR = 'ffmpeg';

interface DetectorOptions {
  filePath: string;
  fromSec?: number;
  toSec?: number;
  onProgress?: (percent: number) => void; // mantido para compatibilidade, mas não usado
  abortSignal?: AbortSignal;
  onSegment?: (segment: { start: number; end: number }) => void;
}

type BoundingMode = 'intervals' | 'midpoints';

async function runFfmpegWithParser(
  args: string[],
  {
    onProgress,
    boundingMode,
    fromSec,
    toSec,
    abortSignal,
    parser,
    onSegment,
  }: {
    onProgress?: (p: number) => void;
    boundingMode: BoundingMode;
    fromSec: number;
    toSec?: number;
    abortSignal?: AbortSignal;
    parser: (line: string) => { start: number; end: number } | null;
    onSegment?: (segment: { start: number; end: number }) => void;
  }
): Promise<Array<{ start: number; end: number }>> {
  return new Promise((resolve, reject) => {
    const cmd =  Command.sidecar('binaries/ffmpeg', args);
    let child: Child | null = null;
    let stderrAccumulator = '';
    let lastMidpoint: number | undefined;
    const segments: Array<{ start: number; end: number }> = [];
    let isResolved = false;

    function safeResolve(result: Array<{ start: number; end: number }>) {
      if (!isResolved) {
        isResolved = true;
        resolve(result);
      }
    }

    function safeReject(err: Error) {
      if (!isResolved) {
        isResolved = true;
        reject(err);
      }
    }

    function processLine(line: string) {
      const trimmed = line.trim();
      if (!trimmed) return;

      const parsed = parser(trimmed);
      if (parsed) {
        const { start, end } = parsed;
        if (boundingMode === 'intervals') {
          const seg = { start: fromSec + start, end: fromSec + end };
          segments.push(seg);
          onSegment?.(seg);
        } else {
          const midpoint = start + (end - start) / 2;
          if (lastMidpoint !== undefined) {
            const seg = { start: fromSec + lastMidpoint, end: fromSec + midpoint };
            segments.push(seg);
            onSegment?.(seg);
          }
          lastMidpoint = midpoint;
        }
      }

      // Não emite mais progresso percentual
      // Removida a lógica de time=...
    }

    function flushLines() {
      const lines = stderrAccumulator.split(/\r?\n/);
      stderrAccumulator = lines.pop() || '';
      for (const line of lines) {
        processLine(line);
      }
    }

    cmd.stderr.on('data', (chunk: string) => {
      stderrAccumulator += chunk;
      flushLines();
    });

    cmd.on('close', (data: { code: number; signal: number | null }) => {
      flushLines();
      if (stderrAccumulator.trim()) {
        processLine(stderrAccumulator);
      }

      if (data.code !== 0) {
        safeReject(new Error(`ffmpeg falhou (código ${data.code})`));
      } else {
        if (boundingMode === 'midpoints' && lastMidpoint !== undefined) {
          const endTime = toSec ?? fromSec + 1;
          const seg = { start: fromSec + lastMidpoint, end: endTime };
          segments.push(seg);
          onSegment?.(seg);
        }
        safeResolve(segments);
      }
    });

    cmd.on('error', (err: string) => {
      safeReject(new Error(`ffmpeg erro: ${err}`));
    });

    cmd.spawn().then((c) => {
      child = c;
      if (abortSignal) {
        abortSignal.addEventListener('abort', () => {
          child?.kill().catch(() => {});
        });
      }
    }).catch((err) => {
      safeReject(err);
    });
  });
}

export async function detectBlackScenes(options: DetectorOptions & {
  picThreshold?: number;
  pixThreshold?: number;
  minDurationSec?: number;
  boundingMode?: BoundingMode;
}): Promise<Array<{ start: number; end: number }>> {
  const {
    filePath, fromSec = 0, toSec,
    picThreshold = 0.98, pixThreshold = 0.10, minDurationSec = 2.0,
    boundingMode = 'intervals',
    onProgress, abortSignal, onSegment,
  } = options;

  const duration = toSec ? toSec - fromSec : undefined;
  const args = [
    '-hide_banner',
    '-ss', fromSec.toFixed(5),
    '-i', filePath,
    ...(duration ? ['-t', duration.toFixed(5)] : []),
    '-map', '0:v:0',
    // REDUZ RESOLUÇÃO PARA ACELERAR (320px de largura)
    '-vf', `scale=320:-2,blackdetect=d=${minDurationSec}:pic_th=${picThreshold}:pix_th=${pixThreshold}`,
    '-f', 'null', '-',
  ];

  return runFfmpegWithParser(args, {
    onProgress,
    boundingMode,
    fromSec,
    toSec,
    abortSignal,
    onSegment,
    parser: (line) => {
      const match = line.match(/black_start:([\d.]+)\s+black_end:([\d.]+)/);
      if (!match) return null;
      const start = parseFloat(match[1]);
      const end = parseFloat(match[2]);
      if (isNaN(start) || isNaN(end) || start >= end) return null;
      return { start, end };
    },
  });
}

export async function detectSilence(options: DetectorOptions & {
  noiseThresholdDb?: number;
  minDurationSec?: number;
  boundingMode?: BoundingMode;
  mono?: boolean;
}): Promise<Array<{ start: number; end: number }>> {
  const {
    filePath, fromSec = 0, toSec,
    noiseThresholdDb = -35, minDurationSec = 1.0,
    boundingMode = 'intervals',
    mono = false,
    onProgress, abortSignal, onSegment,
  } = options;

  const duration = toSec ? toSec - fromSec : undefined;
  const noiseParam = String(noiseThresholdDb).endsWith('dB') 
    ? noiseThresholdDb 
    : `${noiseThresholdDb}dB`;

  // Filtro otimizado: resample para 8kHz, mono se necessário, e silencedetect
  let filterStr = `aresample=8000`;
  if (mono) {
    filterStr += `,pan=mono|c0=0.5*c0+0.5*c1`;
  }
  filterStr += `,silencedetect=noise=${noiseParam}:d=${minDurationSec}`;

  const args = [
    '-hide_banner',
    '-ss', fromSec.toFixed(5),
    '-i', filePath,
    ...(duration ? ['-t', duration.toFixed(5)] : []),
    '-map', '0:a:0',
    '-af', filterStr,
    '-f', 'null', '-',
  ];

  return new Promise((resolve, reject) => {
    const cmd =  Command.sidecar('binaries/ffmpeg', args);
    let child: Child | null = null;
    let stderrAccumulator = '';
    let isResolved = false;

    let pendingStart: number | null = null;
    const segments: Array<{ start: number; end: number }> = [];
    const seen = new Set<string>();

    function safeResolve(result: Array<{ start: number; end: number }>) {
      if (!isResolved) {
        isResolved = true;
        resolve(result);
      }
    }

    function safeReject(err: Error) {
      if (!isResolved) {
        isResolved = true;
        reject(err);
      }
    }

    function emitSegment(start: number, end: number) {
      if (end <= start) return;
      const key = `${start.toFixed(3)}-${end.toFixed(3)}`;
      if (seen.has(key)) return;
      seen.add(key);
      const seg = { start: fromSec + start, end: fromSec + end };
      segments.push(seg);
      onSegment?.(seg);
    }

    function processLine(line: string) {
      const trimmed = line.trim();
      if (!trimmed) return;

      const startMatch = trimmed.match(/silence_start:\s*([\d.]+)/);
      if (startMatch) {
        const start = parseFloat(startMatch[1]);
        if (!isNaN(start) && start >= 0) {
          pendingStart = start;
        }
        return;
      }

      const endMatch = trimmed.match(/silence_end:\s*([\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/);
      if (endMatch) {
        const end = parseFloat(endMatch[1]);
        const dur = parseFloat(endMatch[2]);
        if (isNaN(end) || isNaN(dur) || end <= 0) return;

        let start: number;
        if (pendingStart !== null) {
          start = pendingStart;
          pendingStart = null;
        } else {
          start = Math.max(0, end - dur);
        }

        if (end <= start) return;
        emitSegment(start, end);
      }

      // Não emite mais progresso
    }

    function flushLines() {
      const lines = stderrAccumulator.split(/\r?\n/);
      stderrAccumulator = lines.pop() || '';
      for (const line of lines) {
        processLine(line);
      }
    }

    cmd.stderr.on('data', (chunk: string) => {
      stderrAccumulator += chunk;
      flushLines();
    });

    cmd.on('close', (data: { code: number; signal: number | null }) => {
      flushLines();
      if (stderrAccumulator.trim()) {
        const lines = stderrAccumulator.split(/\r?\n/);
        for (const line of lines) {
          processLine(line);
        }
      }

      if (data.code !== 0) {
        safeReject(new Error(`ffmpeg falhou (código ${data.code})`));
      } else {
        if (boundingMode === 'midpoints') {
          const midpoints = segments.map(s => s.start + (s.end - s.start) / 2);
          const result: Array<{ start: number; end: number }> = [];
          for (let i = 0; i < midpoints.length - 1; i++) {
            result.push({ 
              start: fromSec + midpoints[i], 
              end: fromSec + midpoints[i + 1] 
            });
          }
          safeResolve(result);
        } else {
          safeResolve(segments);
        }
      }
    });

    cmd.on('error', (err: string) => {
      safeReject(new Error(`ffmpeg erro: ${err}`));
    });

    cmd.spawn().then((c) => {
      child = c;
      if (abortSignal) {
        abortSignal.addEventListener('abort', () => {
          child?.kill().catch(() => {});
        });
      }
    }).catch((err) => {
      safeReject(err);
    });
  });
}

export async function detectSceneChanges(options: DetectorOptions & {
  minChange?: number;
  includeLastSegment?: boolean;
}): Promise<Array<{ start: number; end: number }>> {
  const {
    filePath, fromSec = 0, toSec,
    minChange = 0.4, includeLastSegment = true,
    onProgress, abortSignal, onSegment,
  } = options;

  const duration = toSec ? toSec - fromSec : undefined;

  // REDUZ RESOLUÇÃO E USA VSYNC 0 PARA ACELERAR
  const args = [
    '-hide_banner',
    '-ss', fromSec.toFixed(5),
    '-i', filePath,
    ...(duration ? ['-t', duration.toFixed(5)] : []),
    '-map', '0:v:0',
    '-vf', `scale=320:-2,select='gt(scene,${minChange})',metadata=print:file=-:direct=1`,
    '-vsync', '0', // descarta quadros duplicados
    '-f', 'null', '-',
  ];

  return new Promise((resolve, reject) => {
    const cmd =  Command.sidecar('binaries/ffmpeg', args);
    let child: Child | null = null;
    let stdoutAccumulator = '';
    let stderrAccumulator = '';
    let lastTime: number | undefined;
    const segments: Array<{ start: number; end: number }> = [];
    let isResolved = false;

    function safeResolve(result: Array<{ start: number; end: number }>) {
      if (!isResolved) {
        isResolved = true;
        resolve(result);
      }
    }

    function safeReject(err: Error) {
      if (!isResolved) {
        isResolved = true;
        reject(err);
      }
    }

    function emitSegment(start: number, end: number) {
      const seg = { start, end };
      segments.push(seg);
      onSegment?.(seg);
    }

    function processStdoutLine(line: string) {
      const trimmed = line.trim();
      if (!trimmed) return;

      const match = trimmed.match(/^frame:\d+\s+pts:\d+\s+pts_time:([\d.]+)/);
      if (!match) return;

      const time = parseFloat(match[1]);
      if (Number.isNaN(time)) return;

      if (lastTime != null && time > lastTime) {
        emitSegment(fromSec + lastTime, fromSec + time);
      }
      lastTime = time;
    }

    function flushStdoutLines() {
      const lines = stdoutAccumulator.split(/\r?\n/);
      stdoutAccumulator = lines.pop() || '';
      for (const line of lines) {
        processStdoutLine(line);
      }
    }

    function flushStderrLines() {
      // Não processamos mais progresso
      const lines = stderrAccumulator.split(/\r?\n/);
      stderrAccumulator = lines.pop() || '';
      // apenas descartamos
    }

    cmd.stdout.on('data', (chunk: string) => {
      stdoutAccumulator += chunk;
      flushStdoutLines();
    });

    cmd.stderr.on('data', (chunk: string) => {
      stderrAccumulator += chunk;
      flushStderrLines();
    });

    cmd.on('close', (data: { code: number; signal: number | null }) => {
      flushStdoutLines();
      if (stdoutAccumulator.trim()) flushStdoutLines();

      if (data.code !== 0) {
        safeReject(new Error(`ffmpeg falhou (código ${data.code})`));
      } else {
        if (includeLastSegment && lastTime !== undefined) {
          const end = toSec !== undefined ? toSec : lastTime + 1;
          emitSegment(fromSec + lastTime, end);
        }
        safeResolve(segments);
      }
    });

    cmd.on('error', (err: string) => {
      safeReject(new Error(`ffmpeg erro: ${err}`));
    });

    cmd.spawn().then((c) => {
      child = c;
      if (abortSignal) {
        abortSignal.addEventListener('abort', () => {
          child?.kill().catch(() => {});
        });
      }
    }).catch((err) => {
      safeReject(err);
    });
  });
}