import { DOM } from '../dom/refs.js';
import {
  DEFAULT_SHORTCUTS,
  getShortcutMap,
  saveShortcut,
  resetShortcuts,
  formatKey,
  loadShortcuts,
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
  
  container.innerHTML = categories.map(cat => {
    const items = DEFAULT_SHORTCUTS.filter(s => s.category === cat);
    const rows = items.map(s => {
      const binding = map[s.id] || '—';
      const isCustom = !!overrides[s.id];
      const btn = s.customizable
        ? `<button class="shortcut-rebind-btn" data-id="${s.id}" type="button">Alterar</button>`
        : `<span class="shortcut-locked">Fixo</span>`;
      return `
        <div class="shortcut-row ${isCustom ? 'custom' : ''}" data-id="${s.id}">
          <span class="shortcut-name">${escapeHtml(s.label)}</span>
          <span class="shortcut-binding">${escapeHtml(binding)}</span>
          ${btn}
        </div>
      `;
    }).join('');
    
    return `
      <div class="shortcut-category">
        <h4>${escapeHtml(cat)}</h4>
        <div class="shortcut-category-rows">${rows}</div>
      </div>
    `;
  }).join('');
  
  if (!container.dataset.initialized) {
    container.dataset.initialized = 'true';
    container.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('.shortcut-rebind-btn');
      if (!btn) return;
      e.preventDefault();
      const id = btn.dataset.id!;
      startRebinding(id, btn);
    });
  }
}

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
    
    const map = getShortcutMap();
    const conflict = Object.entries(map).find(([id, k]) => id !== actionId && k === key);
    if (conflict) {
      const conflictLabel = DEFAULT_SHORTCUTS.find(s => s.id === conflict[0])?.label ?? conflict[0];
      alert(`Conflito: "${key}" já está em uso por "${conflictLabel}".`);
      isRebinding = false;
      renderShortcutsList();
      document.removeEventListener('keydown', handler, true);
      return;
    }
    
    saveShortcut(actionId, key);
    isRebinding = false;
    renderShortcutsList();
    document.removeEventListener('keydown', handler, true);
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