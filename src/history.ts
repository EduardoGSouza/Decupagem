/* =============================================================
HISTORY — Sistema de Undo/Redo baseado em snapshots
============================================================= */
import { G } from './globals.js';
import type { Segment } from './types.js';

type Snapshot = {
  segments: Segment[];
  currentSegmentId: string | null;
  openByTag: Record<string, string | null>;
};

const undoStack: Snapshot[] = [];
const redoStack: Snapshot[] = [];
const MAX_HISTORY = 150;

function takeSnapshot(): Snapshot {
  return {
    segments: JSON.parse(JSON.stringify(G.state.segments)),
    currentSegmentId: G.state.currentSegmentId,
    openByTag: { ...G.state.openByTag },
  };
}

function restoreSnapshot(snap: Snapshot): void {
  G.state.segments = snap.segments;
  G.state.currentSegmentId = snap.currentSegmentId;
  G.state.openByTag = { ...snap.openByTag };
}

/** Registra o estado atual antes de uma mutação. */
export function pushHistory(): void {
  undoStack.push(takeSnapshot());
  if (undoStack.length > MAX_HISTORY) undoStack.shift();
  // Nova ação limpa a pilha de redo
  redoStack.length = 0;
}

/** Desfaz a última mutação. Retorna true se desfez. */
export function undo(): boolean {
  if (undoStack.length === 0) return false;
  redoStack.push(takeSnapshot());
  const prev = undoStack.pop()!;
  restoreSnapshot(prev);
  return true;
}

/** Refaz a última mutação desfeita. Retorna true se refez. */
export function redo(): boolean {
  if (redoStack.length === 0) return false;
  undoStack.push(takeSnapshot());
  const next = redoStack.pop()!;
  restoreSnapshot(next);
  return true;
}

export function canUndo(): boolean {
  return undoStack.length > 0;
}

export function canRedo(): boolean {
  return redoStack.length > 0;
}

export function clearHistory(): void {
  undoStack.length = 0;
  redoStack.length = 0;
}

export function getHistoryInfo(): { undoCount: number; redoCount: number } {
  return { undoCount: undoStack.length, redoCount: redoStack.length };
}