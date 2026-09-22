import { DOM } from '../dom/refs.js';
import { G } from '../globals.js';
import {
  DEFAULT_SHORTCUTS,
  getShortcutMap,
  saveShortcut,
  resetShortcuts,
  formatKey,
  loadShortcuts,
  normalizeHotkey,
} from './shortcuts.js';

let isRebinding = false;

export function isRebindingShortcuts(): boolean {
  return isRebinding;
}

export function openShortcutsModal() {
  if (!DOM.shortcutsModal) return;
  renderShortcutsList();
  DOM.shortcutsModal.classList.add('show');
}

export function closeShortcutsModal() {
  DOM.shortcutsModal?.classList.remove('show');
  isRebinding = false;
}

export function renderShortcutsList() {
  const container = document.getElementById('shortcutsList');
  if (!container) return;
  const map = getShortcutMap();
  const overrides = loadShortcuts();
  const categories = [...new Set(DEFAULT_SHORTCUTS.map(s => s.category))];

  const categoriesHtml = categories.map(cat => {
    const items = DEFAULT_SHORTCUTS.filter(s => s.category === cat);
    const rows = items.map(s => {
      const binding = map[s.id] || '—';
      const isCustom = !!overrides[s.id];
      const btn = s.customizable
        ? `<button class="shortcut-rebind-btn" data-id="${s.id}" type="button">Alterar</button>`
        : `<span class="shortcut-locked">Fixo</span>`;
      return `<div class="shortcut-row ${isCustom ? 'custom' : ''}" data-id="${s.id}">
        <span class="shortcut-name">${escapeHtml(s.label)}</span>
        <span class="shortcut-binding">${escapeHtml(binding)}</span>
        ${btn}
      </div>`;
    }).join('');
    return `
      <div class="shortcut-category">
        <h4>${escapeHtml(cat)}</h4>
        <div class="shortcut-category-rows">${rows}</div>
      </div>
    `;
  }).join('');

  // ── NOVA CATEGORIA: ATALHOS DAS TAGS (dinâmica) ──
  const tagRows = G.state.tags.map(t => {
    const binding = t.hotkey || '—';
    return `<div class="shortcut-row" data-tag-id="${escapeHtml(t.tag)}">
      <span class="shortcut-name">Tag ${escapeHtml(t.name)}</span>
      <span class="shortcut-binding">${escapeHtml(binding)}</span>
      <button class="shortcut-rebind-btn" data-tag-rebind="${escapeHtml(t.tag)}" type="button">Alterar</button>
    </div>`;
  }).join('');

  const tagsHtml = `
    <div class="shortcut-category">
      <h4>Atalhos das tags</h4>
      <div class="shortcut-category-rows">${tagRows || '<div class="shortcut-row"><span class="shortcut-name">Nenhuma tag cadastrada</span></div>'}</div>
    </div>
  `;

  container.innerHTML = categoriesHtml + tagsHtml;

  if (!container.dataset.initialized) {
    container.dataset.initialized = 'true';
    container.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('.shortcut-rebind-btn');
      if (!btn) return;
      e.preventDefault();
      // Rebind de TAG
      if (btn.dataset.tagRebind) {
        startTagRebinding(btn.dataset.tagRebind, btn);
        return;
      }
      // Rebind de atalho do programa
      const id = btn.dataset.id!;
      startRebinding(id, btn);
    });
  }
}

/* ═══════════════════════════════════════════════════════════
REBIND DE ATALHOS DO PROGRAMA
═══════════════════════════════════════════════════════════ */
function startRebinding(actionId: string, btn: HTMLElement) {
  if (isRebinding) return;
  isRebinding = true;
  btn.textContent = 'Pressione...';
  btn.classList.add('waiting');
  const handler = (e: KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const key = formatKey(e);
    if (!key) return; // Ignora teclas modificadoras isoladas
    const finish = () => {
      isRebinding = false;
      renderShortcutsList();
      document.removeEventListener('keydown', handler, true);
    };
    const map = getShortcutMap();
    const conflict = Object.entries(map).find(([id, k]) => id !== actionId && normalizeHotkey(k) === normalizeHotkey(key));
    if (conflict) {
      const conflictLabel = DEFAULT_SHORTCUTS.find(s => s.id === conflict[0])?.label ?? conflict[0];
      alert(`Conflito: "${key}" já está em uso por "${conflictLabel}".`);
      finish();
      return;
    }
    // Também não pode colidir com atalho de nenhuma tag
    const tagConflict = G.state.tags.find(t => normalizeHotkey(t.hotkey) === normalizeHotkey(key));
    if (tagConflict) {
      alert(`Conflito: "${key}" já está em uso pela tag "${tagConflict.name}".`);
      finish();
      return;
    }
    saveShortcut(actionId, key);
    finish();
  };
  document.addEventListener('keydown', handler, true);
}

/* ═══════════════════════════════════════════════════════════
REBIND DE ATALHOS DAS TAGS (mesma UX: espera pressionar a tecla)
═══════════════════════════════════════════════════════════ */
function startTagRebinding(tagId: string, btn: HTMLElement) {
  if (isRebinding) return;
  isRebinding = true;
  btn.textContent = 'Pressione...';
  btn.classList.add('waiting');
  const handler = (e: KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const finish = () => {
      isRebinding = false;
      renderShortcutsList();
      document.removeEventListener('keydown', handler, true);
    };
    // Esc cancela a captura sem alterar nada
    if (e.key === 'Escape') {
      finish();
      return;
    }
    const key = formatKey(e);
    if (!key) return; // Ignora teclas modificadoras isoladas
    const map = getShortcutMap();
    const prog = Object.entries(map).find(([, k]) => normalizeHotkey(k) === normalizeHotkey(key));
    if (prog) {
      const label = DEFAULT_SHORTCUTS.find(s => s.id === prog[0])?.label ?? prog[0];
      alert(`Conflito: "${key}" já está em uso por "${label}".`);
      finish();
      return;
    }
    const other = G.state.tags.find(t => t.tag !== tagId && normalizeHotkey(t.hotkey) === normalizeHotkey(key));
    if (other) {
      alert(`Conflito: "${key}" já está em uso pela tag "${other.name}".`);
      finish();
      return;
    }
    const cfg = G.state.tags.find(t => t.tag === tagId);
    if (cfg) {
      cfg.hotkey = key;
      // Persiste e atualiza a sidebar sem criar import circular
      Promise.all([
        import('../tags/index.js'),
        import('../ui/renderers.js'),
      ]).then(([{ saveTagsToStorage }, { renderTagsList }]) => {
        saveTagsToStorage(G.state.tags);
        renderTagsList();
      });
    }
    finish();
  };
  document.addEventListener('keydown', handler, true);
}

export function setupShortcutsModal() {
  document.getElementById('shortcutsResetBtn')?.addEventListener('click', () => {
    if (confirm('Restaurar atalhos padrão?')) {
      resetShortcuts();
      renderShortcutsList();
    }
  });
  DOM.shortcutsModalClose?.addEventListener('click', closeShortcutsModal);
  DOM.shortcutsModalCancel?.addEventListener('click', closeShortcutsModal);
}

function escapeHtml(str: string): string {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}