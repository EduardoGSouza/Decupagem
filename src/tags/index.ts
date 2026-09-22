import { G } from '../globals.js';
import { DOM } from '../dom/refs.js';
import { STORAGE_KEYS } from '../constants.js';
import { renderTagsList, renderSegmentsList, renderTimelineBlocks } from '../ui/renderers.js';
import { formatKey, getShortcutMap, DEFAULT_SHORTCUTS, normalizeHotkey } from '../ui/shortcuts.js';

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

/** Nomes reservados pelo sistema: não podem ser usados ao criar uma tag manualmente. */
const RESERVED_TAG_NAMES = ['BLOCO', 'REMOVER'];
/** Nome fixo e imutável da tag especial de exclusão. */
const EXCLUDE_TAG_FIXED_NAME = 'REMOVER';

function normalizeTagNameForCompare(s: string): string {
  return String(s ?? '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/* ═══════════════════════════════════════════════════════════
CAPTURA DE ATALHO DA TAG (botão "Capturar" no modal de tag)
Funciona igual ao rebind da Central de Atalhos: espera a pessoa
PRESSIONAR a tecla (com ou sem Caps Lock — não importa).
═══════════════════════════════════════════════════════════ */
let tagHotkeyCapturing = false;

export function isTagHotkeyCapturing(): boolean {
  return tagHotkeyCapturing;
}

export function startTagHotkeyCapture(btn?: HTMLElement | null) {
  if (tagHotkeyCapturing) return;
  const target = btn ?? (document.getElementById('tagHotkeyCaptureBtn') as HTMLElement | null);
  if (!target) return;
  tagHotkeyCapturing = true;
  const oldLabel = target.textContent ?? 'Capturar';
  target.textContent = 'Pressione...';
  target.classList.add('waiting');

  const handler = (e: KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const finish = () => {
      tagHotkeyCapturing = false;
      target.textContent = oldLabel;
      target.classList.remove('waiting');
      document.removeEventListener('keydown', handler, true);
    };

    // Esc cancela a captura sem alterar o atalho
    if (e.key === 'Escape') {
      finish();
      return;
    }

    const key = formatKey(e);
    if (!key) return; // tecla modificadora sozinha não conta

    const norm = normalizeHotkey(key);

    // Conflito com outra tag?
    const clashTag = G.state.tags.find(
      (t) => t.tag !== G.currentEditingTag && normalizeHotkey(t.hotkey) === norm
    );
    if (clashTag) {
      alert(`Conflito: "${key}" já está em uso pela tag "${clashTag.name}".`);
      finish();
      return;
    }

    // Conflito com atalho do programa?
    const map = getShortcutMap();
    const progId = Object.keys(map).find((id) => normalizeHotkey(map[id]) === norm);
    if (progId) {
      const label = DEFAULT_SHORTCUTS.find((s) => s.id === progId)?.label ?? progId;
      alert(`Conflito: "${key}" já está em uso por "${label}".`);
      finish();
      return;
    }

    if (DOM.tagHotkeyInput) DOM.tagHotkeyInput.value = key;
    finish();
  };

  document.addEventListener('keydown', handler, true);
}

export function addNewTag() {
  if (!DOM.tagConfigModal || !DOM.tagNameInput || !DOM.tagHotkeyInput || !DOM.tagTypeSelect || !DOM.tagModalTitle) return;
  G.currentEditingTag = null;
  pendingExcludeTagCreation = false;
  DOM.tagModalTitle.textContent = "📝 ADICIONAR NOVA TAG";
  DOM.tagNameInput.value = `TAG ${G.state.nextTagId}`;
  DOM.tagNameInput.disabled = false;
  DOM.tagHotkeyInput.value = `F${6 + G.state.tags.length}`;
  DOM.tagTypeSelect.value = "toggle";
  if (DOM.tagOcrAuto) DOM.tagOcrAuto.checked = false;
  if (DOM.tagOcrRedefineBtn) DOM.tagOcrRedefineBtn.style.display = 'none';
  DOM.tagConfigModal.classList.add("show");
  DOM.tagNameInput.focus();
  DOM.tagNameInput.select();
}

/**
 * Flag interna: quando true, a próxima tag salva pelo modal de criação
 * (saveTagConfig) será marcada com isExcludeTag = true, tornando-a a tag
 * especial usada pelo modo de exportação "excludeTag" (EDL/XML). O nome
 * é sempre travado como "REMOVER" e não pode ser criada pelo fluxo comum
 * de "Adicionar Nova Tag".
 */
let pendingExcludeTagCreation = false;

/**
 * Abre o modal padrão de criação de tag, mas já travado como a tag
 * especial de exclusão: nome fixo "REMOVER" (campo desabilitado), tipo
 * toggle. Usada exclusivamente pelo checkbox "Criar uma tag de excluir"
 * no modal de formato de exportação — não é acessível pelo botão comum
 * de "Adicionar Nova Tag".
 */
export function addNewTagAsExcludeMode() {
  if (!DOM.tagConfigModal || !DOM.tagNameInput || !DOM.tagHotkeyInput || !DOM.tagTypeSelect || !DOM.tagModalTitle) return;
  G.currentEditingTag = null;
  pendingExcludeTagCreation = true;
  DOM.tagModalTitle.textContent = "🗑️ NOVA TAG DE EXCLUSÃO";
  DOM.tagNameInput.value = EXCLUDE_TAG_FIXED_NAME;
  DOM.tagNameInput.disabled = true; // nome travado: não pode ser alterado nem por engano
  DOM.tagHotkeyInput.value = `F${7 + G.state.tags.length}`;
  DOM.tagTypeSelect.value = "toggle";
  if (DOM.tagOcrAuto) DOM.tagOcrAuto.checked = false;
  if (DOM.tagOcrRedefineBtn) DOM.tagOcrRedefineBtn.style.display = 'none';
  DOM.tagConfigModal.classList.add("show");
  DOM.tagHotkeyInput.focus();
}

export async function removeTag(tag: string) {
  const cfg = G.state.tags.find((t) => t.tag === tag);
  if (!cfg || cfg.fixed) {
    alert("TAG BLOCO não pode ser removida!");
    return;
  }
  if (!await confirm(`Remover TAG "${cfg.name}"?`)) return;
  const wasExcludeTag = !!cfg.isExcludeTag;
  G.state.segments = G.state.segments.filter((s) => s.tag !== tag);
  delete G.state.openByTag[tag];
  G.state.tags = G.state.tags.filter((t) => t.tag !== tag);
  saveTagsToStorage(G.state.tags);
  if (wasExcludeTag) {
    const { getExclusionMode, setExclusionMode } = await import('../ui/export-menu.js');
    if (getExclusionMode() === 'excludeTag') {
      setExclusionMode('none');
      alert('A tag REMOVER foi excluída. O modo de exclusão na exportação foi redefinido para "nenhum".');
    }
  }
  renderTagsList();
  renderSegmentsList();
  renderTimelineBlocks();
}

export function editTagConfig(tag: string) {
  const cfg = G.state.tags.find((t) => t.tag === tag);
  if (!cfg) return;
  if (!DOM.tagConfigModal || !DOM.tagNameInput || !DOM.tagHotkeyInput || !DOM.tagTypeSelect || !DOM.tagModalTitle) return;
  G.currentEditingTag = tag;
  const isNameLocked = !!cfg.fixed || !!cfg.isExcludeTag;
  DOM.tagModalTitle.textContent = isNameLocked ? `EDITAR HOTKEY (${cfg.name})` : `EDITAR TAG ${cfg.name}`;
  DOM.tagNameInput.value = cfg.name;
  DOM.tagHotkeyInput.value = cfg.hotkey;
  DOM.tagTypeSelect.value = cfg.type;
  DOM.tagNameInput.disabled = isNameLocked;
  DOM.tagTypeSelect.disabled = isNameLocked;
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
}

export function closeTagConfigModal() {
  DOM.tagConfigModal?.classList.remove("show");
  G.currentEditingTag = null;
  pendingExcludeTagCreation = false;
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

  // ── Validação de conflito de atalho (sem distinguir caixa) ──
  const normHotkey = normalizeHotkey(hotkey);
  const clashTag = G.state.tags.find(
    (t) => t.tag !== G.currentEditingTag && normalizeHotkey(t.hotkey) === normHotkey
  );
  if (clashTag) {
    alert(`❌ O atalho "${hotkey}" já está em uso pela tag "${clashTag.name}".`);
    DOM.tagHotkeyInput.focus();
    return;
  }
  const shortcutMap = getShortcutMap();
  const progId = Object.keys(shortcutMap).find((id) => normalizeHotkey(shortcutMap[id]) === normHotkey);
  if (progId) {
    const label = DEFAULT_SHORTCUTS.find((s) => s.id === progId)?.label ?? progId;
    alert(`❌ O atalho "${hotkey}" já está em uso pelo atalho do programa "${label}".`);
    DOM.tagHotkeyInput.focus();
    return;
  }

  // Bloqueia criação manual de tags com nomes reservados pelo sistema
  const isEditingLockedNameTag = !!G.currentEditingTag && (() => {
    const cfg = G.state.tags.find((t) => t.tag === G.currentEditingTag);
    return !!cfg && (cfg.fixed || cfg.isExcludeTag);
  })();
  if (!pendingExcludeTagCreation && !isEditingLockedNameTag && RESERVED_TAG_NAMES.includes(normalizeTagNameForCompare(name))) {
    alert(`❌ "${name.toUpperCase()}" é um nome reservado pelo sistema e não pode ser usado.`);
    DOM.tagNameInput.focus();
    return;
  }

  if (G.currentEditingTag) {
    const cfg = G.state.tags.find((t) => t.tag === G.currentEditingTag);
    if (!cfg) return;
    const oldType = cfg.type;
    if (cfg.fixed || cfg.isExcludeTag) {
      // Nome (e tipo, no caso de isExcludeTag) permanecem intocados —
      // só hotkey e configurações de OCR podem ser alteradas.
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
  const isExcludeTag = pendingExcludeTagCreation;
  if (isExcludeTag) {
    G.state.tags.forEach((t) => { t.isExcludeTag = false; });
  }
  G.state.tags.push({
    tag: tagId,
    name: isExcludeTag ? EXCLUDE_TAG_FIXED_NAME : name,
    hotkey,
    enabled: true,
    fixed: false,
    type,
    ocrAuto,
    ocrManual,
    ...(isExcludeTag ? { isExcludeTag: true } : {}),
  });
  G.state.openByTag[tagId] = null;
  saveTagsToStorage(G.state.tags);
  if (isExcludeTag) {
    pendingExcludeTagCreation = false;
    import('../ui/export-menu.js').then(({ setExclusionMode }) => {
      setExclusionMode('excludeTag');
    });
  }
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