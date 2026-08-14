import { G } from '../globals.js';
import { DOM } from '../dom/refs.js';
import { isTauriRuntime, safeBaseName, nowId, clamp01 } from '../utils/common.js';
import { formatTimeMs, formatSecondsToHHMMSS, parseHHMMSSToSeconds } from '../utils/time.js';
import { setExecutionLocked, showProgressBar, setLoadingProgress, hideProgressBar, getCurrentTimeRange } from '../player/index.js';
import { showLoadingOverlay, updateLoadingOverlay, hideLoadingOverlay } from '../ui/loading.js';
import { renderSegmentsList, renderTimelineBlocks, renderTagsList } from '../ui/renderers.js';
import { renderWaveformSegmentOverlay } from '../waveform/index.js';
import { ffprobeDurationSec, runFfmpegDetectLines } from '../ffmpeg/index.js';
import { fillTagSelect, fillDetectionTagOptions } from '../tags/index.js';
import type { TauriPath, TauriFs } from '../tauri-types.js';

export function clearModelLog() {
  if (DOM.audioModelLog) DOM.audioModelLog.innerHTML = '';
}

export function appendLogLine(text: string, cls = 'log-line') {
  if (!DOM.audioModelLog) return;
  const el = document.createElement('span');
  el.className = `log-line ${cls}`;
  el.textContent = text;
  DOM.audioModelLog.appendChild(el);
  DOM.audioModelLog.appendChild(document.createElement('br'));
  DOM.audioModelLog.scrollTop = DOM.audioModelLog.scrollHeight;
}

export function appendLogProgressLine(label: string): import('../types.js').LogHandle {
  if (!DOM.audioModelLog) return { update: () => {}, done: () => {} };
  const span = document.createElement('span');
  span.className = 'log-line log-progress';
  span.textContent = `${label} 0%`;
  DOM.audioModelLog.appendChild(span);
  DOM.audioModelLog.appendChild(document.createElement('br'));
  const scroll = () => { DOM.audioModelLog!.scrollTop = DOM.audioModelLog!.scrollHeight; };
  return {
    update(pct: number) { span.textContent = `${label} ${Math.round(pct)}%`; scroll(); },
    done(extra?: string) {
      span.className = 'log-line log-done';
      span.textContent = `✅ ${label.replace(/\.\.\.$/, '')}${extra ? ` — ${extra}` : ''}`;
      scroll();
    },
  };
}

export function appendPatternLog(target: HTMLDivElement | null | undefined, text: string) {
  if (!target) return;
  const line = document.createElement('div');
  line.textContent = text;
  target.appendChild(line);
  target.scrollTop = target.scrollHeight;
}

export function clearPatternLog(target: HTMLDivElement | null | undefined) {
  if (!target) return;
  target.innerHTML = '';
}

export function setLogProgress(prefix: string, percent: number) {
  const bar = document.getElementById(`${prefix}ProgressBar`) as HTMLDivElement | null;
  const txt = document.getElementById(`${prefix}ProgressText`) as HTMLSpanElement | null;
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  if (bar) bar.style.width = `${p}%`;
  if (txt) txt.textContent = `${p}%`;
}

export function resetLogProgress(prefix: string) {
  setLogProgress(prefix, 0);
}

export async function ensureDir(pathApi: TauriPath, fsApi: TauriFs, dir: string) {
  const exists = await fsApi.exists(dir);
  if (!exists) await fsApi.createDir(dir, { recursive: true });
}

export async function readJsonFile<T>(fsApi: TauriFs, path: string): Promise<T | null> {
  try {
    const raw = await fsApi.readTextFile(path);
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function writeJsonFile<T>(fsApi: TauriFs, path: string, data: T) {
  await fsApi.writeFile({ path, contents: JSON.stringify(data, null, 2) });
}

export async function getModelsRoot(pathApi: TauriPath) {
  const appData = await pathApi.appDataDir();
  return await pathApi.join(appData, 'decupagem-modelos');
}

export async function getModelsIndexPath(pathApi: TauriPath) {
  const root = await getModelsRoot(pathApi);
  return await pathApi.join(root, 'models.json');
}

export async function getModelPath(pathApi: TauriPath, id: string) {
  const root = await getModelsRoot(pathApi);
  return await pathApi.join(root, `model_${id}.json`);
}

export async function loadModelsIndex(pathApi: TauriPath, fsApi: TauriFs): Promise<import('../types.js').AudioModelsIndexV1> {
  const root = await getModelsRoot(pathApi);
  await ensureDir(pathApi, fsApi, root);
  const idxPath = await getModelsIndexPath(pathApi);
  const idx = await readJsonFile<import('../types.js').AudioModelsIndexV1>(fsApi, idxPath);
  if (idx && idx.version === 1 && Array.isArray(idx.models)) return idx;
  const empty: import('../types.js').AudioModelsIndexV1 = { version: 1, models: [] };
  await writeJsonFile(fsApi, idxPath, empty);
  return empty;
}

export async function saveModelsIndex(pathApi: TauriPath, fsApi: TauriFs, idx: import('../types.js').AudioModelsIndexV1) {
  const idxPath = await getModelsIndexPath(pathApi);
  await writeJsonFile(fsApi, idxPath, idx);
}

export async function loadModelById(pathApi: TauriPath, fsApi: TauriFs, id: string): Promise<import('../types.js').AudioModelV1 | null> {
  const p = await getModelPath(pathApi, id);
  const m = await readJsonFile<import('../types.js').AudioModelV1>(fsApi, p);
  if (!m || m.version !== 2) return null;
  return m;
}

export async function saveModel(pathApi: TauriPath, fsApi: TauriFs, model: import('../types.js').AudioModelV1) {
  const p = await getModelPath(pathApi, model.id);
  await writeJsonFile(fsApi, p, model);
}

export function clearAudioModelDraftUI() {
  G.audioModelDraftPickedPath = null;
  G.audioModelEditingId = null;
  if (DOM.audioModelSaveBtn) DOM.audioModelSaveBtn.textContent = 'Salvar referência';
  if (DOM.audioModelPickedLabel) DOM.audioModelPickedLabel.textContent = 'Nenhum arquivo selecionado';
  if (DOM.audioModelNameInput) DOM.audioModelNameInput.value = '';
  if (DOM.audioModelThreshold) DOM.audioModelThreshold.value = '0.70';
  if (DOM.audioModelMinDuration) DOM.audioModelMinDuration.value = '1.0';
  if (DOM.audioModelTagSelect) DOM.audioModelTagSelect.value = 'BLOCO';
}

export function updateModelInfoUI(model: import('../types.js').AudioModelV1 | null) {
  if (!DOM.audioModelInfo) return;
  if (!model) {
    DOM.audioModelInfo.textContent = '';
    return;
  }
  DOM.audioModelInfo.textContent =
    `ID=${model.id}\n` +
    `NOME=${model.name}\n` +
    `DUR=${Math.round(model.durationSec)}s\n` +
    `TAG=${(G.state.tags.find(t => t.tag === model.defaultTagId)?.name ?? model.defaultTagId).toUpperCase()}\n` +
    `THR=${model.threshold}\n` +
    `MIN=${model.minDurationSec}s`;
}

export async function refreshModelsListUI() {
  if (!isTauriRuntime()) return;
  const [pathApi, fsApi] = await Promise.all([
    import('@tauri-apps/api/path'),
    import('@tauri-apps/api/fs'),
  ]);
  const idx = await loadModelsIndex(pathApi, fsApi);
  if (DOM.audioModelSelect) {
    DOM.audioModelSelect.innerHTML = '';
    for (const m of idx.models.sort((a, b) => (b.createdAtIso.localeCompare(a.createdAtIso)))) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = `${m.name} (${Math.round(m.durationSec)}s)`;
      DOM.audioModelSelect.appendChild(opt);
    }
  }
  G.audioModelsCache = {};
  updateModelInfoUI(null);
}

export async function pickAudioModelSourceFile() {
  if (!isTauriRuntime()) return;
  const open = (await import('@tauri-apps/api/dialog')).open;
  const picked = await open({
    multiple: false,
    filters: [
      { name: 'Mídia', extensions: ['mp4', 'mov', 'm4v', 'mkv', 'webm', 'mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'opus'] },
    ],
  });
  if (!picked || Array.isArray(picked)) return;
  G.audioModelDraftPickedPath = picked;
  if (DOM.audioModelPickedLabel) DOM.audioModelPickedLabel.textContent = picked;
}

export async function saveNewAudioModelFromDraft() {
  if (!isTauriRuntime()) return;
  if (G.audioModelEditingId && !G.audioModelDraftPickedPath) {
    if (!DOM.audioModelNameInput) return;
    const name = DOM.audioModelNameInput!.value.trim();
    if (!name) return alert('Informe o nome da referência.');
    const [pathApi, fsApi] = await Promise.all([
      import('@tauri-apps/api/path'),
      import('@tauri-apps/api/fs'),
    ]);
    const model = await loadModelById(pathApi, fsApi, G.audioModelEditingId);
    if (!model) return alert('Referência não encontrada.');
    model.name = name;
    model.defaultTagId = DOM.audioModelTagSelect?.value ?? model.defaultTagId;
    model.threshold = clamp01(Number(DOM.audioModelThreshold?.value));
    model.minDurationSec = Math.max(0.1, Number(DOM.audioModelMinDuration?.value ?? 1.0));
    await saveModel(pathApi, fsApi, model);
    const idx = await loadModelsIndex(pathApi, fsApi);
    const entry = idx.models.find(m => m.id === G.audioModelEditingId);
    if (entry) entry.name = name;
    await saveModelsIndex(pathApi, fsApi, idx);
    G.audioModelsCache = {};
    await refreshModelsListUI();
    clearAudioModelDraftUI();
    alert(`Referência atualizada: ${name}`);
    return;
  }
  if (!G.audioModelDraftPickedPath) return alert('Selecione um arquivo de áudio/vídeo primeiro.');
  if (!DOM.audioModelNameInput || !DOM.audioModelTagSelect || !DOM.audioModelThreshold || !DOM.audioModelMinDuration) return;
  const name = DOM.audioModelNameInput!.value.trim();
  if (!name) return alert('Informe o nome da referência.');
  const tagId = DOM.audioModelTagSelect.value;
  const threshold = clamp01(Number(DOM.audioModelThreshold.value));
  const minDurationSec = Math.max(0.1, Number(DOM.audioModelMinDuration.value));
  const [pathApi, fsApi] = await Promise.all([
    import('@tauri-apps/api/path'),
    import('@tauri-apps/api/fs'),
  ]);
  const modelsRoot = await getModelsRoot(pathApi);
  await ensureDir(pathApi, fsApi, modelsRoot);
  const id = nowId('model');
  const srcLabel = safeBaseName(await pathApi.basename(G.audioModelDraftPickedPath));
  try {
    showProgressBar();
    setLoadingProgress(5);
    const wavRel = `ref_${id}.wav`;
    const wavPath = await pathApi.join(modelsRoot, wavRel);
    const { Command } = await import('@tauri-apps/api/shell');
    // EXTRAÇÃO SEM LOUDNORM (mais rápido) e com 8kHz
    const ffmpegCmd = Command.sidecar('binaries/ffmpeg', [
      '-y', '-i', G.audioModelDraftPickedPath,
      '-vn', '-ac', '1', '-ar', '8000',
      '-acodec', 'pcm_s16le',
      wavPath,
    ]);
    const ffmpegRes = await ffmpegCmd.execute();
    if (ffmpegRes.code !== 0) throw new Error(ffmpegRes.stderr || 'ffmpeg falhou ao extrair áudio');
    setLoadingProgress(60);
    const dur = await ffprobeDurationSec(wavPath);
    const durationSec = Number.isFinite(dur) && dur > 0 ? dur : 0;
    if (durationSec <= 0) throw new Error('Não consegui ler a duração do áudio.');
    setLoadingProgress(80);
    const model: import('../types.js').AudioModelV1 = {
      version: 2,
      id,
      name,
      defaultTagId: tagId,
      threshold,
      minDurationSec,
      createdAtIso: new Date().toISOString(),
      sourceLabel: srcLabel,
      normalizedWavRelPath: wavRel,
      durationSec,
    };
    await saveModel(pathApi, fsApi, model);
    const idx = await loadModelsIndex(pathApi, fsApi);
    idx.models = idx.models.filter(m => m.id !== id);
    idx.models.push({ id, name, createdAtIso: model.createdAtIso, durationSec: model.durationSec });
    await saveModelsIndex(pathApi, fsApi, idx);
    setLoadingProgress(100);
    window.setTimeout(() => { hideProgressBar() }, 150);
    await refreshModelsListUI();
    clearAudioModelDraftUI();
    alert(`Referência salva: ${name} (${Math.round(durationSec)}s)`);
  } catch (e: unknown) {
    hideProgressBar();
    console.error(e);
    const errMsg = e instanceof Error ? e.message : String(e);
    alert(`Erro ao salvar: ${errMsg}`);
  }
}

export async function getSelectedModel(pathApi: TauriPath, fsApi: TauriFs): Promise<import('../types.js').AudioModelV1 | null> {
  const id = DOM.audioModelSelect?.value;
  if (!id) return null;
  if (G.audioModelsCache[id]) return G.audioModelsCache[id];
  const m = await loadModelById(pathApi, fsApi, id);
  if (!m) return null;
  G.audioModelsCache[id] = m;
  return m;
}

export async function deleteSelectedModel() {
  if (!isTauriRuntime()) return;
  const [pathApi, fsApi] = await Promise.all([
    import('@tauri-apps/api/path'),
    import('@tauri-apps/api/fs'),
  ]);
  const id = DOM.audioModelSelect?.value;
  if (!id) return;
  const model = await loadModelById(pathApi, fsApi, id);
  if (!model) return;
  if (!await confirm(`Excluir modelo "${model.name}"?`)) return;
  const idx = await loadModelsIndex(pathApi, fsApi);
  idx.models = idx.models.filter(m => m.id !== id);
  await saveModelsIndex(pathApi, fsApi, idx);
  try { await fsApi.removeFile(await getModelPath(pathApi, id)); } catch {}
  try {
    const root = await getModelsRoot(pathApi);
    if (model.storedAudioRelPath) await fsApi.removeFile(await pathApi.join(root, model.storedAudioRelPath));
  } catch {}
  try {
    const root = await getModelsRoot(pathApi);
    await fsApi.removeFile(await pathApi.join(root, model.normalizedWavRelPath));
  } catch {}
  G.audioModelsCache = {};
  await refreshModelsListUI();
}

export async function applySelectedModelToCurrentVideo() {
  if (!isTauriRuntime()) return;
  if (!G.currentMediaOriginalPath) return alert('Abra um vídeo primeiro.');
  resetLogProgress('audioModel');

  const range = await getDetectionRangeWithFallback('audioModelSelectRange', 'audioModelFromSec', 'audioModelToSec');
  if (range.useCustom && range.duration <= 0) {
    return alert('Intervalo inválido.');
  }

  const [pathApi, fsApi] = await Promise.all([
    import('@tauri-apps/api/path'),
    import('@tauri-apps/api/fs'),
  ]);
  const modelsRoot = await getModelsRoot(pathApi);
  await ensureDir(pathApi, fsApi, modelsRoot);
  const model = await getSelectedModel(pathApi, fsApi);
  if (!model) return alert('Selecione uma referência.');

  G.lastDetectionTags.audio = model.defaultTagId;

  const refWavPath = await pathApi.join(modelsRoot, model.normalizedWavRelPath);
  const exists = await fsApi.exists(refWavPath);
  if (!exists) return alert('Arquivo WAV da referência não encontrado. Cadastre novamente.');

  let targetPath = G.currentMediaOriginalPath;
  let timeOffset = 0;

  if (range.useCustom && range.duration > 0) {
    appendLogLine(`🔍 Extraindo trecho ${formatTimeMs(range.start)} – ${formatTimeMs(range.end)}...`);
    const clipPath = await extractAudioClipForWaveform(G.currentMediaOriginalPath, range.start, range.end);
    if (!clipPath) return alert('Erro ao extrair trecho do vídeo.');
    targetPath = clipPath;
    timeOffset = range.start;
  }

  // --- INÍCIO DO CRONÔMETRO ---
  const startTime = performance.now();

  try {
    clearModelLog();
    showLoadingOverlay('⏳ Processando áudio...');

    // Ativa a barra indeterminada
    const progressBar = document.getElementById('audioModelProgressBar');
    if (progressBar) progressBar.classList.add('indeterminate');
    const progressText = document.getElementById('audioModelProgressText');
    if (progressText) progressText.textContent = '⏳ Carregando...';

    appendLogLine('📁 Extraindo áudio do vídeo (8kHz, mono)...');

    const appData = await pathApi.appDataDir();
    const tempDir = await pathApi.join(appData, 'decupagem-temp');
    await ensureDir(pathApi, fsApi, tempDir);
    const tempWav = await pathApi.join(tempDir, `match_target_${Date.now()}.wav`);

    const totalDuration = range.useCustom ? range.duration : G.state.duration;

    // Extrai áudio SEM loudnorm e com 8kHz (sem atualizar progresso)
    await runFfmpegDetectLines([
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', targetPath,
      '-vn', '-ac', '1', '-ar', '8000',
      '-acodec', 'pcm_s16le',
      tempWav
    ], (line) => {
      // Não atualiza mais a barra, apenas consome as linhas para evitar acumular
      // (poderia ser removido o callback, mas mantemos vazio)
    });

    appendLogLine('✅ Áudio extraído. Iniciando matching...');

    const { invoke } = await import('@tauri-apps/api/tauri');
    interface MatchResult { start_sec: number; end_sec: number; confidence: number; }

    const matches = await invoke<MatchResult[]>('match_waveform', {
      referencePath: refWavPath,
      targetPath: tempWav,
      threshold: model.threshold,
      minDurationSec: model.minDurationSec,
    });

    // Limpa temporários
    try { await fsApi.removeFile(tempWav); } catch {}
    if (range.useCustom && targetPath !== G.currentMediaOriginalPath) {
      try { await fsApi.removeFile(targetPath); } catch {}
    }

    // --- FIM DO CRONÔMETRO ---
    const endTime = performance.now();
    const elapsedSec = (endTime - startTime) / 1000;

    if (!matches.length) {
      appendLogLine('ℹ️ Nenhum trecho encontrado.');
      appendLogLine(`⏱️ Tempo total: ${elapsedSec.toFixed(1)} segundos para 0 referências.`);
      appendLogLine('Dicas:');
      appendLogLine('  • Verifique se o áudio da referência está presente no vídeo');
      appendLogLine('  • Reduza o threshold (ex: 0.55) se o áudio tiver qualidade diferente');
      appendLogLine('  • Aumente o threshold (ex: 0.85) se estiver achando falso-positivo');
    } else {
      appendLogLine(`📋 ${matches.length} trecho(s) detectado(s):`, 'log-section');
      for (const m of matches) {
        const adjStart = m.start_sec + timeOffset;
        const adjEnd = m.end_sec + timeOffset;
        appendLogLine(`  → ${formatTimeMs(adjStart)} – ${formatTimeMs(adjEnd)} (confiança: ${(m.confidence*100).toFixed(1)}%)`, 'log-segment');
        const s: import('../types.js').Segment = {
          id: nowId('seg'),
          in: Math.round(adjStart * 1000),
          out: Math.round(adjEnd * 1000),
          tag: model.defaultTagId,
          notes: '',
          label: `Segmento ${G.state.segments.length + 1}`,
          isSingle: false,
        };
        G.state.segments.push(s);
      }
      G.state.segments.sort((a, b) => a.in - b.in);
      renderSegmentsList();
      renderTimelineBlocks();
      renderTagsList();
      if (G.waveformMode === 'waveform') renderWaveformSegmentOverlay();
      appendLogLine(`✅ ${matches.length} segmento(s) adicionado(s).`);
      appendLogLine(`⏱️ Tempo total: ${elapsedSec.toFixed(1)} segundos para ${matches.length} referências.`);
    }

    // Remove classe indeterminada
    if (progressBar) progressBar.classList.remove('indeterminate');
    if (progressText) progressText.textContent = '100%';

    hideLoadingOverlay();
  } catch (e: unknown) {
    hideLoadingOverlay();
    const errMsg = e instanceof Error ? e.message : String(e);
    appendLogLine(`❌ ERRO: ${errMsg}`, 'log-error');
    console.error(e);
  } finally {
    setExecutionLocked(false);
    const progressBar = document.getElementById('audioModelProgressBar');
    if (progressBar) progressBar.classList.remove('indeterminate');
  }
}

export async function loadSelectedModelIntoForm() {
  if (!isTauriRuntime()) return;
  const [pathApi, fsApi] = await Promise.all([
    import('@tauri-apps/api/path'),
    import('@tauri-apps/api/fs'),
  ]);
  const model = await getSelectedModel(pathApi, fsApi);
  if (!model) return;
  G.audioModelEditingId = model.id;
  G.audioModelDraftPickedPath = null;
  if (DOM.audioModelPickedLabel) DOM.audioModelPickedLabel.textContent = `✏️ Editando: ${model.name}`;
  if (DOM.audioModelNameInput)    DOM.audioModelNameInput.value   = model.name;
  if (DOM.audioModelTagSelect)    DOM.audioModelTagSelect.value   = model.defaultTagId;
  if (DOM.audioModelThreshold)    DOM.audioModelThreshold.value   = String(model.threshold);
  if (DOM.audioModelMinDuration)  DOM.audioModelMinDuration.value = String(model.minDurationSec);
  if (DOM.audioModelSaveBtn)      DOM.audioModelSaveBtn.textContent = '✏️ Salvar alterações';
}

export async function extractAudioClipForWaveform(
  inputPath: string,
  startSec: number,
  endSec: number
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const [{ appDataDir, join }, { exists, createDir }] = await Promise.all([
    import('@tauri-apps/api/path'),
    import('@tauri-apps/api/fs'),
  ]);
  const appData = await appDataDir();
  const proxyDir = await join(appData, "decupagem-proxy");
  if (!(await exists(proxyDir))) {
    await createDir(proxyDir, { recursive: true });
  }
  const clipPath = await join(proxyDir, `waveform_clip_${Date.now()}.wav`);
  const duration = endSec - startSec;

  const { Command } = await import('@tauri-apps/api/shell');
  type CommandWithSidecar = typeof Command & {
    sidecar: (program: string, args?: string[]) => import('@tauri-apps/api/shell').Command;
  };
  const cmd = (Command as CommandWithSidecar).sidecar('binaries/ffmpeg', [
    '-y', '-ss', startSec.toFixed(3), '-i', inputPath,
    '-t', duration.toFixed(3), '-vn', '-ac', '1', '-ar', '8000',
    '-acodec', 'pcm_s16le', clipPath,
  ]);
  const res = await cmd.execute();
  if (res.code !== 0) {
    console.error("Erro ao extrair clip:", res.stderr);
    return null;
  }
  return clipPath;
}

async function getDetectionRangeWithFallback(
  checkboxId: string,
  fromId: string,
  toId: string
): Promise<{ start: number; end: number; duration: number; useCustom: boolean }> {
  const checkbox = document.getElementById(checkboxId) as HTMLInputElement | null;
  if (checkbox?.checked) {
    const fromEl = document.getElementById(fromId) as HTMLInputElement | null;
    const toEl = document.getElementById(toId) as HTMLInputElement | null;
    const fromSec = parseHHMMSSToSeconds(fromEl?.value || "");
    const toSec = parseHHMMSSToSeconds(toEl?.value || "");
    const start = Math.max(0, fromSec);
    const end = Math.max(start, toSec);
    return { start, end, duration: end - start, useCustom: true };
  }
  const range = getCurrentTimeRange();
  return { ...range, useCustom: false };
}