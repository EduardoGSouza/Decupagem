import { G } from '../globals.js';
import { DOM, waveformHost, mainContainer, waveformToggleBtn, waveformFollowModeBtn } from '../dom/refs.js';
import { WaveformCanvas2D } from '../waveform-canvas2d.js';
import { ZOOM_VERTICAL_MIN, ZOOM_VERTICAL_MAX, ZOOM_VERTICAL_STEP, WAVEFORM_VIEW_STORAGE_KEY } from '../constants.js';
import { clamp, getWheelDeltaPixels } from '../utils/common.js';
import { formatTimeMs, niceTimeStep, formatRulerTime, formatTimeMsRuler } from '../utils/time.js';
import { updatePlayButton } from '../player/index.js';
import { renderSegmentsList, renderTimelineBlocks, renderTagsList } from '../ui/renderers.js';

export function saveWaveformViewState(): void {
  try {
    G.waveformViewState.zoomPowerMultiplier = G.zoomPowerMultiplier;
    G.waveformViewState.verticalZoom = G.verticalZoom;

    if (G.glEngine) {
      G.waveformViewState.cameraX = G.glEngine.cameraX;
      G.waveformViewState.zoom = G.glEngine.zoom;
    }

    localStorage.setItem(
      WAVEFORM_VIEW_STORAGE_KEY,
      JSON.stringify(G.waveformViewState)
    );
  } catch {}
}

export function loadWaveformViewState(): void {
  try {
    const raw = localStorage.getItem(WAVEFORM_VIEW_STORAGE_KEY);
    if (!raw) return;

    const saved = JSON.parse(raw);

    if (Number.isFinite(saved.cameraX)) {
      G.waveformViewState.cameraX = saved.cameraX;
    }

    if (Number.isFinite(saved.zoom)) {
      G.waveformViewState.zoom = saved.zoom;
    }

    if (Number.isFinite(saved.zoomPowerMultiplier)) {
      G.waveformViewState.zoomPowerMultiplier = saved.zoomPowerMultiplier;
      G.zoomPowerMultiplier = saved.zoomPowerMultiplier;
    }

    if (Number.isFinite(saved.verticalZoom)) {
      G.waveformViewState.verticalZoom = saved.verticalZoom;
      G.verticalZoom = saved.verticalZoom;
    }
  } catch {}
}

export function renderWaveformFromBins(bins: import('../waveform-canvas2d.js').WaveformBin[]): void {
  if (!DOM.waveformCanvas || !waveformHost) return;
  if (!Array.isArray(bins) || bins.length === 0) {
    console.warn("Waveform: bins vazios.");
    return;
  }

  G.waveformBinsCache = bins;

  const canvas = DOM.waveformCanvas;
  
  // A classe WaveformCanvas2D agora cuida do DPR internamente
  if (!G.glEngine) {
    G.glEngine = new WaveformCanvas2D(canvas);
  } else {
    // Força re-leitura do DPR e tamanho caso a janela tenha mudado de monitor
    G.glEngine.resizeCanvas();
  }

  G.glEngine.setData(bins);

  const totalBins = Math.max(1, G.glEngine.totalBins);
  const baseZoom = canvas.width / totalBins;

  const savedZoom = Number.isFinite(G.waveformViewState.zoom)
    ? G.waveformViewState.zoom
    : 0;

  const savedMultiplier = Number.isFinite(G.waveformViewState.zoomPowerMultiplier)
    ? G.waveformViewState.zoomPowerMultiplier
    : 1;

  G.zoomPowerMultiplier = Math.min(512, Math.max(0.5, savedMultiplier));

  const restoredZoom = savedZoom > 0 ? savedZoom : baseZoom * G.zoomPowerMultiplier;
  G.glEngine.zoom = Math.max(baseZoom, restoredZoom);

  G.verticalZoom = Math.min(
    ZOOM_VERTICAL_MAX,
    Math.max(ZOOM_VERTICAL_MIN, G.waveformViewState.verticalZoom || 1)
  );
  G.glEngine.updateVerticalZoom(G.verticalZoom);

  const totalW = G.glEngine.totalBins * G.glEngine.zoom;
  const maxScroll = Math.max(0, totalW - canvas.width);

  const savedCameraX = Number.isFinite(G.waveformViewState.cameraX)
    ? G.waveformViewState.cameraX
    : 0;

  G.glEngine.cameraX = clamp(savedCameraX, 0, maxScroll);

  G.waveformViewState.zoom = G.glEngine.zoom;
  G.waveformViewState.cameraX = G.glEngine.cameraX;
  G.waveformViewState.zoomPowerMultiplier = G.zoomPowerMultiplier;
  G.waveformViewState.verticalZoom = G.verticalZoom;

  saveWaveformViewState();
  updateZoomDisplay();
  G.glEngine.render();

  G.waveformReady = true;
  G.waveformGenerating = false;
  G.waveformMode = "waveform";

  waveformToggleBtn?.setAttribute("aria-pressed", "true");
  document.querySelector(".timeline-section")?.classList.add("waveform-active");
  mainContainer?.classList.add("waveform-layout");

  renderRulerForWaveform();
  updateRulerScrubPosition();
  updatePlayheadPosition();

  setupWaveformClickSeek();
  setupWaveformPan();
  setupWaveformTooltip();

  if (!DOM.player.paused) {
    startWaveformRAF();
  }

  hideWaveformLoading();
}

export async function prepareWaveformInBackground(originalMediaPath: string): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/tauri');
  if (!isTauriRuntime() || G.waveformGenerating) return;

  if (G.waveformBinsCache) {
    if (G.waveformMode === "waveform") {
      renderWaveformFromBins(G.waveformBinsCache);
    } else {
      hideWaveformLoading();
    }
    return;
  }

  G.waveformGenerating = true;
  showWaveformLoading();
  showLoadingOverlay('Gerando waveform...');

  try {
    const bins = await invoke<import('../waveform-canvas2d.js').WaveformBin[]>("generate_waveform", {
      path: originalMediaPath,
      bins: 16000,
    });

    if (!bins || !bins.length) {
      throw new Error("Waveform data is empty");
    }

    G.waveformBinsCache = bins;
    G.waveformReady = true;

    updateLoadingOverlay('Gerando waveform...', 100);
    setTimeout(() => { hideLoadingOverlay(); hideWaveformLoading(); }, 300);

    if (G.waveformMode === "waveform") {
      renderWaveformFromBins(bins);
    } else {
      hideWaveformLoading();
    }
  } catch (err) {
    console.error("Waveform generation failed:", err);
    hideWaveformLoading();
    hideLoadingOverlay();
  } finally {
    G.waveformGenerating = false;
  }
}

export async function toggleWaveformMode(): Promise<void> {
  const timelineSection = document.querySelector(".timeline-section") as HTMLElement | null;
  if (!timelineSection || !waveformToggleBtn) return;

  if (G.waveformMode === "segments") {
    G.waveformMode = "waveform";
    waveformToggleBtn.setAttribute("aria-pressed", "true");
    timelineSection.classList.add("waveform-active");
    mainContainer?.classList.add("waveform-layout");
    renderTagsList();

    if (G.waveformBinsCache) {
      renderWaveformFromBins(G.waveformBinsCache);
    } else if (G.currentMediaOriginalPath && !G.waveformGenerating) {
      showWaveformLoading();
      await prepareWaveformInBackground(G.currentMediaOriginalPath);
    } else if (G.waveformGenerating) {
      showWaveformLoading();
    }
  } else {
    stopWaveformRAF();
    G.waveformMode = "segments";
    waveformToggleBtn.setAttribute("aria-pressed", "false");
    timelineSection.classList.remove("waveform-active");
    mainContainer?.classList.remove("waveform-layout");

    const overlay = waveformHost?.querySelector(".waveform-segment-overlay");
    if (overlay) overlay.innerHTML = "";

    renderRuler();
    updateRulerScrubPosition();
    updatePlayheadPosition();
  }
}

export function startWaveformRAF(): void {
  if (G.waveformRafId !== null) return;
  if (!G.state.isPlaying) return;

  function loop(): void {
    if (G.waveformMode !== "waveform" || !G.glEngine || !DOM.waveformCanvas || !G.state.duration) {
      G.waveformRafId = null;
      return;
    }

    if (G.waveformFollowMode === "wave-moves") {
      const PPS = G.glEngine.totalBins / G.state.duration;
      const canvasWidth = DOM.waveformCanvas.width;
      const totalW = G.glEngine.totalBins * G.glEngine.zoom;
      const anchorX = canvasWidth * getFollowAnchorRatio();

      const targetCameraX = DOM.player.currentTime * PPS * G.glEngine.zoom - anchorX;
      const newCameraX = clamp(targetCameraX, 0, Math.max(0, totalW - canvasWidth));

      if (Math.abs(newCameraX - G.glEngine.cameraX) > 0.01) {
        G.glEngine.cameraX = newCameraX;
        G.glEngine.render();
        renderRulerForWaveform();
        renderWaveformSegmentOverlay();
      }

      updatePlayheadPosition();
      updateRulerScrubPosition();
    }

    else if (G.waveformFollowMode === "needle-moves") {
      const PPS = G.glEngine.totalBins / G.state.duration;
      const canvasWidth = DOM.waveformCanvas.width;
      const visibleDuration = canvasWidth / (G.glEngine.zoom * PPS);

      if (!Number.isFinite(visibleDuration) || visibleDuration <= 0) {
        G.waveformRafId = null;
        return;
      }

      const pageIndex = Math.floor(DOM.player.currentTime / visibleDuration);
      const pageStartSec = pageIndex * visibleDuration;
      const totalW = G.glEngine.totalBins * G.glEngine.zoom;
      const targetCameraX = clamp(
        pageStartSec * PPS * G.glEngine.zoom,
        0,
        Math.max(0, totalW - canvasWidth)
      );

      if (Math.abs(targetCameraX - G.glEngine.cameraX) > 0.5) {
        G.glEngine.cameraX = targetCameraX;
        G.glEngine.render();
        renderRulerForWaveform();
        renderWaveformSegmentOverlay();
      }

      updatePlayheadPosition();
      updateRulerScrubPosition();
      return;
    }

    G.waveformRafId = requestAnimationFrame(loop);
  }

  G.waveformRafId = requestAnimationFrame(loop);
}

export function stopWaveformRAF(): void {
  if (G.waveformRafId !== null) {
    cancelAnimationFrame(G.waveformRafId);
    G.waveformRafId = null;
  }
}

export function scheduleTimelineVisualUpdate(): void {
  if (G.timelineVisualRaf) return;

  G.timelineVisualRaf = requestAnimationFrame(() => {
    G.timelineVisualRaf = 0;

    if (G.waveformMode === "waveform" && G.waveformFollowMode === "wave-moves" && G.state.isPlaying) {
      return;
    }

    updatePlayheadPosition();

    if (G.waveformMode !== "waveform" || !G.glEngine || !DOM.waveformCanvas || !G.state.duration) {
      return;
    }

    if (G.waveformFollowMode === "needle-moves") {
      return;
    }

    const currentTime = DOM.player.currentTime;
    const PPS = G.glEngine.totalBins / G.state.duration;
    const canvasWidth = DOM.waveformCanvas.width;
    const totalW = G.glEngine.totalBins * G.glEngine.zoom;
    const anchorX = canvasWidth * getFollowAnchorRatio();

    let newCameraX = currentTime * PPS * G.glEngine.zoom - anchorX;
    newCameraX = clamp(newCameraX, 0, Math.max(0, totalW - canvasWidth));

    if (Math.abs(newCameraX - G.glEngine.cameraX) > 0.5) {
      G.glEngine.cameraX = newCameraX;
      G.glEngine.render();
      renderRulerForWaveform();
      updateRulerScrubPosition();
      renderWaveformSegmentOverlay();
    }
  });
}

export function updateTimelineLight(): void {
  G.state.currentTime = DOM.player.currentTime;
  updateTimecode();
  scheduleTimelineVisualUpdate();

  if (G.waveformMode === "waveform" && G.waveformFollowMode === "needle-moves") {
    syncNeedlePagedCamera();
    renderWaveformSegmentOverlay();
  }
}

export function updateTimeline(): void {
  updateTimelineLight();
}

export function getVisibleTimePct(): number {
  if (G.waveformMode === 'waveform' && G.glEngine && DOM.waveformCanvas && G.state.duration) {
    const PPS = G.glEngine.totalBins / G.state.duration;
    const w = DOM.waveformCanvas.width;
    const visStart = G.glEngine.cameraX / (G.glEngine.zoom * PPS);
    const visEnd = (G.glEngine.cameraX + w) / (G.glEngine.zoom * PPS);
    const visDur = visEnd - visStart;

    if (G.waveformFollowMode === "wave-moves" && G.state.isPlaying) {
      return clamp(getFollowAnchorRatio() * 100, 0, 100);
    }

    if (visDur > 0) return clamp((G.state.currentTime - visStart) / visDur * 100, 0, 100);
    return 0;
  }
  if (!G.state.duration) return 0;
  return clamp(G.state.currentTime / G.state.duration * 100, 0, 100);
}

export function updatePlayheadPosition(): void {
  if (!G.state.duration) return;
  if (G.isDraggingPlayhead) return;
  DOM.playhead.style.left = getVisibleTimePct() + '%';
  updateRulerScrubPosition();
  updateRulerTimeBox();
}

export function updateRulerTimeBox(): void {
  const ruler = document.querySelector('.timeline-ruler') as HTMLDivElement | null;
  if (!ruler) return;
  const label = ruler.querySelector('.ruler-scrub-label') as HTMLDivElement | null;
  if (!label) return;

  const rect = ruler.getBoundingClientRect();
  let pct: number;

  if (G.waveformMode === 'waveform' && G.glEngine && DOM.waveformCanvas && G.state.duration) {
    const PPS = G.glEngine.totalBins / G.state.duration;
    const canvasWidth = DOM.waveformCanvas.width;
    const visibleStartSec = G.glEngine.cameraX / G.glEngine.zoom / PPS;
    const visibleEndSec   = (G.glEngine.cameraX + canvasWidth) / G.glEngine.zoom / PPS;
    const visibleDuration = visibleEndSec - visibleStartSec;
    if (!visibleDuration) { label.style.display = 'none'; return; }
    pct = (G.state.currentTime - visibleStartSec) / visibleDuration;
  } else {
    if (!Number.isFinite(G.state.duration) || !G.state.duration) { label.style.display = 'none'; return; }
    pct = G.state.currentTime / G.state.duration;
  }

  const x = clamp(pct * rect.width, 0, rect.width);
  label.style.display   = 'block';
  label.style.left      = `${x}px`;
  label.textContent     = formatTimeMs(G.state.currentTime);
  label.style.transform =
    x < 40               ? 'translateX(0)' :
    x > rect.width - 40  ? 'translateX(-100%)' :
                           'translateX(-50%)';
}

export function updateRulerScrubPosition(): void {
  const ruler = document.querySelector('.timeline-ruler') as HTMLDivElement | null;
  if (!ruler) return;
  const scrub = ruler.querySelector('.ruler-scrub') as HTMLDivElement | null;
  if (!scrub) return;
  if (!Number.isFinite(G.state.duration) || !G.state.duration) return;
  scrub.style.left = getVisibleTimePct() + '%';
}

export function renderRuler() {
  const ruler = DOM.timelineRuler;
  if (!ruler) return;
  ruler.querySelectorAll(".ruler-tick, .ruler-label").forEach((el) => el.remove());
  const duration = G.state.duration;
  if (!Number.isFinite(duration) || duration <= 0) return;
  const stepSec = G.rulerStepMinutes * 60;
  const addMark = (tSec: number, edge: "left" | "right" | "none" = "none", text?: string) => {
    const leftPct = (tSec / duration) * 100;
    const tick = document.createElement("div");
    tick.className = "ruler-tick";
    tick.style.left = `${leftPct}%`;
    ruler.appendChild(tick);
    const label = document.createElement("div");
    label.className = "ruler-label";
    if (edge === "left") label.classList.add("edge-left");
    if (edge === "right") label.classList.add("edge-right");
    label.style.left = `${leftPct}%`;
    label.textContent = text ?? formatRulerTime(tSec);
    ruler.appendChild(label);
  };
  addMark(0, "left", "00:00:00");
  for (let t = stepSec; t < duration; t += stepSec) { addMark(t, "none"); }
  addMark(duration, "right", formatTimeMs(duration));
}

export function renderRulerForWaveform(): void {
  const ruler = DOM.timelineRuler;
  if (!ruler || !G.glEngine || !DOM.waveformCanvas || !G.state.duration) return;

  ruler.querySelectorAll('.ruler-tick, .ruler-label').forEach(el => el.remove());

  const PPS = G.glEngine.totalBins / G.state.duration;
  const canvasWidth = DOM.waveformCanvas.width;
  if (!canvasWidth || !G.glEngine.zoom) return;

  const visibleStartSec = G.glEngine.cameraX / G.glEngine.zoom / PPS;
  const visibleEndSec   = (G.glEngine.cameraX + canvasWidth) / G.glEngine.zoom / PPS;
  const visibleDuration = visibleEndSec - visibleStartSec;
  if (!visibleDuration || visibleDuration <= 0) return;

  const step = niceTimeStep(visibleDuration / 6);
  const firstTick = Math.ceil(visibleStartSec / step) * step;

  for (let t = firstTick; t <= visibleEndSec + step * 0.01; t += step) {
    const pct = (t - visibleStartSec) / visibleDuration * 100;
    if (pct < 0 || pct > 100.5) continue;

    const tick = document.createElement('div');
    tick.className = 'ruler-tick';
    tick.style.left = `${pct}%`;
    ruler.appendChild(tick);

    const label = document.createElement('div');
    label.className = 'ruler-label';
    label.style.left = `${pct}%`;
    label.textContent = formatTimeMsRuler(t);
    if (pct < 4) label.classList.add('edge-left');
    else if (pct > 96) label.classList.add('edge-right');
    ruler.appendChild(label);
  }
}

let waveOverlayDelegationOk = false;

export function renderWaveformSegmentOverlay(): void {
  if (G.waveformMode !== "waveform") return;
  if (!waveformHost || !G.glEngine || !DOM.waveformCanvas || !G.state.duration) return;

  let overlay = waveformHost.querySelector(".waveform-segment-overlay") as HTMLDivElement | null;
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.className = "waveform-segment-overlay";
    waveformHost.appendChild(overlay);
  }

  const PPS = G.glEngine.totalBins / G.state.duration;
  if (!Number.isFinite(PPS) || PPS <= 0) {
    overlay.innerHTML = "";
    return;
  }

  const canvasPixelWidth = DOM.waveformCanvas.width || 1;
  const visibleStartSec = G.glEngine.cameraX / (G.glEngine.zoom * PPS);
  const visibleDuration = canvasPixelWidth / (G.glEngine.zoom * PPS);
  const visibleEndSec = visibleStartSec + visibleDuration;

  if (!Number.isFinite(visibleDuration) || visibleDuration <= 0) {
    overlay.innerHTML = "";
    return;
  }

  overlay.innerHTML = G.state.segments
    .map((seg, idx) => {
      const tagCfg = G.state.tags.find((t) => t.tag === seg.tag);
      const isSingle = !!seg.isSingle || tagCfg?.type === "single";

      const startSec = seg.in / 1000;
      const endSec = (isSingle ? seg.in : Math.max(seg.out, seg.in)) / 1000;

      if (endSec < visibleStartSec || startSec > visibleEndSec) return "";

      const segColor = SEGMENT_COLORS[idx % SEGMENT_COLORS.length];
      const leftPct = clamp(((startSec - visibleStartSec) / visibleDuration) * 100, 0, 100);
      const rightPct = clamp(((endSec - visibleStartSec) / visibleDuration) * 100, 0, 100);

      const rawWidthPct = isSingle ? 0.12 : Math.max(0.18, rightPct - leftPct);
      const showLabel = rawWidthPct >= 1.3;
      const isActive = G.state.currentSegmentId === seg.id;
      const numberText = String(idx + 1);

      if (isSingle) {
        return `
          <div
            class="wave-mark is-point ${isActive ? "active" : ""}"
            data-id="${escapeHtml(seg.id)}"
            title="${escapeHtml(numberText)}"
            style="left:${leftPct}%; --segment-color:${segColor};"
          >
            <span class="wave-mark-label">${escapeHtml(numberText)}</span>
          </div>
        `;
      }

      return `
        <div
          class="wave-mark is-range ${isActive ? "active" : ""} ${showLabel ? "" : "no-label"}"
          data-id="${escapeHtml(seg.id)}"
          title="${escapeHtml(numberText)}"
          style="left:${leftPct}%; width:${rawWidthPct}%; --segment-color:${segColor};"
        >
          <span class="wave-mark-label">${escapeHtml(numberText)}</span>
        </div>
      `;
    })
    .join("");

  /* ── Delegação: roda apenas uma vez na vida ── */
  if (!waveOverlayDelegationOk) {
    waveOverlayDelegationOk = true;

    overlay.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest(".wave-mark")) e.stopPropagation();
    });

    overlay.addEventListener("click", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(".wave-mark");
      if (!el) return;
      e.stopPropagation();
      selectSegment(el.dataset.id!);
    });

    overlay.addEventListener("dblclick", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(".wave-mark");
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      const seg = G.state.segments.find((s) => s.id === el.dataset.id!);
      if (seg) editSegmentTime(seg);
    });

    overlay.addEventListener("contextmenu", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(".wave-mark");
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      selectSegment(el.dataset.id!);
      showContextMenu(e, el.dataset.id!);
    });
  }
}

export function syncNeedlePagedCamera(): void {
  if (G.waveformMode !== "waveform" || !G.glEngine || !DOM.waveformCanvas || !G.state.duration) return;
  if (G.waveformFollowMode !== "needle-moves") return;

  const PPS = G.glEngine.totalBins / G.state.duration;
  const canvasWidth = DOM.waveformCanvas.width;
  const visibleDuration = canvasWidth / (G.glEngine.zoom * PPS);
  if (!Number.isFinite(visibleDuration) || visibleDuration <= 0) return;

  const pageIndex = Math.floor(DOM.player.currentTime / visibleDuration);
  const pageStartSec = pageIndex * visibleDuration;
  const totalW = G.glEngine.totalBins * G.glEngine.zoom;
  const targetCameraX = clamp(pageStartSec * PPS * G.glEngine.zoom, 0, Math.max(0, totalW - canvasWidth));

  if (Math.abs(targetCameraX - G.glEngine.cameraX) > 0.5) {
    G.glEngine.cameraX = targetCameraX;
    G.glEngine.render();
    renderRulerForWaveform();
    updateRulerScrubPosition();
    renderWaveformSegmentOverlay();
  }
}

export function syncWaveformFollowModeButton(): void {
  if (!waveformFollowModeBtn) return;

  const isWaveMoves = G.waveformFollowMode === "wave-moves";

  const iconWaveMoves = `<svg class="waveform-mode-icon" xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="wg" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" style="stop-color:#00aeff;stop-opacity:0.5"/>
        <stop offset="50%" style="stop-color:#00d4ff;stop-opacity:1"/>
        <stop offset="100%" style="stop-color:#00aeff;stop-opacity:0.5"/>
      </linearGradient>
    </defs>
    <rect x="2" y="10" width="2" height="8" rx="0.5" fill="url(#wg)" opacity="0.7"/>
    <rect x="5.5" y="6" width="2" height="12" rx="0.5" fill="url(#wg)" opacity="0.85"/>
    <rect x="9" y="4" width="2" height="16" rx="0.5" fill="url(#wg)" opacity="1"/>
    <rect x="12.5" y="7" width="2" height="10" rx="0.5" fill="url(#wg)" opacity="0.9"/>
    <rect x="16" y="5" width="2" height="14" rx="0.5" fill="url(#wg)" opacity="0.85"/>
    <rect x="19.5" y="9" width="2" height="6" rx="0.5" fill="url(#wg)" opacity="0.7"/>
    <line x1="12" y1="1" x2="12" y2="23" stroke="#fff" stroke-width="1.2" stroke-linecap="round" opacity="0.9"/>
    <circle cx="12" cy="12" r="1.5" fill="#fff" opacity="0.4"/>
  </svg>`;

  const iconNeedleMoves = `<svg class="waveform-mode-icon" xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="ng" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" style="stop-color:#00d4ff;stop-opacity:1"/>
        <stop offset="100%" style="stop-color:#00aeff;stop-opacity:0.8"/>
      </linearGradient>
    </defs>
    <rect x="3" y="11" width="2" height="6" rx="0.5" fill="#00aeff" opacity="0.25"/>
    <rect x="6.5" y="8" width="2" height="9" rx="0.5" fill="#00aeff" opacity="0.3"/>
    <rect x="10" y="6" width="2" height="12" rx="0.5" fill="#00aeff" opacity="0.35"/>
    <rect x="13.5" y="9" width="2" height="8" rx="0.5" fill="#00aeff" opacity="0.3"/>
    <rect x="17" y="7" width="2" height="10" rx="0.5" fill="#00aeff" opacity="0.25"/>
    <rect x="20.5" y="10" width="2" height="5" rx="0.5" fill="#00aeff" opacity="0.2"/>
    <line x1="1" y1="20" x2="23" y2="20" stroke="#00aeff" stroke-width="1.2" stroke-linecap="round" opacity="0.6"/>
    <line x1="4" y1="18" x2="4" y2="20" stroke="#00aeff" stroke-width="0.8" opacity="0.5"/>
    <line x1="8" y1="18.5" x2="8" y2="20" stroke="#00aeff" stroke-width="0.8" opacity="0.5"/>
    <line x1="12" y1="18" x2="12" y2="20" stroke="#00aeff" stroke-width="1" opacity="0.7"/>
    <line x1="16" y1="18.5" x2="16" y2="20" stroke="#00aeff" stroke-width="0.8" opacity="0.5"/>
    <line x1="20" y1="18" x2="20" y2="20" stroke="#00aeff" stroke-width="0.8" opacity="0.5"/>
    <polygon points="12,2 8,14 16,14" fill="url(#ng)" opacity="0.95"/>
    <line x1="12" y1="14" x2="12" y2="20" stroke="#fff" stroke-width="1" opacity="0.8"/>
    <circle cx="12" cy="20" r="1.2" fill="#00d4ff" opacity="0.9"/>
  </svg>`;

  waveformFollowModeBtn.innerHTML = isWaveMoves ? iconWaveMoves : iconNeedleMoves;
  waveformFollowModeBtn.title = isWaveMoves
    ? "Modo: waveform anda — clique para inverter"
    : "Modo: agulha anda — clique para inverter";
  waveformFollowModeBtn.setAttribute(
    "aria-label",
    isWaveMoves
      ? "Modo: waveform anda — clique para inverter"
      : "Modo: agulha anda — clique para inverter"
  );
  waveformFollowModeBtn.setAttribute("aria-pressed", String(!isWaveMoves));
}

export function toggleWaveformFollowMode(): void {
  G.waveformFollowMode =
    G.waveformFollowMode === "wave-moves" ? "needle-moves" : "wave-moves";

  G.customAnchorRatio = null;
  G.isDraggingPlayhead = false;

  syncWaveformFollowModeButton();
  updateTimelineLight();
}

export function setZoomMultiplier(newVal: number) {
  G.zoomPowerMultiplier = Math.min(512, Math.max(0.5, newVal));
  G.waveformViewState.zoomPowerMultiplier = G.zoomPowerMultiplier;
  G.waveformViewState.zoom = G.glEngine ? G.glEngine.zoom : G.waveformViewState.zoom;
  saveWaveformViewState();
  updateZoomDisplay();

  if (!G.glEngine || !DOM.waveformCanvas) return;

  const canvasWidth = DOM.waveformCanvas.width;
  const baseZoom = canvasWidth / G.glEngine.totalBins;
  const previousTotalW = G.glEngine.totalBins * G.glEngine.zoom;
  const previousMaxScroll = Math.max(0, previousTotalW - canvasWidth);
  const previousScrollRatio = previousMaxScroll > 0 ? G.glEngine.cameraX / previousMaxScroll : 0;

  G.glEngine.zoom = baseZoom * G.zoomPowerMultiplier;

  const totalW = G.glEngine.totalBins * G.glEngine.zoom;
  const maxScroll = Math.max(0, totalW - canvasWidth);

  G.glEngine.cameraX = clamp(previousScrollRatio * maxScroll, 0, maxScroll);
  G.waveformViewState.cameraX = G.glEngine.cameraX;

  G.glEngine.render();

  if (G.waveformMode === "waveform") {
    renderRulerForWaveform();
    renderWaveformSegmentOverlay();
  }

  updateRulerScrubPosition();
  updatePlayheadPosition();
}

export function updateZoomDisplay() {
  const el = document.getElementById('zoomValueDisplayHoriz') as HTMLSpanElement | null;
  if (el) el.textContent = G.zoomPowerMultiplier.toString();
}

export function restoreWaveformViewState(): void {
  if (!G.glEngine || !DOM.waveformCanvas) return;

  G.zoomPowerMultiplier = Math.min(512, Math.max(0.5, G.waveformViewState.zoomPowerMultiplier || 1));
  G.verticalZoom = Math.min(
    ZOOM_VERTICAL_MAX,
    Math.max(ZOOM_VERTICAL_MIN, G.waveformViewState.verticalZoom || 1)
  );

  updateZoomDisplay();

  const canvasWidth = DOM.waveformCanvas.width;
  const baseZoom = canvasWidth / G.glEngine.totalBins;
  G.glEngine.zoom = baseZoom * G.zoomPowerMultiplier;
  G.glEngine.updateVerticalZoom(G.verticalZoom);

  const totalW = G.glEngine.totalBins * G.glEngine.zoom;
  const maxScroll = Math.max(0, totalW - canvasWidth);

  G.glEngine.cameraX = clamp(G.waveformViewState.cameraX || 0, 0, maxScroll);
  G.waveformViewState.cameraX = G.glEngine.cameraX;

  G.glEngine.render();

  renderRulerForWaveform();
  renderWaveformSegmentOverlay();
  updateRulerScrubPosition();
  updatePlayheadPosition();
}

let isPanning = false;
let panStartX = 0;
let panStartCameraX = 0;
let waveformPanBound = false;
let waveformClickSeekBound = false;
let waveformTooltipBound = false;
let waveformTooltipEl: HTMLDivElement | null = null;

export function setupWaveformClickSeek() {
  if (waveformClickSeekBound) return;
  if (!DOM.waveformCanvas) return;

  waveformClickSeekBound = true;

  const canvas = DOM.waveformCanvas;

  canvas.addEventListener('click', (e) => {
    if (!G.glEngine || !G.currentMediaOriginalPath) return;
    if (!Number.isFinite(G.state.duration) || G.state.duration <= 0) return;
    if (isPanning) return;

    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const absoluteTime = clamp(snapTimeToFrame(canvasXToTime(mouseX)), 0, G.state.duration);

    try { DOM.player.pause(); } catch {}

    DOM.player.currentTime = absoluteTime;

    if (G.waveformMode === 'waveform' && G.waveformFollowMode === 'wave-moves') {
      const pct = clamp(mouseX / rect.width, 0, 1);
      G.customAnchorRatio = pct;
    }

    updateTimelineLight();
  });
}

export function setupWaveformPan() {
  if (waveformPanBound) return;
  if (!DOM.waveformCanvas) return;

  waveformPanBound = true;

  const canvas = DOM.waveformCanvas;

  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !G.glEngine) return;

    isPanning = true;
    panStartX = e.clientX;
    panStartCameraX = G.glEngine.cameraX;
    canvas.style.cursor = 'grabbing';
    e.preventDefault();
  });

  window.addEventListener('mousemove', (e) => {
    if (!isPanning || !G.glEngine || !DOM.waveformCanvas) return;

    const deltaX = e.clientX - panStartX;
    const totalW = G.glEngine.totalBins * G.glEngine.zoom;
    const canvasWidth = DOM.waveformCanvas.width;

    G.glEngine.cameraX = clamp(
      panStartCameraX - deltaX * (G.glEngine.zoom * 0.8),
      0,
      Math.max(0, totalW - canvasWidth)
    );

    G.waveformViewState.cameraX = G.glEngine.cameraX;

    G.glEngine.render();
    renderRulerForWaveform();
    updateRulerScrubPosition();
  });

  window.addEventListener('mouseup', () => {
    if (!isPanning) return;
    isPanning = false;

    G.waveformViewState.cameraX = G.glEngine?.cameraX ?? G.waveformViewState.cameraX;
    G.waveformViewState.zoomPowerMultiplier = G.zoomPowerMultiplier;
    G.waveformViewState.verticalZoom = G.verticalZoom;
    G.waveformViewState.zoom = G.glEngine?.zoom ?? G.waveformViewState.zoom;

    saveWaveformViewState();
    canvas.style.cursor = '';
  });
}

export function setupWaveformTooltip() {
  if (waveformTooltipBound) return;
  if (!DOM.waveformCanvas) return;

  waveformTooltipBound = true;

  const canvas = DOM.waveformCanvas;

  if (!waveformTooltipEl) {
    waveformTooltipEl = document.createElement('div');
    waveformTooltipEl.className = 'waveform-tooltip';
    waveformTooltipEl.style.display = 'none';
    document.body.appendChild(waveformTooltipEl);
  }

  canvas.addEventListener('mousemove', (e) => {
    if (!G.glEngine || !waveformTooltipEl) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const timeSec = canvasXToTime(x);

    if (timeSec >= 0 && timeSec <= G.state.duration) {
      waveformTooltipEl.textContent = formatTimeMs(timeSec);
      waveformTooltipEl.style.left = `${e.clientX + 12}px`;
      waveformTooltipEl.style.top = `${e.clientY - 30}px`;
      waveformTooltipEl.style.display = 'block';
    } else {
      waveformTooltipEl.style.display = 'none';
    }
  });

  canvas.addEventListener('mouseleave', () => {
    if (waveformTooltipEl) waveformTooltipEl.style.display = 'none';
  });
}

export function canvasXToTime(x: number): number {
  if (!G.glEngine || !DOM.waveformCanvas || !G.state.duration) return 0;
  const PPS = G.glEngine.totalBins / G.state.duration;
  const absoluteTime = (G.glEngine.cameraX + x) / (G.glEngine.zoom * PPS);
  return Math.max(0, Math.min(absoluteTime, G.state.duration));
}

export function showWaveformLoading() {
  if (DOM.waveformLoadingOverlay) {
    DOM.waveformLoadingOverlay.style.display = "flex";
  }
}

export function hideWaveformLoading() {
  if (DOM.waveformLoadingOverlay) {
    DOM.waveformLoadingOverlay.style.display = "none";
  }
}

export function getFollowAnchorRatio(): number {
  if (G.waveformFollowMode === "wave-moves") {
    return G.customAnchorRatio ?? 0.15;
  }
  return 0.5;
}

import { selectSegment } from '../segments/index.js';
import { showLoadingOverlay, updateLoadingOverlay, hideLoadingOverlay } from '../ui/loading.js';
import { editSegmentTime } from '../ui/modals.js';
import { showContextMenu } from '../ui/context-menu.js';
import { isTauriRuntime, escapeHtml } from '../utils/common.js';
import { SEGMENT_COLORS } from '../constants.js';
import { snapTimeToFrame, updateTimecode, showProgressBar, setLoadingProgress, hideProgressBar } from '../player/index.js';