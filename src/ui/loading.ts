import { DOM } from '../dom/refs.js';

/**
 * Overlay de carregamento global — usado em TODOS os processos pesados
 * (transcodificação, waveform, detectores, audio matching, etc.)
 */

export function showLoadingOverlay(label: string) {
  const overlay = DOM.customLoadingOverlay;
  const filenameEl = document.getElementById('loadingFilename') as HTMLDivElement | null;
  const percentEl = document.getElementById('loadingPercent') as HTMLDivElement | null;
  const fillEl = document.getElementById('loadingBarFill') as HTMLDivElement | null;
  if (overlay) overlay.style.display = 'flex';
  if (filenameEl) filenameEl.textContent = label;
  if (percentEl) percentEl.textContent = '0%';
  if (fillEl) fillEl.style.width = '0%';
}

export function updateLoadingOverlay(label: string, percent: number) {
  const filenameEl = document.getElementById('loadingFilename') as HTMLDivElement | null;
  const percentEl = document.getElementById('loadingPercent') as HTMLDivElement | null;
  const fillEl = document.getElementById('loadingBarFill') as HTMLDivElement | null;
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  if (filenameEl) filenameEl.textContent = label;
  if (percentEl) percentEl.textContent = `${p}%`;
  if (fillEl) fillEl.style.width = `${p}%`;
}

export function hideLoadingOverlay() {
  const overlay = DOM.customLoadingOverlay;
  if (overlay) overlay.style.display = 'none';
}
