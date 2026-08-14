import { G } from '../globals.js';
import { DOM } from '../dom/refs.js';
import { clamp, escapeHtml } from '../utils/common.js';
import { toggleTagSegment, removeSegment, mergeSelectedSegments } from '../segments/index.js';
import { openAnnotateModal, editSegmentTime } from './modals.js';
import { snapTimeToFrame } from '../player/index.js';
import { syncNeedlePagedCamera, updateTimelineLight, updateRulerTimeBox } from '../waveform/index.js';
import { dispatch } from '../store.js';

/* ═══════════════════════════════════════════════════════════
MENU DE CONTEXTO PADRÃO (1 SEGMENTO)
═══════════════════════════════════════════════════════════ */
export function showContextMenu(e: Event, segmentId: string) {
  if (!DOM.contextMenu) return;
  const me = e as MouseEvent;
  const menu = DOM.contextMenu;

  menu.innerHTML = `
    <div class="ctx-item" data-action="edit" role="menuitem" tabindex="0">Editar</div>
    <div class="ctx-item" data-action="annotate" role="menuitem" tabindex="0">Adicionar Anotação</div>
    <div class="ctx-item" data-action="removeout" role="menuitem" tabindex="0">Remover Tempo Final</div>
    <div class="ctx-item" data-action="remove" role="menuitem" tabindex="0">Remover Tudo</div>
  `;

  menu.classList.add("show");

  menu.querySelectorAll<HTMLElement>(".ctx-item").forEach((item) => {
    item.onclick = (evt: MouseEvent) => {
      evt.preventDefault();
      evt.stopPropagation();
      handleContextAction(item.dataset.action ?? "", segmentId);
      hideContextMenu();
    };
  });

  const margin = 8;
  menu.style.left = `${me.clientX}px`;
  menu.style.top = `${me.clientY}px`;

  requestAnimationFrame(() => {
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    let left = me.clientX;
    let top = me.clientY - h - margin;

    left = clamp(left, margin, window.innerWidth - w - margin);
    top = clamp(top, margin, window.innerHeight - h - margin);

    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  });
}

export function hideContextMenu() {
  DOM.contextMenu?.classList.remove("show");
}

export function clearOpenRefBySegmentId(segmentId: string) {
  Object.keys(G.state.openByTag).forEach(tag => {
    if (G.state.openByTag[tag] === segmentId) G.state.openByTag[tag] = null;
  });
}

export function handleContextAction(action: string, segmentId: string) {
  const seg = G.state.segments.find(s => s.id === segmentId);
  if (!seg) return;
  switch (action) {
    case "edit": editSegmentTime(seg); break;
    case "annotate": openAnnotateModal(seg); break;
    case "remove": removeSegment(segmentId); break;
    case "removeout": case "remove_out": case "remove-out": {
      const tagCfg = G.state.tags.find(t => t.tag === seg.tag);
      seg.out = seg.in;
      if (tagCfg?.type === "toggle") {
        seg.isSingle = false;
        G.state.openByTag[seg.tag] = seg.id;
      } else {
        seg.isSingle = true;
      }
      G.state.currentSegmentId = seg.id;
      break;
    }
  }
}

/* ═══════════════════════════════════════════════════════════
MENU DE CONTEXTO DA TIMELINE (TAGS)
═══════════════════════════════════════════════════════════ */
export function showTimelineTagContextMenu(e: MouseEvent) {
  if (!DOM.contextMenu) return;
  if (shouldLockExecution()) return;

  e.preventDefault();
  e.stopPropagation();

  setTimeFromClientX(e.clientX);

  if (G.waveformMode === "waveform" && G.waveformFollowMode === "needle-moves") {
    syncNeedlePagedCamera();
    updateTimelineLight();
  }

  const enabledTags = G.state.tags.filter(t => t.enabled);
  if (!enabledTags.length) return;

  const menu = DOM.contextMenu;

  menu.innerHTML = enabledTags
    .map((tag) => {
      const isOpen = tag.type === "toggle" && !!G.state.openByTag[tag.tag];
      const label = `${tag.name.toUpperCase()}${isOpen ? " (ABERTO)" : ""}`;
      return `<div class="ctx-item" data-tag="${escapeHtml(tag.tag)}"> ${escapeHtml(label)} </div>`;
    })
    .join("");

  menu.classList.add("show");

  menu.querySelectorAll<HTMLElement>(".ctx-item").forEach((item) => {
    item.onclick = (evt: MouseEvent) => {
      evt.preventDefault();
      evt.stopPropagation();
      const tag = item.dataset.tag;
      if (tag) toggleTagSegment(tag);
      hideContextMenu();
    };
  });

  const margin = 8;
  menu.style.left = `${e.clientX}px`;
  menu.style.top = `${e.clientY}px`;

  requestAnimationFrame(() => {
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const left = clamp(e.clientX, margin, window.innerWidth - w - margin);
    const top = clamp(e.clientY, margin, window.innerHeight - h - margin);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  });
}

/* ═══════════════════════════════════════════════════════════
MENU DE CONTEXTO PARA SELEÇÃO MÚLTIPLA (BATCH)
═══════════════════════════════════════════════════════════ */
export function showBatchContextMenu(e: MouseEvent, segmentIds: string[]) {
  if (!DOM.contextMenu) return;
  const menu = DOM.contextMenu;

  menu.innerHTML = `
    <div class="ctx-item" data-batch-action="merge">Mesclar ${segmentIds.length} segmentos</div>
    <div class="ctx-item" data-batch-action="edit-tag">Editar tag de todos…</div>
    <div class="ctx-item" data-batch-action="delete-all" style="color:#ff1744">Excluir todos (${segmentIds.length})</div>
  `;

  menu.classList.add("show");

  menu.querySelectorAll<HTMLElement>(".ctx-item").forEach((item) => {
    item.onclick = (evt: MouseEvent) => {
      evt.preventDefault();
      evt.stopPropagation();
      handleBatchAction(item.dataset.batchAction ?? "", segmentIds);
      hideContextMenu();
    };
  });

  const margin = 8;
  menu.style.left = `${e.clientX}px`;
  menu.style.top = `${e.clientY}px`;

  requestAnimationFrame(() => {
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    let left = e.clientX;
    let top = e.clientY - h - margin;

    left = clamp(left, margin, window.innerWidth - w - margin);
    top = clamp(top, margin, window.innerHeight - h - margin);

    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  });
}

async function handleBatchAction(action: string, segmentIds: string[]) {
  switch (action) {
    case "merge": {
      G.state.selectedForMerge.clear();
      for (const id of segmentIds) G.state.selectedForMerge.add(id);
      mergeSelectedSegments();
      G.state.selectedForBatch.clear();
      break;
    }
    case "delete-all": {
      const confirmado = await new Promise<boolean>((resolve) => {
        setTimeout(() => {
          const resposta = confirm(`Excluir ${segmentIds.length} segmento(s) selecionado(s)?\n\nEsta ação não pode ser desfeita.`);
          resolve(resposta);
        }, 50);
      });

      if (!confirmado) {
        console.log('[BATCH] Exclusão cancelada pelo usuário');
        return;
      }

      console.log(`[BATCH] Excluindo ${segmentIds.length} segmentos...`);

      for (const id of segmentIds) {
        removeSegment(id);
      }

      G.state.selectedForBatch.clear();
      break;
    }
    case "edit-tag": {
      openBatchEditTagModal(segmentIds);
      break;
    }
  }
}

let currentBatchEditIds: string[] = [];

export function openBatchEditTagModal(segmentIds: string[]) {
  currentBatchEditIds = [...segmentIds];

  let modal = document.getElementById('batchEditTagModal') as HTMLDivElement | null;

  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'batchEditTagModal';
    modal.className = 'modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = `
      <div class="modal-content" style="width: clamp(280px, 32vw, 380px); padding: 16px 18px;">
        <span class="modal-close" id="batchEditTagClose" role="button" tabindex="0" aria-label="Fechar" title="Fechar">×</span>
        <h2 id="batchEditTagTitle" style="font-size: 12px; margin-bottom: 12px;">EDITAR TAG</h2>
        <div class="form-group">
          <label for="batchTagSelect">Nova TAG para todos:</label>
          <select id="batchTagSelect"></select>
        </div>
        <div class="modal-buttons">
          <button id="batchTagSave" class="modal-btn-primary" type="button">Aplicar</button>
          <button id="batchTagCancel" class="modal-btn-secondary" type="button">Cancelar</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.style.pointerEvents = 'auto';

    document.getElementById('batchEditTagClose')?.addEventListener('click', () => {
      modal?.classList.remove('show');
    });
    document.getElementById('batchTagCancel')?.addEventListener('click', () => {
      modal?.classList.remove('show');
    });

    document.getElementById('batchTagSave')?.addEventListener('click', () => {
      const select = document.getElementById('batchTagSelect') as HTMLSelectElement | null;
      if (!select) return;
      const newTag = select.value;
      if (!newTag) return;

      const tagCfg = G.state.tags.find((t) => t.tag === newTag);
      const isSingle = tagCfg?.type === 'single';

      for (const id of currentBatchEditIds) {
        const seg = G.state.segments.find((s) => s.id === id);
        if (seg) {
          dispatch({
            type: 'segments/update',
            payload: {
              id,
              partial: {
                tag: newTag,
                isSingle,
                out: isSingle ? seg.in : seg.out,
              },
            },
          });
        }
      }

      G.state.selectedForBatch.clear();
      modal?.classList.remove('show');
    });
  }

  const title = document.getElementById('batchEditTagTitle');
  if (title) {
    title.textContent = `EDITAR TAG — ${currentBatchEditIds.length} SEGMENTO${currentBatchEditIds.length !== 1 ? 'S' : ''}`;
  }

  const select = document.getElementById('batchTagSelect') as HTMLSelectElement | null;
  if (select) {
    select.innerHTML = '';
    for (const t of G.state.tags) {
      const opt = document.createElement('option');
      opt.value = t.tag;
      opt.textContent = t.name.toUpperCase();
      select.appendChild(opt);
    }
  }

  modal.classList.add('show');
}

/* ═══════════════════════════════════════════════════════════
FUNÇÕES AUXILIARES DE TEMPO
═══════════════════════════════════════════════════════════ */
export function setTimeFromClientX(clientX: number) {
  if (!Number.isFinite(G.state.duration) || !G.state.duration) return;

  const rect = DOM.timelineTrack.getBoundingClientRect();
  let x = clamp(clientX - rect.left, 0, rect.width);

  const style = getComputedStyle(DOM.timelineTrack);
  const padL = parseFloat(style.paddingLeft || "0");
  const padR = parseFloat(style.paddingRight || "0");
  const innerW = Math.max(1, rect.width - padL - padR);

  x = clamp(x - padL, 0, innerW);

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

  try { DOM.player.pause(); } catch {}

  DOM.player.currentTime = clamp(snapTimeToFrame(nextTime), 0, G.state.duration);

  if (G.waveformMode === "waveform" && G.waveformFollowMode === "wave-moves") {
    G.customAnchorRatio = clamp(x / innerW, 0, 1);
  }

  updateTimelineLight();
  updateRulerTimeBox();
}

function shouldLockExecution(): boolean {
  return G.isLoadingVideo || !DOM.player.src || DOM.player.readyState < 2;
}