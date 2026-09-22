// store.ts — Store central com pub/sub para o estado global
import { G } from './globals.js';
import { pushHistory } from './history.js';  // ← NOVO

type Listener = () => void;

export type StoreAction =
  | { type: 'segments/add'; payload: { id: string; in: number; out: number; tag: string; notes?: string; label?: string; isSingle?: boolean } }
  | { type: 'segments/remove'; payload: { id: string } }
  | { type: 'segments/update'; payload: { id: string; partial: Partial<typeof G.state.segments[0]> } }
  | { type: 'segments/clear' }
  | { type: 'segments/select'; payload: { id: string | null } }
  | { type: 'segments/merge'; payload: { ids: string[] } }
  | { type: 'segments/toggleMerge' }
  | { type: 'segments/batchSelect'; payload: { id: string; toggle?: boolean; clear?: boolean } }
  | { type: 'segments/batchSelectRange'; payload: { ids: string[] } }
  | { type: 'segments/batchSelectClear' }
  | { type: 'tags/toggle'; payload: { tag: string } }
  | { type: 'tags/add'; payload: { tag: string; name: string; hotkey: string; type: 'toggle' | 'single'; enabled?: boolean; fixed?: boolean } }
  | { type: 'tags/remove'; payload: { tag: string } }
  | { type: 'tags/update'; payload: { tag: string; partial: Partial<typeof G.state.tags[0]> } }
  | { type: 'tags/setOpen'; payload: { tag: string; segmentId: string | null } }
  | { type: 'player/setTime'; payload: { time: number } }
  | { type: 'player/setDuration'; payload: { duration: number } }
  | { type: 'player/setPlaying'; payload: { isPlaying: boolean } }
  | { type: 'waveform/setZoom'; payload: { zoom: number } }
  | { type: 'waveform/setCameraX'; payload: { cameraX: number } }
  | { type: 'batch'; payload: { actions: StoreAction[] } };

const listeners = new Map<string, Set<Listener>>();
let batchDepth = 0;
let pendingKeys = new Set<string>();

// ← NOVO: ações que devem gravar histórico
const HISTORY_ACTIONS = new Set<string>([
  'segments/add',
  'segments/remove',
  'segments/update',
  'segments/clear',
  'segments/merge',
  'tags/remove',
]);

function emit(key: string) {
  if (batchDepth > 0) {
    pendingKeys.add(key);
    return;
  }
  const set = listeners.get(key);
  if (!set) return;
  [...set].forEach((fn) => {
    try { fn(); } catch (e) { console.error(`[Store] listener error on ${key}:`, e); }
  });
}

function emitAll(keys: Iterable<string>) {
  for (const k of keys) emit(k);
}

export function subscribe(key: string, fn: Listener): () => void {
  if (!listeners.has(key)) listeners.set(key, new Set());
  listeners.get(key)!.add(fn);
  return () => {
    listeners.get(key)?.delete(fn);
  };
}

export function batch(fn: () => void) {
  batchDepth++;
  try {
    fn();
  } finally {
    batchDepth--;
    if (batchDepth === 0) {
      const keys = new Set(pendingKeys);
      pendingKeys.clear();
      emitAll(keys);
    }
  }
}

export function dispatch(action: StoreAction) {
  if (action.type === 'batch') {
    pushHistory();  // ← NOVO: grava antes do batch
    batch(() => {
      for (const a of action.payload.actions) dispatch(a);
    });
    return;
  }

  // ← NOVO: grava histórico antes de mutações de segmentos
  if (HISTORY_ACTIONS.has(action.type) && batchDepth === 0) {
    pushHistory();
  }

  let changed = false;

  switch (action.type) {
    case 'segments/add': {
      const { payload } = action;
      G.state.segments.push({
        id: payload.id,
        in: payload.in,
        out: payload.out,
        tag: payload.tag,
        notes: payload.notes ?? '',
        label: payload.label ?? `Segmento ${G.state.segments.length + 1}`,
        isSingle: payload.isSingle ?? false,
      });
      G.state.currentSegmentId = payload.id;
      changed = true;
      emit('segments');
      emit('segments/count');
      emit('segments/selected');
      break;
    }
    case 'segments/remove': {
      const { id } = action.payload;
      Object.keys(G.state.openByTag).forEach((t) => {
        if (G.state.openByTag[t] === id) G.state.openByTag[t] = null;
      });
      G.state.segments = G.state.segments.filter((s) => s.id !== id);
      if (G.state.currentSegmentId === id) G.state.currentSegmentId = null;
      G.state.selectedForMerge.delete(id);
      changed = true;
      emit('segments');
      emit('segments/count');
      emit('segments/selected');
      emit('tags/status');
      break;
    }
    case 'segments/update': {
      const { id, partial } = action.payload;
      const seg = G.state.segments.find((s) => s.id === id);
      if (seg) {
        Object.assign(seg, partial);
        changed = true;
        emit('segments');
        emit('segments/selected');
      }
      break;
    }
    case 'segments/clear': {
      G.state.segments = [];
      G.state.currentSegmentId = null;
      G.state.tags.forEach((t) => (G.state.openByTag[t.tag] = null));
      G.state.selectedForMerge.clear();
      G.state.mergeMode = false;
      changed = true;
      emit('segments');
      emit('segments/count');
      emit('segments/selected');
      emit('tags/status');
      break;
    }
    case 'segments/select': {
      G.state.currentSegmentId = action.payload.id;
      changed = true;
      emit('segments/selected');
      emit('segments');
      break;
    }
    case 'segments/merge': {
      const ids = action.payload.ids;
      const selected = G.state.segments
        .filter((s) => ids.includes(s.id))
        .sort((a, b) => a.in - b.in);
      if (selected.length < 2) break;
      const first = selected[0];
      const last = selected[selected.length - 1];
      const tagCounts = new Map<string, number>();
      for (const s of selected) {
        tagCounts.set(s.tag, (tagCounts.get(s.tag) || 0) + 1);
      }
      let bestTag = first.tag;
      let bestCount = 0;
      for (const [tag, count] of tagCounts) {
        if (count > bestCount) {
          bestCount = count;
          bestTag = tag;
        }
      }
      const allNotes = selected
        .map((s) => s.notes?.trim())
        .filter(Boolean)
        .join('\n');
      const merged = {
        id: 'seg_' + Date.now(),
        in: first.in,
        out: last.out,
        tag: bestTag,
        notes: allNotes,
        label: first.label,
        isSingle: false,
      };
      for (const id of ids) {
        Object.keys(G.state.openByTag).forEach((t) => {
          if (G.state.openByTag[t] === id) G.state.openByTag[t] = null;
        });
      }
      G.state.segments = G.state.segments.filter((s) => !ids.includes(s.id));
      G.state.segments.push(merged);
      G.state.segments.sort((a, b) => a.in - b.in);
      G.state.selectedForMerge.clear();
      G.state.mergeMode = false;
      G.state.currentSegmentId = merged.id;
      changed = true;
      emit('segments');
      emit('segments/count');
      emit('segments/selected');
      emit('tags/status');
      break;
    }
    case 'segments/toggleMerge': {
      G.state.mergeMode = !G.state.mergeMode;
      if (!G.state.mergeMode) G.state.selectedForMerge.clear();
      changed = true;
      emit('segments/mergeMode');
      emit('segments');
      break;
    }
    case 'segments/batchSelect': {
      const { id, toggle, clear } = action.payload;
      if (clear) {
        G.state.selectedForBatch.clear();
      } else if (toggle) {
        if (G.state.selectedForBatch.has(id)) {
          G.state.selectedForBatch.delete(id);
        } else {
          G.state.selectedForBatch.add(id);
        }
      } else {
        G.state.selectedForBatch.add(id);
      }
      changed = true;
      emit('segments/batchSelection');
      emit('segments');
      break;
    }
    case 'segments/batchSelectRange': {
      // Adiciona todos os ids do intervalo à seleção existente (não substitui,
      // não faz toggle — igual ao comportamento padrão de Shift+clique em
      // listas do Windows Explorer/Excel: sempre soma o range à seleção atual).
      for (const id of action.payload.ids) {
        G.state.selectedForBatch.add(id);
      }
      changed = true;
      emit('segments/batchSelection');
      emit('segments');
      break;
    }
    case 'segments/batchSelectClear': {
      G.state.selectedForBatch.clear();
      changed = true;
      emit('segments/batchSelection');
      emit('segments');
      break;
    }
    case 'tags/toggle': {
      const cfg = G.state.tags.find((t) => t.tag === action.payload.tag);
      if (cfg) {
        cfg.enabled = !cfg.enabled;
        changed = true;
        emit('tags');
        emit('tags/status');
      }
      break;
    }
    case 'tags/add': {
      const p = action.payload;
      G.state.tags.push({
        tag: p.tag,
        name: p.name,
        hotkey: p.hotkey,
        enabled: p.enabled ?? true,
        fixed: p.fixed ?? false,
        type: p.type,
      });
      G.state.openByTag[p.tag] = null;
      changed = true;
      emit('tags');
      emit('tags/status');
      break;
    }
    case 'tags/remove': {
      const tag = action.payload.tag;
      G.state.segments = G.state.segments.filter((s) => s.tag !== tag);
      delete G.state.openByTag[tag];
      G.state.tags = G.state.tags.filter((t) => t.tag !== tag);
      changed = true;
      emit('tags');
      emit('segments');
      emit('tags/status');
      emit('segments/count');
      break;
    }
    case 'tags/update': {
      const { tag, partial } = action.payload;
      const cfg = G.state.tags.find((t) => t.tag === tag);
      if (cfg) {
        Object.assign(cfg, partial);
        changed = true;
        emit('tags');
      }
      break;
    }
    case 'tags/setOpen': {
      const { tag, segmentId } = action.payload;
      G.state.openByTag[tag] = segmentId;
      changed = true;
      emit('tags/status');
      break;
    }
    case 'player/setTime': {
      G.state.currentTime = action.payload.time;
      changed = true;
      emit('player/time');
      break;
    }
    case 'player/setDuration': {
      G.state.duration = action.payload.duration;
      changed = true;
      emit('player/duration');
      break;
    }
    case 'player/setPlaying': {
      G.state.isPlaying = action.payload.isPlaying;
      changed = true;
      emit('player/playing');
      break;
    }
    case 'waveform/setZoom': {
      if (G.glEngine) {
        G.glEngine.zoom = action.payload.zoom;
        changed = true;
        emit('waveform');
      }
      break;
    }
    case 'waveform/setCameraX': {
      if (G.glEngine) {
        G.glEngine.cameraX = action.payload.cameraX;
        changed = true;
        emit('waveform');
      }
      break;
    }
  }

  if (changed) {
    emit('state/changed');
  }
}

export const getState = () => G.state;
export const getGL = () => G.glEngine;