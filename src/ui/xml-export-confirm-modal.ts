/* =============================================================
XML EXPORT CONFIRM MODAL — Escolha de layout ao exportar XML
============================================================= */
import { showModal, hideModal, ensureModal } from './modal-manager.js';

export type XmlLayoutMode = 'gap' | 'ripple';

/**
Abre o modal de confirmação de exportação XML.
`onChoose` é chamado com o modo escolhido:
  - 'gap'    → com espaçamento (mantém posições originais, deixa buracos)
  - 'ripple' → remover e juntar (clipes contíguos, sem buracos)
Se o usuário cancelar, `onChoose` NÃO é chamado.
*/
export function openXmlExportConfirmModal(onChoose: (mode: XmlLayoutMode) => void) {
  const modal = ensureModal('xmlExportConfirmModal');
  if (!modal) {
    // Fallback: se o template não existir, usa o comportamento padrão (ripple)
    onChoose('ripple');
    return;
  }

  // Clonar botões para remover listeners antigos (mesmo padrão do unsupported-format-modal)
  const rebind = (el: HTMLElement | null): HTMLElement | null => {
    if (!el || !el.parentNode) return null;
    const clone = el.cloneNode(true) as HTMLElement;
    el.parentNode.replaceChild(clone, el);
    return clone;
  };

  const gapBtn = rebind(document.getElementById('xmlExportGapBtn'));
  const rippleBtn = rebind(document.getElementById('xmlExportRippleBtn'));
  const cancelBtn = rebind(document.getElementById('xmlExportCancelBtn'));
  const closeBtn = rebind(document.getElementById('xmlExportConfirmClose'));

  const choose = (mode: XmlLayoutMode) => {
    hideModal('xmlExportConfirmModal');
    onChoose(mode);
  };

  gapBtn?.addEventListener('click', () => choose('gap'));
  rippleBtn?.addEventListener('click', () => choose('ripple'));
  cancelBtn?.addEventListener('click', () => hideModal('xmlExportConfirmModal'));
  closeBtn?.addEventListener('click', () => hideModal('xmlExportConfirmModal'));

  showModal('xmlExportConfirmModal');
}

export function closeXmlExportConfirmModal() {
  hideModal('xmlExportConfirmModal');
}