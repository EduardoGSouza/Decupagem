import { G } from '../globals.js';
import { DOM } from '../dom/refs.js';
import { formatTimeMs, parseTimeToMs } from '../utils/time.js';
import { escapeHtml, nowId, clamp } from '../utils/common.js';
import { saveTagsToStorage, setStoredNextTagId } from '../tags/index.js';
import { renderTagsList, renderSegmentsList, renderTimelineBlocks } from '../ui/renderers.js';
import { updateTimeline, updateTimelineLight, renderWaveformSegmentOverlay, stopWaveformRAF } from '../waveform/index.js';
import { editSegmentTime } from '../ui/modals.js';
import { showContextMenu } from '../ui/context-menu.js';
import { togglePlay } from '../player/index.js';
import { captureOcrLearningRegion, runOcrFromSavedRegion } from '../ui/ocr-capture.js';
import { openAnnotateModal } from '../ui/modals.js';
import { dispatch } from '../store.js'; // ← NOVO

export function newSegmentWithTag(tag: string, isSingle = false) {
  // Garante que openByTag existe para esta tag (defensivo)
  if (!(tag in G.state.openByTag)) {
    G.state.openByTag[tag] = null;
  }

  const id = "seg_" + Date.now();
  const currentTimeMs = Math.round(G.state.currentTime * 1000);

  dispatch({
    type: 'segments/add',
    payload: {
      id,
      in: currentTimeMs,
      out: currentTimeMs,
      tag,
      label: `Segmento ${G.state.segments.length + 1}`,
      isSingle,
    },
  });

  return G.state.segments.find(s => s.id === id)!;
}

export async function toggleTagSegment(tag: string) {
  const cfg = G.state.tags.find(t => t.tag === tag);
  if (!cfg) return;

  // SINGLE
  if (cfg.type === "single") {
    const seg = newSegmentWithTag(tag, true);

    if (cfg.ocrManual) {
      try { DOM.player.pause(); } catch {}
      const ocr = await captureOcrLearningRegion();
      if (ocr) {
        dispatch({ type: 'segments/update', payload: { id: seg.id, partial: { notes: ocr.text } } });
      }
      return;
    }

    if (cfg.ocrAuto) {
      try { DOM.player.pause(); } catch {}
      const ocr = cfg.ocrRegion
        ? await runOcrFromSavedRegion(cfg)
        : await captureOcrLearningRegion();

      if (ocr) {
        dispatch({ type: 'segments/update', payload: { id: seg.id, partial: { notes: ocr.text } } });
        if (ocr.region && !cfg.ocrRegion) {
          dispatch({ type: 'tags/update', payload: { tag: cfg.tag, partial: { ocrRegion: ocr.region } } });
          saveTagsToStorage(G.state.tags);
        }
        openAnnotateModal(seg);
        return;
      } else {
        openAnnotateModal(seg);
        return;
      }
    }

    return;
  }

  // TOGGLE — fechando
  const openId = G.state.openByTag[tag] ?? null;
  if (openId) {
    const seg = G.state.segments.find(s => s.id === openId);
    if (seg) {
      dispatch({
        type: 'segments/update',
        payload: {
          id: seg.id,
          partial: {
            out: Math.max(Math.round(G.state.currentTime * 1000), seg.in),
            isSingle: false,
          },
        },
      });
      dispatch({ type: 'tags/setOpen', payload: { tag, segmentId: null } });
    } else {
      dispatch({ type: 'tags/setOpen', payload: { tag, segmentId: null } });
    }
    return;
  }

  // TOGGLE — abrindo (primeiro clique)
  const seg = newSegmentWithTag(tag, false);
  dispatch({
    type: 'segments/update',
    payload: {
      id: seg.id,
      partial: {
        in: Math.round(G.state.currentTime * 1000),
        out: Math.round(G.state.currentTime * 1000),
        isSingle: false,
      },
    },
  });
  dispatch({ type: 'tags/setOpen', payload: { tag, segmentId: seg.id } });

  if (cfg.ocrManual) {
    try { DOM.player.pause(); } catch {}
    const ocr = await captureOcrLearningRegion();
    if (ocr) {
      dispatch({ type: 'segments/update', payload: { id: seg.id, partial: { notes: ocr.text } } });
    }
    openAnnotateModal(seg);
    return;
  }
  
  if (cfg.ocrAuto) {
    try { DOM.player.pause(); } catch {}
    const ocr = cfg.ocrRegion
      ? await runOcrFromSavedRegion(cfg)
      : await captureOcrLearningRegion();

    if (ocr) {
      dispatch({ type: 'segments/update', payload: { id: seg.id, partial: { notes: ocr.text } } });
      if (ocr.region && !cfg.ocrRegion) {
        dispatch({ type: 'tags/update', payload: { tag: cfg.tag, partial: { ocrRegion: ocr.region } } });
        saveTagsToStorage(G.state.tags);
      }
      openAnnotateModal(seg);
      return;
    } else {
      openAnnotateModal(seg);
      return;
    }
  }
}

export function markIn() {
  if (!G.state.currentSegmentId) {
    const seg = newSegmentWithTag("BLOCO", false);
  }
  const seg = G.state.segments.find((s) => s.id === G.state.currentSegmentId);
  if (!seg) return;
  dispatch({
    type: 'segments/update',
    payload: {
      id: seg.id,
      partial: { in: Math.round(G.state.currentTime * 1000) },
    },
  });
  if (seg.out < seg.in) {
    dispatch({ type: 'segments/update', payload: { id: seg.id, partial: { out: seg.in } } });
  }
}

export function markOut() {
  if (!G.state.currentSegmentId) {
    const seg = newSegmentWithTag("BLOCO", false);
  }
  const seg = G.state.segments.find((s) => s.id === G.state.currentSegmentId);
  if (!seg) return;
  dispatch({
    type: 'segments/update',
    payload: {
      id: seg.id,
      partial: { out: Math.round(G.state.currentTime * 1000) },
    },
  });
  if (seg.out < seg.in) {
    dispatch({ type: 'segments/update', payload: { id: seg.id, partial: { out: seg.in } } });
  }
}

export function removeSegment(id: string) {
  dispatch({ type: 'segments/remove', payload: { id } });
}

export function backspaceSelectedSegment() {
  const id = G.state.currentSegmentId;
  if (!id) return;

  const seg = G.state.segments.find((s) => s.id === id);
  if (!seg) return;

  const tagCfg = G.state.tags.find((t) => t.tag === seg.tag);
  const isSingle = !!seg.isSingle || tagCfg?.type === "single" || seg.out <= seg.in;

  if (isSingle) {
    removeSegment(seg.id);
    return;
  }

  dispatch({
    type: 'segments/update',
    payload: {
      id: seg.id,
      partial: { out: seg.in, isSingle: true },
    },
  });

  if (tagCfg?.type === "toggle") {
    dispatch({ type: 'tags/setOpen', payload: { tag: seg.tag, segmentId: seg.id } });
  }
}

export function selectSegment(id: string) {
  dispatch({ type: 'segments/select', payload: { id } });
  const seg = G.state.segments.find((s) => s.id === id);
  if (seg) {
    DOM.player.currentTime = seg.in / 1000;
    updateTimeline();
    if (G.glEngine && G.waveformMode === 'waveform' && DOM.waveformCanvas) {
      G.glEngine.render();
    }
  }
}

export function getOrderedSegments(): import('../types.js').Segment[] {
  return [...G.state.segments].sort((a, b) => {
    if (a.in !== b.in) return a.in - b.in;
    if (a.out !== b.out) return a.out - b.out;
    return String(a.id).localeCompare(String(b.id));
  });
}

export function moveSegmentSelection(direction: "up" | "down") {
  const ordered = getOrderedSegments();
  if (!ordered.length) return;

  if (!G.state.currentSegmentId) {
    const target = direction === "up" ? ordered[ordered.length - 1] : ordered[0];
    if (target) selectSegment(target.id);
    return;
  }

  const currentIndex = ordered.findIndex((s) => s.id === G.state.currentSegmentId);
  if (currentIndex < 0) {
    selectSegment(ordered[0].id);
    return;
  }

  const nextIndex =
    direction === "up"
      ? Math.max(0, currentIndex - 1)
      : Math.min(ordered.length - 1, currentIndex + 1);

  const target = ordered[nextIndex];
  if (target) selectSegment(target.id);
}

export function getSegmentsForList(): import('../types.js').Segment[] {
  if (G.state.segmentOrderMode === "manual") return [...G.state.segments];
  return [...G.state.segments].sort((a, b) => {
    if (a.in !== b.in) return a.in - b.in;
    if (a.out !== b.out) return a.out - b.out;
    return String(a.id).localeCompare(String(b.id));
  });
}

export function moveSegmentInManualOrder(draggedId: string, targetId: string, place: "before" | "after") {
  if (draggedId === targetId) return;
  if (G.state.segmentOrderMode === "time") {
    G.state.segments.sort((a, b) => {
      if (a.in !== b.in) return a.in - b.in;
      if (a.out !== b.out) return a.out - b.out;
      return String(a.id).localeCompare(String(b.id));
    });
  }
  G.state.segmentOrderMode = "manual";
  const fromIndex = G.state.segments.findIndex(s => s.id === draggedId);
  const targetIndex = G.state.segments.findIndex(s => s.id === targetId);
  if (fromIndex === -1 || targetIndex === -1) return;
  const [moved] = G.state.segments.splice(fromIndex, 1);
  const newTargetIndex = G.state.segments.findIndex(s => s.id === targetId);
  const insertIndex = place === "before" ? newTargetIndex : newTargetIndex + 1;
  G.state.segments.splice(insertIndex, 0, moved);
}

export function changeSegmentTag(seg: import('../types.js').Segment) {
  const tagOptions = G.state.tags.map((t) => `${t.tag}: ${t.name}`).join("\n");
  const tagInput = prompt(`Alterar TAG:\n${tagOptions}\n\nDigite o ID da TAG:`, seg.tag);
  if (!tagInput) return;
  const newTag = G.state.tags.find((t) => t.tag === tagInput.trim());
  if (!newTag) return;
  dispatch({
    type: 'segments/update',
    payload: {
      id: seg.id,
      partial: {
        tag: newTag.tag,
        isSingle: newTag.type === "single",
        out: newTag.type === "single" ? seg.in : seg.out,
      },
    },
  });
}

export function buildExportText() {
  if (G.state.segments.length === 0) return "";
  let txt = "";
  G.state.segments.forEach((seg) => {
    const tagConfig = G.state.tags.find((t) => t.tag === seg.tag);
    const tagName = tagConfig?.name || seg.tag;
    const isSingle = seg.isSingle || tagConfig?.type === "single";
    if (seg.notes && seg.notes.trim()) {
      txt += `${seg.notes.trim()}\n`;
    }
    if (isSingle) {
      txt += `${tagName.toUpperCase()}: ${formatTimeMs(seg.in / 1000)}\n`;
    } else if (seg.tag === "BLOCO") {
      txt += `INICIO: ${formatTimeMs(seg.in / 1000)}\n`;
      txt += `FIM: ${formatTimeMs(seg.out / 1000)}\n`;
    } else {
      txt += `INICIO ${tagName.toUpperCase()}: ${formatTimeMs(seg.in / 1000)}\n`;
      txt += `FIM ${tagName.toUpperCase()}: ${formatTimeMs(seg.out / 1000)}\n`;
    }
    txt += "\n";
  });
  return txt;
}

export function getSegmentsByTag(tag: string): import('../types.js').Segment[] {
  return G.state.segments
    .filter((s) => s.tag === tag && !s.isSingle)
    .sort((a, b) => a.in - b.in);
}

export function makeDetectedSegment(tag: string, startSec: number, endSec: number, index: number): import('../types.js').Segment {
  const startMs = Math.max(0, Math.round(startSec * 1000));
  const endMs = Math.max(startMs, Math.round(endSec * 1000));
  return {
    id: nowId(`detect_${tag.toLowerCase()}_${index}`),
    in: startMs,
    out: endMs,
    tag,
    notes: '',
    label: `${tag} ${G.state.segments.length + index + 1}`,
    isSingle: false,
  };
}

export function invertSegmentsWithinDuration(sourceSegments: import('../types.js').Segment[], tag: string): import('../types.js').Segment[] {
  const durationMs = Math.max(0, Math.round(G.state.duration * 1000));
  if (durationMs <= 0) return [];

  const normalized = sourceSegments
    .map((s) => ({
      in: Math.max(0, s.in),
      out: Math.min(durationMs, Math.max(s.out, s.in)),
    }))
    .filter((s) => s.out > s.in)
    .sort((a, b) => a.in - b.in);

  const inverted: import('../types.js').Segment[] = [];
  let cursor = 0;

  for (const seg of normalized) {
    if (seg.in > cursor) {
      inverted.push({
        id: nowId('seginvert'),
        in: cursor,
        out: seg.in,
        tag,
        notes: 'Invertido automaticamente',
        label: `Segmento ${G.state.segments.length + inverted.length + 1}`,
        isSingle: false,
      });
    }
    cursor = Math.max(cursor, seg.out);
  }

  if (cursor < durationMs) {
    inverted.push({
      id: nowId('seginvert'),
      in: cursor,
      out: durationMs,
      tag,
      notes: 'Invertido automaticamente',
      label: `Segmento ${G.state.segments.length + inverted.length + 1}`,
      isSingle: false,
    });
  }

  return inverted;
}

export function replaceSegmentsByTag(tag: string, newSegments: import('../types.js').Segment[]) {
  dispatch({
    type: 'batch',
    payload: {
      actions: [
        { type: 'segments/remove', payload: { id: '' } }, // dummy — o Store não tem remove-by-tag ainda
      ],
    },
  });
  // Fallback: mutação direta para batch complexo (pode ser refatorado depois)
  G.state.segments = G.state.segments.filter((s) => s.tag !== tag);
  G.state.segments.push(...newSegments);
  G.state.segments.sort((a, b) => a.in - b.in);
  // Notifica manualmente pois usamos mutação direta
  dispatch({ type: 'batch', payload: { actions: [] } });
}

export function addDetectedSegmentsToState(detected: import('../types.js').DetectedSegment[], tag: string, notePrefix: string) {
  if (!detected.length) return;

  for (const d of detected) {
    const seg: import('../types.js').Segment = {
      id: nowId('segdetect'),
      in: d.inMs,
      out: Math.max(d.outMs, d.inMs),
      tag,
      notes: `${notePrefix}`,
      label: `Segmento ${G.state.segments.length + 1}`,
      isSingle: false,
    };
    G.state.segments.push(seg);
  }

  G.state.segments.sort((a, b) => {
    if (a.in !== b.in) return a.in - b.in;
    if (a.out !== b.out) return a.out - b.out;
    return String(a.id).localeCompare(String(b.id));
  });

  G.state.currentSegmentId = G.state.segments[G.state.segments.length - 1]?.id ?? null;
  renderSegmentsList();
  renderTimelineBlocks();
  renderTagsList();
}

export function addSegmentFromDetection(startSec: number, endSec: number, tag: string) {
  const seg: import('../types.js').Segment = {
    id: nowId('detect'),
    in: Math.round(startSec * 1000),
    out: Math.round(endSec * 1000),
    tag,
    notes: '',
    label: `${tag} ${G.state.segments.length + 1}`,
    isSingle: false,
  };
  G.state.segments.push(seg);
  G.state.segments.sort((a, b) => a.in - b.in);
  G.state.currentSegmentId = seg.id;
  renderSegmentsList();
  renderTimelineBlocks();
  renderTagsList();
  if (G.waveformMode === 'waveform') renderWaveformSegmentOverlay();
}

export function pickDetectionTagId(detectionType: 'black' | 'silence' | 'scene'): string {
  let select: HTMLSelectElement | null = null;

  switch (detectionType) {
    case 'black':
      select = DOM.blackDetectTagSelect;
      break;
    case 'silence':
      select = DOM.silenceDetectTagSelect;
      break;
    case 'scene':
      select = DOM.sceneDetectTagSelect;
      break;
  }

  if (select && select.value) {
    const tagExists = G.state.tags.find(t => t.tag === select!.value && t.enabled);
    if (tagExists) return select.value;
  }

  const firstEnabled = G.state.tags.find(t => t.enabled);
  return firstEnabled?.tag ?? 'BLOCO';
}

export async function clearSegments() {
  if (!await confirm("Tem certeza que deseja limpar todos os segmentos?")) return;
  dispatch({ type: 'segments/clear' });
}

export function toggleMergeMode() {
  dispatch({ type: 'segments/toggleMerge' });
}

export function toggleSegmentForMerge(id: string) {
  if (!G.state.mergeMode) return;
  if (G.state.selectedForMerge.has(id)) {
    G.state.selectedForMerge.delete(id);
  } else {
    G.state.selectedForMerge.add(id);
  }
  renderSegmentsList(); // UI-only, não precisa de dispatch
}

export function mergeSelectedSegments() {
  if (G.state.selectedForMerge.size < 2) {
    alert("Selecione pelo menos 2 segmentos para mesclar.");
    return;
  }
  const ids = Array.from(G.state.selectedForMerge);
  dispatch({ type: 'segments/merge', payload: { ids } });
}

export function importDraftsToState(drafts: import('../types.js').ImportedDraft[], mode: "replace" | "merge" = "replace") {
  if (!drafts.length) return;
  if (mode === "replace") {
    dispatch({ type: 'segments/clear' });
  }
  for (const d of drafts) {
    const tagId = ensureTagForImport(d.tagName, d.type);
    const id = `seg_import_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const seg: import('../types.js').Segment = {
      id,
      in: d.inMs,
      out: d.outMs,
      tag: tagId,
      notes: d.notes || "",
      label: `Segmento ${G.state.segments.length + 1}`,
      isSingle: d.type === "single",
    };
    G.state.segments.push(seg);
  }
  G.state.segments.sort((a, b) => a.in - b.in);
  G.state.currentSegmentId = G.state.segments[G.state.segments.length - 1]?.id ?? null;
  renderTagsList();
  renderSegmentsList();
  renderTimelineBlocks();
}

export function ensureTagForImport(tagNameRaw: string, type: "toggle" | "single"): string {
  const cleaned = cleanImportedTagName(tagNameRaw);
  const key = normTagKey(cleaned);
  if (!key || key === "BLOCO" || key === "INICIO" || key === "FIM") return "BLOCO";
  const existing =
    G.state.tags.find((t) => normTagKey(t.name) === key) ||
    G.state.tags.find((t) => normTagKey(t.tag) === key);
  if (existing) return existing.tag;
  const tagId = `TAG${G.state.nextTagId}`;
  G.state.nextTagId += 1;
  setStoredNextTagId(G.state.nextTagId);
  const cfg: import('../types.js').TagConfig = {
    tag: tagId,
    name: cleaned || tagId,
    hotkey: suggestFreeHotkey(),
    enabled: true,
    fixed: false,
    type,
  };
  G.state.tags.push(cfg);
  G.state.openByTag[tagId] = null;
  saveTagsToStorage(G.state.tags);
  return tagId;
}

export function normTagName(s: string) {
  return String(s ?? "").trim().toUpperCase();
}

export function normTagKey(s: string) {
  return String(s ?? "")
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9]+/g, "");
}

export function cleanImportedTagName(raw: string) {
  let s = String(raw ?? "").trim();
  s = s.replace(/^(INICIO|FIM)\s+/i, "").trim();
  s = s.replace(/:\s*$/, "").trim();
  if (!s) return "BLOCO";
  if (normTagKey(s) === "BLOCO") return "BLOCO";
  return s;
}

export function suggestFreeHotkey(): string {
  const used = new Set(G.state.tags.map((t) => normTagName(t.hotkey)));
  for (let f = 1; f <= 12; f++) {
    const hk = `F${f}`;
    if (!used.has(hk)) return hk;
  }
  return `Key${String.fromCharCode(65 + (G.state.tags.length % 26))}`;
}

export function parseEmbeddedCopyTextToDrafts(raw: string): import('../types.js').ImportedDraft[] {
  const text = String(raw ?? "")
    .replace(/\u0000/g, "")
    .replace(/\u00A0/g, " ")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\s*\|\s*/g, "\n")
    .trim();

  if (!text) return [];

  const timeRe = "(\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?)";
  const tokenRe = new RegExp(`\\b(INICIO|INÍCIO|FIM)\\b\\s*([^\\d\\n\\r]{0,60})?\\s*${timeRe}`, "gi");
  const normKey = (s: string) =>
    String(s ?? "").trim().toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Z0-9]/g, "");
  const cleanTag = (rawTag: string) => {
    let t = String(rawTag ?? "").trim();
    t = t.replace(/\b(INICIO|INÍCIO|FIM)\\b/gi, "").trim();
    t = t.replace(/[:-]+$/g, "").trim();
    if (!t) return "BLOCO";
    if (normKey(t) === "BLOCO") return "BLOCO";
    return t;
  };

  const drafts: import('../types.js').ImportedDraft[] = [];
  let lastEnd = 0;
  let pendingNotes = "";
  const flushNotesFrom = (startIdx: number, endIdx: number) => {
    const chunk = text.slice(startIdx, endIdx).trim();
    if (chunk) pendingNotes = pendingNotes ? `${pendingNotes}\n${chunk}` : chunk;
  };
  const open = new Map<string, { inMs: number; notes: string; tagName: string }>();

  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(text))) {
    flushNotesFrom(lastEnd, m.index);
    lastEnd = tokenRe.lastIndex;
    const kind = normKey(m[1]);
    const tagName = cleanTag(m[2] ?? "");
    const tagKey = normKey(tagName);
    const tMs = parseTimeToMs(m[3]);
    if (tMs < 0) continue;
    if (kind === "INICIO") {
      open.set(tagKey, { inMs: tMs, notes: pendingNotes, tagName });
      pendingNotes = "";
      continue;
    }
    if (kind === "FIM") {
      const started = open.get(tagKey);
      if (!started) {
        drafts.push({
          tagName: "BLOCO",
          type: "single",
          inMs: tMs,
          outMs: tMs,
          notes: pendingNotes ? `${pendingNotes}\nFIM` : "FIM",
        });
        pendingNotes = "";
        continue;
      }
      drafts.push({
        tagName: started.tagName,
        type: "toggle",
        inMs: started.inMs,
        outMs: Math.max(tMs, started.inMs),
        notes: started.notes ?? "",
      });
      open.delete(tagKey);
      pendingNotes = "";
      continue;
    }
  }

  {
    const seen = new Set<string>();
    for (const d of drafts) {
      seen.add(normKey(d.tagName) + "@" + d.inMs);
    }
    const timeGlobalRe = new RegExp(timeRe, "g");
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      if (/^\s*(INICIO|INÍCIO|FIM)\b/i.test(line)) continue;
      const times = line.match(timeGlobalRe) ?? [];
      if (times.length !== 1) continue;
      const tStr = times[0]!;
      const tMs = parseTimeToMs(tStr);
      if (tMs < 0) continue;
      const idx = line.indexOf(tStr);
      if (idx < 0) continue;
      let tagName = line.slice(0, idx).trim();
      tagName = tagName.replace(/[:\-–—]\s*$/g, "").trim();
      if (!tagName) continue;
      const k = normKey(tagName);
      if (k === "INICIO" || k === "FIM") continue;
      let notes = line.slice(idx + tStr.length).trim();
      notes = notes.replace(/^[:\-–—]\s*/g, "").trim();
      const dedupKey = k + "@" + tMs;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      drafts.push({
        tagName,
        type: "single",
        inMs: tMs,
        outMs: tMs,
        notes: notes || "",
      });
    }
  }

  if (!drafts.length) {
    const reFim = /\bFIM\s+VIDEO\s+(\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?)\b/gi;
    let mf: RegExpExecArray | null;
    while ((mf = reFim.exec(text))) {
      const tMs = parseTimeToMs(mf[1]);
      if (tMs >= 0) {
        drafts.push({
          tagName: "BLOCO",
          type: "single",
          inMs: tMs,
          outMs: tMs,
          notes: "FIM VIDEO",
        });
      }
    }
  }
  return drafts;
}