// ui/export-menu.ts
// UX do botão "Exportar": clique principal exporta no formato padrão,
// seta (▼) abre dropdown com o outro formato (XML), botão direito abre
// modal para trocar o formato padrão e o modo de exclusão (XML).
// NOTA: o formato EDL (CMX 3600) foi removido por instabilidade.

import { G } from '../globals.js';
import type { ExportFormat, ExclusionMode, XmlLayoutMode } from '../io/export-formats.js';
import { gerarConteudoExportacao, getExcludeTagId } from '../io/export-formats.js';
import { openXmlExportConfirmModal } from './xml-export-confirm-modal.js';
import { isTauriRuntime } from '../utils/common.js';

const STORAGE_KEY_FORMAT = 'decupagem_export_format_v1';
const STORAGE_KEY_EXCLUSION = 'decupagem_export_exclusion_mode_v1';

const FORMAT_LABELS: Record<ExportFormat, string> = {
  txt: 'TXT',
  fcpxml: 'XML',
};

const ALL_FORMATS: ExportFormat[] = ['txt', 'fcpxml'];

function downloadTextFile(content: string, filename: string) {
  const blob = new Blob([content], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ═══════════════════════════════════════════════════════════
   PERSISTÊNCIA: FORMATO PADRÃO
   ═══════════════════════════════════════════════════════════ */

export function getDefaultFormat(): ExportFormat {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_FORMAT);
    if (raw === 'txt' || raw === 'fcpxml') return raw;
    // Migração: EDL foi removido — limpa a preferência antiga para
    // não ficar um valor inválido persistido.
    if (raw === 'edl') {
      localStorage.removeItem(STORAGE_KEY_FORMAT);
    }
  } catch {}
  return 'txt';
}

export function setDefaultFormat(fmt: ExportFormat) {
  try {
    localStorage.setItem(STORAGE_KEY_FORMAT, fmt);
  } catch {}
  renderExportButtonAndMenu();
}

/* ═══════════════════════════════════════════════════════════
   PERSISTÊNCIA: MODO DE EXCLUSÃO (só relevante para FCPXML)
   ═══════════════════════════════════════════════════════════ */

export function getExclusionMode(): ExclusionMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_EXCLUSION);
    if (raw === 'none' || raw === 'invert' || raw === 'excludeTag') return raw;
  } catch {}
  return 'none';
}

export function setExclusionMode(mode: ExclusionMode) {
  try {
    localStorage.setItem(STORAGE_KEY_EXCLUSION, mode);
  } catch {}
}

/* ═══════════════════════════════════════════════════════════
   EXECUÇÃO DA EXPORTAÇÃO
   ═══════════════════════════════════════════════════════════ */

// Função que decide SE deve abrir o modal ou exportar direto
export async function exportInFormat(formato: ExportFormat) {
  if (formato === 'fcpxml') {
    // Abre o modal e só executa a exportação quando o usuário escolher uma opção
    openXmlExportConfirmModal((layoutMode: XmlLayoutMode) => {
      doExport(formato, layoutMode);
    });
  } else {
    // TXT exporta direto, sem modal (usa ripple como padrão interno)
    doExport(formato, 'ripple');
  }
}

// Função interna que efetivamente gera o conteúdo e salva/baixa o arquivo
async function doExport(formato: ExportFormat, xmlLayout?: XmlLayoutMode) {
  const videoPath = G.currentMediaOriginalPath || '';
  const exclusionMode = formato === 'fcpxml' ? getExclusionMode() : 'none';

  const { content, extension } = gerarConteudoExportacao({
    formato,
    videoPath,
    exclusionMode,
    xmlLayout,
  });

  if (!content.trim()) {
    alert('Nenhum segmento para exportar');
    return;
  }

  if (isTauriRuntime()) {
    try {
      const [{ save }, { writeTextFile }, pathApi] = await Promise.all([
        import('@tauri-apps/api/dialog'),
        import('@tauri-apps/api/fs'),
        import('@tauri-apps/api/path'),
      ]);

      let defaultPath = `segmentos-decupagem.${extension}`;

      if (videoPath) {
        const dir = await pathApi.dirname(videoPath);
        const baseName = await pathApi.basename(videoPath);
        const nameWithoutExt = baseName.replace(/\.[^./\\]+$/, '');
        defaultPath = await pathApi.join(dir, `${nameWithoutExt}.${extension}`);
      }

      const chosenPath = await save({
        defaultPath,
        filters: [{ name: FORMAT_LABELS[formato], extensions: [extension] }],
      });

      if (!chosenPath) return; // cancelado pelo usuário

      await writeTextFile(chosenPath as string, content);
      return;
    } catch (e) {
      console.error('[EXPORT] Falha ao salvar:', e);
      alert('Não foi possível salvar o arquivo. Baixando como arquivo avulso.');
    }
  }

  downloadTextFile(content, `segmentos-decupagem.${extension}`);
}

/* ═══════════════════════════════════════════════════════════
   RENDERIZAÇÃO DO BOTÃO + DROPDOWN
   ═══════════════════════════════════════════════════════════ */

function closeDropdown() {
  document.getElementById('exportMenu')?.classList.remove('show');
}

function openDropdown() {
  document.getElementById('exportMenu')?.classList.add('show');
}

export function renderExportButtonAndMenu() {
  const mainLabel = document.getElementById('btnMainExport');
  const menu = document.getElementById('exportMenu');
  if (!mainLabel || !menu) return;

  const defaultFmt = getDefaultFormat();
  mainLabel.textContent = `Exportar ${FORMAT_LABELS[defaultFmt]}`;

  const otherFormats = ALL_FORMATS.filter((f) => f !== defaultFmt);

  menu.innerHTML = otherFormats
    .map(
      (f) =>
        `<div class="export-menu-item" data-formato="${f}">${FORMAT_LABELS[f]}</div>`
    )
    .join('');
}

/* ═══════════════════════════════════════════════════════════
   MODAL DE FORMATO PADRÃO + MODO DE EXCLUSÃO
   ═══════════════════════════════════════════════════════════ */

function syncExcludeTagCheckboxLabel() {
  const label = document.getElementById('excludeTagCheckboxLabel');
  if (!label) return;
  const excludeTagId = getExcludeTagId();
  const tagCfg = excludeTagId ? G.state.tags.find((t) => t.tag === excludeTagId) : null;
  label.textContent = tagCfg
    ? `Usar tag "${tagCfg.name}" para marcar o que excluir`
    : 'Criar uma tag de excluir';
}

export function openDefaultFormatModal() {
  const modal = document.getElementById('modalFormato');
  if (!modal) return;

  const current = getDefaultFormat();
  modal.querySelectorAll<HTMLButtonElement>('.formato-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.formato === current);
  });

  const mode = getExclusionMode();
  const checkInvert = document.getElementById('exclusionModeInvert') as HTMLInputElement | null;
  const checkExcludeTag = document.getElementById('exclusionModeExcludeTag') as HTMLInputElement | null;
  if (checkInvert) checkInvert.checked = mode === 'invert';
  if (checkExcludeTag) checkExcludeTag.checked = mode === 'excludeTag';

  syncExcludeTagCheckboxLabel();

  modal.classList.add('show');
}

function closeDefaultFormatModal() {
  document.getElementById('modalFormato')?.classList.remove('show');
}

/* ═══════════════════════════════════════════════════════════
   SETUP DE EVENTOS (chamar uma vez na inicialização do app)
   ═══════════════════════════════════════════════════════════ */

export function setupExportMenu() {
  const btnExportar = document.getElementById('exportBtn');
  const btnMain = document.getElementById('btnMainExport');
  const btnArrow = document.getElementById('btnArrowExport');
  const menu = document.getElementById('exportMenu');
  const modal = document.getElementById('modalFormato');
  const modalClose = document.getElementById('modalFormatoClose');
  const formatoOptions = document.getElementById('formatoOptions');
  const btnConfirmar = document.getElementById('btnConfirmarFormato');
  const btnCancelar = document.getElementById('btnCancelarFormato');
  const checkInvert = document.getElementById('exclusionModeInvert') as HTMLInputElement | null;
  const checkExcludeTag = document.getElementById('exclusionModeExcludeTag') as HTMLInputElement | null;

  if (!btnExportar || !btnMain || !btnArrow || !menu) return;

  renderExportButtonAndMenu();

  let lastTriggerAt = 0;
  function guardedExport(formato: ExportFormat) {
    const now = Date.now();
    if (now - lastTriggerAt < 200) return;
    lastTriggerAt = now;
    exportInFormat(formato);
  }

  btnMain.addEventListener('click', (e) => {
    e.stopPropagation();
    closeDropdown();
    guardedExport(getDefaultFormat());
  });

  btnArrow.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = menu.classList.contains('show');
    closeDropdown();
    if (!isOpen) openDropdown();
  });

  menu.addEventListener('click', (e) => {
    const item = (e.target as HTMLElement).closest<HTMLElement>('.export-menu-item');
    if (!item) return;
    const fmt = item.dataset.formato as ExportFormat;
    closeDropdown();
    guardedExport(fmt);
  });

  document.addEventListener('click', () => closeDropdown());

  btnExportar.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    closeDropdown();
    openDefaultFormatModal();
  });

  formatoOptions?.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.formato-btn');
    if (!btn) return;
    formatoOptions.querySelectorAll('.formato-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
  });

  modalClose?.addEventListener('click', () => closeDefaultFormatModal());

  checkInvert?.addEventListener('change', () => {
    if (checkInvert.checked && checkExcludeTag) checkExcludeTag.checked = false;
  });

  checkExcludeTag?.addEventListener('change', async () => {
    if (!checkExcludeTag.checked) return;
    if (checkInvert) checkInvert.checked = false;

    if (!getExcludeTagId()) {
      const { addNewTagAsExcludeMode } = await import('../tags/index.js');
      closeDefaultFormatModal();
      addNewTagAsExcludeMode();
    }
  });

  btnConfirmar?.addEventListener('click', () => {
    const selectedBtn = modal?.querySelector<HTMLButtonElement>('.formato-btn.active');
    if (selectedBtn?.dataset.formato) {
      setDefaultFormat(selectedBtn.dataset.formato as ExportFormat);
    }

    if (checkExcludeTag?.checked && !getExcludeTagId()) {
      setExclusionMode('none');
    } else if (checkExcludeTag?.checked) {
      setExclusionMode('excludeTag');
    } else if (checkInvert?.checked) {
      setExclusionMode('invert');
    } else {
      setExclusionMode('none');
    }

    closeDefaultFormatModal();
  });

  btnCancelar?.addEventListener('click', () => {
    closeDefaultFormatModal();
  });
}