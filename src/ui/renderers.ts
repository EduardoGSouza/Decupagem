import { G } from '../globals.js';
import { DOM, tagsListWaveform } from '../dom/refs.js';
import { SEGMENT_COLORS } from '../constants.js';
import { escapeHtml, clamp } from '../utils/common.js';
import { formatTimeMs } from '../utils/time.js';
import { selectSegment, removeSegment, toggleSegmentForMerge, getSegmentsForList, changeSegmentTag } from '../segments/index.js';
import { showContextMenu, showBatchContextMenu } from './context-menu.js'; // ← ADICIONADO showBatchContextMenu
import { editSegmentTime } from './modals.js';
import { renderWaveformSegmentOverlay } from '../waveform/index.js';
import { dispatch } from '../store.js'; // ← ADICIONADO dispatch

/* =============================================================
DELEGAÇÃO DE EVENTOS — evita recriar listeners a cada render
============================================================= */
let segDelegationOk = false;
let timelineDelegationOk = false;
let tagsDelegationOk = false;

/**
 * "Âncora" da seleção em intervalo (Shift+clique): guarda o id do último
 * segmento clicado normalmente (sem Ctrl/Shift). Um Shift+clique posterior
 * seleciona todos os segmentos entre essa âncora e o item clicado, na
 * ordem em que aparecem na lista (mesmo comportamento de listas do
 * Windows Explorer / planilhas).
 */
let rangeSelectAnchorId: string | null = null;

export function renderSegmentsList() {
  const list = document.querySelector(".segments-list");
  if (!list) return;

  G.state.segments.sort((a, b) => {
    if (a.in !== b.in) return a.in - b.in;
    if (a.out !== b.out) return a.out - b.out;
    return String(a.id).localeCompare(String(b.id));
  });

  DOM.segmentsList.innerHTML = G.state.segments
    .map((seg, idx) => {
      const segColor = SEGMENT_COLORS[idx % SEGMENT_COLORS.length];
      const isActive = G.state.currentSegmentId === seg.id;
      const isBatchSelected = G.state.selectedForBatch.has(seg.id); // ← NOVO: verifica seleção batch
      const tagName = G.state.tags.find((t) => t.tag === seg.tag)?.name ?? seg.tag;
      const tagText = (tagName ?? seg.tag).toUpperCase();
      const tagCfg = G.state.tags.find((t) => t.tag === seg.tag);
      const isSingle = seg.isSingle || tagCfg?.type === "single";
      const timeText = isSingle ? formatTimeMs(seg.in / 1000) : `${formatTimeMs(seg.in / 1000)} - ${formatTimeMs(seg.out / 1000)}`;

      return `<div class="segment-item ${isActive ? 'active' : ''}${isBatchSelected ? ' batch-selected' : ''}${G.state.mergeMode ? ' merge-selectable' : ''}${G.state.mergeMode && G.state.selectedForMerge.has(seg.id) ? ' merge-selected' : ''}" data-id="${seg.id}" style="--segment-color: ${segColor}">
        <div class="segment-main">
          <div class="segment-line">
            <span class="segment-number">${idx + 1}</span>
            <span class="segment-times">${escapeHtml(timeText)}</span>
            <span class="segment-tag">${escapeHtml(tagText)}</span>
          </div>
          <button class="segment-item-close" data-id="${seg.id}" title="Remover" aria-label="Remover">✕</button>
          ${seg.notes ? `<div class="segment-notes">${escapeHtml(seg.notes)}</div>` : ''}
        </div>
      </div>`;
    })
    .join("");

  DOM.segmentCount.textContent = String(G.state.segments.length);

  // ROLAGEM PARA O SEGMENTO ATIVO
  requestAnimationFrame(() => {
    if (!DOM.segmentsList) return;
    const activeId = G.state.currentSegmentId;
    if (!activeId) {
      DOM.segmentsList.scrollTop = 0;
      return;
    }
    const activeEl = DOM.segmentsList.querySelector(`.segment-item[data-id="${activeId}"]`) as HTMLElement | null;
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  });
  /* ── Delegação: roda apenas uma vez na vida ── */
  if (!segDelegationOk) {
    segDelegationOk = true;
    
    DOM.segmentsList.addEventListener("click", (e) => {
      const closeBtn = (e.target as HTMLElement).closest<HTMLElement>(".segment-item-close");
      if (closeBtn) {
        e.stopPropagation();
        removeSegment(closeBtn.dataset.id!);
        return;
      }
      const item = (e.target as HTMLElement).closest<HTMLElement>(".segment-item");
      if (!item) return;
      const id = item.dataset.id!;

      // Shift+Click = seleção em intervalo (range), a partir da última âncora
      if (e.shiftKey) {
        e.preventDefault();
        const ordered = G.state.segments; // já ordenado pelo sort acima de renderSegmentsList
        const anchorId = rangeSelectAnchorId ?? G.state.currentSegmentId ?? id;
        const anchorIndex = ordered.findIndex((s) => s.id === anchorId);
        const targetIndex = ordered.findIndex((s) => s.id === id);

        if (anchorIndex === -1 || targetIndex === -1) {
          // Âncora não existe mais na lista (ex: segmento removido): trata
          // como clique normal a partir daqui.
          rangeSelectAnchorId = id;
          if (G.state.mergeMode) {
            toggleSegmentForMerge(id);
          } else {
            if (G.state.selectedForBatch.size > 0) {
              dispatch({ type: 'segments/batchSelectClear' });
            }
            selectSegment(id);
          }
          return;
        }

        const from = Math.min(anchorIndex, targetIndex);
        const to = Math.max(anchorIndex, targetIndex);
        const rangeIds = ordered.slice(from, to + 1).map((s) => s.id);

        if (G.state.mergeMode) {
          // Modo de mesclagem usa selectedForMerge (não passa por dispatch)
          for (const rid of rangeIds) G.state.selectedForMerge.add(rid);
          renderSegmentsList();
        } else {
          dispatch({ type: 'segments/batchSelectRange', payload: { ids: rangeIds } });
        }
        return;
      }

      // Ctrl+Click = seleção múltipla (batch), item por item
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        rangeSelectAnchorId = id; // Ctrl+clique também vira a nova âncora para um Shift+clique seguinte
        dispatch({ type: 'segments/batchSelect', payload: { id, toggle: true } });
        return;
      }

      // Click normal limpa a seleção batch, seleciona o segmento e vira a nova âncora
      rangeSelectAnchorId = id;

      if (G.state.selectedForBatch.size > 0) {
        dispatch({ type: 'segments/batchSelectClear' });
      }

      if (G.state.mergeMode) {
        toggleSegmentForMerge(id);
        return;
      }
      selectSegment(id);
    });

    DOM.segmentsList.addEventListener("contextmenu", (e) => {
      const item = (e.target as HTMLElement).closest<HTMLElement>(".segment-item");
      if (!item) return;
      e.preventDefault();
      const id = item.dataset.id!;

      // Se há seleção múltipla ativa e o item clicado está nela, mostra menu de batch
      if (G.state.selectedForBatch.size > 1 && G.state.selectedForBatch.has(id)) {
        showBatchContextMenu(e, Array.from(G.state.selectedForBatch));
        return;
      }

      // Senão, mostra o menu de contexto normal do segmento
      showContextMenu(e, id);
    });
  }
}

export function renderTimelineBlocks() {
  if (!G.state.duration) {
    DOM.videoTrack.innerHTML = "";
    return;
  }

  G.state.segments.sort((a, b) => {
    if (a.in !== b.in) return a.in - b.in;
    if (a.out !== b.out) return a.out - b.out;
    return String(a.id).localeCompare(String(b.id));
  });

  DOM.videoTrack.innerHTML = G.state.segments
    .map((seg, idx) => {
      const tagCfg = G.state.tags.find((t) => t.tag === seg.tag);
      const tagName = (tagCfg?.name || seg.tag).toUpperCase();
      const isSingle = !!seg.isSingle || tagCfg?.type === "single";
      const startPercent = (seg.in / 1000 / G.state.duration) * 100;
      const rawWidthPercent = isSingle ? 0.02 : ((seg.out - seg.in) / 1000 / G.state.duration) * 100;
      const minWidthPercent = isSingle ? 0.02 : 0.04;
      const widthPercent = Math.max(minWidthPercent, rawWidthPercent);
      const segColor = SEGMENT_COLORS[idx % SEGMENT_COLORS.length];
      const timeTitle = isSingle ? formatTimeMs(seg.in / 1000) : `${formatTimeMs(seg.in / 1000)} → ${formatTimeMs(seg.out / 1000)}`;
      const text = String(idx + 1);
      const showNumber = widthPercent >= 1.2;
      const isActive = G.state.currentSegmentId === seg.id ? " active " : " ";
      const className = ["timeline-block", isSingle ? "single-marker" : "", isActive, showNumber ? "" : "no-label"].filter(Boolean).join(" ");

      return `
        <div class="${className}"
             style="left:${startPercent}%; width:${Math.max(0.15, widthPercent)}%; --segment-color:${segColor}"
             title="${escapeHtml(tagName)} ${escapeHtml(timeTitle)}"
             data-id="${seg.id}">
          ${showNumber ? `<span class="timeline-block-label">${escapeHtml(text)}</span>` : ""}
        </div>
      `;
    })
    .join("");

  /* ── Delegação: roda apenas uma vez na vida ── */
  if (!timelineDelegationOk) {
    timelineDelegationOk = true;
    DOM.videoTrack.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest(".timeline-block")) e.stopPropagation();
    });
    DOM.videoTrack.addEventListener("click", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(".timeline-block");
      if (!el) return;
      e.stopPropagation();
      selectSegment(el.dataset.id!);
    });
    DOM.videoTrack.addEventListener("dblclick", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(".timeline-block");
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      selectSegment(el.dataset.id!);
      const seg = G.state.segments.find((s) => s.id === el.dataset.id!);
      if (seg) editSegmentTime(seg);
    });
    DOM.videoTrack.addEventListener("contextmenu", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(".timeline-block");
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      selectSegment(el.dataset.id!);
      showContextMenu(e, el.dataset.id!);
    });
  }
  renderWaveformSegmentOverlay();
}

export function renderTagsList() {
  DOM.tagsList.innerHTML = G.state.tags
    .map((tag) => {
      const color = getTagColor(tag.tag);
      const isOpen = tag.type !== "single" && G.state.openByTag[tag.tag] !== null;
      const typeIcon = tag.type === "single" ? "🔵" : "🔄";
      const typeText = tag.type === "single" ? "Single" : "Toggle";
      const statusText = isOpen ? "ABERTO" : "";

      return `<div class="tag-item ${tag.fixed ? "fixed" : ""}" data-tag="${tag.tag}" style="border-left: 3px solid ${color}; padding-left: 8px;">
        <div class="toggle-switch ${tag.enabled ? "active" : ""}" data-tag="${tag.tag}" title="Ativar/desativar"></div>
        <div class="tag-info" data-tag="${tag.tag}">
          <div class="tag-name">${typeIcon} ${escapeHtml(tag.name)} ${tag.fixed ? "🔒" : ""}</div>
          <div class="tag-hotkey">Atalho: ${escapeHtml(tag.hotkey)} • ${typeText}</div>
          ${statusText ? `<div class="tag-status ${isOpen ? "open" : ""}">${statusText}</div>` : ""}
        </div>
        ${!tag.fixed ? `<button class="tag-remove" data-tag="${tag.tag}" title="Remover">×</button>` : ""}
      </div>`;
    })
    .join("");

  if (tagsListWaveform) {
    tagsListWaveform.innerHTML = DOM.tagsList.innerHTML;
  }

  /* ── Delegação: roda apenas uma vez na vida ── */
  if (!tagsDelegationOk) {
    tagsDelegationOk = true;
    const setupContainer = (container: HTMLElement) => {
      container.addEventListener("click", (e) => {
        const toggle = (e.target as HTMLElement).closest<HTMLElement>(".toggle-switch");
        if (toggle) {
          e.stopPropagation();
          const tag = toggle.dataset.tag!;
          const cfg = G.state.tags.find((t) => t.tag === tag);
          if (!cfg) return;
          cfg.enabled = !cfg.enabled;
          saveTagsToStorage(G.state.tags);
          renderTagsList();
          return;
        }
        const info = (e.target as HTMLElement).closest<HTMLElement>(".tag-info");
        if (info) {
          const tag = info.dataset.tag!;
          const cfg = G.state.tags.find((t) => t.tag === tag);
          if (cfg && cfg.enabled) toggleTagSegment(tag);
          return;
        }
        const remove = (e.target as HTMLElement).closest<HTMLElement>(".tag-remove");
        if (remove) {
          e.stopPropagation();
          removeTag(remove.dataset.tag!);
        }
      });
      container.addEventListener("contextmenu", (e) => {
        const info = (e.target as HTMLElement).closest<HTMLElement>(".tag-info");
        if (!info) return;
        e.preventDefault();
        editTagConfig(info.dataset.tag!);
      });
    };
    setupContainer(DOM.tagsList);
    if (tagsListWaveform) setupContainer(tagsListWaveform);
  }
}

// Re-exports para manter compatibilidade com outros arquivos que importam daqui
export { updatePlayButton, updateSpeedBadge, updateSpeedDisplay, updateTimecode } from '../player/index.js';
export { updateZoomDisplay } from '../waveform/index.js';

import { getTagColor } from '../utils/common.js';
import { saveTagsToStorage, editTagConfig, removeTag } from '../tags/index.js';
import { toggleTagSegment } from '../segments/index.js';