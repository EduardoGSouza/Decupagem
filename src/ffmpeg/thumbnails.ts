import { runSidecar } from './index.js';
import { isTauriRuntime } from '../utils/common.js';
import type { TauriPath } from '../tauri-types.js';

/**
 * Gera um thumbnail em um arquivo temporário.
 * Retorna o caminho do arquivo ao invés de bytes (evita corrupção UTF-8).
 */
export async function generateThumbnail(
  filePath: string,
  timestamp: number,
  outputPath: string
): Promise<boolean> {
  const res = await runSidecar('ffmpeg', [
    '-y',
    '-ss', String(timestamp),
    '-i', filePath,
    '-vf', 'scale=-2:200',
    '-f', 'image2',
    '-vframes', '1',
    '-q:v', '10',
    outputPath,
  ]);
  return res.code === 0;
}

/**
 * Gera N thumbnails distribuídas ao longo do vídeo.
 * Concurrency limitada a 2 para não sobrecarregar.
 * Retorna caminhos dos arquivos gerados.
 */
export async function generateThumbnails(
  filePath: string,
  duration: number,
  outputDir: string,
  pathApi: TauriPath,
  count: number = 10
): Promise<{ time: number; path: string }[]> {
  const times = Array.from({ length: count }, (_, i) => (duration * i) / count);
  const results: { time: number; path: string }[] = [];

  // Processa em batches de 2 (concurrency control)
  for (let i = 0; i < times.length; i += 2) {
    const batch = times.slice(i, i + 2);
    const batchResults = await Promise.all(
      batch.map(async (time) => {
        try {
          const thumbPath = await pathApi.join(outputDir, `thumb_${Date.now()}_${Math.floor(time)}.jpg`);
          const ok = await generateThumbnail(filePath, time, thumbPath);
          if (ok) return { time, path: thumbPath };
          return null;
        } catch (e) {
          console.warn(`[THUMB] Falha no thumbnail ${time}s:`, e);
          return null;
        }
      })
    );
    for (const r of batchResults) {
      if (r !== null) results.push(r);
    }
  }

  return results;
}