import { G } from '../globals.js';
import { DOM, zoomUpBtnHoriz, zoomDownBtnHoriz, addTagBtnWaveform, waveformToggleBtn, waveformFollowModeBtn } from '../dom/refs.js';
import { isTauriRuntime, clamp, getWheelDeltaPixels, nowId, getFileExtension } from '../utils/common.js';
import { parseHHMMSSToSeconds, formatSecondsToHHMMSS, formatTimeMs } from '../utils/time.js';
import { togglePlay, changeSpeedByStep, frameBack, frameNext, seekBySeconds, setVolume, guardExec, shouldLockExecution, navigateTimelineByModifiers, previewNavigateByModifiers, handleTimelineWheelNavigation, updateSpeedDisplay, updateSpeedBadge, updatePlayButton, updateTimecode, syncExecutionLock, syncDropHintUI, showProgressBar, hideProgressBar, setLoadingProgress, resetAfterLoad, setVideoSrc, previewTogglePlay, previewSeek, grabPreviewTimeToInput, hardResetPlayer, hideVideoLoadingOverlay } from '../player/index.js';
import { markIn, markOut, backspaceSelectedSegment, removeSegment, moveSegmentSelection, toggleTagSegment, toggleMergeMode, mergeSelectedSegments, selectSegment, getOrderedSegments } from '../segments/index.js';
import { loadVideo } from '../pipeline/load-video.js';
import { exportSegments, copySegmentsToClipboard, importFromTxtFile } from '../io/index.js';
import { addNewTag, editTagConfig, removeTag, saveTagConfig, closeTagConfigModal, fillDetectionTagOptions, fillAudioModelTagOptions, startTagHotkeyCapture, isTagHotkeyCapturing } from '../tags/index.js';
import { openAnnotateModal, closeAnnotateModal, saveAnnotation, openTimeEditModal, closeTimeEditModal, saveTimeEditModal, openSeekConfigModal, closeSeekConfigModal, saveSeekConfig, openRulerConfigModal, closeRulerConfigModal, saveRulerConfig, openPasteAnnotModal, closePasteAnnotModal, executePasteAnnotImport, openAudioModelsModal, closeAudioModelsModal, initDraggableModals, setAnnotateEditMode, navigateNoteHistory, activateModelsTab, updateTimeEditPrevTc } from '../ui/modals.js';
import { showContextMenu, hideContextMenu, setTimeFromClientX, showTimelineTagContextMenu } from '../ui/context-menu.js';
import { renderSegmentsList, renderTimelineBlocks, renderTagsList, updateZoomDisplay } from '../ui/renderers.js';
import { renderRuler, updatePlayheadPosition, updateRulerScrubPosition, updateRulerTimeBox, toggleWaveformMode, toggleWaveformFollowMode, setZoomMultiplier, saveWaveformViewState, renderWaveformSegmentOverlay, syncNeedlePagedCamera, updateTimelineLight, startWaveformRAF, stopWaveformRAF, setupWaveformClickSeek, setupWaveformPan, setupWaveformTooltip, renderRulerForWaveform } from '../waveform/index.js';
import { runBlackDetection, runSilenceDetection, runSceneDetection } from '../ffmpeg/index.js';
import { refreshModelsListUI, saveNewAudioModelFromDraft, applySelectedModelToCurrentVideo, deleteSelectedModel, loadSelectedModelIntoForm, pickAudioModelSourceFile, clearAudioModelDraftUI, getSelectedModel, updateModelInfoUI } from '../audio-models/index.js';
import { STORAGE_KEYS, ZOOM_VERTICAL_MIN, ZOOM_VERTICAL_MAX, ZOOM_VERTICAL_STEP } from '../constants.js';
import { startOcrCapture, captureOcrLearningRegion, runOcrShortcutForTag } from '../ui/ocr-capture.js';
import { saveTagsToStorage } from '../tags/index.js';
import { importAnnotationsFromText, importAnnotationsFromFile } from '../io/index.js';
import { checkGlobalShortcut, resetShortcuts, formatKey, normalizeHotkey } from '../ui/shortcuts.js';
import { openShortcutsModal, closeShortcutsModal, setupShortcutsModal, isRebindingShortcuts } from '../ui/shortcuts-modal.js';
import { undo, redo, clearHistory } from '../history.js';
import { dispatch } from '../store.js';
import { openDefaultFormatModal } from '../ui/export-menu.js';

/* ─── invertByTag (local — evita dependência de segments/index.js) ─── */
function invertByTag(tagPrefix: string, _logEl?: HTMLElement | null) {
  const segs = G.state.segments
    .filter((s) => s.tag === tagPrefix)
    .sort((a, b) => a.in - b.in);
  if (!segs.length) return;

  const newSegs: import('../types.js').Segment[] = [];
  let lastOutMs = 0;

  for (const seg of segs) {
    if (seg.in > lastOutMs) {
      newSegs.push({
        id: nowId('seg'),
        in: lastOutMs,
        out: seg.in,
        tag: tagPrefix,
        notes: '',
        label: `Segmento ${G.state.segments.length + newSegs.length + 1}`,
      });
    }
    lastOutMs = Math.max(lastOutMs, seg.out);
  }

  const durationMs = Math.round((G.state.duration || 0) * 1000);
  if (lastOutMs < durationMs) {
    newSegs.push({
      id: nowId('seg'),
      in: lastOutMs,
      out: durationMs,
      tag: tagPrefix,
      notes: '',
      label: `Segmento ${G.state.segments.length + newSegs.length + 1}`,
    });
  }

  G.state.segments = G.state.segments.filter((s) => s.tag !== tagPrefix).concat(newSegs);
  renderSegmentsList();
  renderTimelineBlocks();
  renderTagsList();
  if (G.waveformMode === 'waveform') renderWaveformSegmentOverlay();
}

export function setupEventListeners() {
  DOM.playBtn.addEventListener("click", togglePlay);
  DOM.playBtnLarge.addEventListener("click", togglePlay);
  DOM.frameBackBtn.addEventListener("click", frameBack);
  DOM.frameNextBtn.addEventListener("click", frameNext);
  DOM.seekBackBtn.addEventListener("click", () => seekBySeconds(-G.customSeekBackSeconds));
  DOM.seekNextBtn.addEventListener("click", () => seekBySeconds(G.customSeekNextSeconds));
  DOM.seekBackBtn.addEventListener("contextmenu", (e) => { e.preventDefault(); openSeekConfigModal(); });
  DOM.seekNextBtn.addEventListener("contextmenu", (e) => { e.preventDefault(); openSeekConfigModal(); });
  DOM.timelineRuler?.addEventListener("contextmenu", (e) => { e.preventDefault(); openRulerConfigModal(); });
  DOM.rulerModalClose?.addEventListener("click", closeRulerConfigModal);
  DOM.rulerModalCancel?.addEventListener("click", closeRulerConfigModal);
  DOM.rulerModalSave?.addEventListener("click", saveRulerConfig);
  DOM.rulerStepMinutesInput?.addEventListener("keydown", (e) => { if (e.key === "Enter") void saveRulerConfig(); });
  DOM.mergeBtn?.addEventListener("click", () => {
    // Se há seleção batch com 2+ itens, mescla direto
    if (G.state.selectedForBatch.size >= 2) {
      G.state.selectedForMerge.clear();
      for (const id of G.state.selectedForBatch) {
        G.state.selectedForMerge.add(id);
      }
      mergeSelectedSegments();
      dispatch({ type: 'segments/batchSelectClear' });
      return;
    }
    // Senão, comportamento normal do modo mesclar
    if (G.state.mergeMode && G.state.selectedForMerge.size >= 2) {
      mergeSelectedSegments();
    } else {
      toggleMergeMode();
    }
  });
  DOM.importTxtBtn?.addEventListener("click", importFromTxtFile);
  DOM.pasteAnnotBtn?.addEventListener("click", openPasteAnnotModal);
  DOM.pasteAnnotClose?.addEventListener("click", closePasteAnnotModal);
  DOM.pasteAnnotCancelBtn?.addEventListener("click", closePasteAnnotModal);
  DOM.pasteAnnotImportBtn?.addEventListener("click", executePasteAnnotImport);
  // NOTA: o clique/dropdown/botão-direito do Exportar agora é tratado
  // integralmente por setupExportMenu() em ui/export-menu.ts (chamado no
  // main.ts). O listener antigo de click direto em DOM.exportBtn foi
  // removido daqui para não duplicar a exportação.
  DOM.clearBtn.addEventListener("click", async () => {
    if (!await confirm("Tem certeza que deseja limpar todos os segmentos?")) return;
    G.state.segments = [];
    G.state.currentSegmentId = null;
    G.state.tags.forEach((t) => (G.state.openByTag[t.tag] = null));
    renderSegmentsList();
    renderTimelineBlocks();
    renderTagsList();
  });
  DOM.copyBtn.addEventListener("click", copySegmentsToClipboard);
  DOM.loadBtn?.addEventListener("click", () => loadVideo());
  waveformToggleBtn?.addEventListener("click", () => void toggleWaveformMode());
  waveformFollowModeBtn?.addEventListener("click", toggleWaveformFollowMode);

  DOM.timelineTrack.addEventListener("wheel", (e: WheelEvent) => {
    handleTimelineWheelNavigation(e);
  }, { passive: false });

  DOM.timelineTrack.addEventListener("pointerdown", (e: PointerEvent) => {
    if (shouldLockExecution()) return;
    if (!Number.isFinite(G.state.duration) || G.state.duration <= 0) return;
    G.draggingTimeline = true;
    DOM.timelineTrack.setPointerCapture(e.pointerId);
    setTimeFromClientX(e.clientX);
  });

  DOM.timelineTrack.addEventListener("pointermove", (e: PointerEvent) => {
    if (!G.draggingTimeline) return;
    setTimeFromClientX(e.clientX);
  });

  const endTimelineDrag = () => {
    if (!G.draggingTimeline) return;
    G.draggingTimeline = false;
    const ruler = document.querySelector(".timeline-ruler") as HTMLDivElement | null;
    const rulerLabel = ruler?.querySelector(".ruler-scrub-label") as HTMLDivElement | null;
    if (rulerLabel) rulerLabel.style.display = "none";
  };

  DOM.timelineTrack.addEventListener("pointerup", endTimelineDrag);
  DOM.timelineTrack.addEventListener("pointercancel", endTimelineDrag);

  DOM.playhead.addEventListener("pointerdown", (e: PointerEvent) => {
    if (!Number.isFinite(G.state.duration) || G.state.duration <= 0) return;
    if (G.waveformMode !== "waveform" || G.waveformFollowMode !== "wave-moves") return;

    e.preventDefault();
    e.stopPropagation();
    G.isDraggingPlayhead = true;
    G.dragStartX = e.clientX;
    G.dragStartTime = DOM.player.currentTime;
    DOM.playhead.setPointerCapture(e.pointerId);
    DOM.playhead.style.cursor = "grabbing";
  });

  DOM.playhead.addEventListener("pointermove", (e: PointerEvent) => {
    if (!G.isDraggingPlayhead || !Number.isFinite(G.state.duration)) return;

    const rect = DOM.timelineTrack.getBoundingClientRect();
    const style = getComputedStyle(DOM.timelineTrack);
    const padL = parseFloat(style.paddingLeft || "0");
    const padR = parseFloat(style.paddingRight || "0");
    const innerW = Math.max(1, rect.width - padL - padR);

    let x = clamp(e.clientX - rect.left - padL, 0, innerW);

    const pct = (x / innerW) * 100;
    DOM.playhead.style.left = pct + '%';

    let nextTime: number;
    if (G.waveformMode === "waveform" && G.glEngine && DOM.waveformCanvas && G.state.duration) {
      const PPS = G.glEngine.totalBins / G.state.duration;
      const cw = DOM.waveformCanvas.width;
      const visStart = G.glEngine.cameraX / G.glEngine.zoom / PPS;
      const visEnd = (G.glEngine.cameraX + cw) / G.glEngine.zoom / PPS;
      nextTime = visStart + (x / innerW) * (visEnd - visStart);
    } else {
      nextTime = (x / innerW) * G.state.duration;
    }

    DOM.player.currentTime = clamp(snapTimeToFrame(nextTime), 0, G.state.duration);
    G.state.currentTime = DOM.player.currentTime;
    updateTimecode();
    updateRulerScrubPosition();
    updateRulerTimeBox();
  });

  DOM.playhead.addEventListener("pointerup", (e: PointerEvent) => {
    if (!G.isDraggingPlayhead) return;
    G.isDraggingPlayhead = false;
    DOM.playhead.style.cursor = "";

    const rect = DOM.timelineTrack.getBoundingClientRect();
    const style = getComputedStyle(DOM.timelineTrack);
    const padL = parseFloat(style.paddingLeft || "0");
    const padR = parseFloat(style.paddingRight || "0");
    const innerW = Math.max(1, rect.width - padL - padR);
    const x = clamp(e.clientX - rect.left - padL, 0, innerW);

    G.customAnchorRatio = clamp(x / innerW, 0, 1);

    try { DOM.player.pause(); } catch {}

    updateTimelineLight();
  });

  DOM.playhead.addEventListener("pointercancel", () => {
    G.isDraggingPlayhead = false;
    DOM.playhead.style.cursor = "";
  });

  DOM.addTagBtn.addEventListener("click", addNewTag);
  addTagBtnWaveform?.addEventListener('click', addNewTag);
  DOM.speedDownBtn.addEventListener("click", () => changeSpeedByStep("down"));
  DOM.speedUpBtn.addEventListener("click", () => changeSpeedByStep("up"));

  DOM.volumeIconBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if ((e as MouseEvent).detail === 2) {
      if (G.state.volume === 0) {
        const newVol = (G.previousVolume > 0) ? G.previousVolume : 10;
        setVolume(newVol);
      } else {
        G.previousVolume = G.state.volume;
        setVolume(0);
      }
      DOM.volumePopup.classList.remove("show");
      return;
    }
    DOM.volumePopup.classList.toggle("show");
  });

  document.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    if (!DOM.volumePopup.contains(target) && target !== DOM.volumeIconBtn) {
      DOM.volumePopup.classList.remove("show");
    }
  });

  DOM.volumeSliderVertical.addEventListener("input", (e) => {
    const val = parseInt((e.target as HTMLInputElement).value, 10);
    setVolume(val);
  });

  setVolume(G.state.volume);

  DOM.player.addEventListener("volumechange", () => {
    const vol = Math.round(DOM.player.volume * 100);
    setVolume(vol);
  });

  DOM.player.addEventListener("play", () => {
    G.state.isPlaying = true;
    updatePlayButton();
    if (G.waveformMode === 'waveform') startWaveformRAF();
  });

  DOM.player.addEventListener("pause", () => {
    G.state.isPlaying = false;
    updatePlayButton();
    stopWaveformRAF();
    updateTimelineLight();
  });

  DOM.player.addEventListener("ended", () => {
    stopWaveformRAF();
    updateTimelineLight();
  });

  DOM.player.addEventListener("timeupdate", updateTimelineLight);
  DOM.player.addEventListener("seeking", updateTimelineLight);
  DOM.player.addEventListener("seeked", updateTimelineLight);

  DOM.player.addEventListener("loadedmetadata", () => {
    G.state.duration = DOM.player.duration;
    updateTimelineLight();
    renderTimelineBlocks();
    renderRuler();
  });

  DOM.player.addEventListener("loadstart", () => { showProgressBar(); syncExecutionLock(); });
  DOM.player.addEventListener("progress", () => { updateLoadingFromBuffered(); });
  DOM.player.addEventListener("waiting", () => { showProgressBar(); syncExecutionLock(); });
  DOM.player.addEventListener("loadeddata", () => { hideProgressBar(); syncExecutionLock(); });
  DOM.player.addEventListener("canplay", () => { syncExecutionLock(); });
  DOM.player.addEventListener("canplaythrough", () => {
    setLoadingProgress(100);
    window.setTimeout(() => { hideProgressBar(); syncExecutionLock(); }, 200);
  });
  DOM.player.addEventListener("error", () => { hideProgressBar(); syncExecutionLock(); });
  DOM.player.addEventListener("loadedmetadata", syncAudioOnlyUI);
  DOM.player.addEventListener("emptied", syncAudioOnlyUI);

  DOM.timelineTrack.addEventListener("contextmenu", (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest(".timeline-block")) return;
    showTimelineTagContextMenu(e);
  });

  document.addEventListener("click", hideContextMenu);

  DOM.modalClose?.addEventListener("click", closeAnnotateModal);
  DOM.btnCancel?.addEventListener("click", closeAnnotateModal);
  DOM.btnSave?.addEventListener("click", saveAnnotation);
  document.getElementById('btnOcr')?.addEventListener('click', () => {
    if (!G.state.currentAnnotatingSegmentId) return;
    startOcrCapture();
  });
  DOM.annotateText?.addEventListener("pointerdown", () => { setAnnotateEditMode(true); });
  DOM.annotateText?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    if (e.shiftKey) return; // Shift+Enter = quebra de linha normal (comportamento padrão do textarea)
    e.preventDefault();
    saveAnnotation();
  });
  DOM.annotateModal?.addEventListener("pointerdown", (e) => {
    const ta = DOM.annotateText;
    if (!ta) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target !== ta && !target.closest("#annotateText")) {
      setAnnotateEditMode(false);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (!DOM.annotateModal?.classList.contains("show")) return;
    if (G.annotateEditMode) return;
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "ArrowUp") navigateNoteHistory("up");
    else navigateNoteHistory("down");
  }, true);

  /* ═══════════════════════════════════════════════════════════
     KEYDOWN DO MODAL DE EDIÇÃO — handler isolado e prioritário
     ═══════════════════════════════════════════════════════════ */
  document.addEventListener("keydown", (e) => {
    if (!timeEditModalOpen()) return;

    /* Espaço = Play/Pause no preview SEMPRE, mesmo em inputs */
    if (e.code === "Space") {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation(); // ← impede o segundo handler de executar
      previewTogglePlay();
      return;
    }

    const ae = document.activeElement as HTMLElement | null;
    const isTyping = ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT");
    if (isTyping) return;

    if (e.key === "ArrowLeft") {
      e.preventDefault(); e.stopPropagation();
      previewNavigateByModifiers("back", { shiftKey: e.shiftKey, ctrlKey: e.ctrlKey });
      return;
    }
    if (e.key === "ArrowRight") {
      e.preventDefault(); e.stopPropagation();
      previewNavigateByModifiers("forward", { shiftKey: e.shiftKey, ctrlKey: e.ctrlKey });
      return;
    }
    if (e.key.toLowerCase() === "i") {
      e.preventDefault(); e.stopPropagation();
      document.getElementById("teSetInBtn")?.click();
      return;
    }
    if (e.key.toLowerCase() === "f") {
      e.preventDefault(); e.stopPropagation();
      document.getElementById("teSetOutBtn")?.click();
      return;
    }
  }, true);

  DOM.tagModalClose?.addEventListener("click", closeTagConfigModal);
  DOM.tagModalCancel?.addEventListener("click", closeTagConfigModal);
  DOM.tagModalSave?.addEventListener("click", saveTagConfig);
  DOM.tagNameInput?.addEventListener("keydown", (e) => { if (e.key === "Enter") saveTagConfig(); });
  DOM.tagHotkeyInput?.addEventListener("keydown", (e) => { if (e.key === "Enter") saveTagConfig(); });
 
  document.getElementById('tagHotkeyCaptureBtn')?.addEventListener('click', () => startTagHotkeyCapture());
  
  DOM.seekModalClose?.addEventListener("click", closeSeekConfigModal);
  DOM.seekModalCancel?.addEventListener("click", closeSeekConfigModal);
  DOM.seekModalSave?.addEventListener("click", saveSeekConfig);
  DOM.seekBackSeconds?.addEventListener("keydown", (e) => { if (e.key === "Enter") saveSeekConfig(); });
  DOM.seekNextSeconds?.addEventListener("keydown", (e) => { if (e.key === "Enter") saveSeekConfig(); });

  DOM.timeEditTagSelect?.addEventListener("change", () => {
    if (!DOM.timeOutGroup || !DOM.timeOutInput || !DOM.timeInInput) return;
    const seg = G.state.segments.find((s) => s.id === G.currentEditingTimeSegmentId);
    if (!seg) return;
    const cfg = G.state.tags.find((t) => t.tag === DOM.timeEditTagSelect!.value);
    const isSingle = cfg?.type === "single";
    if (isSingle) {
      DOM.timeOutGroup.style.display = "none";
      const inMs = parseTimeToMs(DOM.timeInInput.value);
      if (inMs >= 0) DOM.timeOutInput.value = formatTimeMs(inMs / 1000);
      else DOM.timeOutInput.value = DOM.timeInInput.value;
    } else {
      DOM.timeOutGroup.style.display = "block";
      const outMs = Math.max(seg.out, seg.in);
      DOM.timeOutInput.value = formatTimeMs(outMs / 1000);
    }
  });

  DOM.timeEditModalClose?.addEventListener("click", closeTimeEditModal);
  DOM.btnTimeCancel?.addEventListener("click", closeTimeEditModal);
  DOM.btnTimeSave?.addEventListener("click", saveTimeEditModal);
  DOM.btnPrevPlay?.addEventListener("click", previewTogglePlay);

  /* Atualizar texto Play ↔ Pause no preview do modal */
  DOM.timeEditPreview?.addEventListener("play", () => {
    if (DOM.btnPrevPlay) DOM.btnPrevPlay.textContent = "Pause";
  });
  DOM.timeEditPreview?.addEventListener("pause", () => {
    if (DOM.btnPrevPlay) DOM.btnPrevPlay.textContent = "Play";
  });

  DOM.btnPrevBack?.addEventListener("click", () => previewSeek(-G.customSeekBackSeconds));
  DOM.btnPrevNext?.addEventListener("click", () => previewSeek(G.customSeekNextSeconds));
  document.getElementById("teFrameBackBtn")?.addEventListener("click", () => previewNavigateByModifiers("back"));
  document.getElementById("teFrameNextBtn")?.addEventListener("click", () => previewNavigateByModifiers("forward"));

  DOM.timeInInput?.addEventListener("keydown", (e) => { if (e.key === "Enter") saveTimeEditModal(); if (e.key === "Escape") closeTimeEditModal(); });
  DOM.timeOutInput?.addEventListener("keydown", (e) => { if (e.key === "Enter") saveTimeEditModal(); if (e.key === "Escape") closeTimeEditModal(); });

  setupKeyboardShortcuts();

  const syncNow = () => {
    G.state.currentTime = DOM.player.currentTime;
    updateTimecode();
    updatePlayheadPosition();
  };
  DOM.player.addEventListener("seeking", syncNow);
  DOM.player.addEventListener("seeked", syncNow);

  updateSpeedDisplay();

  zoomUpBtnHoriz.addEventListener('click', () => { setZoomMultiplier(G.zoomPowerMultiplier * 2); });
  zoomDownBtnHoriz.addEventListener('click', () => { setZoomMultiplier(G.zoomPowerMultiplier / 2); });
  updateZoomDisplay();

  const zoomUpBtn = document.getElementById('zoomUpBtn') as HTMLButtonElement | null;
  const zoomDownBtn = document.getElementById('zoomDownBtn') as HTMLButtonElement | null;
  const zoomValueDisplay = document.getElementById('zoomValueDisplay') as HTMLSpanElement | null;

  function updateVerticalZoomDisplay() {
    if (zoomValueDisplay) {
      zoomValueDisplay.textContent = G.verticalZoom.toFixed(2);
    }
  }

  if (zoomUpBtn && zoomDownBtn) {
    zoomUpBtn.addEventListener('click', () => {
      G.verticalZoom = Math.min(ZOOM_VERTICAL_MAX, G.verticalZoom + ZOOM_VERTICAL_STEP);
      G.waveformViewState.verticalZoom = G.verticalZoom;

      if (G.glEngine) {
        G.glEngine.updateVerticalZoom(G.verticalZoom);
        G.glEngine.render();
        renderRulerForWaveform();
        renderWaveformSegmentOverlay();
        updateRulerScrubPosition();
        updatePlayheadPosition();
        G.waveformViewState.zoom = G.glEngine.zoom;
        G.waveformViewState.cameraX = G.glEngine.cameraX;
        saveWaveformViewState();
      }

      updateVerticalZoomDisplay();
    });

    zoomDownBtn.addEventListener('click', () => {
      G.verticalZoom = Math.max(ZOOM_VERTICAL_MIN, G.verticalZoom - ZOOM_VERTICAL_STEP);
      G.waveformViewState.verticalZoom = G.verticalZoom;

      if (G.glEngine) {
        G.glEngine.updateVerticalZoom(G.verticalZoom);
        G.glEngine.render();
        renderRulerForWaveform();
        updateRulerScrubPosition();
        G.waveformViewState.zoom = G.glEngine.zoom;
        G.waveformViewState.cameraX = G.glEngine.cameraX;
        saveWaveformViewState();
      }

      updateVerticalZoomDisplay();
    });
  }

  updateVerticalZoomDisplay();

  /* ── Menu superior (dropdown actions) ── */
  document.querySelectorAll('.dropdown-content a[data-action]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      const action = (e.currentTarget as HTMLElement).dataset.action!;
      handleMenuAction(action);
    });
  });

  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (!target.closest('.dropdown')) {
      document.querySelectorAll('.dropdown.open').forEach(d => d.classList.remove('open'));
    }
  });

  document.querySelectorAll('.dropdown-trigger').forEach((trigger) => {
    trigger.addEventListener('click', (e) => {
      const dropdown = (e.currentTarget as HTMLElement).closest('.dropdown');
      if (!dropdown) return;
      const wasOpen = dropdown.classList.contains('open');
      document.querySelectorAll('.dropdown.open').forEach(d => d.classList.remove('open'));
      if (!wasOpen) dropdown.classList.add('open');
    });
  });

  setupShortcutsModal();
}

export function closeCurrentVideo() {
  const oldObjectUrl = G.currentObjectUrl;
  G.currentMediaOriginalPath = null;
  G.lastProbe = null;
  G.isLoadingVideo = false;
  G.currentObjectUrl = null;
  hardResetPlayer();
  hideProgressBar();
  hideVideoLoadingOverlay();
  try { DOM.player.pause(); } catch {}
  DOM.player.removeAttribute('src');
  DOM.player.load();
  if (oldObjectUrl) URL.revokeObjectURL(oldObjectUrl);
  syncDropHintUI();
  G.state.segments = [];
  G.state.currentSegmentId = null;
  G.state.duration = 0;
  G.state.currentTime = 0;
  G.state.isPlaying = false;
  DOM.fileInfo.textContent = '';
  clearHistory();
  renderSegmentsList();
  renderTimelineBlocks();
  renderTagsList();
  updatePlayButton();
  updateTimecode();
  updateTimelineLight();
  updatePlayheadPosition();
  syncExecutionLock();
  window.setTimeout(() => {
    hideProgressBar();
    hideVideoLoadingOverlay();
    syncExecutionLock();
  }, 0);
}

/* ═══════════════════════════════════════════════════════════
RESET GLOBAL — restaura atalhos, tags e preferências salvas
═══════════════════════════════════════════════════════════ */
async function resetAllSettings() {
  if (!await confirm('Tem certeza que deseja redefinir todas as configurações? Atalhos, tags e preferências serão restaurados.')) {
    return;
  }

  try {
    localStorage.clear();
  } catch {}

  // Restaura imediatamente os atalhos padrão e sincroniza os hints dos menus
  try {
    resetShortcuts();
  } catch {}

  console.log('[RESET] Configurações redefinidas. Recarregando aplicação...');

  window.setTimeout(() => {
    window.location.reload();
  }, 0);
}

/* ═══════════════════════════════════════════════════════════
OCR DIRETO NO SEGMENTO SELECIONADO
═══════════════════════════════════════════════════════════ */
async function ocrCaptureForCurrentSegment() {
  const segId = G.state.currentSegmentId;
  if (!segId) {
    alert('Selecione um segmento na linha do tempo primeiro.');
    return;
  }
  const seg = G.state.segments.find((s) => s.id === segId);
  if (!seg) return;

  const tagCfg = G.state.tags.find((t) => t.tag === seg.tag);
  if (!tagCfg) return;

  // Congela o frame para a captura
  try { DOM.player.pause(); } catch {}

  const ocrResult = await runOcrShortcutForTag(tagCfg, saveTagsToStorage);
  if (!ocrResult) return; // Esc ou seleção vazia = cancelamento explícito, não faz nada

  // Abre a caixa de anotações DO SEGMENTO SELECIONADO — mesmo se o OCR
  // rodou e não conseguiu ler nenhum texto, para a pessoa poder digitar
  // manualmente ali mesmo, sem precisar acionar outro atalho.
  openAnnotateModal(seg);

  // Coloca o texto do OCR na caixa, se houver (acrescenta se já existir texto)
  const text = ocrResult.text;
  const ta = DOM.annotateText;
  if (ta && text) {
    const base = (seg.notes || '').trim();
    ta.value = base ? `${base}\n${text}` : text;
    G.noteHistoryDraft = ta.value;
    G.noteHistoryIndex = -1;
    const end = ta.value.length;
    ta.setSelectionRange(end, end);
  }
}

function handleMenuAction(action: string) {
  switch (action) {
    case 'openVideo': loadVideo(); break;
    case 'closeVideo':
  closeCurrentVideo();
  break;
    
    case 'editTimes': {
      if (G.state.currentSegmentId) {
        const seg = G.state.segments.find(s => s.id === G.state.currentSegmentId);
        if (seg) openTimeEditModal(seg);
      }
      break;
    }
    case 'annotate': {
      if (G.state.currentSegmentId) {
        const seg = G.state.segments.find(s => s.id === G.state.currentSegmentId);
        if (seg) openAnnotateModal(seg);
      }
      break;
    }
    case 'toggleMerge': toggleMergeMode(); break;
    case 'toggleWaveform': toggleWaveformMode(); break;
    case 'pasteAnnot': openPasteAnnotModal(); break;
    case 'audioModels': openAudioModelsModal(); break;
    case 'editDefaultExportFormat': openDefaultFormatModal(); break;
    case 'shortcuts': openShortcutsModal(); break;
    case 'openLogs': menuOpenLogsFolder(); break;
    case 'exportLogs': menuExportLogs(); break;
    case 'resetSettings': void resetAllSettings(); break;
  }
}

async function menuOpenLogsFolder() {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/tauri');
      await invoke('open_logs_folder');
    } catch (e) {
      console.error('Falha ao abrir pasta de logs:', e);
    }
  } else {
    console.log('[Placeholder] Abrir pasta de logs');
  }
}

async function menuExportLogs() {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/tauri');
      const path = await invoke<string>('export_logs');
      alert(`Logs exportados para: ${path}`);
    } catch (e) {
      console.error('Falha ao exportar logs:', e);
    }
  } else {
    console.log('[Placeholder] Exportar logs');
  }
}

export function setupKeyboardShortcuts() {
  document.addEventListener("keydown", (e) => {
    // === PRIORIDADE 1: F1 sempre abre Central de Atalhos (exceto durante rebind) ===
    if (e.key === 'F1' && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
      if (isRebindingShortcuts()) return;
      e.preventDefault();
      openShortcutsModal();
      return;
    }

    // === PRIORIDADE 2: Se está rebindando, ignora tudo (exceto F1 acima) ===
    if (isRebindingShortcuts()) { return;}
    if (isTagHotkeyCapturing()) return;

    // === PRIORIDADE 3: Verificar atalhos globais customizáveis ANTES de tudo ===
    // Isso permite que o usuário sobrescreva comportamentos padrão
    const actionId = checkGlobalShortcut(e);
    if (actionId) {
      // Bloqueia se está digitando em input (exceto para atalhos específicos que queremos permitir)
      const ae = document.activeElement as HTMLElement | null;
      const isTyping = !!ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT");
      
      // Se está digitando, só permite atalhos que fazem sentido em campos (nenhum por enquanto)
      if (isTyping) {
        return; // Deixa o atalho passar para o campo de texto
      }

      e.preventDefault();
      e.stopPropagation();

      switch (actionId) {
        case 'playPause': togglePlay(); return;
        case 'frameBack': navigateTimelineByModifiers("back", { shiftKey: e.shiftKey, ctrlKey: e.ctrlKey }); return;
        case 'frameNext': navigateTimelineByModifiers("forward", { shiftKey: e.shiftKey, ctrlKey: e.ctrlKey }); return;
        case 'seekBack': seekBySeconds(-G.customSeekBackSeconds); return;
        case 'seekNext': seekBySeconds(G.customSeekNextSeconds); return;
        case 'speedUp': changeSpeedByStep("up"); return;
        case 'speedDown': changeSpeedByStep("down"); return;
        case 'editTimes': if (G.state.currentSegmentId) { const seg = G.state.segments.find(s => s.id === G.state.currentSegmentId); if (seg) openTimeEditModal(seg); } return;
        case 'annotate': if (G.state.currentSegmentId) { const seg = G.state.segments.find(s => s.id === G.state.currentSegmentId); if (seg) openAnnotateModal(seg); } return;
        case 'toggleMerge': toggleMergeMode(); return;
        case 'backspaceSeg': backspaceSelectedSegment(); return;
        case 'deleteSeg': if (G.state.currentSegmentId) removeSegment(G.state.currentSegmentId); return;
        case 'pasteAnnot': openPasteAnnotModal(); return;
        case 'audioModels': openAudioModelsModal(); return;
        case 'openVideo': loadVideo(); return;
        case 'toggleWaveform': toggleWaveformMode(); return;
        case 'exportSegments': exportSegments(); return;
        case 'copySegments': copySegmentsToClipboard(); return;
        case 'editDefaultExportFormat': openDefaultFormatModal(); return;
        case 'ocrCapture': ocrCaptureForCurrentSegment(); return;
        case 'undo': performUndo(); return;
        case 'redo': performRedo(); return;
        case 'shortcuts': openShortcutsModal(); return;
        case 'resetSettings': void resetAllSettings(); return;
        case 'closeVideo': closeCurrentVideo(); return;
      }
      return;
    }

    // === PRIORIDADE 4: Comportamentos padrão (fallback) ===
    const ae = document.activeElement as HTMLElement | null;
    const isTyping =
      !!ae &&
      (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT");

    if (timeEditModalOpen()) {
      return;
    }

    if (
      DOM.annotateModal?.classList.contains("show") &&
      (e.key === "ArrowUp" || e.key === "ArrowDown")
    ) {
      return;
    }

    const isAnnotateReadOnly = ae === DOM.annotateText && !!DOM.annotateText?.readOnly;
    if (isTyping && !isAnnotateReadOnly) return;
    if (shouldLockExecution()) return;

    if (handleTagHotkeys(e)) return;

    if (e.key === "Escape" && G.state.mergeMode) {
      e.preventDefault();
      toggleMergeMode();
      return;
    }

    switch (e.key.toLowerCase()) {
      case " ":
      case "space":
        e.preventDefault();
        togglePlay();
        break;

      case "backspace":
        e.preventDefault();
        backspaceSelectedSegment();
        break;

      case "delete":
        if (G.state.currentSegmentId) removeSegment(G.state.currentSegmentId);
        break;

      case "arrowleft":
        e.preventDefault();
        navigateTimelineByModifiers("back", {
          shiftKey: e.shiftKey,
          ctrlKey: e.ctrlKey,
        });
        break;

      case "arrowright":
        e.preventDefault();
        navigateTimelineByModifiers("forward", {
          shiftKey: e.shiftKey,
          ctrlKey: e.ctrlKey,
        });
        break;

      case "arrowup":
        e.preventDefault();
        if (e.shiftKey) {
          changeSpeedByStep("up");
        } else {
          moveSegmentSelection("up");
        }
        break;

      case "arrowdown":
        e.preventDefault();
        if (e.shiftKey) {
          changeSpeedByStep("down");
        } else {
          moveSegmentSelection("down");
        }
        break;
    }
  }, true);
}

/* ═══════════════════════════════════════════════════════════
   DRAG & DROP — BROWSER (processa vídeo + txt juntos)
   ═══════════════════════════════════════════════════════════ */
export function setupDragDrop() {
  const playerEl = document.querySelector(".video-container") as HTMLElement | null;
  if (!playerEl) return;
  playerEl.addEventListener("click", (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, textarea, select, a")) return;
    if (!DOM.player.src || playerEl.classList.contains("is-empty")) {
      void loadVideo();
    }
  });
  if (isTauriRuntime()) return;
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => e.preventDefault());
  const prevent = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
  const isMediaFile = (f: File) => {
    const t = (f.type || "").toLowerCase();
    if (t.startsWith("video/") || t.startsWith("audio/")) return true;
    const name = (f.name || "").toLowerCase();
    return /\.(mp4|mov|m4v|webm|mkv|mp3|wav|m4a|aac|flac|ogg|opus)$/i.test(name);
  };
  const isAnnotationFile = (f: File) => {
    return (f.name || "").toLowerCase().endsWith('.txt');
  };

  playerEl.addEventListener("dragenter", (e) => { prevent(e); playerEl.classList.add("drag-active"); });
  playerEl.addEventListener("dragover", (e) => { prevent(e); const de = e as DragEvent; if (de.dataTransfer) de.dataTransfer.dropEffect = "copy"; playerEl.classList.add("drag-active"); });
  playerEl.addEventListener("dragleave", (e) => { prevent(e); playerEl.classList.remove("drag-active"); });

  playerEl.addEventListener("drop", async (e) => {
    prevent(e);
    playerEl.classList.remove("drag-active");
    const de = e as DragEvent;

    const files: File[] = [];
    if (de.dataTransfer?.files) {
      for (let i = 0; i < de.dataTransfer.files.length; i++) files.push(de.dataTransfer.files[i]);
    } else if (de.dataTransfer?.items) {
      for (let i = 0; i < de.dataTransfer.items.length; i++) {
        const f = de.dataTransfer.items[i].getAsFile();
        if (f) files.push(f);
      }
    }
    if (!files.length) return;

    const txts = files.filter(isAnnotationFile);
    const medias = files.filter(isMediaFile);
    const invalids = files.filter(f => !isAnnotationFile(f) && !isMediaFile(f));

    if (txts.length > 0) {
      const texts = await Promise.all(txts.map(t => t.text()));
      G.pendingTxtImport = texts.join('\n\n');
    }

    for (const inv of invalids) {
      const ext = getFileExtension(inv.name) || "desconhecido";
      alert(`Formato ${ext.toUpperCase()} não aceito.`);
    }

    if (medias.length > 0) {
      const video = medias[0];
      if (G.currentObjectUrl) URL.revokeObjectURL(G.currentObjectUrl);
      G.currentObjectUrl = URL.createObjectURL(video);
      resetAfterLoad(video.name);
      setVideoSrc(G.currentObjectUrl);
    } else if (txts.length > 0 && !medias.length) {
      if (G.pendingTxtImport) {
        importAnnotationsFromText(G.pendingTxtImport);
        G.pendingTxtImport = null;
      }
    }
  });
}

/* ═══════════════════════════════════════════════════════════
   TAURI FILE DROP (processa vídeo + txt juntos)
   ═══════════════════════════════════════════════════════════ */
export async function setupTauriFileDrop() {
  if (!isTauriRuntime()) return;
  const { appWindow } = await import("@tauri-apps/api/window");
  const vc = document.querySelector(".video-container") as HTMLElement | null;
  const mediaExts = ['mp4','mov','m4v','webm','mkv','mp3','wav','m4a','aac','flac','ogg','opus','avi'];

  await appWindow.onFileDropEvent(async (event) => {
    if (event.payload.type === "hover") { vc?.classList.add("drag-active"); return; }
    if (event.payload.type === "cancel") { vc?.classList.remove("drag-active"); return; }
    vc?.classList.remove("drag-active");

    const paths = event.payload.paths ?? [];
    if (!paths.length) return;

    const txts: string[] = [];
    const medias: string[] = [];
    const invalids: string[] = [];

    for (const p of paths) {
      if (p.toLowerCase().endsWith('.txt')) {
        txts.push(p);
      } else {
        const ext = getFileExtension(p);
        if (ext && mediaExts.includes(ext)) {
          medias.push(p);
        } else {
          invalids.push(p);
        }
      }
    }

    if (txts.length > 0) {
      const { readTextFile } = await import("@tauri-apps/api/fs");
      const texts = await Promise.all(txts.map(p => readTextFile(p)));
      G.pendingTxtImport = texts.join('\n\n');
    }

    for (const inv of invalids) {
      const ext = getFileExtension(inv) || "desconhecido";
      alert(`Formato ${ext.toUpperCase()} não aceito.`);
    }

    if (medias.length > 0) {
      await loadVideo(medias);
    } else if (txts.length > 0 && !medias.length) {
      if (G.pendingTxtImport) {
        importAnnotationsFromText(G.pendingTxtImport);
        G.pendingTxtImport = null;
      }
    }
  });
}

export function setupRulerScrub() {
  const ruler = document.querySelector(".timeline-ruler") as HTMLDivElement | null;
  if (!ruler) return;

  let scrub = ruler.querySelector(".ruler-scrub") as HTMLDivElement | null;
  let label = ruler.querySelector(".ruler-scrub-label") as HTMLDivElement | null;

  if (!scrub) {
    scrub = document.createElement("div");
    scrub.className = "ruler-scrub";
    ruler.appendChild(scrub);
  }

  let dot = scrub.querySelector(".ruler-dot") as HTMLDivElement | null;
  if (!dot) {
    dot = document.createElement("div");
    dot.className = "ruler-dot";
    scrub.appendChild(dot);
  }

  if (!label) {
    label = document.createElement("div");
    label.className = "ruler-scrub-label";
    ruler.appendChild(label);
  }

  scrub.style.display = "block";
  label.style.display = "none";

  let dragging = false;

  const setTooltipAtClientX = (clientX: number): number => {
    const rect = ruler.getBoundingClientRect();
    const x = clamp(clientX - rect.left, 0, rect.width);

    let t: number;
    if (G.waveformMode === "waveform" && G.glEngine && DOM.waveformCanvas && G.state.duration) {
      const PPS = G.glEngine.totalBins / G.state.duration;
      const canvasWidth = DOM.waveformCanvas.width;
      const visibleStartSec = G.glEngine.cameraX / G.glEngine.zoom / PPS;
      const visibleEndSec = (G.glEngine.cameraX + canvasWidth) / G.glEngine.zoom / PPS;
      t = visibleStartSec + (x / rect.width) * (visibleEndSec - visibleStartSec);
    } else {
      t = (x / rect.width) * G.state.duration;
    }

    t = snapTimeToFrame(t);

    label!.style.left = `${x}px`;
    label!.textContent = formatTimeMs(t);

    const half = (label!.offsetWidth || 80) / 2;
    if (x < half) label!.style.transform = "translateX(0)";
    else if (x > rect.width - half) label!.style.transform = "translateX(-100%)";
    else label!.style.transform = "translateX(-50%)";

    return t;
  };

  const hideTooltip = () => {
    label!.style.display = "none";
    label!.dataset.copied = "0";
  };

  ruler.addEventListener("pointerdown", (e: PointerEvent) => {
    if (!Number.isFinite(G.state.duration) || G.state.duration <= 0) return;
    dragging = true;
    ruler.setPointerCapture(e.pointerId);
    label!.style.display = "block";
    const t = setTooltipAtClientX(e.clientX);

    try { DOM.player.pause(); } catch {}

    setPlayerTimeSnapped(t);
  });

  ruler.addEventListener("pointermove", (e: PointerEvent) => {
    if (!dragging) return;
    const t = setTooltipAtClientX(e.clientX);
    setPlayerTimeSnapped(t);
  });

  const endDrag = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    const t = setTooltipAtClientX(e.clientX);
    setPlayerTimeSnapped(t);
    hideTooltip();
    G.state.currentTime = DOM.player.currentTime;
    updateRulerScrubPosition();
  };

  ruler.addEventListener("pointerup", endDrag);
  ruler.addEventListener("pointercancel", endDrag);

  ruler.addEventListener("wheel", (e: WheelEvent) => {
    handleTimelineWheelNavigation(e);
  }, { passive: false });

  updateRulerScrubPosition();
  hideTooltip();
}

export function setupPatternDetectUI() {
  DOM.tabAudioModels?.addEventListener('click', () => activateModelsTab('audio'));
  DOM.tabBlackDetect?.addEventListener('click', () => activateModelsTab('black'));
  DOM.tabSilenceDetect?.addEventListener('click', () => activateModelsTab('silence'));
  DOM.tabSceneDetect?.addEventListener('click', () => activateModelsTab('scene'));

  setupRangeToggle('audioModelSelectRange', 'audioModelRangeInputs');
  setupRangeToggle('blackDetectSelectRange', 'blackDetectRangeInputs');
  setupRangeToggle('silenceSelectRange', 'silenceRangeInputs');
  setupRangeToggle('sceneSelectRange', 'sceneRangeInputs');

  setupHHMMSSMask('audioModelFromSec');
  setupHHMMSSMask('audioModelToSec');
  setupHHMMSSMask('blackDetectFromSec');
  setupHHMMSSMask('blackDetectToSec');
  setupHHMMSSMask('silenceFromSec');
  setupHHMMSSMask('silenceToSec');
  setupHHMMSSMask('sceneFromSec');
  setupHHMMSSMask('sceneToSec');

  // Duração mínima do bloco: formata ao sair do campo
  const sceneMinBlockDuration = document.getElementById('sceneMinBlockDuration') as HTMLInputElement | null;
  if (sceneMinBlockDuration) {
    sceneMinBlockDuration.addEventListener('blur', () => {
      const sec = parseHHMMSSToSeconds(sceneMinBlockDuration.value);
      sceneMinBlockDuration.value = sec > 0 ? formatTimeMs(sec) : '';
    });
  }

  document.querySelectorAll('.time-now-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const targetId = (e.currentTarget as HTMLElement).dataset.target;
      if (!targetId) return;
      const input = document.getElementById(targetId) as HTMLInputElement | null;
      if (input) {
        input.value = formatSecondsToHHMMSS(G.state.currentTime);
        input.dispatchEvent(new Event('blur'));
      }
    });
  });

  DOM.blackDetectRunBtn?.addEventListener('click', async () => {
    await runBlackDetection();
  });

  DOM.silenceDetectRunBtn?.addEventListener('click', async () => {
    await runSilenceDetection();
  });

  // ── MODO RÁPIDO: ajusta sensibilidade padrão ────────────────
  const sceneFastModeEl = document.getElementById('sceneFastMode') as HTMLInputElement | null;
  const sceneMinChangeEl = document.getElementById('sceneMinChange') as HTMLInputElement | null;
  
  if (sceneFastModeEl && sceneMinChangeEl) {
    // Só ajusta automaticamente se o usuário ainda não tiver mexido
    // manualmente no campo de sensibilidade desde o último toggle.
    let userEditedManually = false;
  
    sceneMinChangeEl.addEventListener('input', () => {
      userEditedManually = true;
    });
  
    sceneFastModeEl.addEventListener('change', () => {
      if (sceneFastModeEl.checked) {
        // Modo rápido ligado → sugere 0.60 (só se o usuário não editou)
        if (!userEditedManually || sceneMinChangeEl.value === '0.30' || sceneMinChangeEl.value === '0.3') {
          sceneMinChangeEl.value = '0.60';
        }
        userEditedManually = false;
      } else {
        // Modo rápido desligado → volta para 0.30 (só se o usuário não editou)
        if (!userEditedManually || sceneMinChangeEl.value === '0.60' || sceneMinChangeEl.value === '0.6') {
          sceneMinChangeEl.value = '0.30';
        }
        userEditedManually = false;
      }
    });
  }

  DOM.sceneDetectRunBtn?.addEventListener('click', async () => {
    await runSceneDetection();
  });

  DOM.invertDetectedMarksBtn?.addEventListener('click', () => {
    invertByTag(G.lastDetectionTags.black || DOM.blackDetectTagSelect?.value || 'BLOCO', DOM.blackDetectLog);
  });

  DOM.invertDetectedMarksBtnSilence?.addEventListener('click', () => {
    invertByTag(G.lastDetectionTags.silence || DOM.silenceDetectTagSelect?.value || 'BLOCO', DOM.silenceDetectLog);
  });

  DOM.invertDetectedMarksBtnScene?.addEventListener('click', () => {
    invertByTag(G.lastDetectionTags.scene || DOM.sceneDetectTagSelect?.value || 'BLOCO', DOM.sceneDetectLog);
  });

  DOM.invertDetectedMarksBtnAudio?.addEventListener('click', () => {
    invertByTag(G.lastDetectionTags.audio || 'BLOCO', DOM.audioModelLog);
  });

  DOM.blackDetectCloseBtn?.addEventListener('click', closeAudioModelsModal);
  DOM.silenceDetectCloseBtn?.addEventListener('click', closeAudioModelsModal);
  DOM.sceneDetectCloseBtn?.addEventListener('click', closeAudioModelsModal);
}

export function setupAudioModelsUI() {
  if (!DOM.modelsBtn || !DOM.audioModelsModal) return;

  DOM.modelsBtn.addEventListener('click', async () => {
    if (!DOM.audioModelsModal) return;
    await refreshModelsListUI();
    fillAudioModelTagOptions();
    fillDetectionTagOptions();
    activateModelsTab('audio');
    DOM.audioModelsModal?.classList.add('show');
  });

  DOM.audioModelsModalClose?.addEventListener('click', closeAudioModelsModal);
  DOM.audioModelsCloseBtn?.addEventListener('click', closeAudioModelsModal);

  DOM.audioModelPickBtn?.addEventListener('click', pickAudioModelSourceFile);
  DOM.audioModelSaveBtn?.addEventListener('click', () => void saveNewAudioModelFromDraft());
  DOM.audioModelClearDraftBtn?.addEventListener('click', clearAudioModelDraftUI);
  DOM.audioModelApplyBtn?.addEventListener('click', () => void applySelectedModelToCurrentVideo());
  DOM.audioModelDeleteBtn?.addEventListener('click', () => void deleteSelectedModel());
  DOM.audioModelEditBtn?.addEventListener('click', loadSelectedModelIntoForm);

  DOM.audioModelSelect?.addEventListener('change', async () => {
    if (!isTauriRuntime()) return;
    const [pathApi, fsApi] = await Promise.all([
      import('@tauri-apps/api/path'),
      import('@tauri-apps/api/fs'),
    ]);
    const model = await getSelectedModel(pathApi, fsApi);
    updateModelInfoUI(model ?? null);
  });
}

export function setupRangeToggle(checkboxId: string, containerId: string) {
  const cb = document.getElementById(checkboxId) as HTMLInputElement | null;
  const container = document.getElementById(containerId) as HTMLDivElement | null;
  if (!cb || !container) return;
  cb.addEventListener('change', () => {
    container.hidden = !cb.checked;
  });
}

export function setupHHMMSSMask(inputId: string) {
  const el = document.getElementById(inputId) as HTMLInputElement | null;
  if (!el) return;
  el.addEventListener("input", (e) => {
    let v = (e.target as HTMLInputElement).value.replace(/[^0-9]/g, "");
    if (v.length > 6) v = v.slice(0, 6);
    let formatted = v;
    if (v.length >= 5) {
      formatted = `${v.slice(0, v.length - 4)}:${v.slice(-4, -2)}:${v.slice(-2)}`;
    } else if (v.length >= 3) {
      formatted = `${v.slice(0, v.length - 2)}:${v.slice(-2)}`;
    }
    (e.target as HTMLInputElement).value = formatted;
  });
  el.addEventListener("blur", () => {
    const sec = parseHHMMSSToSeconds(el.value);
    el.value = formatSecondsToHHMMSS(sec);
  });
}

export function matchHotkey(e: KeyboardEvent, hotkey: string) {
  const h = normalizeHotkey(hotkey);
  if (!h) return false;
  const pressed = formatKey(e);
  if (!pressed) return false;
  return normalizeHotkey(pressed) === h;
}

/* ═══════════════════════════════════════════════════════════
UNDO / REDO
═══════════════════════════════════════════════════════════ */
function performUndo() {
  if (undo()) {
    renderSegmentsList();
    renderTimelineBlocks();
    renderTagsList();
    if (G.waveformMode === 'waveform') {
      renderWaveformSegmentOverlay();
    }
    updateTimelineLight();
    console.log('[UNDO] Desfeito.');
  }
}

function performRedo() {
  if (redo()) {
    renderSegmentsList();
    renderTimelineBlocks();
    renderTagsList();
    if (G.waveformMode === 'waveform') {
      renderWaveformSegmentOverlay();
    }
    updateTimelineLight();
    console.log('[REDO] Refeito.');
  }
}

export function handleTagHotkeys(e: KeyboardEvent) {
  if (e.ctrlKey || e.altKey || e.metaKey) return false;
  const tagsEnabled = G.state.tags.filter((t) => t.enabled);
  for (const cfg of tagsEnabled) {
    if (matchHotkey(e, cfg.hotkey)) {
      e.preventDefault();
      void toggleTagSegment(cfg.tag).then(() => {
        renderTagsList();
      });
      return true;
    }
  }
  return false;
}

function timeEditModalOpen() {
  return !!DOM.timeEditModal?.classList.contains("show");
}

function snapTimeToFrame(timeSec: number): number {
  const step = getFrameStepSeconds();
  if (!Number.isFinite(step) || step <= 0) return Math.max(0, timeSec);
  const snapped = Math.round(timeSec / step) * step;
  return Math.max(0, snapped);
}

function getFrameStepSeconds(): number {
  const fps = Number.isFinite(G.detectedVideoFps) && G.detectedVideoFps > 0 ? G.detectedVideoFps : 30;
  return 1 / fps;
}

import { updateLoadingFromBuffered, syncAudioOnlyUI, setPlayerTimeSnapped, getFrameStepSeconds as gfs } from '../player/index.js';
import { parseTimeToMs } from '../utils/time.js';
import type { FfprobeOutput, FfprobeStream } from '../tauri-types.js';