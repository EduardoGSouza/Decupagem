import { G } from './globals.js';
import { DOM, initDOM } from './dom/refs.js';
import { ensureModal, LAZY_MODAL_IDS } from './ui/modal-manager.js';
import { loadWaveformViewState, renderRuler, syncWaveformFollowModeButton, renderWaveformSegmentOverlay, renderRulerForWaveform, updateRulerScrubPosition, updatePlayheadPosition,} from './waveform/index.js';
import { setupAudioModelsUI, setupPatternDetectUI, setupEventListeners, setupDragDrop, setupTauriFileDrop, setupRulerScrub } from './events/index.js';
import { renderTagsList, renderSegmentsList, renderTimelineBlocks, updatePlayButton, updateSpeedBadge, updateSpeedDisplay, updateTimecode } from './ui/renderers.js';
import { setVolume, syncExecutionLock, syncDropHintUI } from './player/index.js';
import { loadTagsFromStorage, getStoredNextTagId } from './tags/index.js';
import { initDraggableModals, loadSeekPrefs, loadRulerPrefs, loadVolumePref, loadPlaybackRatePref } from './ui/modals.js';
import { setupTagOcrRedefine, setupOcrCheckboxExclusivity } from './tags/index.js';
import { doesPlayerSupportHevcPlayback, doesPlayerSupportHevcPlaybackSync } from './utils/common.js';
import { setupPlayerErrorFallback } from './player/index.js';
import { syncMenuShortcutHints } from './ui/shortcuts.js';
import { setupExportMenu } from './ui/export-menu.js';

// ═══════════════════════════════════════════════════════════
// LOGGING FRONTEND → RUST (adicionar no início do main.ts)
// ═══════════════════════════════════════════════════════════

if (typeof (window as any).__TAURI__ !== 'undefined') {
  const origLog = console.log;
  const origError = console.error;
  const origWarn = console.warn;

  const sendLog = async (level: string, args: any[]) => {
    try {
      const { invoke } = await import('@tauri-apps/api/tauri');
      const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
      await invoke('log_frontend', { level, msg });
    } catch { /* falha silenciosa */ }
  };

  console.log = (...args: any[]) => { origLog(...args); sendLog('INFO', args); };
  console.error = (...args: any[]) => { origError(...args); sendLog('ERROR', args); };
  console.warn = (...args: any[]) => { origWarn(...args); sendLog('WARN', args); };
}

/* ═══════════════════════════════════════════════════════════
   SPLITTERS — painéis reajustáveis estilo OBS
   ═══════════════════════════════════════════════════════════ */

function getSplitterMode(): 'timeline' | 'waveform' {
  const main = document.getElementById('mainContainer');
  return main?.classList.contains('waveform-layout') ? 'waveform' : 'timeline';
}

function getSplitterStorageKey(mode: 'timeline' | 'waveform'): string {
  return `decupagem_splitters_${mode}_v1`;
}

function loadSplitterState(mode: 'timeline' | 'waveform'): Record<string, number> {
  try {
    const raw = localStorage.getItem(getSplitterStorageKey(mode));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveSplitterState(mode: 'timeline' | 'waveform', state: Record<string, number>) {
  try {
    localStorage.setItem(getSplitterStorageKey(mode), JSON.stringify(state));
  } catch {}
}

function applySplitterState(mode: 'timeline' | 'waveform') {
  const state = loadSplitterState(mode);
  const splitters = Array.from(document.querySelectorAll('.splitter')) as HTMLElement[];
  splitters.forEach((splitter) => {
    const targetId = splitter.dataset.target;
    if (!targetId) return;
    const targetEl = document.getElementById(targetId);
    if (!targetEl) return;
    const isHorizontal = splitter.classList.contains('splitter-h');
    const size = state[targetId];
    if (size != null && size > 0) {
      if (isHorizontal) {
        targetEl.style.width = `${size}px`;
      } else {
        targetEl.style.flexBasis = `${size}px`;
      }
    }
  });
}

function setupSplitters() {
  const splitters = Array.from(document.querySelectorAll('.splitter')) as HTMLElement[];

  splitters.forEach((splitter) => {
    const targetId = splitter.dataset.target;
    if (!targetId) return;
    const targetKey = targetId;

    const targetEl = document.getElementById(targetKey);
    if (!targetEl) return;
    const el = targetEl;

    const isHorizontal = splitter.classList.contains('splitter-h');
    const minSize = parseInt(splitter.dataset.min || (isHorizontal ? '180' : '40'), 10);
    const maxSize = parseInt(splitter.dataset.max || (isHorizontal ? '500' : '400'), 10);

    const isTargetBefore = splitter.previousElementSibling === el;
    const isTargetAfter = splitter.nextElementSibling === el;

    const mode = getSplitterMode();
    const state = loadSplitterState(mode);
    if (state[targetKey] != null && state[targetKey] > 0) {
      if (isHorizontal) {
        el.style.width = `${state[targetKey]}px`;
      } else {
        el.style.flexBasis = `${state[targetKey]}px`;
      }
    }

    splitter.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault();
      splitter.setPointerCapture(e.pointerId);

      const startX = e.clientX;
      const startY = e.clientY;
      const rect = el.getBoundingClientRect();
      const startSize = isHorizontal ? rect.width : rect.height;
      let currentSize = startSize;

      function onMove(ev: PointerEvent) {
        const deltaX = ev.clientX - startX;
        const deltaY = ev.clientY - startY;
        const rawDelta = isHorizontal ? deltaX : deltaY;

        const direction = isTargetBefore ? 1 : isTargetAfter ? -1 : 1;
        const delta = rawDelta * direction;

        currentSize = Math.max(minSize, Math.min(maxSize, startSize + delta));

        if (isHorizontal) {
          el.style.width = `${currentSize}px`;
        } else {
          el.style.flexBasis = `${currentSize}px`;
        }
      }

      function onUp() {
        const currentMode = getSplitterMode();
        const currentState = loadSplitterState(currentMode);
        currentState[targetKey] = currentSize;
        saveSplitterState(currentMode, currentState);
        splitter.removeEventListener('pointermove', onMove);
        splitter.removeEventListener('pointerup', onUp);
        splitter.removeEventListener('pointercancel', onUp);
      }

      splitter.addEventListener('pointermove', onMove);
      splitter.addEventListener('pointerup', onUp);
      splitter.addEventListener('pointercancel', onUp);
    });
  });

  const mainContainer = document.getElementById('mainContainer');
  if (mainContainer) {
    const observer = new MutationObserver(() => {
      const newMode = getSplitterMode();
      applySplitterState(newMode);
    });
    observer.observe(mainContainer, { attributes: true, attributeFilter: ['class'] });
  }
}

document.addEventListener("DOMContentLoaded", () => {
  // 1. INJETAR TODOS OS MODAIS (HTML limpo, mas DOM populado)
  for (const id of LAZY_MODAL_IDS) {
    ensureModal(id);
  }

  // 2. AGORA initDOM() encontra TODOS os elementos, inclusive os modais
  initDOM();
  setupSplitters();
  setupTagOcrRedefine()

  G.state.tags = loadTagsFromStorage() as import('./types.js').TagConfig[];
  G.state.nextTagId = getStoredNextTagId();
  G.state.tags.forEach((t) => (G.state.openByTag[t.tag] = null));

  /* ── Detecção HEVC na startup (não bloqueia) ── */
  doesPlayerSupportHevcPlayback().then(supported => {
    G.hevcPlaybackSupported = supported;
    console.log('[INIT] HEVC playback supported:', supported);
  }).catch(() => {
    G.hevcPlaybackSupported = doesPlayerSupportHevcPlaybackSync();
    console.log('[INIT] HEVC fallback sync:', G.hevcPlaybackSupported);
  });

  /* ── Fallback automático em erro de decode ── */
  setupPlayerErrorFallback();

  loadWaveformViewState();
  setupAudioModelsUI();
  setupPatternDetectUI();
  initDraggableModals();

  const zoomUpBtn = document.getElementById('zoomUpBtn') as HTMLButtonElement | null;
  const zoomDownBtn = document.getElementById('zoomDownBtn') as HTMLButtonElement | null;

  if (zoomUpBtn && zoomDownBtn) {
    zoomUpBtn.addEventListener('click', () => {
      G.verticalZoom = Math.min(5.0, G.verticalZoom + 0.1);
      G.waveformViewState.verticalZoom = G.verticalZoom;
      if (G.glEngine) {
        G.glEngine.updateVerticalZoom(G.verticalZoom);
        G.glEngine.render();
      }
      const zoomValueDisplay = document.getElementById('zoomValueDisplay') as HTMLSpanElement | null;
      if (zoomValueDisplay) zoomValueDisplay.textContent = G.verticalZoom.toFixed(2);
    });

    zoomDownBtn.addEventListener('click', () => {
      G.verticalZoom = Math.max(0.2, G.verticalZoom - 0.1);
      G.waveformViewState.verticalZoom = G.verticalZoom;
      if (G.glEngine) {
        G.glEngine.updateVerticalZoom(G.verticalZoom);
        G.glEngine.render();
      }
      const zoomValueDisplay = document.getElementById('zoomValueDisplay') as HTMLSpanElement | null;
      if (zoomValueDisplay) zoomValueDisplay.textContent = G.verticalZoom.toFixed(2);
    });
  }

  setupTagOcrRedefine();
  setupOcrCheckboxExclusivity();
  setupEventListeners();
  syncMenuShortcutHints();
  setupExportMenu();
  setupDragDrop();
  setupTauriFileDrop();
  setupRulerScrub();

  renderTagsList();
  renderSegmentsList();
  renderTimelineBlocks();
  updatePlayButton();
  updateSpeedBadge();
  updateSpeedDisplay();
  updateTimecode();
  loadSeekPrefs();
  loadRulerPrefs();
  loadVolumePref();
  loadPlaybackRatePref();
  renderRuler();
  syncWaveformFollowModeButton();

  DOM.player.volume = G.state.volume / 100;
  setVolume(G.state.volume);

  DOM.player.playbackRate = G.state.playbackRate;
  updateSpeedBadge();
  updateSpeedDisplay();

  syncExecutionLock();
  syncDropHintUI();

  // ── Store subscriptions ──
  import('./store.js').then(({ subscribe }) => {
    subscribe('segments', () => {
      renderSegmentsList();
      renderTimelineBlocks();
      if (G.waveformMode === 'waveform') renderWaveformSegmentOverlay();
    });

    subscribe('tags', () => {
      renderTagsList();
    });

    subscribe('tags/status', () => {
      renderTagsList();
    });

    subscribe('waveform', () => {
      if (G.glEngine) G.glEngine.render();
      renderRulerForWaveform();
      renderWaveformSegmentOverlay();
      updateRulerScrubPosition();
      updatePlayheadPosition();
    });

    subscribe('player/time', () => {
      updateTimecode();
      updatePlayheadPosition();
      updateRulerScrubPosition();
    });

    subscribe('player/duration', () => {
      renderRuler();
      renderTimelineBlocks();
    });

    subscribe('segments/selected', () => {
      renderSegmentsList();
      renderTimelineBlocks();
      if (G.waveformMode === 'waveform') renderWaveformSegmentOverlay();
    });

    subscribe('segments/count', () => {
      DOM.segmentCount.textContent = String(G.state.segments.length);
    });

    subscribe('segments/mergeMode', () => {
      DOM.mergeBtn?.classList.toggle("active", G.state.mergeMode);
      renderSegmentsList();
    });
  });
  DOM.timeEditPreview?.setAttribute("playsinline", "");
  });