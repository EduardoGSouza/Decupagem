/* =============================================================
   UNSUPPORTED FORMAT MODAL — Aviso de codec não suportado
   Substitui o antigo modal de conversão. O Decupagem não
   reencoda mais vídeos incompatíveis; este modal apenas informa
   o codec detectado e recomenda como converter externamente.
   ============================================================= */

import { showModal, hideModal, ensureModal } from './modal-manager.js';
import type { CodecRecommendation } from '../ffmpeg/video-loader.js';

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s}s`;
}

function reasonLabel(reason: CodecRecommendation['reason']): string {
  switch (reason) {
    case 'video': return 'O codec de vídeo deste arquivo não é suportado.';
    case 'audio': return 'O codec de áudio deste arquivo não é suportado.';
    case 'both': return 'Os codecs de vídeo e áudio deste arquivo não são suportados.';
    case 'probe-failed': return 'Não foi possível ler as informações deste arquivo.';
    default: return 'Este formato não é suportado.';
  }
}

export interface UnsupportedFormatInfo {
  filePath: string;
  duration?: number;
  width?: number;
  height?: number;
  recommendation: CodecRecommendation;
}

/**
 * Mostra o aviso de formato não suportado.
 * `onClose` é chamado quando o usuário fecha o modal (único caminho possível —
 * não há botão de "converter", já que o app não reencoda mais).
 */
export function openUnsupportedFormatModal(
  info: UnsupportedFormatInfo,
  onClose: () => void
) {
  const modal = ensureModal('unsupportedFormatModal');
  if (!modal) {
    // Fallback caso o template não exista por algum motivo
    alert(
      `Formato não suportado.\n\n` +
      `Codec de vídeo: ${info.recommendation.detectedVideoCodec}\n` +
      `Converta para ${info.recommendation.recommendedVideoCodec} em um contêiner ${info.recommendation.recommendedContainer}.`
    );
    onClose();
    return;
  }

  const fileName = info.filePath.split(/[\\/]/).pop() || '—';
  const { recommendation: rec } = info;

  const nameEl = document.getElementById('unsupportedFormatName');
  const reasonEl = document.getElementById('unsupportedFormatReason');
  const metaEl = document.getElementById('unsupportedFormatMeta');
  const detectedVideoEl = document.getElementById('unsupportedFormatDetectedVideo');
  const detectedAudioEl = document.getElementById('unsupportedFormatDetectedAudio');
  const detectedAudioRow = document.getElementById('unsupportedFormatDetectedAudioRow');
  const recVideoEl = document.getElementById('unsupportedFormatRecVideo');
  const recAudioEl = document.getElementById('unsupportedFormatRecAudio');
  const recContainerEl = document.getElementById('unsupportedFormatRecContainer');

  if (nameEl) nameEl.textContent = fileName;
  if (reasonEl) reasonEl.textContent = reasonLabel(rec.reason);

  const metaParts: string[] = [];
  if (info.width && info.height) metaParts.push(`${info.width}×${info.height}`);
  if (info.duration) metaParts.push(formatDuration(info.duration));
  if (metaEl) metaEl.textContent = metaParts.join(' · ') || '—';

  if (detectedVideoEl) detectedVideoEl.textContent = rec.detectedVideoCodec || 'Desconhecido';

  // Só mostra a linha de áudio se o áudio for de fato o problema (ou "ambos")
  const showAudioRow = rec.reason === 'audio' || rec.reason === 'both';
  if (detectedAudioRow) detectedAudioRow.style.display = showAudioRow ? 'flex' : 'none';
  if (detectedAudioEl) detectedAudioEl.textContent = rec.detectedAudioCodec || '—';

  if (recVideoEl) recVideoEl.textContent = rec.recommendedVideoCodec;
  if (recAudioEl) recAudioEl.textContent = rec.recommendedAudioCodec;
  if (recContainerEl) recContainerEl.textContent = rec.recommendedContainer;

  // ── Botões (clonar para limpar listeners antigos) ──
  const okBtn = document.getElementById('unsupportedFormatOkBtn');
  const xBtn = document.getElementById('unsupportedFormatClose');

  const rebind = (el: HTMLElement | null): HTMLElement | null => {
    if (!el || !el.parentNode) return null;
    const clone = el.cloneNode(true) as HTMLElement;
    el.parentNode.replaceChild(clone, el);
    return clone;
  };

  const newOk = rebind(okBtn);
  const newX = rebind(xBtn);

  const handleClose = () => {
    hideModal('unsupportedFormatModal');
    onClose();
  };

  newOk?.addEventListener('click', handleClose);
  newX?.addEventListener('click', handleClose);

  showModal('unsupportedFormatModal');
}

export function closeUnsupportedFormatModal() {
  hideModal('unsupportedFormatModal');
}
