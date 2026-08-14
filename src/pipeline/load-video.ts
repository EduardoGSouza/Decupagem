import { G } from '../globals.js';
import { DOM } from '../dom/refs.js';
import { isTauriRuntime, getFileExtension } from '../utils/common.js';
import { extractEmbeddedComment } from '../ffmpeg/index.js';
import { parseEmbeddedCopyTextToDrafts, importDraftsToState } from '../segments/index.js';
import {
  resetAfterLoad,
  hardResetPlayer,
  hideVideoLoadingOverlay,
  setVideoSrc,
  syncExecutionLock,
  syncDropHintUI,
} from '../player/index.js';
import { prepareWaveformInBackground } from '../waveform/index.js';
import { importAnnotationsFromText } from '../io/index.js';
import { openUnsupportedFormatModal } from '../ui/unsupported-format-modal.js';

export async function loadVideo(pickedPath?: string | string[]) {
  const callId = ++G.loadVideoCallId;

  // HEVC/H.265 é sempre incompatível por decisão de produto.
  G.hevcPlaybackSupported = false;

  if (!isTauriRuntime()) {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'video/*,audio/*,.txt,text/plain';

    input.addEventListener('change', (e) => {
      const fileList = (e.target as HTMLInputElement).files;
      if (!fileList || !fileList.length) return;

      const files = Array.from(fileList);

      const txts = files.filter((f) => f.name.toLowerCase().endsWith('.txt'));

      const medias = files.filter((f) => {
        const t = (f.type || '').toLowerCase();
        return (
          t.startsWith('video/') ||
          t.startsWith('audio/') ||
          /\.(mp4|mov|m4v|webm|mkv|mp3|wav|m4a|aac|flac|ogg|opus)$/i.test(f.name)
        );
      });

      const invalids = files.filter((f) => !txts.includes(f) && !medias.includes(f));

      if (txts.length > 0) {
        Promise.all(txts.map((t) => t.text())).then((texts) => {
          G.pendingTxtImport = texts.join('\n\n');
        });
      }

      for (const inv of invalids) {
        const ext = getFileExtension(inv.name) || 'desconhecido';
        alert(`Formato ${ext.toUpperCase()} não aceito.`);
      }

      if (medias.length > 0) {
        const file = medias[0];

        resetAfterLoad(file.name);

        if (G.currentObjectUrl) URL.revokeObjectURL(G.currentObjectUrl);
        G.currentObjectUrl = URL.createObjectURL(file);

        setVideoSrc(G.currentObjectUrl);
      } else if (txts.length > 0 && !medias.length) {
        Promise.all(txts.map((t) => t.text())).then((texts) => {
          importAnnotationsFromText(texts.join('\n\n'));
        });
      }
    });

    input.click();
    return;
  }

  const [{ open }, { convertFileSrc }, pathApi] = await Promise.all([
    import('@tauri-apps/api/dialog'),
    import('@tauri-apps/api/tauri'),
    import('@tauri-apps/api/path'),
  ]);

  let inputPaths: string[] = [];

  if (pickedPath) {
    inputPaths = Array.isArray(pickedPath) ? pickedPath : [pickedPath];
  } else {
    const picked = await open({ multiple: true });
    if (!picked) return;
    inputPaths = Array.isArray(picked) ? picked : [picked];
  }

  if (!inputPaths.length || callId !== G.loadVideoCallId) return;

  const txts: string[] = [];
  const medias: string[] = [];
  const invalids: string[] = [];

  const mediaExts = [
    'mp4',
    'mov',
    'm4v',
    'webm',
    'mkv',
    'mp3',
    'wav',
    'm4a',
    'aac',
    'flac',
    'ogg',
    'opus',
    'avi',
  ];

  for (const p of inputPaths) {
    if (p.toLowerCase().endsWith('.txt')) {
      txts.push(p);
    } else {
      const ext = getFileExtension(p);
      if (ext && mediaExts.includes(ext)) {
        medias.push(p);
      } else {
        invalids.push(p);
      }
    }
  }

  if (txts.length > 0) {
    const { readTextFile } = await import('@tauri-apps/api/fs');
    const texts = await Promise.all(txts.map((p) => readTextFile(p)));
    G.pendingTxtImport = texts.join('\n\n');
  }

  for (const inv of invalids) {
    const ext = getFileExtension(inv) || 'desconhecido';
    alert(`Formato ${ext.toUpperCase()} não aceito.`);
  }

  if (!medias.length) {
    if (G.pendingTxtImport) {
      importAnnotationsFromText(G.pendingTxtImport);
      G.pendingTxtImport = null;
    }
    return;
  }

  /* ── Abre o primeiro compatível (direct ou remux); os demais compatíveis
  selecionados na mesma vez são avisados por notificação; incompatíveis
  mostram o modal de formato não suportado, um por vez ── */

  const { checkVideoCompatibility } = await import('../ffmpeg/video-loader.js');

  let opened = false;
  let pendingImportText: string | null = null;
  let skippedCompatibleCount = 0;

  for (let i = 0; i < medias.length; i++) {
    const p = medias[i];
    const base = await pathApi.basename(p);
    const check = await checkVideoCompatibility(p);

    // ═══════════════════════════════════════════════════════════
    // COMPATÍVEL (direct ou remux)
    // ═══════════════════════════════════════════════════════════
    if (check.proxyPath && (check.canDirect || check.canRemux)) {
      if (!opened) {
        if (!pendingImportText) {
          try {
            const embedded = await extractEmbeddedComment(p);
            if (embedded && embedded.trim()) {
              const drafts = parseEmbeddedCopyTextToDrafts(embedded);
              if (drafts.length) {
                const ok = await confirm(`${drafts.length} anotações encontradas no vídeo.`);
                if (ok) pendingImportText = embedded;
              }
            }
          } catch {}
        }

        G.currentMediaOriginalPath = p;
        G.lastProbe = check.probe;

        resetAfterLoad(base);

        // ✅ Compatível nativamente → arquivo original. Só remux usa o proxy.
        const videoSrc = check.canDirect
          ? convertFileSrc(p)
          : convertFileSrc(check.proxyPath);

        setVideoSrc(videoSrc);
        prepareWaveformInBackground(p).catch(console.error);

        if (pendingImportText) {
          importDraftsToState(parseEmbeddedCopyTextToDrafts(pendingImportText), 'replace');
          pendingImportText = null;
        }

        opened = true;
      } else {
        // Já abrimos um vídeo nesta seleção — os demais compatíveis
        // não são carregados automaticamente (evita depender da fila).
        skippedCompatibleCount++;
      }

      continue;
    }

    // ═══════════════════════════════════════════════════════════
    // INCOMPATÍVEL: mostra aviso de formato não suportado (sem converter)
    // ═══════════════════════════════════════════════════════════
    await showUnsupportedFormatWarning(p, check.probe, check.recommendation);
  }

  if (skippedCompatibleCount > 0) {
    showInfoToast(
      skippedCompatibleCount === 1
        ? '1 outro vídeo compatível foi selecionado. Abra-o separadamente.'
        : `${skippedCompatibleCount} outros vídeos compatíveis foram selecionados. Abra-os separadamente.`
    );
  }

  G.isLoadingVideo = false;
}

function showInfoToast(message: string) {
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
  }, 3500);
}

async function showUnsupportedFormatWarning(
  inputPath: string,
  probe: import('../types.js').ProbeInfo | null,
  recommendation: import('../ffmpeg/video-loader.js').CodecRecommendation | undefined
) {
  const { ffprobeDurationSecReal } = await import('../ffmpeg/index.js');

  let duration = 0;
  let width = 0;
  let height = 0;

  try {
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Timeout ffprobe')), 8000)
    );

    duration = await Promise.race([ffprobeDurationSecReal(inputPath), timeout]);
  } catch {
    duration = 0;
  }

  if (probe) {
    width = probe.width || 0;
    height = probe.height || 0;
  }

  const defaultRec: import('../ffmpeg/video-loader.js').CodecRecommendation = {
    reason: 'probe-failed' as const,
    detectedVideoCodec: '',
    detectedAudioCodec: '',
    detectedContainer: '',
    recommendedVideoCodec: 'H.264 (AVC)',
    recommendedAudioCodec: 'AAC',
    recommendedContainer: 'MP4',
  };

  let rec: import('../ffmpeg/video-loader.js').CodecRecommendation | undefined = recommendation;

  // Se ainda não existir recomendação, tenta derivar do probe.
  // Isso evita o falso "Detectado: Desconhecido" quando o probe existe,
  // mas checkVideoCompatibility retornou sem recommendation.
  if (!rec && probe) {
    try {
      const { buildCodecRecommendation } = await import('../ffmpeg/video-loader.js');
      rec = buildCodecRecommendation(probe as any);
    } catch {
      // Mantém fallback genérico.
    }
  }

  const finalRec = rec ?? defaultRec;

  await new Promise<void>((resolve) => {
    openUnsupportedFormatModal(
      { filePath: inputPath, duration, width, height, recommendation: finalRec },
      () => resolve()
    );
  });

  hardResetPlayer();
  hideVideoLoadingOverlay();
  syncExecutionLock();
  syncDropHintUI();
}

/**
 * Ponto de entrada usado pelo fallback de erro do player (player/index.ts,
 * função setupPlayerErrorFallback). Quando o <video> falha ao decodificar
 * um proxy/remux ou um arquivo que o Chromium alegava suportar, mostramos
 * o mesmo aviso de formato não suportado — sem oferecer conversão.
 *
 * Se `probe` não tiver sido calculado ainda (ex: G.lastProbe está vazio),
 * refazemos o probe aqui para montar a recomendação de codec.
 */
export async function showUnsupportedFormatWarningForPath(
  inputPath: string,
  probe: import('../types.js').ProbeInfo | null
) {
  let recommendation: import('../ffmpeg/video-loader.js').CodecRecommendation | undefined;
  let fullProbe: import('../types.js').ProbeInfo | null = probe;

  try {
    const videoLoader = await import('../ffmpeg/video-loader.js');
    const check = await videoLoader.checkVideoCompatibility(inputPath);

    fullProbe = check.probe ?? probe;
    recommendation = check.recommendation;

    // Se checkVideoCompatibility considerar o arquivo direto/playable,
    // recommendation pode vir undefined. Mesmo assim queremos mostrar
    // o codec detectado.
    if (!recommendation && fullProbe) {
      recommendation = videoLoader.buildCodecRecommendation(fullProbe as any);
    }
  } catch {
    // Sem probe disponível — o modal ainda mostra uma mensagem genérica.
  }

  await showUnsupportedFormatWarning(inputPath, fullProbe, recommendation);
}