import { DOM } from '../dom/refs.js';
import { G } from '../globals.js';
import type { TagConfig, OcrRegion } from '../types.js';

export interface OcrAutoResult {
  text: string;
  region: OcrRegion | null;
}

let active = false;
let overlay: HTMLDivElement | null = null;
let rect: HTMLDivElement | null = null;
let startX = 0;
let startY = 0;
let finishPromise: ((res: OcrAutoResult | null) => void) | null = null;
let greenHighlight: HTMLDivElement | null = null;

/* =============================================================
   DETECTA E INVERTE CORES (fundo escuro → fundo claro)
   ============================================================= */
function detectAndInvertIfDark(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;
  let totalBrightness = 0;
  const sampleStep = 4;

  for (let i = 0; i < d.length; i += 4 * sampleStep) {
    const r = d[i], g = d[i+1], b = d[i+2];
    totalBrightness += (0.299 * r + 0.587 * g + 0.114 * b);
  }

  const avgBrightness = totalBrightness / (d.length / (4 * sampleStep));
  const isDark = avgBrightness < 128;

  if (isDark) {
    for (let i = 0; i < d.length; i += 4) {
      d[i] = 255 - d[i];
      d[i+1] = 255 - d[i+1];
      d[i+2] = 255 - d[i+2];
    }
    ctx.putImageData(imgData, 0, 0);
  }

  return isDark;
}

/* =============================================================
   PRÉ-PROCESSAMENTO
   ============================================================= */
function toGrayscale(imgData: ImageData): Uint8ClampedArray {
  const { data } = imgData;
  const gray = new Uint8ClampedArray(data.length / 4);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    gray[j] = 0.2126 * data[i] + 0.7152 * data[i+1] + 0.0722 * data[i+2];
  }
  return gray;
}

function autoContrast(data: Uint8ClampedArray): Uint8ClampedArray {
  let min = 255, max = 0;
  for (let i = 0; i < data.length; i++) {
    if (data[i] < min) min = data[i];
    if (data[i] > max) max = data[i];
  }
  if (max === min) return data;
  const range = max - min;
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i++) {
    out[i] = ((data[i] - min) / range) * 255;
  }
  return out;
}

/* =============================================================
   PÓS-PROCESSAMENTO: preserva acentos
   ============================================================= */
// Mapa de símbolos/caracteres que o Tesseract costuma confundir com dígitos
// quando o token é puramente numérico (sem nenhuma letra do alfabeto).
// Chave: caractere "ruído" capturado. Valor: dígito real correspondente.
const SYMBOL_TO_DIGIT: Record<string, string> = {
  '/': '7',
  '\\': '1',
  ']': '1',
  '[': '1',
  '|': '1',
  '!': '1',
  '¡': '1',
  ')': '1',
  '(': '1',
  '}': '1',
  '{': '1',
};

function postProcessOcr(raw: string): string {
  let text = raw.replace(/\n{3,}/g, '\n\n').trim();

  const words = text.split(/(\s+)/);
  const fixed = words.map(w => {
    if (!w.trim()) return w;
    const digits = (w.match(/\d/g) || []).length;
    const letters = (w.match(/[a-zA-Zçáéíóúãõâêôàü]/gi) || []).length;

    // Token sem NENHUMA letra alfabética: tratamos como puramente numérico.
    // Qualquer caractere que não seja dígito (nem separador decimal/milhar
    // já esperado) é ruído de OCR e deve virar o dígito mais parecido.
    if (digits > 0 && letters === 0) {
      return w.replace(/./g, (ch) => {
        if (/\d/.test(ch)) return ch;
        if (ch === ',' || ch === '.' || ch === '-') return ch; // separadores válidos
        return SYMBOL_TO_DIGIT[ch] ?? ch;
      });
    }

    if (digits > 0 && letters <= 2) {
      return w
        .replace(/O/g, '0')
        .replace(/o/g, '0')
        .replace(/l/g, '1')
        .replace(/I/g, '1')
        .replace(/S/g, '5')
        .replace(/s/g, '5')
        .replace(/B/g, '8');
    }
    return w;
  });

  text = fixed.join('').replace(/(\d),(\d)/g, '$1.$2');
  return text;
}

/* =============================================================
   OCR PRINCIPAL: português como padrão (API v5)
   ============================================================= */

/** Redimensiona, aplica padding e inverte (se necessário) a imagem de origem. */
function prepareBaseCanvas(canvas: HTMLCanvasElement): { tempCanvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const srcWidth = canvas.width;
  const srcHeight = canvas.height;
  if (srcWidth === 0 || srcHeight === 0) return null;

  // Aumentamos a altura mínima para preservar detalhes finos (acentos, cedilha)
  const MIN_HEIGHT = 400;
  const scale = Math.max(1, MIN_HEIGHT / srcHeight);
  const dstWidth = Math.round(srcWidth * scale);
  const dstHeight = Math.round(srcHeight * scale);
  const padX = Math.round(dstWidth * 0.03);
  const padY = Math.round(dstHeight * 0.03);
  const finalW = dstWidth + padX * 2;
  const finalH = dstHeight + padY * 2;

  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = finalW;
  tempCanvas.height = finalH;
  const ctx = tempCanvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, finalW, finalH);
  ctx.drawImage(canvas, padX, padY, dstWidth, dstHeight);

  const wasInverted = detectAndInvertIfDark(ctx, finalW, finalH);
  if (wasInverted) console.log('[OCR] Imagem invertida (dark mode)');

  return { tempCanvas, ctx };
}

/** Aplica contraste linear (autoContrast) sobre o canvas já preparado. */
function applyAutoContrast(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const imgData = ctx.getImageData(0, 0, width, height);
  const gray = toGrayscale(imgData);
  const contrasted = autoContrast(gray);

  const outData = new ImageData(width, height);
  for (let i = 0; i < contrasted.length; i++) {
    const v = contrasted[i];
    outData.data[i * 4] = v;
    outData.data[i * 4 + 1] = v;
    outData.data[i * 4 + 2] = v;
    outData.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(outData, 0, 0);
}

async function recognizeWithTesseract(canvas: HTMLCanvasElement): Promise<string> {
  const { createWorker } = await import('tesseract.js');

  // API v5: createWorker já carrega e inicializa tudo automaticamente.
  // langPath aponta para o diretório local (sem barra no final).
  // legacyCore + legacyLang habilitam o modelo Legacy que reconhece melhor
  // caracteres especiais do português (ç, ã, õ, ê, etc.).
  const worker = await createWorker('por', 1, {
    langPath: `${window.location.origin}/tesseract`,
    gzip: false,              // true se o arquivo for .traineddata.gz
    legacyCore: true,         // necessário para suporte ao modelo Legacy
    legacyLang: true,         // necessário para suporte ao modelo Legacy
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') {
        console.log(`[OCR] ${(m.progress * 100).toFixed(1)}%`);
      }
    },
    errorHandler: (e: Error | string) => console.error('[OCR Worker]', e),
  });

  console.log('[OCR] Reconhecendo...');
  const result = await worker.recognize(canvas);
  console.log('[OCR] Texto:', result.data.text.substring(0, 100));

  await worker.terminate();
  return result.data.text;
}

async function runOcrOnCanvas(canvas: HTMLCanvasElement): Promise<string> {
  const base = prepareBaseCanvas(canvas);
  if (!base) return '';
  const { tempCanvas, ctx } = base;

  try {
    applyAutoContrast(ctx, tempCanvas.width, tempCanvas.height);
    const rawText = await recognizeWithTesseract(tempCanvas);
    return postProcessOcr(rawText);
  } catch (err: unknown) {
    console.error('[OCR] ERRO:', err);
    alert('OCR falhou: ' + (err instanceof Error ? err.message : String(err)));
    return '';
  }
}

/* =============================================================
   HIGHLIGHT VERDE
   ============================================================= */
function showGreenHighlight(region: OcrRegion, duration: number = 2500) {
  if (greenHighlight) greenHighlight.remove();
  if (!DOM.player) return;

  const videoRect = DOM.player.getBoundingClientRect();
  const left = videoRect.left + (region.x / DOM.player.videoWidth) * videoRect.width;
  const top = videoRect.top + (region.y / DOM.player.videoHeight) * videoRect.height;
  const width = (region.width / DOM.player.videoWidth) * videoRect.width;
  const height = (region.height / DOM.player.videoHeight) * videoRect.height;

  greenHighlight = document.createElement('div');
  greenHighlight.className = 'ocr-green-highlight';
  greenHighlight.style.position = 'fixed';
  greenHighlight.style.left = `${left}px`;
  greenHighlight.style.top = `${top}px`;
  greenHighlight.style.width = `${width}px`;
  greenHighlight.style.height = `${height}px`;
  greenHighlight.style.border = '3px solid #00ff00';
  greenHighlight.style.backgroundColor = 'rgba(0, 255, 0, 0.2)';
  greenHighlight.style.pointerEvents = 'none';
  greenHighlight.style.zIndex = '10001';
  document.body.appendChild(greenHighlight);

  setTimeout(() => {
    greenHighlight?.remove();
    greenHighlight = null;
  }, duration);
}

/* =============================================================
   RETÂNGULO DO VÍDEO (object-fit: contain)
   ============================================================= */
function getVideoDisplayRect(video: HTMLVideoElement): { left: number; top: number; width: number; height: number } {
  const rect = video.getBoundingClientRect();
  const videoRatio = video.videoWidth / video.videoHeight;
  const rectRatio = rect.width / rect.height;

  let displayWidth = rect.width;
  let displayHeight = rect.height;
  let displayLeft = rect.left;
  let displayTop = rect.top;

  if (videoRatio > rectRatio) {
    displayHeight = rect.width / videoRatio;
    displayTop = rect.top + (rect.height - displayHeight) / 2;
  } else if (videoRatio < rectRatio) {
    displayWidth = rect.height * videoRatio;
    displayLeft = rect.left + (rect.width - displayWidth) / 2;
  }

  return { left: displayLeft, top: displayTop, width: displayWidth, height: displayHeight };
}

/* =============================================================
   SELEÇÃO COM MOUSE
   ============================================================= */
function cleanup() {
  active = false;
  overlay?.remove();
  rect?.remove();
  overlay = null;
  rect = null;
  document.removeEventListener('mousemove', onMove);
  document.removeEventListener('mouseup', onUp);
  document.removeEventListener('keydown', onKey);
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    cleanup();
    finishPromise?.(null);
  }
}

function onMove(e: MouseEvent) {
  if (!active || !rect) return;
  const left = Math.min(startX, e.clientX);
  const top = Math.min(startY, e.clientY);
  const w = Math.abs(e.clientX - startX);
  const h = Math.abs(e.clientY - startY);
  rect.style.left = `${left}px`;
  rect.style.top = `${top}px`;
  rect.style.width = `${w}px`;
  rect.style.height = `${h}px`;
  rect.style.display = 'block';
}

function onDown(e: MouseEvent) {
  if (e.button !== 0) return;
  startX = e.clientX;
  startY = e.clientY;
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
}

async function onUp(e: MouseEvent): Promise<void> {
  if (!active) return;
  document.removeEventListener('mousemove', onMove);
  document.removeEventListener('mouseup', onUp);

  const left = Math.min(startX, e.clientX);
  const top = Math.min(startY, e.clientY);
  const w = Math.abs(e.clientX - startX);
  const h = Math.abs(e.clientY - startY);

  overlay?.remove();
  rect?.remove();
  overlay = null;
  rect = null;

  if (w < 4 || h < 4) {
    cleanup();
    finishPromise?.(null);
    return;
  }

  const loading = document.createElement('div');
  loading.id = 'ocrLoading';
  loading.innerHTML = '<span>🔍 OCR…</span>';
  document.body.appendChild(loading);

  try {
    const displayRect = getVideoDisplayRect(DOM.player);
    const naturalW = DOM.player.videoWidth;
    const naturalH = DOM.player.videoHeight;

    const scaleX = naturalW / displayRect.width;
    const scaleY = naturalH / displayRect.height;

    const sourceX = (left - displayRect.left) * scaleX;
    const sourceY = (top - displayRect.top) * scaleY;
    const sourceW = w * scaleX;
    const sourceH = h * scaleY;

    const canvas = document.createElement('canvas');
    canvas.width = sourceW;
    canvas.height = sourceH;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(
      DOM.player,
      Math.max(0, sourceX), Math.max(0, sourceY), sourceW, sourceH,
      0, 0, sourceW, sourceH
    );

    const text = await runOcrOnCanvas(canvas);
    const region: OcrRegion = {
      x: sourceX / naturalW,
      y: sourceY / naturalH,
      width: sourceW / naturalW,
      height: sourceH / naturalH,
    };
    finishPromise?.({ text, region });
    if (region) {
      showGreenHighlight(region);
    }
  } catch (err: unknown) {
    console.error('[OCR] Erro:', err);
    alert('Erro OCR: ' + (err instanceof Error ? err.message : String(err)));
    finishPromise?.(null);
  } finally {
    loading.remove();
    cleanup();
  }
}

/* =============================================================
   FUNÇÕES EXPORTADAS
   ============================================================= */
export async function captureOcrLearningRegion(): Promise<OcrAutoResult | null> {
  if (active) return null;
  active = true;

  overlay = document.createElement('div');
  overlay.id = 'ocrOverlay';
  rect = document.createElement('div');
  rect.id = 'ocrRect';

  document.body.appendChild(overlay);
  document.body.appendChild(rect);

  overlay.addEventListener('mousedown', onDown);
  document.addEventListener('keydown', onKey);

  return new Promise((resolve) => {
    finishPromise = resolve;
  });
}

export async function runOcrFromSavedRegion(cfg: TagConfig): Promise<OcrAutoResult | null> {
  if (!cfg.ocrAuto || !cfg.ocrRegion) return null;

  const loading = document.createElement('div');
  loading.id = 'ocrLoading';
  loading.innerHTML = '<span>🔍 OCR…</span>';
  document.body.appendChild(loading);

  try {
    const naturalW = DOM.player.videoWidth;
    const naturalH = DOM.player.videoHeight;
    const x = cfg.ocrRegion.x * naturalW;
    const y = cfg.ocrRegion.y * naturalH;
    const w = cfg.ocrRegion.width * naturalW;
    const h = cfg.ocrRegion.height * naturalH;

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(DOM.player, x, y, w, h, 0, 0, w, h);
    const text = await runOcrOnCanvas(canvas);
    showGreenHighlight(cfg.ocrRegion);
    return { text, region: null };
  } catch (err: unknown) {
    console.error('[OCR] Auto OCR failed:', err);
    return { text: '', region: null };
  } finally {
    loading.remove();
  }
}

export async function startOcrCapture() {
  if (!DOM.annotateModal || !DOM.annotateText) return;

  DOM.annotateModal.classList.remove('show');

  const ocr = await captureOcrLearningRegion();
  if (!ocr) {
    DOM.annotateModal.classList.add('show');
    return;
  }

  DOM.annotateModal.classList.add('show');
  const ta = DOM.annotateText;
  const insert = ocr.text.length ? ocr.text + ' ' : '';
  ta.value = ta.value.length ? ta.value + ' ' + insert : insert;
  ta.focus();
  const end = ta.value.length;
  ta.setSelectionRange(end, end);
}

/* =============================================================
   ATALHO Ctrl+Shift+O — OCR DIRETO NO SEGMENTO SELECIONADO
   Pergunta manual/automático na primeira vez para cada tag, e
   reaproveita a resposta (e a região salva em TagConfig.ocrRegion)
   nas próximas vezes, até que um novo vídeo seja aberto.
   ============================================================= */

/** Pergunta ao usuário se o OCR desta tag deve ser manual ou automático. */
function askOcrShortcutMode(): Promise<'manual' | 'auto'> {
  return new Promise((resolve) => {
    const modal = document.getElementById('modalOcrMode');
    const optionsContainer = document.getElementById('ocrModeOptions');
    const btnConfirmar = document.getElementById('btnConfirmarOcrMode');
    if (!modal || !optionsContainer || !btnConfirmar) {
      resolve('manual'); // fallback defensivo caso o modal não exista no HTML
      return;
    }

    // Reseta seleção visual para o padrão (manual) toda vez que abre
    let currentMode: 'manual' | 'auto' = 'manual';
    optionsContainer.querySelectorAll<HTMLButtonElement>('.ocr-mode-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === 'manual');
    });

    const handleOptionClick = (e: Event) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.ocr-mode-btn');
      if (!btn) return;
      currentMode = (btn.dataset.mode === 'auto' ? 'auto' : 'manual');
      optionsContainer.querySelectorAll('.ocr-mode-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    };

    modal.classList.add('show');
    optionsContainer.addEventListener('click', handleOptionClick);

    const handleConfirm = () => {
      modal.classList.remove('show');
      optionsContainer.removeEventListener('click', handleOptionClick);
      btnConfirmar.removeEventListener('click', handleConfirm);
      resolve(currentMode);
    };

    btnConfirmar.addEventListener('click', handleConfirm);
  });
}

/**
 * Resultado do atalho de OCR por tag:
 * - null: usuário cancelou explicitamente (Esc ou seleção vazia/pequena
 *   demais) — nenhuma tentativa de OCR chegou a rodar.
 * - { text: '', ran: true }: o OCR rodou normalmente, mas não conseguiu
 *   ler nenhum texto na área selecionada.
 * - { text: '...', ran: true }: OCR rodou e leu texto com sucesso.
 */
export interface OcrShortcutResult {
  text: string;
  ran: boolean;
}

/**
 * Executa o fluxo de OCR do atalho Ctrl+Shift+O para uma tag específica.
 * - Primeira vez para esta tag (nesta sessão de vídeo): pergunta manual/auto.
 * - Manual: sempre abre seleção de área com o mouse.
 * - Automático: usa a região salva em TagConfig.ocrRegion; se ainda não
 *   houver região salva, pede para desenhar uma vez e memoriza para as
 *   próximas capturas desta tag.
 * Retorna null se o usuário cancelou a seleção (Esc ou área muito pequena);
 * retorna um objeto com o texto (possivelmente vazio) se o OCR chegou a rodar.
 */
export async function runOcrShortcutForTag(
  tagCfg: TagConfig,
  saveTagsToStorage: (tags: TagConfig[]) => void
): Promise<OcrShortcutResult | null> {
  let mode = G.ocrShortcutModeByTag[tagCfg.tag];

  if (!mode) {
    mode = await askOcrShortcutMode();
    G.ocrShortcutModeByTag[tagCfg.tag] = mode;
  }

  if (mode === 'auto') {
    if (tagCfg.ocrRegion) {
      const result = await runOcrFromSavedRegion({ ...tagCfg, ocrAuto: true });
      // runOcrFromSavedRegion só retorna null em caso de erro interno (try/catch),
      // não por cancelamento do usuário — então aqui sempre consideramos "rodou".
      return { text: result?.text?.trim() ?? '', ran: true };
    }

    // Automático mas ainda sem região salva: pede para desenhar uma vez
    const result = await captureOcrLearningRegion();
    if (!result) return null; // cancelamento explícito (Esc ou seleção vazia)

    if (result.region) {
      tagCfg.ocrRegion = result.region;
      saveTagsToStorage(G.state.tags);
    }

    return { text: result.text?.trim() ?? '', ran: true };
  }

  // Modo manual: sempre desenha a área
  const result = await captureOcrLearningRegion();
  if (!result) return null; // cancelamento explícito (Esc ou seleção vazia)
  return { text: result.text?.trim() ?? '', ran: true };
}

/**
 * Reseta as escolhas de modo (manual/auto) do atalho de OCR para todas as
 * tags. Deve ser chamado sempre que um novo vídeo é aberto (junto com o
 * reset de TagConfig.ocrRegion que já acontece em resetAfterLoad).
 */
export function resetOcrShortcutModes() {
  G.ocrShortcutModeByTag = {};
}