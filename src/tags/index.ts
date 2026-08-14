import { G } from '../globals.js';
import { DOM } from '../dom/refs.js';
import { STORAGE_KEYS } from '../constants.js';
import { renderTagsList, renderSegmentsList, renderTimelineBlocks } from '../ui/renderers.js';

export function defaultTags() {
  return [
    { tag: "BLOCO", name: "BLOCO", hotkey: "1", enabled: true, fixed: true, type: "toggle" },
    { tag: "TAG1", name: "OBS", hotkey: "2", enabled: true, fixed: false, type: "toggle" },
  ];
}

export function loadTagsFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.tags);
    if (!raw) return defaultTags();
    const parsed = JSON.parse(raw) as import('../types.js').TagConfig[];
    if (!Array.isArray(parsed) || parsed.length === 0) return defaultTags();
    const normalized = parsed.map((t) => ({ ...t, type: (t as Record<string, unknown>).type || "toggle" })) as import('../types.js').TagConfig[];
    if (!normalized.some((t) => t.tag === "BLOCO")) {
      normalized.unshift({ tag: "BLOCO", name: "BLOCO", hotkey: "F6", enabled: true, fixed: true, type: "toggle" });
    }
    return normalized;
  } catch { return defaultTags(); }
}

export function saveTagsToStorage(tags: import('../types.js').TagConfig[]) {
  localStorage.setItem(STORAGE_KEYS.tags, JSON.stringify(tags));
}

export function getStoredNextTagId(): number {
  return parseInt(localStorage.getItem(STORAGE_KEYS.nextTagId) || "3", 10);
}

export function setStoredNextTagId(n: number) {
  localStorage.setItem(STORAGE_KEYS.nextTagId, String(n));
}

export function fillTagSelect(select: HTMLSelectElement) {
  select.innerHTML = '';
  for (const t of G.state.tags) {
    const opt = document.createElement('option');
    opt.value = t.tag;
    opt.textContent = t.name.toUpperCase();
    select.appendChild(opt);
  }
}

export function fillDetectionTagOptions() {
  if (DOM.blackDetectTagSelect) fillTagSelect(DOM.blackDetectTagSelect);
  if (DOM.silenceDetectTagSelect) fillTagSelect(DOM.silenceDetectTagSelect);
  if (DOM.sceneDetectTagSelect) fillTagSelect(DOM.sceneDetectTagSelect);
}

export function fillAudioModelTagOptions() {
  if (DOM.audioModelTagSelect) fillTagSelect(DOM.audioModelTagSelect);
}

export function addNewTag() {
  if (!DOM.tagConfigModal || !DOM.tagNameInput || !DOM.tagHotkeyInput || !DOM.tagTypeSelect || !DOM.tagModalTitle) return;
  G.currentEditingTag = null;
  DOM.tagModalTitle.textContent = "📝 ADICIONAR NOVA TAG";
  DOM.tagNameInput.value = `TAG ${G.state.nextTagId}`;
  DOM.tagHotkeyInput.value = `F${6 + G.state.tags.length}`;
  DOM.tagTypeSelect.value = "toggle";
  if (DOM.tagOcrAuto) DOM.tagOcrAuto.checked = false;
  if (DOM.tagOcrRedefineBtn) DOM.tagOcrRedefineBtn.style.display = 'none';
  DOM.tagConfigModal.classList.add("show");
  DOM.tagNameInput.focus();
  DOM.tagNameInput.select();
}

export async function removeTag(tag: string) {
  const cfg = G.state.tags.find((t) => t.tag === tag);
  if (!cfg || cfg.fixed) {
    alert("TAG BLOCO não pode ser removida!");
    return;
  }
  if (!await confirm(`Remover TAG "${cfg.name}"?`)) return;
  G.state.segments = G.state.segments.filter((s) => s.tag !== tag);
  delete G.state.openByTag[tag];
  G.state.tags = G.state.tags.filter((t) => t.tag !== tag);
  saveTagsToStorage(G.state.tags);
  renderTagsList();
  renderSegmentsList();
  renderTimelineBlocks();
}

export function editTagConfig(tag: string) {
  const cfg = G.state.tags.find((t) => t.tag === tag);
  if (!cfg) return;
  if (!DOM.tagConfigModal || !DOM.tagNameInput || !DOM.tagHotkeyInput || !DOM.tagTypeSelect || !DOM.tagModalTitle) return;
  G.currentEditingTag = tag;
  DOM.tagModalTitle.textContent = cfg.fixed ? "EDITAR HOTKEY (BLOCO)" : `EDITAR TAG ${cfg.name}`;
  DOM.tagNameInput.value = cfg.name;
  DOM.tagHotkeyInput.value = cfg.hotkey;
  DOM.tagTypeSelect.value = cfg.type;
  const lock = !!cfg.fixed;
  DOM.tagNameInput.disabled = lock;
  DOM.tagTypeSelect.disabled = lock;

  if (DOM.tagOcrAuto) {
    DOM.tagOcrAuto.checked = cfg.ocrAuto ?? false;
    DOM.tagOcrAuto.disabled = false;
  }
  if (DOM.tagOcrManual) {
    DOM.tagOcrManual.checked = cfg.ocrManual ?? false;
    DOM.tagOcrManual.disabled = false;            
  }
  if (DOM.tagOcrRedefineBtn) {
    const hasRegion = !!cfg.ocrRegion;
    DOM.tagOcrRedefineBtn.style.display = (cfg.ocrAuto && hasRegion) ? 'block' : 'none';
    DOM.tagOcrRedefineBtn.disabled = false;
  }

  DOM.tagConfigModal.classList.add("show");
  DOM.tagHotkeyInput.focus();
  DOM.tagHotkeyInput.select();
}

export function closeTagConfigModal() {
  DOM.tagConfigModal?.classList.remove("show");
  G.currentEditingTag = null;
  if (DOM.tagNameInput) DOM.tagNameInput.disabled = false;
  if (DOM.tagTypeSelect) DOM.tagTypeSelect.disabled = false;
}

export function saveTagConfig() {
  if (!DOM.tagNameInput || !DOM.tagHotkeyInput || !DOM.tagTypeSelect) return;
  const name = DOM.tagNameInput.value.trim();
  const hotkey = DOM.tagHotkeyInput.value.trim();
  const type = DOM.tagTypeSelect.value as "toggle" | "single";
  const ocrAutoRaw = DOM.tagOcrAuto?.checked ?? false;
  const ocrManualRaw = DOM.tagOcrManual?.checked ?? false;

  const ocrAuto = ocrAutoRaw && !ocrManualRaw;
  const ocrManual = ocrManualRaw && !ocrAutoRaw;

  if (!name) { alert("❌ Nome da TAG não pode estar vazio!"); DOM.tagNameInput.focus(); return; }
  if (!hotkey) { alert("❌ Hotkey não pode estar vazio!"); DOM.tagHotkeyInput.focus(); return; }

  if (G.currentEditingTag) {
    const cfg = G.state.tags.find((t) => t.tag === G.currentEditingTag);
    if (!cfg) return;
    
    const oldType = cfg.type;
    
    if (cfg.fixed) {
      cfg.hotkey = hotkey;
      cfg.ocrAuto = ocrAuto;
      cfg.ocrManual = ocrManual;
    } else {
      cfg.name = name;
      cfg.hotkey = hotkey;
      cfg.type = type;
      cfg.ocrAuto = ocrAuto;
      cfg.ocrManual = ocrManual;
    }

    // CORREÇÃO: se mudou para single, garante que não fique "ABERTO"
    if (type === "single" && oldType !== "single") {
      if (G.state.openByTag) {
        G.state.openByTag[cfg.tag] = null;
      }
      // Fecha qualquer segmento aberto desta tag
      const openSeg = G.state.segments.find(s => s.tag === cfg.tag && !s.isSingle && s.out <= s.in);
      if (openSeg) {
        openSeg.out = openSeg.in;
        openSeg.isSingle = true;
      }
    }

    saveTagsToStorage(G.state.tags);
    renderTagsList();
    renderSegmentsList();
    renderTimelineBlocks();
    closeTagConfigModal();
    return;
  }

  const tagId = `TAG${G.state.nextTagId}`;
  G.state.nextTagId += 1;
  setStoredNextTagId(G.state.nextTagId);
  G.state.tags.push({
    tag: tagId,
    name,
    hotkey,
    enabled: true,
    fixed: false,
    type,
    ocrAuto,
    ocrManual,
  });
  saveTagsToStorage(G.state.tags);
  renderTagsList();
  closeTagConfigModal();
}

export function setupTagOcrRedefine() {
  DOM.tagOcrRedefineBtn?.addEventListener('click', () => {
    const cfg = G.state.tags.find((t) => t.tag === G.currentEditingTag);
    if (!cfg) return;
    cfg.ocrRegion = null;
    saveTagsToStorage(G.state.tags);
    alert('Região OCR resetada. Na próxima utilização da tag, você poderá selecionar uma nova área.');
    if (DOM.tagOcrRedefineBtn) DOM.tagOcrRedefineBtn.style.display = 'none';
  });
}

export function setupOcrCheckboxExclusivity() {
  const auto = DOM.tagOcrAuto;
  const manual = DOM.tagOcrManual;
  if (!auto || !manual) return;

  auto.addEventListener('change', () => {
    if (auto.checked) manual.checked = false;
  });

  manual.addEventListener('change', () => {
    if (manual.checked) auto.checked = false;
  });
}