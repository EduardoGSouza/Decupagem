import { G } from '../globals.js';
import { DOM } from '../dom/refs.js';
import { STORAGE_KEYS } from '../constants.js';
import { clamp } from '../utils/common.js';
import { formatTimeMs, parseTimeToMs } from '../utils/time.js';
import { setPreviewTimeSnapped, previewTogglePlay, previewSeek, snapTimeToFrame, setPlayerTimeSnapped } from '../player/index.js';
import { renderSegmentsList, renderTimelineBlocks, renderTagsList } from './renderers.js';
import { saveTagsToStorage } from '../tags/index.js';
import { parseEmbeddedCopyTextToDrafts, importDraftsToState } from '../segments/index.js';

export function openAnnotateModal(seg: import('../types.js').Segment) {
  if (!DOM.annotateModal || !DOM.annotateText) {
    const notes = prompt("Anotações:", seg.notes || "");
    if (notes !== null) seg.notes = notes;
    renderSegmentsList();
    return;
  }
  G.state.currentAnnotatingSegmentId = seg.id;
  DOM.annotateText.value = seg.notes || "";
  DOM.annotateModal.classList.add("show");
  rebuildNoteHistoryFromSegments();
  G.noteHistoryDraft = DOM.annotateText.value;
  G.noteHistoryIndex = -1;
  setAnnotateEditMode(false);
}

export function closeAnnotateModal() {
  DOM.annotateModal?.classList.remove("show");
  G.state.currentAnnotatingSegmentId = null;
}

export function saveAnnotation() {
  if (!DOM.annotateText) return;
  const seg = G.state.segments.find((s) => s.id === G.state.currentAnnotatingSegmentId);
  if (seg) {
    seg.notes = DOM.annotateText.value.trim();
    pushNoteToHistory(seg.notes);
  }
  renderSegmentsList();
  closeAnnotateModal();
}

export function openTimeEditModal(seg: import('../types.js').Segment) {
  if (!DOM.timeEditModal || !DOM.timeInInput || !DOM.timeOutInput || !DOM.timeOutGroup || !DOM.timeEditTagSelect) return;

  G.currentEditingTimeSegmentId = seg.id;
  DOM.timeEditTagSelect.innerHTML = "";

  for (const t of G.state.tags) {
    const opt = document.createElement("option");
    opt.value = t.tag;
    opt.textContent = `${t.name.toUpperCase()}`;
    DOM.timeEditTagSelect.appendChild(opt);
  }

  DOM.timeEditTagSelect.value = seg.tag;

  const tagCfg = G.state.tags.find((t) => t.tag === DOM.timeEditTagSelect!.value);
  const isSingle = !!seg.isSingle || tagCfg?.type === "single";
  const isOpenToggle = !isSingle && G.state.openByTag[seg.tag] === seg.id;

  DOM.timeInInput.value = formatTimeMs(seg.in / 1000);

  if (isSingle) {
    DOM.timeOutGroup.style.display = "none";
    DOM.timeOutInput.value = formatTimeMs(seg.in / 1000);
  } else {
    DOM.timeOutGroup.style.display = "block";
    DOM.timeOutInput.value = isOpenToggle ? "" : formatTimeMs(seg.out / 1000);
  }

  DOM.timeEditModal.classList.add("show");

  try { DOM.player.pause(); } catch {}

  if (setPreviewSrcIfNeeded() && DOM.timeEditPreview) {
    DOM.timeEditPreview.currentTime = snapTimeToFrame(seg.in / 1000);
    DOM.timeEditPreview.pause();
    DOM.timeEditPreview.removeEventListener("timeupdate", updateTimeEditPrevTc);
    DOM.timeEditPreview.addEventListener("timeupdate", updateTimeEditPrevTc);
    updateTimeEditPrevTc();
  }
}

export function closeTimeEditModal() {
  DOM.timeEditModal?.classList.remove("show");
  G.currentEditingTimeSegmentId = null;
  if (G.timeEditPreviewStopTimer) window.clearTimeout(G.timeEditPreviewStopTimer);
  G.timeEditPreviewStopTimer = null;
  DOM.timeEditPreview?.pause();
  DOM.timeEditPreview?.removeEventListener("timeupdate", updateTimeEditPrevTc);
}

export function saveTimeEditModal() {
  if (!DOM.timeInInput || !DOM.timeOutInput || !DOM.timeEditTagSelect) return;

  const seg = G.state.segments.find((s) => s.id === G.currentEditingTimeSegmentId);
  if (!seg) return;

  const previousTag = seg.tag;
  const wasOpenBeforeEdit = G.state.openByTag[previousTag] === seg.id;

  const newTagId = DOM.timeEditTagSelect.value;
  const tagCfg = G.state.tags.find((t) => t.tag === newTagId);

  Object.keys(G.state.openByTag).forEach((t) => {
    if (G.state.openByTag[t] === seg.id) G.state.openByTag[t] = null;
  });

  seg.tag = newTagId;
  seg.isSingle = tagCfg?.type === "single";

  const isSingle = !!seg.isSingle;
  const newIn = parseTimeToMs(DOM.timeInInput.value);
  if (newIn < 0) return alert("IN inválido. Use HH:MM:SS.mmm");

  if (isSingle) {
    seg.in = newIn;
    seg.out = newIn;
    renderSegmentsList();
    renderTimelineBlocks();
    renderTagsList();
    closeTimeEditModal();
    return;
  }

  const outRaw = DOM.timeOutInput.value.trim();
  const keepOpen = wasOpenBeforeEdit && outRaw === "";

  seg.in = newIn;

  if (keepOpen) {
    seg.out = newIn;
    G.state.openByTag[seg.tag] = seg.id;
    renderSegmentsList();
    renderTimelineBlocks();
    renderTagsList();
    closeTimeEditModal();
    return;
  }

  const newOut = parseTimeToMs(outRaw);
  if (newOut < 0) return alert("OUT inválido. Use HH:MM:SS.mmm");

  seg.out = Math.max(newOut, newIn);
  renderSegmentsList();
  renderTimelineBlocks();
  renderTagsList();
  closeTimeEditModal();
}

export function openSeekConfigModal() {
  if (!DOM.seekConfigModal || !DOM.seekBackSeconds || !DOM.seekNextSeconds) return;
  DOM.seekBackSeconds.value = String(G.customSeekBackSeconds);
  DOM.seekNextSeconds.value = String(G.customSeekNextSeconds);
  DOM.seekConfigModal.classList.add("show");
  DOM.seekBackSeconds.focus();
  DOM.seekBackSeconds.select();
}

export function closeSeekConfigModal() { DOM.seekConfigModal?.classList.remove("show"); }

export function saveSeekConfig() {
  if (!DOM.seekBackSeconds || !DOM.seekNextSeconds) return;
  const back = parseFloat(DOM.seekBackSeconds.value);
  const next = parseFloat(DOM.seekNextSeconds.value);
  if (!Number.isFinite(back) || back < 0 || !Number.isFinite(next) || next < 0) {
    alert("Valores inválidos.");
    return;
  }
  G.customSeekBackSeconds = back;
  G.customSeekNextSeconds = next;
  saveSeekPrefs();
  closeSeekConfigModal();
}

export function openRulerConfigModal() {
  if (!DOM.rulerConfigModal || !DOM.rulerStepMinutesInput) return;
  DOM.rulerStepMinutesInput.value = String(G.rulerStepMinutes);
  DOM.rulerConfigModal.classList.add("show");
  DOM.rulerStepMinutesInput.focus();
}

export function closeRulerConfigModal() { DOM.rulerConfigModal?.classList.remove("show"); }

export async function saveRulerConfig() {
  if (!DOM.rulerStepMinutesInput) return;
  const v = Math.max(1, Math.floor(Number(DOM.rulerStepMinutesInput.value)));
  if (!Number.isFinite(v) || v < 1) { alert("Valor inválido."); return; }
  G.rulerStepMinutes = v;
  saveRulerPrefs();
  closeRulerConfigModal();

  const { renderRuler, renderRulerForWaveform } = await import('../waveform/index.js');
  if (G.waveformMode === 'waveform') {
    renderRulerForWaveform();
  } else {
    renderRuler();
  }
}

export function openPasteAnnotModal() {
  if (!DOM.pasteAnnotModal || !DOM.pasteAnnotText) return;
  DOM.pasteAnnotText.value = "";
  DOM.pasteAnnotModal.classList.add("show");
  DOM.pasteAnnotText.focus();
}

export function closePasteAnnotModal() {
  DOM.pasteAnnotModal?.classList.remove("show");
}

export async function executePasteAnnotImport() {
  if (!DOM.pasteAnnotText) return;
  const text = DOM.pasteAnnotText.value.trim();
  if (!text) { alert("Cole algum texto antes de importar."); return; }
  const drafts = parseEmbeddedCopyTextToDrafts(text);
  if (!drafts.length) { alert("Nenhuma anotação reconhecida no texto colado."); return; }
  const ok = await confirm(`${drafts.length} anotações encontradas. Importar?`);
  if (ok) {
    importDraftsToState(drafts, "replace");
    closePasteAnnotModal();
  }
}

export function openAudioModelsModal() {
  activateModelsTab('audio');
  DOM.audioModelsModal?.classList.add('show');
}

export function closeAudioModelsModal() {
  DOM.audioModelsModal?.classList.remove('show');
}

export function initDraggableModals() {
  function savePos(id: string, x: number, y: number) {
    localStorage.setItem(`modal_pos_${id}`, JSON.stringify({ x, y }));
  }
  function loadPos(id: string): { x: number; y: number } | null {
    const raw = localStorage.getItem(`modal_pos_${id}`);
    return raw ? JSON.parse(raw) : null;
  }
  function clampModal(val: number, min: number, max: number) {
    return Math.max(min, Math.min(max, val));
  }
  function applyPos(content: HTMLElement, x: number, y: number) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cx = clampModal(x, 0, vw - content.offsetWidth);
    const cy = clampModal(y, 0, vh - content.offsetHeight);
    content.style.position  = 'fixed';
    content.style.left      = cx + 'px';
    content.style.top       = cy + 'px';
    content.style.margin    = '0';
    content.style.transform = 'none';
  }
  function makeDraggable(modal: HTMLElement) {
    const content = modal.querySelector<HTMLElement>('.modal-content');
    if (!content) return;
    content.style.cursor = 'grab';
    let dragging = false;
    let startX = 0, startY = 0, origX = 0, origY = 0;
    new MutationObserver(() => {
      if (modal.classList.contains('show')) {
        const saved = loadPos(modal.id);
        if (saved) {
          applyPos(content, saved.x, saved.y);
        } else {
          content.style.cssText = '';
          content.style.cursor  = 'grab';
        }
      }
    }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    content.addEventListener('mousedown', (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('input,textarea,select,button,a,label')) return;
      e.preventDefault();
      dragging = true;
      const rect = content.getBoundingClientRect();
      origX = rect.left; origY = rect.top;
      startX = e.clientX; startY = e.clientY;
      content.style.cursor     = 'grabbing';
      content.style.userSelect = 'none';
      content.style.position   = 'fixed';
      content.style.left       = origX + 'px';
      content.style.top        = origY + 'px';
      content.style.margin     = '0';
      content.style.transform  = 'none';
    });
    document.addEventListener('mousemove', (e: MouseEvent) => {
      if (!dragging) return;
      applyPos(content, origX + (e.clientX - startX), origY + (e.clientY - startY));
    });
    document.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      content.style.cursor     = 'grab';
      content.style.userSelect = '';
      const rect = content.getBoundingClientRect();
      savePos(modal.id, rect.left, rect.top);
    });
    content.addEventListener('touchstart', (e: TouchEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('input,textarea,select,button,a,label')) return;
      const t = e.touches[0];
      const rect = content.getBoundingClientRect();
      dragging = true;
      origX = rect.left; origY = rect.top;
      startX = t.clientX; startY = t.clientY;
      content.style.position  = 'fixed';
      content.style.left      = origX + 'px';
      content.style.top       = origY + 'px';
      content.style.margin    = '0';
      content.style.transform = 'none';
    }, { passive: true });
    document.addEventListener('touchmove', (e: TouchEvent) => {
      if (!dragging) return;
      const t = e.touches[0];
      applyPos(content, origX + (t.clientX - startX), origY + (t.clientY - startY));
    }, { passive: true });
    document.addEventListener('touchend', () => {
      if (!dragging) return;
      dragging = false;
      const rect = content.getBoundingClientRect();
      savePos(modal.id, rect.left, rect.top);
    });
  }
  document.querySelectorAll<HTMLElement>('.modal[id]').forEach(makeDraggable);
}

export function rebuildNoteHistoryFromSegments() {
  const seen = new Set<string>();
  const items: string[] = [];
  for (let i = G.state.segments.length - 1; i >= 0; i--) {
    const n = (G.state.segments[i].notes ?? "").trim();
    if (!n) continue;
    if (seen.has(n)) continue;
    seen.add(n);
    items.push(n);
  }
  G.noteHistory = items;
  G.noteHistoryIndex = -1;
  G.noteHistoryDraft = DOM.annotateText?.value ?? "";
}

export function pushNoteToHistory(note: string) {
  const n = (note ?? "").trim();
  if (!n) return;
  G.noteHistory = [n, ...G.noteHistory.filter((x) => x !== n)];
}

export function setAnnotateEditMode(edit: boolean) {
  G.annotateEditMode = edit;
  const ta = DOM.annotateText;
  if (!ta) return;
  ta.readOnly = !edit;
  if (!edit) {
    G.noteHistoryDraft = ta.value;
    G.noteHistoryIndex = -1;
    ta.blur();
  } else {
    ta.focus();
  }
}

export function applyNoteFromHistory() {
  const ta = DOM.annotateText;
  if (!ta) return;
  if (G.noteHistoryIndex === -1) ta.value = G.noteHistoryDraft ?? "";
  else ta.value = G.noteHistory[G.noteHistoryIndex] ?? "";
  const end = ta.value.length;
  ta.setSelectionRange(end, end);
}

export function navigateNoteHistory(direction: "up" | "down") {
  if (!DOM.annotateText) return;
  if (!G.noteHistory.length) return;
  if (direction === "up") {
    if (G.noteHistoryIndex === -1) G.noteHistoryIndex = 0;
    else G.noteHistoryIndex = Math.min(G.noteHistory.length - 1, G.noteHistoryIndex + 1);
  } else {
    if (G.noteHistoryIndex === -1) return;
    if (G.noteHistoryIndex === 0) G.noteHistoryIndex = -1;
    else G.noteHistoryIndex = G.noteHistoryIndex - 1;
  }
  applyNoteFromHistory();
}

export function setPreviewSrcIfNeeded() {
  const pv = DOM.timeEditPreview;
  if (!pv) return false;
  const src = DOM.player.currentSrc || DOM.player.src;
  if (!src) return false;
  if (pv.src !== src) pv.src = src;
  pv.muted = false;
  pv.volume = clamp(G.state.volume, 0, 100) / 100;
  pv.playbackRate = G.state.playbackRate;
  return true;
}

export function updateTimeEditPrevTc() {
  const pv = DOM.timeEditPreview;
  if (!pv) return;
  const tc = formatTimeMs(pv.currentTime);
  if (DOM.timeEditPrevTc) DOM.timeEditPrevTc.textContent = tc;
  if ((DOM as unknown as Record<string, HTMLElement>).teTimecode) (DOM as unknown as Record<string, HTMLElement>).teTimecode.textContent = tc;
}

export function editSegmentTime(seg: import('../types.js').Segment) {
  openTimeEditModal(seg);
}

export function activateModelsTab(tab: 'audio' | 'black' | 'silence' | 'scene') {
  DOM.tabAudioModels?.classList.toggle('active', tab === 'audio');
  DOM.tabBlackDetect?.classList.toggle('active', tab === 'black');
  DOM.tabSilenceDetect?.classList.toggle('active', tab === 'silence');
  DOM.tabSceneDetect?.classList.toggle('active', tab === 'scene');

  DOM.tabAudioModels?.setAttribute('aria-selected', String(tab === 'audio'));
  DOM.tabBlackDetect?.setAttribute('aria-selected', String(tab === 'black'));
  DOM.tabSilenceDetect?.setAttribute('aria-selected', String(tab === 'silence'));
  DOM.tabSceneDetect?.setAttribute('aria-selected', String(tab === 'scene'));

  if (DOM.panelAudioModels) DOM.panelAudioModels.hidden = tab !== 'audio';
  if (DOM.panelBlackDetect) DOM.panelBlackDetect.hidden = tab !== 'black';
  if (DOM.panelSilenceDetect) DOM.panelSilenceDetect.hidden = tab !== 'silence';
  if (DOM.panelSceneDetect) DOM.panelSceneDetect.hidden = tab !== 'scene';
}

function saveSeekPrefs() {
  localStorage.setItem(STORAGE_KEYS.seekBackSeconds, String(G.customSeekBackSeconds));
  localStorage.setItem(STORAGE_KEYS.seekNextSeconds, String(G.customSeekNextSeconds));
}

function saveRulerPrefs() { localStorage.setItem(STORAGE_KEYS.rulerStepMinutes, String(G.rulerStepMinutes)); }

export function loadSeekPrefs() {
  try {
    const back = localStorage.getItem(STORAGE_KEYS.seekBackSeconds);
    const next = localStorage.getItem(STORAGE_KEYS.seekNextSeconds);
    if (back !== null) {
      const n = parseFloat(back);
      if (Number.isFinite(n) && n > 0) G.customSeekBackSeconds = n;
    }
    if (next !== null) {
      const n = parseFloat(next);
      if (Number.isFinite(n) && n > 0) G.customSeekNextSeconds = n;
    }
  } catch {}
}

export function loadRulerPrefs() {
  try {
    const v = localStorage.getItem(STORAGE_KEYS.rulerStepMinutes);
    if (v !== null) {
      const n = parseInt(v, 10);
      if (Number.isFinite(n) && n >= 1) G.rulerStepMinutes = n;
    }
  } catch {}
}

export function loadVolumePref() {
  try {
    const v = localStorage.getItem(STORAGE_KEYS.volume);
    if (v !== null) {
      const n = parseInt(v, 10);
      if (Number.isFinite(n) && n >= 0 && n <= 100) {
        G.state.volume = n;
        if (n > 0) G.previousVolume = n;
      }
    }
  } catch {}
}

export function loadPlaybackRatePref() {
  try {
    const v = localStorage.getItem(STORAGE_KEYS.playbackRate);
    if (v !== null) {
      const n = parseFloat(v);
      if (Number.isFinite(n) && n > 0) G.state.playbackRate = n;
    }
  } catch {}
}

/* ═══════════════════════════════════════════════════════════
   MODAL DE ESCOLHA DE CONVERSÃO (Dummy vs Reencode)
   ═══════════════════════════════════════════════════════════ */

export function openEncodeChoiceModal(
  bestEncoder: import('../ffmpeg/benchmark.js').BenchmarkResult | null,
  estimates: Record<string, number>
) {
  if (!DOM.encodeChoiceModal) return;

  const fmt = (sec: number) => {
    if (sec <= 0 || !Number.isFinite(sec)) return '—';
    const m = Math.ceil(sec / 60);
    return `${m} min`;
  };

  const fast = estimates['fast'] ?? 0;
  const medium = estimates['medium'] ?? 0;
  const good = estimates['good'] ?? 0;

  const html = `
    <div class="encode-estimate-line">⏱️ Rápido (360p): ${fmt(fast)}</div>
    <div class="encode-estimate-line">⏱️ Médio (480p): ${fmt(medium)}</div>
    <div class="encode-estimate-line">⏱️ Bom (720p): ${fmt(good)}</div>
    <div class="encode-estimate-encoder">Encoder vencedor: ${bestEncoder?.encoder ?? 'libx264'}</div>
  `;

  if (DOM.encodeEstimateText) DOM.encodeEstimateText.innerHTML = html;
  if (DOM.encodeQualitySelect) DOM.encodeQualitySelect.value = 'medium';

  DOM.encodeChoiceModal.classList.add('show');
}

export function closeEncodeChoiceModal() {
  DOM.encodeChoiceModal?.classList.remove('show');
}

export function getSelectedQuality(): 'fast' | 'medium' | 'good' {
  const val = DOM.encodeQualitySelect?.value ?? 'medium';
  if (val === 'fast' || val === 'medium' || val === 'good') return val;
  return 'medium';
}

export function openEncodeProgressModal() {
  DOM.encodeProgressModal?.classList.add('show');
  if (DOM.encodeProgressBar) DOM.encodeProgressBar.style.width = '0%';
  if (DOM.encodeProgressText) DOM.encodeProgressText.textContent = 'Analisando...';
}

export function closeEncodeProgressModal() {
  DOM.encodeProgressModal?.classList.remove('show');
}

export function updateEncodeProgress(
  percent: number,
  phase: 'analyzing' | 'converting' | 'finalizing'
) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  if (DOM.encodeProgressBar) DOM.encodeProgressBar.style.width = `${p}%`;

  const phaseLabels: Record<string, string> = {
    analyzing: 'Analisando...',
    converting: `Convertendo... ${p}%`,
    finalizing: 'Finalizando...',
  };

  if (DOM.encodeProgressText) DOM.encodeProgressText.textContent = phaseLabels[phase] ?? 'Processando...';
}
