export interface ShortcutDef {
  id: string;
  label: string;
  category: string;
  defaultKey: string;
  customizable: boolean;
}

export const DEFAULT_SHORTCUTS: ShortcutDef[] = [
  { id: 'playPause', label: 'Play / Pausa', category: 'Reprodução', defaultKey: 'Space', customizable: true },
  { id: 'frameBack', label: 'Quadro anterior', category: 'Reprodução', defaultKey: 'ArrowLeft', customizable: true },
  { id: 'frameNext', label: 'Quadro seguinte', category: 'Reprodução', defaultKey: 'ArrowRight', customizable: true },
  { id: 'seekBack', label: 'Retroceder', category: 'Reprodução', defaultKey: 'Ctrl+ArrowLeft', customizable: true },
  { id: 'seekNext', label: 'Avançar', category: 'Reprodução', defaultKey: 'Ctrl+ArrowRight', customizable: true },
  { id: 'speedUp', label: 'Aumentar velocidade', category: 'Reprodução', defaultKey: 'Shift+ArrowUp', customizable: true },
  { id: 'speedDown', label: 'Diminuir velocidade', category: 'Reprodução', defaultKey: 'Shift+ArrowDown', customizable: true },
  { id: 'editTimes', label: 'Editar Tempos', category: 'Edição', defaultKey: 'Ctrl+E', customizable: true },
  { id: 'annotate', label: 'Anotar', category: 'Edição', defaultKey: 'Ctrl+Shift+A', customizable: true },
  { id: 'toggleMerge', label: 'Mesclar', category: 'Edição', defaultKey: 'Ctrl+M', customizable: true },
  { id: 'backspaceSeg', label: 'Remover segmento selecionado', category: 'Edição', defaultKey: 'Backspace', customizable: true },
  { id: 'deleteSeg', label: 'Excluir segmento atual', category: 'Edição', defaultKey: 'Delete', customizable: true },
  { id: 'ocrCapture', label: 'OCR no Segmento', category: 'Edição', defaultKey: 'Ctrl+Shift+O', customizable: true },
  { id: 'undo', label: 'Desfazer', category: 'Edição', defaultKey: 'Ctrl+Z', customizable: true },
  { id: 'redo', label: 'Refazer', category: 'Edição', defaultKey: 'Ctrl+Y', customizable: true },
  { id: 'shortcuts', label: 'Central de Atalhos', category: 'Modais', defaultKey: 'F1', customizable: true },
  { id: 'pasteAnnot', label: 'Colar Anotações', category: 'Modais', defaultKey: 'Ctrl+Shift+P', customizable: true },
  { id: 'audioModels', label: 'Buscar Padrão', category: 'Modais', defaultKey: 'Ctrl+Shift+B', customizable: true },
  { id: 'openVideo', label: 'Abrir Vídeo', category: 'Ferramentas', defaultKey: 'Ctrl+O', customizable: true },
  { id: 'closeVideo', label: 'Fechar Vídeo', category: 'Ferramentas', defaultKey: 'Ctrl+Shift+F', customizable: true },
  { id: 'exportSegments', label: 'Exportar', category: 'Ferramentas', defaultKey: 'Ctrl+Shift+E', customizable: true },
  { id: 'copySegments', label: 'Copiar', category: 'Ferramentas', defaultKey: 'Ctrl+Shift+C', customizable: true },
  { id: 'editDefaultExportFormat', label: 'Alterar Padrão de Exportação', category: 'Ferramentas', defaultKey: 'Ctrl+Shift+X', customizable: true },
  { id: 'toggleWaveform', label: 'Alternar Waveform', category: 'Exibir', defaultKey: 'Ctrl+W', customizable: true },
  { id: 'resetSettings', label: 'Redefinir Configurações', category: 'Ferramentas', defaultKey: 'Ctrl+Shift+R', customizable: true },
];

const STORAGE_KEY = 'decupagem_shortcuts_v1';

export function loadShortcuts(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
}

export function getShortcutMap(): Record<string, string> {
  const overrides = loadShortcuts();
  const map: Record<string, string> = {};
  for (const s of DEFAULT_SHORTCUTS) {
    map[s.id] = overrides[s.id] ?? s.defaultKey;
  }
  return map;
}

export function saveShortcut(id: string, key: string) {
  const overrides = loadShortcuts();
  overrides[id] = key;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
  syncMenuShortcutHints();
}

export function resetShortcuts() {
  localStorage.removeItem(STORAGE_KEY);
  syncMenuShortcutHints();
}

/* ═══════════════════════════════════════════════════════════
NORMALIZAÇÃO DE ATALHO — comparação sem distinguir caixa
(Caps Lock ligado ou desligado dá no mesmo) e aceitando
formatos legacy como "KeyQ" (vira "Q").
═══════════════════════════════════════════════════════════ */
export function normalizeHotkey(h: string): string {
  let s = String(h ?? '').trim();
  if (!s) return '';
  if (/^Key[A-Z]$/i.test(s)) s = s.slice(3);
  return s.toUpperCase();
}

/* ═══════════════════════════════════════════════════════════
SINCRONIZA AS DICAS DE ATALHO DOS MENUS (dropdowns)
═══════════════════════════════════════════════════════════ */
export function syncMenuShortcutHints(): void {
  const map = getShortcutMap();
  document.querySelectorAll<HTMLElement>('.dropdown-content a[data-action]').forEach((a) => {
    const action = a.dataset.action;
    if (!action) return;
    const binding = map[action] || '';
    let hint = a.querySelector<HTMLElement>('.shortcut-hint');
    if (binding) {
      if (!hint) {
        hint = document.createElement('span');
        hint.className = 'shortcut-hint';
        a.appendChild(hint);
      }
      hint.textContent = binding;
    } else if (hint) {
      hint.remove();
    }
  });
}

/* ═══════════════════════════════════════════════════════════
CAPTURA DE TECLA (formato canônico: "Q", "F6", "Ctrl+Q"...)
═══════════════════════════════════════════════════════════ */
export function formatKey(e: KeyboardEvent): string | null {
  const modifierKeys = ['Control', 'Alt', 'Shift', 'Meta'];
  if (modifierKeys.includes(e.key)) return null;
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Meta');
  let key = e.key;
  if (key === ' ') {
    key = 'Space';
  } else if (/^F\d{1,2}$/i.test(key)) {
    key = key.toUpperCase();
  } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape', 'Backspace', 'Delete', 'Tab', 'Home', 'End', 'PageUp', 'PageDown', 'Insert'].includes(key)) {
    // mantém como está
  } else if (key.length === 1) {
    key = key.toUpperCase();
  }
  parts.push(key);
  return parts.join('+');
}

export function isKeyMatch(e: KeyboardEvent, binding: string): boolean {
  if (!binding) return false;
  const parts = binding.split('+');
  const needsCtrl = parts.includes('Ctrl');
  const needsAlt = parts.includes('Alt');
  const needsShift = parts.includes('Shift');
  const needsMeta = parts.includes('Meta');
  const keyPart = parts.filter(p => !['Ctrl', 'Alt', 'Shift', 'Meta'].includes(p)).pop() ?? '';
  if (!keyPart) return false;
  if (e.ctrlKey !== needsCtrl) return false;
  if (e.altKey !== needsAlt) return false;
  if (e.shiftKey !== needsShift) return false;
  if (e.metaKey !== needsMeta) return false;
  let eventKey = e.key;
  if (eventKey === ' ') {
    eventKey = 'Space';
  } else if (eventKey.length === 1) {
    eventKey = eventKey.toUpperCase();
  }
  // Comparação SEM distinguir caixa (Caps Lock não importa)
  return eventKey.toUpperCase() === keyPart.toUpperCase();
}

export function checkGlobalShortcut(e: KeyboardEvent): string | null {
  const map = getShortcutMap();
  for (const s of DEFAULT_SHORTCUTS) {
    const binding = map[s.id];
    if (!binding) continue;
    if (isKeyMatch(e, binding)) return s.id;
  }
  return null;
}