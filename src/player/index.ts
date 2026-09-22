import { G } from '../globals.js';
import { DOM } from '../dom/refs.js';
import { DEFAULT_FPS, DEFAULT_FRAME_STEP_SECONDS } from '../constants.js';
import { clamp } from '../utils/common.js';
import { formatTimeMs } from '../utils/time.js';
import { stopWaveformRAF, updateTimelineLight } from '../waveform/index.js';
import { renderSegmentsList, renderTimelineBlocks, renderTagsList } from '../ui/renderers.js';
import { STORAGE_KEYS } from '../constants.js';
import { importAnnotationsFromText } from '../io/index.js';
import { saveTagsToStorage } from '../tags/index.js';
import { closeAnnotateModal, closeTimeEditModal } from '../ui/modals.js';
import { resetOcrShortcutModes } from '../ui/ocr-capture.js';
import { tryRemuxProxy, createVideoProxy } from '../ffmpeg/index.js';
import { html5ifiedPrefix } from '../utils/common.js';
import { clearHistory } from '../history.js';

export function playerIsReady(): boolean {
  return !!DOM.player.src && DOM.player.readyState >= 2;
}

export function shouldLockExecution(): boolean {
  return G.isLoadingVideo || !playerIsReady();
}

export function setExecutionLocked(locked: boolean) {
  G.execLocked = locked;
  const btns: HTMLButtonElement[] = [
    DOM.playBtn, DOM.frameBackBtn, DOM.frameNextBtn, DOM.seekBackBtn, DOM.seekNextBtn,
  ];
  btns.forEach((b) => {
    b.disabled = locked;
    b.setAttribute("aria-disabled", String(locked));
  });
  DOM.speedDownBtn.disabled = locked;
  DOM.speedUpBtn.disabled = locked;
  DOM.playBtnLarge.setAttribute("aria-disabled", String(locked));
  DOM.playBtnLarge.tabIndex = locked ? -1 : 0;
  DOM.timelineTrack.classList.toggle("is-locked", locked);
  DOM.timelineRuler?.classList.toggle("is-locked", locked);
}

export function syncExecutionLock() {
  setExecutionLocked(shouldLockExecution());
}

export function guardExec(): boolean {
  if (shouldLockExecution()) return false;
  return true;
}

export function showProgressBar() {
  if (!DOM.loadingBar) return;
  DOM.loadingBar.hidden = false;
  setLoadingProgress(0);
  if (DOM.loadingBarText) DOM.loadingBarText.textContent = "";
}

export function hideProgressBar() {
  if (!DOM.loadingBar) return;
  DOM.loadingBar.hidden = true;
}

export function showVideoLoadingOverlay() {
  if (DOM.customLoadingOverlay) {
    DOM.customLoadingOverlay.style.display = "flex";
  }
}

export function hideVideoLoadingOverlay() {
  if (DOM.customLoadingOverlay) {
    DOM.customLoadingOverlay.style.display = "none";
  }
}

export function setLoadingProgress(percent: number) {
  const p = Math.max(0, Math.min(100, percent));
  if (DOM.loadingBarProgress) DOM.loadingBarProgress.style.width = `${p}%`;
  if (DOM.loadingBarText) DOM.loadingBarText.textContent = "";
}

export function updateLoadingFromBuffered() {
  const d = DOM.player.duration;
  if (!Number.isFinite(d) || d <= 0) return;
  const b = DOM.player.buffered;
  if (!b || b.length === 0) return;
  const end = b.end(b.length - 1);
  setLoadingProgress((end / d) * 100);
}

export function syncAudioOnlyUI() {
  const audioOnly = !!DOM.player.src && DOM.player.videoWidth === 0 && DOM.player.videoHeight === 0;
  (DOM as unknown as Record<string, HTMLElement>).playerSectionEl?.classList.toggle("audio-only", audioOnly);
}

export function syncDropHintUI() {
  const vc = document.querySelector(".video-container") as HTMLDivElement | null;
  if (!vc) return;
  vc.classList.toggle("is-empty", !DOM.player.src);
}

export function hardResetPlayer() {
  stopWaveformRAF();
  G.waveformReady = false;
  G.waveformGenerating = false;
  G.waveformBinsCache = null;

  G.waveformViewState.cameraX = 0;
  G.waveformViewState.zoom = 1;
  G.waveformViewState.zoomPowerMultiplier = 1;
  G.waveformViewState.verticalZoom = 1;

  G.zoomPowerMultiplier = 1;
  G.verticalZoom = 1;

  G.customAnchorRatio = null;
  G.isDraggingPlayhead = false;
}

export function setVideoSrc(src: string) {
  hardResetPlayer();
  showVideoLoadingOverlay();
  DOM.player.crossOrigin = "anonymous";
  DOM.player.src = src;
  syncDropHintUI();
  DOM.player.load();
  syncExecutionLock();
  const onVideoReady = () => {
    hideVideoLoadingOverlay();
    DOM.player.removeEventListener('canplay', onVideoReady);
    
    if (G.pendingTxtImport) {
      importAnnotationsFromText(G.pendingTxtImport);
      G.pendingTxtImport = null;
    }
  };
  DOM.player.addEventListener('canplay', onVideoReady, { once: true });
}

export async function togglePlay() {
  if (!guardExec()) return;
  if (DOM.player.paused) {
    if (!DOM.player.src) {
      alert("Nenhum vídeo carregado.");
      return;
    }
    try {
      await DOM.player.play();
    } catch (err) {
      console.error(err);
      alert("Não foi possível reproduzir (ainda carregando / fonte inválida / codec não suportado).");
    }
  } else {
    DOM.player.pause();
  }
}

export function changeSpeed(e: Event) {
  const rate = parseFloat((e.target as HTMLSelectElement).value);
  DOM.player.playbackRate = rate;
  G.state.playbackRate = rate;
  updateSpeedBadge();
  try { localStorage.setItem(STORAGE_KEYS.playbackRate, String(rate)); } catch {}
}

export function updateSpeedBadge() {
  DOM.speedBadge.textContent = G.state.playbackRate === 1 ? "1x" : `${G.state.playbackRate}x`;
}

export function updateSpeedDisplay() {
  DOM.speedValueDisplay.textContent = `${G.state.playbackRate}x`;
}

export function changeSpeedByStep(direction: "up" | "down") {
  const speeds = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  const currentSpeed = G.state.playbackRate;
  const currentIndex = speeds.findIndex((s) => Math.abs(s - currentSpeed) < 0.01);
  const idx = currentIndex >= 0 ? currentIndex : 3;
  const newIndex = direction === "up" ? Math.min(speeds.length - 1, idx + 1) : Math.max(0, idx - 1);
  const newSpeed = speeds[newIndex];
  DOM.player.playbackRate = newSpeed;
  G.state.playbackRate = newSpeed;
  updateSpeedBadge();
  updateSpeedDisplay();
  try { localStorage.setItem(STORAGE_KEYS.playbackRate, String(newSpeed)); } catch {}
}

export function setBtnLabelKeepingIcon(btn: HTMLButtonElement, label: string) {
  const nodes = Array.from(btn.childNodes);
  const textNode = nodes.find(
    (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim().length > 0
  ) as Text | undefined;
  if (textNode) {
    textNode.textContent = ` ${label}`;
    return;
  }
  btn.appendChild(document.createTextNode(` ${label}`));
}

export function updatePlayButton() {
  setBtnLabelKeepingIcon(DOM.playBtn, G.state.isPlaying ? "Pause" : "Play");
  DOM.playBtn.setAttribute("aria-label", G.state.isPlaying ? "Pause" : "Play");
  DOM.playBtn.title = G.state.isPlaying ? "Pause (Espaço)" : "Play (Espaço)";
  DOM.playBtnLarge.setAttribute("aria-label", G.state.isPlaying ? "Pausar" : "Play");
  DOM.playBtnLarge.title = G.state.isPlaying ? "Pausar" : "Play";
}

export function updateTimecode() {
  DOM.timecodeDisplay.textContent = formatTimeMs(G.state.currentTime);
}

export function updateVolumeIcon(volumePercent: number) {
  const svg = DOM.volumeIconBtn.querySelector('.volume-icon-svg');
  if (!svg) return;
  const existingExtra = svg.querySelectorAll('.volume-extra');
  existingExtra.forEach(el => el.remove());

  const createPath = (d: string) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    path.setAttribute('fill', 'none');
    path.classList.add('volume-extra');
    return path;
  };

  if (volumePercent === 0) {
    const mutePath = createPath('M3 3l18 18 M21 3L3 21');
    svg.appendChild(mutePath);
  } else if (volumePercent < 30) {
    const path1 = createPath('M15.54 8.46a5 5 0 0 1 0 7.07');
    svg.appendChild(path1);
  } else if (volumePercent < 70) {
    const path1 = createPath('M15.54 8.46a5 5 0 0 1 0 7.07');
    const path2 = createPath('M19.07 4.93a10 10 0 0 1 0 14.14');
    svg.appendChild(path1);
    svg.appendChild(path2);
  } else {
    const path1 = createPath('M15.54 8.46a5 5 0 0 1 0 7.07');
    const path2 = createPath('M19.07 4.93a10 10 0 0 1 0 14.14');
    const path3 = createPath('M22.6 1.4a15 15 0 0 1 0 21.2');
    svg.appendChild(path1);
    svg.appendChild(path2);
    svg.appendChild(path3);
  }
}

export function setVolume(value: number) {
  const vol = clamp(value, 0, 100);
  DOM.player.volume = vol / 100;
  if (DOM.timeEditPreview && timeEditModalOpen()) {
    DOM.timeEditPreview.volume = vol / 100;
  }
  G.state.volume = vol;
  if (vol > 0) G.previousVolume = vol;
  DOM.volumeSliderVertical.value = String(vol);
  DOM.volumePercent.textContent = `${Math.round(vol)}%`;
  updateVolumeIcon(vol);
  try { localStorage.setItem(STORAGE_KEYS.volume, String(vol)); } catch {}
}

export function getFrameStepSeconds(): number {
  const fps = Number.isFinite(G.detectedVideoFps) && G.detectedVideoFps > 0 ? G.detectedVideoFps : DEFAULT_FPS;
  return 1 / fps;
}

export function snapTimeToFrame(timeSec: number): number {
  const step = getFrameStepSeconds();
  if (!Number.isFinite(step) || step <= 0) return Math.max(0, timeSec);
  const snapped = Math.round(timeSec / step) * step;
  return Math.max(0, snapped);
}

export function setPlayerTimeSnapped(timeSec: number): void {
  if (!Number.isFinite(G.state.duration) || G.state.duration <= 0) return;
  const snapped = snapTimeToFrame(timeSec);
  DOM.player.currentTime = clamp(snapped, 0, G.state.duration);
  updateTimelineLight();
}

export function frameBack(): void {
  if (!guardExec()) return;
  if (!G.state.duration) return;
  setPlayerTimeSnapped(G.state.currentTime - getFrameStepSeconds());
}

export function frameNext(): void {
  if (!guardExec()) return;
  if (!G.state.duration) return;
  setPlayerTimeSnapped(G.state.currentTime + getFrameStepSeconds());
}

export function seekBySeconds(d: number): void {
  if (!guardExec()) return;
  const next = G.state.currentTime + d;
  const maxT = Number.isFinite(G.state.duration) && G.state.duration > 0 ? G.state.duration : next;
  DOM.player.currentTime = clamp(next, 0, maxT);
  updateTimelineLight();
}

export function setPreviewTimeSnapped(timeSec: number) {
  const pv = DOM.timeEditPreview;
  if (!pv) return;
  const d = Number.isFinite(pv.duration) ? pv.duration : G.state.duration;
  const maxT = Math.max(0, d || 0);
  pv.currentTime = clamp(snapTimeToFrame(timeSec), 0, maxT);
  updateTimeEditPrevTc();
}

export function navigateTimelineByModifiers(
  direction: "back" | "forward",
  modifiers?: { shiftKey?: boolean; ctrlKey?: boolean }
) {
  if (!guardExec()) return;
  if (!Number.isFinite(G.state.duration) || G.state.duration <= 0) return;

  const dir = direction === "forward" ? 1 : -1;
  const shiftKey = !!modifiers?.shiftKey;
  const ctrlKey = !!modifiers?.ctrlKey;

  if (ctrlKey) {
    const sec = dir > 0 ? G.customSeekNextSeconds : G.customSeekBackSeconds;
    seekBySeconds(dir * sec);
    return;
  }

  if (shiftKey) {
    seekBySeconds(dir * 1); // SHIFT_STEP_SECONDS
    return;
  }

  const step = getFrameStepSeconds();
  setPlayerTimeSnapped(G.state.currentTime + dir * step);
}

export function previewNavigateByModifiers(
  direction: "back" | "forward",
  modifiers?: { shiftKey?: boolean; ctrlKey?: boolean }
) {
  const pv = DOM.timeEditPreview;
  if (!pv) return;

  const dir = direction === "forward" ? 1 : -1;
  const shiftKey = !!modifiers?.shiftKey;
  const ctrlKey = !!modifiers?.ctrlKey;

  if (ctrlKey) {
    const sec = dir > 0 ? G.customSeekNextSeconds : G.customSeekBackSeconds;
    previewSeek(dir * sec);
    return;
  }

  if (shiftKey) {
    previewSeek(dir * 1);
    return;
  }

  const step = getFrameStepSeconds();
  previewSeek(dir * step);
}

export function previewSeek(deltaSec: number) {
  const pv = DOM.timeEditPreview;
  if (!pv) return;
  const d = Number.isFinite(pv.duration) ? pv.duration : G.state.duration;
  const next = clamp(pv.currentTime + deltaSec, 0, Math.max(0, d || 0));
  setPreviewTimeSnapped(next);
}

export async function previewTogglePlay() {
  const pv = DOM.timeEditPreview;
  if (!pv) return;
  if (pv.paused) {
    try { await pv.play(); } catch {}
  } else {
    pv.pause();

    setPreviewTimeSnapped(pv.currentTime);
  }
}

export function grabPreviewTimeToInput(which: "in" | "out") {
  const pv = DOM.timeEditPreview;
  if (!pv) return;
  const v = formatTimeMs(pv.currentTime);
  if (which === "in" && DOM.timeInInput) DOM.timeInInput.value = v;
  if (which === "out" && DOM.timeOutInput) DOM.timeOutInput.value = v;
}

export function getCurrentTimeRange(): { start: number; end: number; duration: number } {
  const segId = G.state.currentSegmentId;
  const seg = segId ? G.state.segments.find(s => s.id === segId) : undefined;
  if (seg && seg.in !== undefined && seg.out !== undefined && seg.out > seg.in) {
    const start = seg.in / 1000;
    const end = seg.out / 1000;
    return { start, end, duration: end - start };
  }
  return { start: 0, end: G.state.duration, duration: G.state.duration };
}

export function resetAfterLoad(label: string) {
  DOM.fileInfo.textContent = label;
  clearHistory();
  let ocrReset = false;
  for (const t of G.state.tags) {
    if (t.ocrRegion) {
      t.ocrRegion = null;
      ocrReset = true;
    }
  }
  if (ocrReset) {
    saveTagsToStorage(G.state.tags);
  }
  resetOcrShortcutModes();

  closeAnnotateModal();
  closeTimeEditModal();
  G.state.currentAnnotatingSegmentId = null;
  G.currentEditingTimeSegmentId = null;
  G.annotateEditMode = false;
  G.noteHistory = [];
  G.noteHistoryIndex = -1;
  G.noteHistoryDraft = "";

  G.state.mergeMode = false;
  G.state.selectedForMerge.clear();

  G.audioModelDraftPickedPath = null;
  G.audioModelEditingId = null;

  G.lastDetectionTags = { black: null, silence: null, scene: null, audio: null };

  G.state.duration = 0;
  G.state.segments = [];
  G.state.currentSegmentId = null;
  G.state.tags.forEach((t) => (G.state.openByTag[t.tag] = null));

  renderSegmentsList();
  renderTimelineBlocks();
  renderTagsList();
}

export function simulateProgressIncrement() {
  let currentProgress = 0;
  return () => {
    currentProgress += Math.random() * (100 - currentProgress) * 0.15;
    currentProgress = Math.min(currentProgress, 99);
    setLoadingProgress(currentProgress);
  };
}

export function handleTimelineWheelNavigation(e: WheelEvent) {
  e.preventDefault();
  if (!Number.isFinite(G.state.duration) || G.state.duration <= 0) return;

  const direction = e.deltaY < 0 ? "forward" : "back";
  const dir = direction === "forward" ? 1 : -1;
  const shiftKey = e.shiftKey;
  const ctrlKey = e.ctrlKey;

  if (ctrlKey) {
    const sec = dir > 0 ? G.customSeekNextSeconds : G.customSeekBackSeconds;
    const next = G.state.currentTime + dir * sec;
    DOM.player.currentTime = clamp(next, 0, G.state.duration);
    updateTimelineLight();
    return;
  }

  if (shiftKey) {
    const next = G.state.currentTime + dir * 1;
    DOM.player.currentTime = clamp(next, 0, G.state.duration);
    updateTimelineLight();
    return;
  }

  const step = getFrameStepSeconds();
  const snapped = snapTimeToFrame(G.state.currentTime + dir * step);
  DOM.player.currentTime = clamp(snapped, 0, G.state.duration);
  updateTimelineLight();
}

function timeEditModalOpen() {
  return !!DOM.timeEditModal?.classList.contains("show");
}

function updateTimeEditPrevTc() {
  const pv = DOM.timeEditPreview;
  if (!pv) return;
  const tc = formatTimeMs(pv.currentTime);
  if (DOM.timeEditPrevTc) DOM.timeEditPrevTc.textContent = tc;
}

/* ═══════════════════════════════════════════════════════════
PLAYER ERROR FALLBACK
═══════════════════════════════════════════════════════════ */

export function setupPlayerErrorFallback() {
  let handlingError = false;

  DOM.player.addEventListener('error', async () => {
    if (handlingError) return;

    const error = DOM.player.error;

    if (!error || !G.currentMediaOriginalPath) return;
    if (G.isLoadingVideo) return;

    const currentSrc = DOM.player.currentSrc || DOM.player.src;

    // Se o player está sem fonte real, não é erro de formato.
    // Isso evita falso positivo quando o vídeo é fechado intencionalmente.
    if (!currentSrc) return;

    const isProxySrc =
      currentSrc.includes('html5ified') ||
      currentSrc.includes('.proxy.');

    const isUnsupported =
      error.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED ||
      error.code === MediaError.MEDIA_ERR_DECODE;

    // Só tratamos aqui os dois casos que antes acionavam o modal de conversão:
    // 1) o proxy/remux falhou ao reproduzir, ou
    // 2) o navegador não conseguiu decodificar o arquivo (src not supported/decode error)
    if (!isProxySrc && !isUnsupported) return;

    handlingError = true;

    console.warn('[PLAYER] Erro de reprodução, mostrando aviso de formato não suportado...');

    const originalPath = G.currentMediaOriginalPath;
    const probe = G.lastProbe;

    G.currentMediaOriginalPath = null;

    hardResetPlayer();
    DOM.player.src = '';
    syncDropHintUI();

    try {
      const { showUnsupportedFormatWarningForPath } = await import('../pipeline/load-video.js');
      await showUnsupportedFormatWarningForPath(originalPath, probe);
    } catch (e) {
      console.error('[PLAYER] Erro ao mostrar aviso de formato:', e);
    } finally {
      handlingError = false;
    }
  });
}