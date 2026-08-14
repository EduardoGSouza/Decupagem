import { G } from '../globals.js';
import { DOM } from '../dom/refs.js';
import { isTauriRuntime, safeBaseName, nowId, clamp01, isFormatInMemory } from '../utils/common.js';
import { parseEmbeddedCopyTextToDrafts, importDraftsToState } from '../segments/index.js';
import { listen } from '@tauri-apps/api/event';
import {
  probeVideoFile,
  canPlayDirectly,
  tryRemux,
  getProxyDir,
  findCachedProxy,
  makeProxyPath,
  analyzeCompatibility,
  buildSmartFfmpegArgs,
} from '../ffmpeg/video-loader.js';
import { detectBestVideoEncoder, extractEmbeddedComment } from '../ffmpeg/index.js';
import { resetAfterLoad, setVideoSrc, showVideoLoadingOverlay } from '../player/index.js';
import { convertFileSrc } from '@tauri-apps/api/tauri';

import type { TranscodeProgressEvent, TranscodeCompletedEvent, TranscodeErrorEvent } from '../tauri-types.js';

type QueueJob = {
  id: string;
  originalPath: string;
  fileName: string;
  status: import('../types.js').QueueStatus;
  progress: number;
  proxyPath: string | null;
  outputPath: string | null;
  thumbnailPath: string | null;
  error: string | null;
  probe: import('../types.js').ProbeInfo | null;
  duration: number;
  quality: import('../types.js').TranscodeQuality;
  hardwareUsed: string | null;
  autoLoad: boolean;
};

let queueJobs: QueueJob[] = [];
let isProcessing = false;

export function initQueue() {
  renderQueue();
  updateQueueBadge();

  if (isTauriRuntime()) {
    listen('transcode:progress', (event) => {
      const { jobId, progress } = event.payload as TranscodeProgressEvent;
      updateJobProgress(jobId, progress);
    });

    listen('transcode:completed', (event) => {
      const { jobId, outputPath, hardware } = event.payload as TranscodeCompletedEvent;
      completeJob(jobId, outputPath, hardware);
    });

    listen('transcode:error', (event) => {
      const { jobId, error } = event.payload as TranscodeErrorEvent;
      failJob(jobId, error);
    });
  }
}

export function toggleQueueDrawer() {
  G.transcodeQueue.isOpen = !G.transcodeQueue.isOpen;
  DOM.queueDrawer?.classList.toggle('open', G.transcodeQueue.isOpen);
  DOM.queueToggleBtn?.classList.toggle('active', G.transcodeQueue.isOpen);
}

export function closeQueueDrawer() {
  G.transcodeQueue.isOpen = false;
  DOM.queueDrawer?.classList.remove('open');
  DOM.queueToggleBtn?.classList.remove('active');
}

export function updateQueueBadge() {
  const count = queueJobs.length;
  if (DOM.queueBadge) {
    DOM.queueBadge.textContent = String(count);
    DOM.queueBadge.style.display = count > 0 ? 'inline-flex' : 'none';
  }
}

export async function addToQueue(options: {
  originalPath: string;
  fileName: string;
  probe: import('../types.js').ProbeInfo | null;
  duration: number;
  quality?: import('../types.js').TranscodeQuality;
  autoLoad?: boolean;
}) {
  const job: QueueJob = {
    id: nowId('queue'),
    originalPath: options.originalPath,
    fileName: options.fileName,
    status: 'pending',
    progress: 0,
    proxyPath: null,
    outputPath: null,
    thumbnailPath: null,
    error: null,
    probe: options.probe,
    duration: options.duration,
    quality: options.quality || '480p',
    hardwareUsed: null,
    autoLoad: options.autoLoad ?? false,
  };

  queueJobs.push(job);

  if (isTauriRuntime()) {
    if (!job.probe) {
      const fullProbe = await probeVideoFile(options.originalPath);
      if (fullProbe) {
        job.probe = {
          container: fullProbe.container,
          vCodec: fullProbe.vCodec,
          aCodec: fullProbe.aCodec,
          fps: fullProbe.fps,
          frameStepSeconds: fullProbe.frameStepSeconds,
        };
        job.duration = fullProbe.duration || job.duration;
      }
    }

    if (job.probe) {
      if (isFormatInMemory(job.probe)) {
        console.log('[QUEUE] Formato na memória de falhas, pulando quick check:', job.fileName);
      } else {
        const probeFull = { ...job.probe, duration: job.duration, bitrate: 0, pixFmt: '', hasAudio: !!job.probe.aCodec, width: 0, height: 0 };

        if (canPlayDirectly(probeFull)) {
          job.status = 'ready';
          job.progress = 100;
          job.proxyPath = job.originalPath;
          await generateJobThumbnail(job);
        } else {
          const proxyDir = await getProxyDir();
          const cached = await findCachedProxy(proxyDir, job.originalPath);
          if (cached) {
            job.status = 'ready';
            job.progress = 100;
            job.proxyPath = cached;
            await generateJobThumbnail(job);
          } else {
            const remuxPath = await makeProxyPath(proxyDir, job.originalPath, 'remux');
            const remuxed = await tryRemux(job.originalPath, remuxPath, probeFull);
            if (remuxed) {
              const remuxProbe = await probeVideoFile(remuxPath);
              if (remuxProbe && canPlayDirectly(remuxProbe)) {
                job.status = 'ready';
                job.progress = 100;
                job.proxyPath = remuxPath;
                await generateJobThumbnail(job);
              } else {
                try {
                  const { removeFile } = await import('@tauri-apps/api/fs');
                  await removeFile(remuxPath);
                } catch {}
              }
            }
          }
        }
      }
    }
  }

  renderQueue();
  updateQueueBadge();

  if (job.status === 'ready' && job.autoLoad) {
    await loadVideoFromJob(job);
  }

  if (job.status !== 'ready' && !isProcessing) {
    processNext();
  }

  return job.id;
}

async function generateJobThumbnail(job: QueueJob) {
  if (!isTauriRuntime() || job.thumbnailPath) return;
  const src = job.proxyPath || job.originalPath;
  if (!src) return;

  try {
    const [{ appDataDir, join }, { createDir }] = await Promise.all([
      import('@tauri-apps/api/path'),
      import('@tauri-apps/api/fs'),
    ]);
    const thumbDir = await join(await appDataDir(), 'decupagem-thumbs');
    await createDir(thumbDir, { recursive: true });
    const thumbName = `${safeBaseName(job.fileName)}_${Date.now()}.jpg`;
    const thumbPath = await join(thumbDir, thumbName);

    const { generateThumbnail } = await import('../ffmpeg/thumbnails.js');
    const ok = await generateThumbnail(src, 5, thumbPath);
    if (ok) {
      job.thumbnailPath = thumbPath;
      renderQueue();
    }
  } catch (e) {
    console.warn('[QUEUE] Falha ao gerar thumbnail:', e);
  }
}

async function processNext() {
  if (isProcessing) return;

  const nextJob = queueJobs.find(j => j.status === 'pending');
  if (!nextJob) {
    isProcessing = false;
    return;
  }

  isProcessing = true;
  nextJob.status = 'processing';
  nextJob.progress = 5;
  renderQueue();

  const timeoutMs = Math.min(1800000, Math.max(300000, nextJob.duration * 1000 * 8 + 60000));

  try {
    await Promise.race([
      processJob(nextJob),
      new Promise<void>((_, reject) =>
        setTimeout(() => reject(new Error(`Timeout após ${Math.round(timeoutMs/60000)}min`)), timeoutMs)
      )
    ]);
  } catch (err: unknown) {
    console.error('[QUEUE] processJob erro/timeout:', nextJob.id, err);
    nextJob.status = 'error';
    nextJob.error = err instanceof Error ? err.message : String(err);
    renderQueue();
  } finally {
    isProcessing = false;
    setTimeout(processNext, 500);
  }
}

function getQualityConfig(quality: import('../types.js').TranscodeQuality, originalHeight: number) {
  const heightMap: Record<string, number> = {
    '120p': 120,
    '240p': 240,
    '360p': 360,
    '480p': 480,
    '720p': 720,
    '1080p': 1080,
    'original': originalHeight,
  };

  const requestedH = heightMap[quality] || 480;
  const h = originalHeight > 0 ? Math.min(requestedH, originalHeight) : requestedH;
  const scale = `-2:${h}`;

  const crf = quality === 'original' ? '28' : (h <= 360 ? '35' : (h <= 720 ? '30' : '28'));
  const preset = 'ultrafast';

  return { scale, crf, preset };
}

async function processJob(job: QueueJob) {
  if (!isTauriRuntime()) {
    job.status = 'ready';
    job.progress = 100;
    job.proxyPath = job.originalPath;
    renderQueue();
    return;
  }

  const [path, fs] = await Promise.all([
    import('@tauri-apps/api/path'),
    import('@tauri-apps/api/fs'),
  ]);

  const appData = await path.appDataDir();
  const proxyDir = await path.join(appData, 'decupagem-proxy');
  await fs.createDir(proxyDir, { recursive: true });

  const base = await path.basename(job.originalPath);
  const safeBase = base.replace(/\.[^.]+$/, '');
  const proxyName = `${safeBase}_${Date.now()}.proxy.mp4`;
  const proxyPath = await path.join(proxyDir, proxyName);

  job.outputPath = proxyPath;

  // ── Análise inteligente de compatibilidade ──
  const analysis = analyzeCompatibility(job.probe as any);

  // Fallback: se não precisa reencodar nada, tenta remux puro (copy/copy)
  if (!analysis.needsReencode) {
    job.status = 'remuxing';
    job.progress = 10;
    renderQueue();

    const { invoke } = await import('@tauri-apps/api/tauri');
    const remuxArgs = ['-y', '-i', job.originalPath, '-c:v', 'copy', '-c:a', 'copy', '-movflags', '+faststart', proxyPath];

    try {
      await invoke('transcode_video', {
        jobId: job.id,
        inputPath: job.originalPath,
        outputPath: proxyPath,
        ffmpegArgs: remuxArgs,
        duration: job.duration,
      });
      await waitForJobCompletion(job);

      const fileExists = await fs.exists(proxyPath);
      if (!fileExists) throw new Error('Remux não gerou arquivo');

      const probeCheck = await probeVideoFile(proxyPath);
      if (!probeCheck || probeCheck.duration <= 0) throw new Error('Arquivo remuxado inválido');

      job.proxyPath = proxyPath;
      job.status = 'ready';
      job.progress = 100;
      await generateJobThumbnail(job);
      renderQueue();
      return;
    } catch (remuxErr) {
      console.warn('[QUEUE] Remux puro falhou, prosseguindo para reencode:', remuxErr);
      try { await fs.removeFile(proxyPath); } catch {}
      // Continua para reencode abaixo
    }
  }

  // ── Reencode inteligente (vídeo, áudio ou ambos) ──
  job.status = 'reencoding';
  job.progress = 10;
  renderQueue();

  let encoder = 'libx264';
  if (analysis.videoAction === 'reencode') {
    encoder = await detectBestVideoEncoder();
  }
  job.hardwareUsed = analysis.videoAction === 'reencode' ? encoder : null;

  const originalHeight = job.probe?.height || 480;
  const q = getQualityConfig(job.quality, originalHeight);

  const { invoke } = await import('@tauri-apps/api/tauri');
  let args = buildSmartFfmpegArgs(analysis, encoder, job.originalPath, proxyPath, q);

  job.progress = 15;
  renderQueue();

  try {
    console.log('[QUEUE] Iniciando transcode:', job.id, job.fileName, 'encoder:', encoder, 'proxy:', proxyPath);
    await invoke('transcode_video', {
      jobId: job.id,
      inputPath: job.originalPath,
      outputPath: proxyPath,
      ffmpegArgs: args,
      duration: job.duration,
    });

    await waitForJobCompletion(job);
    const fileExists = await fs.exists(proxyPath);
    if (!fileExists) {
      throw new Error('Arquivo de saída não foi criado pelo ffmpeg');
    }

    const probeCheck = await probeVideoFile(proxyPath);
    if (!probeCheck || probeCheck.duration <= 0) {
      throw new Error('Arquivo de cache inválido ou corrompido');
    }

    job.proxyPath = proxyPath;
    job.status = 'ready';
    job.progress = 100;
    await generateJobThumbnail(job);
    renderQueue();
  } catch (firstErr: unknown) {
    console.error('[QUEUE] Erro no transcode:', job.id, firstErr);
    const errMsg = String(firstErr instanceof Error ? firstErr.message : firstErr) || job.error || '';

    // Se o job foi removido/cancelado pelo usuário, NÃO tenta fallback
    if (!queueJobs.find(j => j.id === job.id)) {
      console.log('[QUEUE] Job removido da fila, abortando fallback:', job.id);
      throw firstErr;
    }

    // Se foi cancelado pelo usuário, não tenta fallback de hardware
    if (errMsg.includes('Cancelado pelo usuário') || errMsg.includes('cancelado')) {
      console.log('[QUEUE] Transcodificação cancelada pelo usuário:', job.id);
      throw firstErr;
    }

    // Só tenta fallback de hardware se estávamos reencodando vídeo com encoder acelerado
    const isHwError = analysis.videoAction === 'reencode' &&
      encoder !== 'libx264' && (
      errMsg.includes('code -22') ||
      errMsg.includes('code -1094995529') ||
      errMsg.includes('Invalid data') ||
      errMsg.includes('Invalid argument') ||
      errMsg.includes('Unsupported') ||
      (job.status as string) === 'error'
    );

    if (isHwError) {
      console.warn(`[QUEUE] Hardware encoder ${encoder} falhou, tentando libx264...`, errMsg);

      encoder = 'libx264';
      job.hardwareUsed = encoder;
      job.status = 'reencoding';
      job.progress = 10;
      job.error = null;
      renderQueue();

      try { await fs.removeFile(proxyPath); } catch {}

      args = buildSmartFfmpegArgs(analysis, encoder, job.originalPath, proxyPath, q);

      await invoke('transcode_video', {
        jobId: job.id,
        inputPath: job.originalPath,
        outputPath: proxyPath,
        ffmpegArgs: args,
        duration: job.duration,
      });

      await waitForJobCompletion(job);

      // Validação pós-fallback (igual ao bloco principal)
      const fileExists = await fs.exists(proxyPath);
      if (!fileExists) {
        throw new Error('Arquivo de saída não foi criado pelo ffmpeg (fallback libx264)');
      }
      const probeCheck = await probeVideoFile(proxyPath);
      if (!probeCheck || probeCheck.duration <= 0) {
        throw new Error('Arquivo de cache inválido ou corrompido (fallback libx264)');
      }

      job.proxyPath = proxyPath;
      job.status = 'ready';
      job.progress = 100;
      await generateJobThumbnail(job);
      renderQueue();
    } else {
      throw firstErr;
    }
  }
}

async function waitForJobCompletion(job: QueueJob): Promise<void> {
  return new Promise((resolve, reject) => {
    const checkInterval = setInterval(() => {
      if (job.status === 'ready' || job.status === 'error') {
        clearInterval(checkInterval);
        if (job.status === 'ready') resolve();
        else reject(new Error(job.error || 'Falhou'));
      }
    }, 500);

    setTimeout(() => {
      clearInterval(checkInterval);
      reject(new Error('Timeout na transcodificação'));
    }, 7200000);
  });
}

let progressAnimFrame: number | null = null;
const progressTargets = new Map<string, number>();

function animateProgress() {
  let needsRender = false;
  for (const job of queueJobs) {
    const target = progressTargets.get(job.id);
    if (target === undefined) continue;
    const current = job.progress || 0;
    if (current < target) {
      job.progress = Math.min(target, current + 1);
      needsRender = true;
    } else if (current > target) {
      job.progress = target;
      needsRender = true;
    }
  }
  if (needsRender) {
    renderQueue();
    progressAnimFrame = requestAnimationFrame(animateProgress);
  } else {
    progressAnimFrame = null;
  }
}

function updateJobProgress(jobId: string, progress: number) {
  const job = queueJobs.find(j => j.id === jobId);
  if (!job) return;
  progressTargets.set(jobId, Math.min(100, Math.max(0, progress)));
  if (!progressAnimFrame) {
    progressAnimFrame = requestAnimationFrame(animateProgress);
  }
}

function showReadyNotification(message: string) {
  const toast = document.createElement('div');
  toast.className = 'queue-notification';
  toast.textContent = message;
  toast.style.cssText = `
    position: fixed;
    top: 50px;
    right: 16px;
    background: var(--bg-secondary);
    border: 1px solid var(--accent-blue);
    color: var(--text-primary);
    padding: 12px 16px;
    border-radius: 8px;
    font-size: 12px;
    z-index: 3000;
    box-shadow: 0 4px 12px rgba(0,0,0,0.5);
    animation: slideIn 0.3s ease;
  `;
  document.body.appendChild(toast);
  setTimeout(() => {
    toast.style.animation = 'slideOut 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

function completeJob(jobId: string, outputPath: string, hardware: string) {
  const job = queueJobs.find(j => j.id === jobId);
  if (!job) return;
  job.proxyPath = outputPath;
  job.hardwareUsed = hardware;
  job.status = 'ready';
  job.progress = 100;
  generateJobThumbnail(job).then(() => renderQueue());

  if (job.autoLoad) {
    loadVideoFromJob(job);
  } else {
    showReadyNotification(`"${job.fileName}" pronto! Clique na fila para abrir.`);
  }
}

function failJob(jobId: string, error: string) {
  const job = queueJobs.find(j => j.id === jobId);
  if (!job) return;
  job.status = 'error';
  job.error = error;
  renderQueue();
}

export async function loadVideoFromJob(job: QueueJob) {
  if (!job.proxyPath || job.status !== 'ready') {
    alert('Este vídeo ainda não está pronto.');
    return;
  }

  showVideoLoadingOverlay();

  const fs = await import('@tauri-apps/api/fs');
  const fileExists = await fs.exists(job.proxyPath);
  if (!fileExists) {
    alert('Arquivo do vídeo não encontrado. Removendo da fila...');
    const idx = queueJobs.findIndex(j => j.id === job.id);
    if (idx !== -1) queueJobs.splice(idx, 1);
    renderQueue();
    updateQueueBadge();
    return;
  }

  const { convertFileSrc } = await import('@tauri-apps/api/tauri');

  let pendingImportText: string | null = null;
  try {
    const embedded = await extractEmbeddedComment(job.originalPath);
    if (embedded && embedded.trim()) {
      const drafts = parseEmbeddedCopyTextToDrafts(embedded);
      if (drafts.length) {
        const ok = await confirm(`${drafts.length} anotações encontradas no vídeo.`);
        if (ok) pendingImportText = embedded;
      }
    }
  } catch {}

  G.currentMediaOriginalPath = job.originalPath;
  G.lastProbe = job.probe;
  resetAfterLoad(job.fileName);
  setVideoSrc(convertFileSrc(job.proxyPath));

  const { prepareWaveformInBackground } = await import('../waveform/index.js');
  prepareWaveformInBackground(job.originalPath).catch(console.error);

  if (pendingImportText) {
    importDraftsToState(parseEmbeddedCopyTextToDrafts(pendingImportText), 'replace');
  }

  const idx = queueJobs.findIndex(j => j.id === job.id);
  if (idx !== -1) {
    queueJobs.splice(idx, 1);
    renderQueue();
    updateQueueBadge();
  }

  closeQueueDrawer();
}

export async function loadVideoFromQueue(itemId: string) {
  const job = queueJobs.find(j => j.id === itemId);
  if (!job) return;

  if (job.status === 'ready' && job.proxyPath) {
    await loadVideoFromJob(job);
  } else {
    alert('Este vídeo ainda está sendo processado.');
  }
}

export async function removeQueueItem(id: string) {
  const idx = queueJobs.findIndex(j => j.id === id);
  if (idx === -1) return;
  const job = queueJobs[idx];

  if (job.status === 'processing' || job.status === 'reencoding' || job.status === 'remuxing') {
    // 1. Sinaliza cancelamento no Rust (flag atômica + kill por PID)
    const { invoke } = await import('@tauri-apps/api/tauri');
    await invoke('cancel_job', { jobId: id }).catch(() => {});

    // 2. Libera imediatamente o waitForJobCompletion preso neste job
    job.status = 'error';
    job.error = 'Cancelado pelo usuário';

    // 3. Apaga o arquivo parcial com retry progressivo
    // O Rust já removeu, mas fazemos uma varredura de segurança
    if (job.outputPath) {
      const { removeFile, exists } = await import('@tauri-apps/api/fs');
      // Aguarda 500ms porque o Rust já matou o processo; o SO só precisa liberar o handle
      await new Promise(r => setTimeout(r, 500));
      
      for (let attempt = 0; attempt < 15; attempt++) {
        try {
          const fileExists = await exists(job.outputPath);
          if (!fileExists) break;
          await removeFile(job.outputPath);
          console.log('[QUEUE] Arquivo parcial removido:', job.outputPath);
          break;
        } catch (e: any) {
          const msg = String(e).toLowerCase();
          if (msg.includes('not found') || msg.includes('não encontrado') || msg.includes('os error 2')) {
            break;
          }
          if (attempt === 14) {
            console.warn('[QUEUE] Falha ao remover arquivo parcial:', job.outputPath, e);
          } else {
            await new Promise(r => setTimeout(r, 500 + attempt * 200));
          }
        }
      }
    }
  }

  // 4. Remove da fila
  queueJobs.splice(idx, 1);
  renderQueue();
  updateQueueBadge();
}

export async function addVideosToQueue() {
  if (!isTauriRuntime()) {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'video/*,audio/*';
    input.addEventListener('change', async (e) => {
      const files = Array.from((e.target as HTMLInputElement).files || []);
      for (const file of files) {
        const objUrl = URL.createObjectURL(file);
        await addToQueue({
          originalPath: objUrl,
          fileName: file.name,
          probe: null,
          duration: 0,
          quality: '480p',
          autoLoad: false,
        });
      }
    });
    input.click();
    closeQueueDrawer();
    return;
  }

  const { open } = await import('@tauri-apps/api/dialog');
  const picked = await open({ multiple: true });
  if (!picked) return;
  const paths = Array.isArray(picked) ? picked : [picked];

  const path = await import('@tauri-apps/api/path');
  for (const p of paths) {
    const name = await path.basename(p);
    await addToQueue({
      originalPath: p,
      fileName: name,
      probe: null,
      duration: 0,
      quality: '480p',
      autoLoad: false,
    });
  }
}

let queueDelegationOk = false;

export function renderQueue() {
  if (!DOM.queueList) return;

  const sorted = [...queueJobs].sort((a, b) => {
    const order = (s: string) => {
      if (s === 'processing' || s === 'reencoding' || s === 'remuxing') return 0;
      if (s === 'pending') return 1;
      if (s === 'error') return 2;
      if (s === 'ready') return 3;
      return 4;
    };
    return order(a.status) - order(b.status);
  });

  DOM.queueList.innerHTML = sorted.map(job => {
    const statusText: Record<string, string> = {
      pending: 'Aguardando...',
      processing: 'Iniciando...',
      remuxing: 'Remuxando...',
      reencoding: `Convertendo...`,
      ready: 'Pronto ✅',
      error: 'Erro ❌',
    };

    const isReady = job.status === 'ready';
    const isError = job.status === 'error';
    const isProcessing = job.status === 'reencoding' || job.status === 'processing' || job.status === 'remuxing';

    const thumbStyle = job.thumbnailPath && isTauriRuntime()
      ? `background-image: url('${convertFileSrc(job.thumbnailPath)}'); background-size: cover; background-position: center;`
      : '';

    return `
      <div class="queue-card ${job.status} ${isReady ? 'ready' : ''} ${isError ? 'error' : ''}" data-id="${job.id}">
        <button class="queue-remove" data-id="${job.id}" title="Remover">×</button>
        <div class="queue-thumb" style="${thumbStyle}">
          <div class="queue-thumb-play ${isProcessing ? 'queue-thumb-percent' : ''}">${isReady ? '▶' : isProcessing ? Math.round(job.progress || 0) + '%' : '⏸'}</div>
        </div>
        <div class="queue-name" title="${job.fileName}">${job.fileName}</div>
        <div class="queue-status ${job.status}">
          ${statusText[job.status] || job.status}
          ${job.hardwareUsed ? `<small>(${job.hardwareUsed})</small>` : ''}
        </div>
        <div class="queue-progress-bar">
          <div class="queue-progress-fill" style="width: ${job.progress}%"></div>
        </div>
      </div>
    `;
  }).join('');

  /* ── Delegação: roda apenas uma vez na vida ── */
  if (!queueDelegationOk) {
    queueDelegationOk = true;

    DOM.queueList.addEventListener('click', (e: MouseEvent) => {
      const removeBtn = (e.target as HTMLElement).closest<HTMLElement>('.queue-remove');
      if (removeBtn) {
        e.stopPropagation();
        removeQueueItem(removeBtn.dataset.id!);
        return;
      }

      const card = (e.target as HTMLElement).closest<HTMLElement>('.queue-card');
      if (!card) return;
      const id = card.dataset.id!;
      const job = queueJobs.find(j => j.id === id);
      if (job?.status === 'ready') {
        loadVideoFromJob(job);
      }
    });
  }
}