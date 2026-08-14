export function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Elemento não encontrado: #${id}`);
  return el as T;
}

export interface DomRefs {
  fileInfo: HTMLSpanElement;
  player: HTMLVideoElement;
  playBtnLarge: HTMLDivElement;
  speedBadge: HTMLDivElement;
  segmentsList: HTMLDivElement;
  segmentCount: HTMLSpanElement;
  exportBtn: HTMLButtonElement;
  clearBtn: HTMLButtonElement;
  copyBtn: HTMLButtonElement;
  tagsList: HTMLDivElement;
  addTagBtn: HTMLButtonElement;
  timelineTrack: HTMLDivElement;
  videoTrack: HTMLDivElement;
  playhead: HTMLDivElement;
  timelineDuration: HTMLSpanElement;
  timelineRuler: HTMLDivElement | null;
  playBtn: HTMLButtonElement;
  frameBackBtn: HTMLButtonElement;
  frameNextBtn: HTMLButtonElement;
  seekBackBtn: HTMLButtonElement;
  seekNextBtn: HTMLButtonElement;
  loadBtn: HTMLButtonElement | null;
  volumeIconBtn: HTMLButtonElement;
  volumePopup: HTMLDivElement;
  volumeSliderVertical: HTMLInputElement;
  volumePercent: HTMLSpanElement;
  speedDownBtn: HTMLButtonElement;
  speedUpBtn: HTMLButtonElement;
  speedValueDisplay: HTMLSpanElement;
  timecodeDisplay: HTMLSpanElement;
  contextMenu: HTMLDivElement | null;
  annotateModal: HTMLDivElement | null;
  annotateText: HTMLTextAreaElement | null;
  modalClose: HTMLSpanElement | null;
  btnSave: HTMLButtonElement | null;
  btnCancel: HTMLButtonElement | null;
  tagConfigModal: HTMLDivElement | null;
  tagModalClose: HTMLSpanElement | null;
  tagModalTitle: HTMLHeadingElement | null;
  tagNameInput: HTMLInputElement | null;
  tagHotkeyInput: HTMLInputElement | null;
  tagTypeSelect: HTMLSelectElement | null;
  tagModalSave: HTMLButtonElement | null;
  tagModalCancel: HTMLButtonElement | null;
  tagOcrAuto: HTMLInputElement | null;
  tagOcrManual: HTMLInputElement | null;
  tagOcrRedefineBtn: HTMLButtonElement | null;
  seekConfigModal: HTMLDivElement | null;
  seekModalClose: HTMLSpanElement | null;
  seekBackSeconds: HTMLInputElement | null;
  seekNextSeconds: HTMLInputElement | null;
  seekModalSave: HTMLButtonElement | null;
  seekModalCancel: HTMLButtonElement | null;
  rulerConfigModal: HTMLDivElement | null;
  rulerModalClose: HTMLSpanElement | null;
  rulerStepMinutesInput: HTMLInputElement | null;
  rulerModalSave: HTMLButtonElement | null;
  rulerModalCancel: HTMLButtonElement | null;
  loadingBar: HTMLDivElement | null;
  loadingBarProgress: HTMLDivElement | null;
  loadingBarText: HTMLSpanElement | null;
  audioOnlyIcon: HTMLDivElement | null;
  timeEditModal: HTMLDivElement | null;
  timeEditModalClose: HTMLSpanElement | null;
  timeEditTagSelect: HTMLSelectElement | null;
  timeInInput: HTMLInputElement | null;
  timeOutInput: HTMLInputElement | null;
  timeOutGroup: HTMLDivElement | null;
  btnTimeSave: HTMLButtonElement | null;
  btnTimeCancel: HTMLButtonElement | null;
  timeEditPreview: HTMLVideoElement | null;
  btnPrevPlay: HTMLButtonElement | null;
  btnPrevBack: HTMLButtonElement | null;
  btnPrevNext: HTMLButtonElement | null;
  timeEditPrevTc: HTMLSpanElement | null;
  modelsBtn: HTMLButtonElement | null;
  audioModelsModal: HTMLDivElement | null;
  audioModelsModalClose: HTMLSpanElement | null;
  audioModelsCloseBtn: HTMLButtonElement | null;
  audioModelPickBtn: HTMLButtonElement | null;
  audioModelPickedLabel: HTMLDivElement | null;
  audioModelNameInput: HTMLInputElement | null;
  audioModelTagSelect: HTMLSelectElement | null;
  audioModelAnchorSec: HTMLInputElement | null;
  audioModelAnchorStepSec: HTMLInputElement | null;
  audioModelThreshold: HTMLInputElement | null;
  audioModelMinDuration: HTMLInputElement | null;
  audioModelLongMode: HTMLSelectElement | null;
  audioModelSaveBtn: HTMLButtonElement | null;
  audioModelClearDraftBtn: HTMLButtonElement | null;
  audioModelSelect: HTMLSelectElement | null;
  audioModelInfo: HTMLDivElement | null;
  audioModelApplyBtn: HTMLButtonElement | null;
  audioModelDeleteBtn: HTMLButtonElement | null;
  audioModelEditBtn: HTMLButtonElement | null;
  audioModelLog: HTMLDivElement | null;
  invertDetectedMarksBtnAudio: HTMLButtonElement | null;
  tabAudioModels: HTMLButtonElement | null;
  tabBlackDetect: HTMLButtonElement | null;
  tabSilenceDetect: HTMLButtonElement | null;
  tabSceneDetect: HTMLButtonElement | null;
  panelAudioModels: HTMLDivElement | null;
  panelBlackDetect: HTMLDivElement | null;
  panelSilenceDetect: HTMLDivElement | null;
  panelSceneDetect: HTMLDivElement | null;
  blackDetectTagSelect: HTMLSelectElement | null;
  silenceDetectTagSelect: HTMLSelectElement | null;
  sceneDetectTagSelect: HTMLSelectElement | null;
  invertDetectedMarksBtn: HTMLButtonElement | null;
  invertDetectedMarksBtnSilence: HTMLButtonElement | null;
  invertDetectedMarksBtnScene: HTMLButtonElement | null;
  blackDetectMinDuration: HTMLInputElement | null;
  blackDetectPicThreshold: HTMLInputElement | null;
  blackDetectPixThreshold: HTMLInputElement | null;
  blackDetectRunBtn: HTMLButtonElement | null;
  blackDetectLog: HTMLDivElement | null;
  silenceThreshold: HTMLInputElement | null;
  silenceDuration: HTMLInputElement | null;
  silenceDetectMono: HTMLInputElement | null;
  silenceDetectRunBtn: HTMLButtonElement | null;
  silenceDetectLog: HTMLDivElement | null;
  sceneMinChange: HTMLInputElement | null;
  sceneDetectRunBtn: HTMLButtonElement | null;
  sceneDetectLog: HTMLDivElement | null;
  sceneIncludeLastSegment: HTMLInputElement | null;
  blackDetectCloseBtn: HTMLButtonElement | null;
  silenceDetectCloseBtn: HTMLButtonElement | null;
  sceneDetectCloseBtn: HTMLButtonElement | null;
  mergeBtn: HTMLButtonElement | null;
  importTxtBtn: HTMLButtonElement | null;
  pasteAnnotBtn: HTMLButtonElement | null;
  pasteAnnotModal: HTMLDivElement | null;
  pasteAnnotText: HTMLTextAreaElement | null;
  pasteAnnotClose: HTMLSpanElement | null;
  pasteAnnotImportBtn: HTMLButtonElement | null;
  pasteAnnotCancelBtn: HTMLButtonElement | null;
  waveformCanvas: HTMLCanvasElement | null;
  customLoadingOverlay: HTMLDivElement | null;
  waveformLoadingOverlay: HTMLDivElement | null;
  queueDrawer: HTMLDivElement | null;
  queueList: HTMLDivElement | null;
  queueToggleBtn: HTMLButtonElement | null;
  queueAddBtn: HTMLButtonElement | null;
  queueBadge: HTMLSpanElement | null;
  encodeChoiceModal: HTMLDivElement | null;
  encodeChoiceClose: HTMLSpanElement | null;
  encodeChoiceCancelBtn: HTMLButtonElement | null;
  encodeChoiceDummyBtn: HTMLButtonElement | null;
  encodeChoiceReencodeBtn: HTMLButtonElement | null;
  encodeQualitySelect: HTMLSelectElement | null;
  encodeEstimateText: HTMLDivElement | null;
  encodeProgressModal: HTMLDivElement | null;
  encodeProgressBar: HTMLDivElement | null;
  encodeProgressText: HTMLSpanElement | null;
  encodeCancelBtn: HTMLButtonElement | null;
  shortcutsModal: HTMLDivElement | null;
  shortcutsModalClose: HTMLSpanElement | null;
  shortcutsModalCancel: HTMLButtonElement | null;
}

export let DOM: DomRefs;

export let mainContainer: HTMLDivElement | null;
export let waveformTagsPanel: HTMLDivElement | null;
export let tagsListWaveform: HTMLDivElement | null;
export let addTagBtnWaveform: HTMLButtonElement | null;
export let zoomDownBtnHoriz: HTMLButtonElement;
export let zoomUpBtnHoriz: HTMLButtonElement;
export let zoomValueDisplayHoriz: HTMLSpanElement;
export let playerSectionEl: HTMLDivElement | null;
export let waveformToggleBtn: HTMLButtonElement | null;
export let waveformHost: HTMLDivElement | null;
export let waveformFollowModeBtn: HTMLButtonElement | null;

export function initDOM() {
  DOM = {
    fileInfo: $<HTMLSpanElement>("fileInfo"),
    player: $<HTMLVideoElement>("player"),
    playBtnLarge: $<HTMLDivElement>("playBtnLarge"),
    speedBadge: $<HTMLDivElement>("speedBadge"),
    segmentsList: $<HTMLDivElement>("segmentsList"),
    segmentCount: $<HTMLSpanElement>("segmentCount"),
    exportBtn: $<HTMLButtonElement>("exportBtn"),
    clearBtn: $<HTMLButtonElement>("clearBtn"),
    copyBtn: $<HTMLButtonElement>("copyBtn"),
    tagsList: $<HTMLDivElement>("tagsList"),
    addTagBtn: $<HTMLButtonElement>("addTagBtn"),
    timelineTrack: $<HTMLDivElement>("timelineTrack"),
    videoTrack: $<HTMLDivElement>("videoTrack"),
    playhead: $<HTMLDivElement>("playhead"),
    timelineDuration: $<HTMLSpanElement>("timelineDuration"),
    timelineRuler: document.querySelector(".timeline-ruler") as HTMLDivElement | null,
    playBtn: $<HTMLButtonElement>("playBtn"),
    frameBackBtn: $<HTMLButtonElement>("frameBackBtn"),
    frameNextBtn: $<HTMLButtonElement>("frameNextBtn"),
    seekBackBtn: $<HTMLButtonElement>("seekBackBtn"),
    seekNextBtn: $<HTMLButtonElement>("seekNextBtn"),
    loadBtn: document.getElementById("loadBtn") as HTMLButtonElement | null,
    volumeIconBtn: $<HTMLButtonElement>("volumeIconBtn"),
    volumePopup: $<HTMLDivElement>("volumePopup"),
    volumeSliderVertical: $<HTMLInputElement>("volumeSliderVertical"),
    volumePercent: $<HTMLSpanElement>("volumePercent"),
    speedDownBtn: $<HTMLButtonElement>("speedDownBtn"),
    speedUpBtn: $<HTMLButtonElement>("speedUpBtn"),
    speedValueDisplay: $<HTMLSpanElement>("speedValueDisplay"),
    timecodeDisplay: $<HTMLSpanElement>("timecodeDisplay"),
    contextMenu: document.getElementById("contextMenu") as HTMLDivElement | null,
    annotateModal: document.getElementById("annotateModal") as HTMLDivElement | null,
    annotateText: document.getElementById("annotateText") as HTMLTextAreaElement | null,
    modalClose: document.getElementById("modalClose") as HTMLSpanElement | null,
    btnSave: document.getElementById("btnSave") as HTMLButtonElement | null,
    btnCancel: document.getElementById("btnCancel") as HTMLButtonElement | null,
    tagConfigModal: document.getElementById("tagConfigModal") as HTMLDivElement | null,
    tagModalClose: document.getElementById("tagModalClose") as HTMLSpanElement | null,
    tagModalTitle: document.getElementById("tagModalTitle") as HTMLHeadingElement | null,
    tagNameInput: document.getElementById("tagNameInput") as HTMLInputElement | null,
    tagHotkeyInput: document.getElementById("tagHotkeyInput") as HTMLInputElement | null,
    tagTypeSelect: document.getElementById("tagTypeSelect") as HTMLSelectElement | null,
    tagModalSave: document.getElementById("tagModalSave") as HTMLButtonElement | null,
    tagModalCancel: document.getElementById("tagModalCancel") as HTMLButtonElement | null,
    tagOcrAuto: document.getElementById('tagOcrAuto') as HTMLInputElement | null,
    tagOcrManual: document.getElementById('tagOcrManual') as HTMLInputElement | null,
    tagOcrRedefineBtn: document.getElementById('tagOcrRedefineBtn') as HTMLButtonElement | null,
    seekConfigModal: document.getElementById("seekConfigModal") as HTMLDivElement | null,
    seekModalClose: document.getElementById("seekModalClose") as HTMLSpanElement | null,
    seekBackSeconds: document.getElementById("seekBackSeconds") as HTMLInputElement | null,
    seekNextSeconds: document.getElementById("seekNextSeconds") as HTMLInputElement | null,
    seekModalSave: document.getElementById("seekModalSave") as HTMLButtonElement | null,
    seekModalCancel: document.getElementById("seekModalCancel") as HTMLButtonElement | null,
    rulerConfigModal: document.getElementById("rulerConfigModal") as HTMLDivElement | null,
    rulerModalClose: document.getElementById("rulerModalClose") as HTMLSpanElement | null,
    rulerStepMinutesInput: document.getElementById("rulerStepMinutesInput") as HTMLInputElement | null,
    rulerModalSave: document.getElementById("rulerModalSave") as HTMLButtonElement | null,
    rulerModalCancel: document.getElementById("rulerModalCancel") as HTMLButtonElement | null,
    loadingBar: document.getElementById("loadingBar") as HTMLDivElement | null,
    loadingBarProgress: document.getElementById("loadingBarProgress") as HTMLDivElement | null,
    loadingBarText: document.getElementById("loadingBarText") as HTMLSpanElement | null,
    audioOnlyIcon: document.getElementById("audioOnlyIcon") as HTMLDivElement | null,
    timeEditModal: document.getElementById("timeEditModal") as HTMLDivElement | null,
    timeEditModalClose: document.getElementById("timeEditModalClose") as HTMLSpanElement | null,
    timeEditTagSelect: document.getElementById("timeEditTagSelect") as HTMLSelectElement | null,
    timeInInput: document.getElementById("timeInInput") as HTMLInputElement | null,
    timeOutInput: document.getElementById("timeOutInput") as HTMLInputElement | null,
    timeOutGroup: document.getElementById("timeOutGroup") as HTMLDivElement | null,
    btnTimeSave: document.getElementById("btnTimeSave") as HTMLButtonElement | null,
    btnTimeCancel: document.getElementById("btnTimeCancel") as HTMLButtonElement | null,
    timeEditPreview: document.getElementById("timeEditPreview") as HTMLVideoElement | null,
    btnPrevPlay: document.getElementById("btnPrevPlay") as HTMLButtonElement | null,
    btnPrevBack: document.getElementById("btnPrevBack") as HTMLButtonElement | null,
    btnPrevNext: document.getElementById("btnPrevNext") as HTMLButtonElement | null,
    timeEditPrevTc: document.getElementById("timeEditPrevTc") as HTMLSpanElement | null,
    modelsBtn: document.getElementById('modelsBtn') as HTMLButtonElement | null,
    audioModelsModal: document.getElementById('audioModelsModal') as HTMLDivElement | null,
    audioModelsModalClose: document.getElementById('audioModelsModalClose') as HTMLSpanElement | null,
    audioModelsCloseBtn: document.getElementById('audioModelsCloseBtn') as HTMLButtonElement | null,
    audioModelPickBtn: document.getElementById('audioModelPickBtn') as HTMLButtonElement | null,
    audioModelPickedLabel: document.getElementById('audioModelPickedLabel') as HTMLDivElement | null,
    audioModelNameInput: document.getElementById('audioModelNameInput') as HTMLInputElement | null,
    audioModelTagSelect: document.getElementById('audioModelTagSelect') as HTMLSelectElement | null,
    audioModelAnchorSec: document.getElementById('audioModelAnchorSec') as HTMLInputElement | null,
    audioModelAnchorStepSec: document.getElementById('audioModelAnchorStepSec') as HTMLInputElement | null,
    audioModelThreshold: document.getElementById('audioModelThreshold') as HTMLInputElement | null,
    audioModelMinDuration: document.getElementById('audioModelMinDuration') as HTMLInputElement | null,
    audioModelLongMode: document.getElementById('audioModelLongMode') as HTMLSelectElement | null,
    audioModelSaveBtn: document.getElementById('audioModelSaveBtn') as HTMLButtonElement | null,
    audioModelClearDraftBtn: document.getElementById('audioModelClearDraftBtn') as HTMLButtonElement | null,
    audioModelSelect: document.getElementById('audioModelSelect') as HTMLSelectElement | null,
    audioModelInfo: document.getElementById('audioModelInfo') as HTMLDivElement | null,
    audioModelApplyBtn: document.getElementById('audioModelApplyBtn') as HTMLButtonElement | null,
    audioModelDeleteBtn: document.getElementById('audioModelDeleteBtn') as HTMLButtonElement | null,
    audioModelEditBtn: document.getElementById('audioModelEditBtn') as HTMLButtonElement | null,
    audioModelLog: document.getElementById('audioModelLog') as HTMLDivElement | null,
    invertDetectedMarksBtnAudio: document.getElementById('invertDetectedMarksBtnAudio') as HTMLButtonElement | null,
    tabAudioModels: document.getElementById('tabAudioModels') as HTMLButtonElement | null,
    tabBlackDetect: document.getElementById('tabBlackDetect') as HTMLButtonElement | null,
    tabSilenceDetect: document.getElementById('tabSilenceDetect') as HTMLButtonElement | null,
    tabSceneDetect: document.getElementById('tabSceneDetect') as HTMLButtonElement | null,
    panelAudioModels: document.getElementById('panelAudioModels') as HTMLDivElement | null,
    panelBlackDetect: document.getElementById('panelBlackDetect') as HTMLDivElement | null,
    panelSilenceDetect: document.getElementById('panelSilenceDetect') as HTMLDivElement | null,
    panelSceneDetect: document.getElementById('panelSceneDetect') as HTMLDivElement | null,
    blackDetectTagSelect: document.getElementById('blackDetectTagSelect') as HTMLSelectElement | null,
    silenceDetectTagSelect: document.getElementById('silenceDetectTagSelect') as HTMLSelectElement | null,
    sceneDetectTagSelect: document.getElementById('sceneDetectTagSelect') as HTMLSelectElement | null,
    invertDetectedMarksBtn: document.getElementById('invertDetectedMarksBtn') as HTMLButtonElement | null,
    invertDetectedMarksBtnSilence: document.getElementById('invertDetectedMarksBtnSilence') as HTMLButtonElement | null,
    invertDetectedMarksBtnScene: document.getElementById('invertDetectedMarksBtnScene') as HTMLButtonElement | null,
    blackDetectMinDuration: document.getElementById('blackDetectMinDuration') as HTMLInputElement | null,
    blackDetectPicThreshold: document.getElementById('blackDetectPicThreshold') as HTMLInputElement | null,
    blackDetectPixThreshold: document.getElementById('blackDetectPixThreshold') as HTMLInputElement | null,
    blackDetectRunBtn: document.getElementById('blackDetectRunBtn') as HTMLButtonElement | null,
    blackDetectLog: document.getElementById('blackDetectLog') as HTMLDivElement | null,
    silenceThreshold: document.getElementById('silenceThreshold') as HTMLInputElement | null,
    silenceDuration: document.getElementById('silenceDuration') as HTMLInputElement | null,
    silenceDetectMono: document.getElementById('silenceDetectMono') as HTMLInputElement | null,
    silenceDetectRunBtn: document.getElementById('silenceDetectRunBtn') as HTMLButtonElement | null,
    silenceDetectLog: document.getElementById('silenceDetectLog') as HTMLDivElement | null,
    sceneMinChange: document.getElementById('sceneMinChange') as HTMLInputElement | null,
    sceneDetectRunBtn: document.getElementById('sceneDetectRunBtn') as HTMLButtonElement | null,
    sceneDetectLog: document.getElementById('sceneDetectLog') as HTMLDivElement | null,
    sceneIncludeLastSegment: document.getElementById('sceneIncludeLastSegment') as HTMLInputElement | null,
    blackDetectCloseBtn: document.getElementById('blackDetectCloseBtn') as HTMLButtonElement | null,
    silenceDetectCloseBtn: document.getElementById('silenceDetectCloseBtn') as HTMLButtonElement | null,
    sceneDetectCloseBtn: document.getElementById('sceneDetectCloseBtn') as HTMLButtonElement | null,
    mergeBtn: document.getElementById("mergeBtn") as HTMLButtonElement | null,
    importTxtBtn: document.getElementById("importTxtBtn") as HTMLButtonElement | null,
    pasteAnnotBtn: document.getElementById("pasteAnnotBtn") as HTMLButtonElement | null,
    pasteAnnotModal: document.getElementById("pasteAnnotModal") as HTMLDivElement | null,
    pasteAnnotText: document.getElementById("pasteAnnotText") as HTMLTextAreaElement | null,
    pasteAnnotClose: document.getElementById("pasteAnnotClose") as HTMLSpanElement | null,
    pasteAnnotImportBtn: document.getElementById("pasteAnnotImportBtn") as HTMLButtonElement | null,
    pasteAnnotCancelBtn: document.getElementById("pasteAnnotCancelBtn") as HTMLButtonElement | null,
    waveformCanvas: document.getElementById('waveformCanvas') as HTMLCanvasElement | null,
    customLoadingOverlay: document.getElementById("customLoadingOverlay") as HTMLDivElement | null,
    waveformLoadingOverlay: document.getElementById("waveformLoadingOverlay") as HTMLDivElement | null,
    queueDrawer: document.getElementById('queueDrawer') as HTMLDivElement | null,
    queueList: document.getElementById('queueList') as HTMLDivElement | null,
    queueToggleBtn: document.getElementById('queueToggleBtn') as HTMLButtonElement | null,
    queueAddBtn: document.getElementById('queueAddBtn') as HTMLButtonElement | null,
    queueBadge: document.getElementById('queueBadge') as HTMLSpanElement | null,
    encodeChoiceModal: document.getElementById("encodeChoiceModal") as HTMLDivElement | null,
    encodeChoiceClose: document.getElementById("encodeChoiceClose") as HTMLSpanElement | null,
    encodeChoiceCancelBtn: document.getElementById("encodeChoiceCancelBtn") as HTMLButtonElement | null,
    encodeChoiceDummyBtn: document.getElementById("encodeChoiceDummyBtn") as HTMLButtonElement | null,
    encodeChoiceReencodeBtn: document.getElementById("encodeChoiceReencodeBtn") as HTMLButtonElement | null,
    encodeQualitySelect: document.getElementById("encodeQualitySelect") as HTMLSelectElement | null,
    encodeEstimateText: document.getElementById("encodeEstimateText") as HTMLDivElement | null,
    encodeProgressModal: document.getElementById("encodeProgressModal") as HTMLDivElement | null,
    encodeProgressBar: document.getElementById("encodeProgressBar") as HTMLDivElement | null,
    encodeProgressText: document.getElementById("encodeProgressText") as HTMLSpanElement | null,
    encodeCancelBtn: document.getElementById("encodeCancelBtn") as HTMLButtonElement | null,
    shortcutsModal: document.getElementById("shortcutsModal") as HTMLDivElement | null,
    shortcutsModalClose: document.getElementById("shortcutsModalClose") as HTMLSpanElement | null,
    shortcutsModalCancel: document.getElementById("shortcutsModalCancel") as HTMLButtonElement | null,
  };

  mainContainer = document.getElementById('mainContainer') as HTMLDivElement | null;
  waveformTagsPanel = document.getElementById('waveformTagsPanel') as HTMLDivElement | null;
  tagsListWaveform = document.getElementById('tagsListWaveform') as HTMLDivElement | null;
  addTagBtnWaveform = document.getElementById('addTagBtnWaveform') as HTMLButtonElement | null;
  zoomDownBtnHoriz = $<HTMLButtonElement>("zoomDownBtnHoriz");
  zoomUpBtnHoriz = $<HTMLButtonElement>("zoomUpBtnHoriz");
  zoomValueDisplayHoriz = $<HTMLSpanElement>("zoomValueDisplayHoriz");
  playerSectionEl = document.querySelector(".player-section") as HTMLDivElement | null;
  waveformToggleBtn = document.getElementById('waveformToggleBtn') as HTMLButtonElement | null;
  waveformHost = document.getElementById('waveformHost') as HTMLDivElement | null;
  waveformFollowModeBtn = document.getElementById("waveformFollowModeBtn") as HTMLButtonElement | null;
}