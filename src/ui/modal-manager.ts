/* =============================================================
   MODAL MANAGER — Renderização sob demanda + lifecycle
   ============================================================= */

import { DOM } from '../dom/refs.js';

const MODAL_ROOT_ID = 'modals-root';
const RENDERED = new Set<string>();

/** IDs de todos os modais gerenciados (single source of truth). */
export const LAZY_MODAL_IDS = [
  'contextMenu',
  'pasteAnnotModal',
  'annotateModal',
  'tagConfigModal',
  'seekConfigModal',
  'rulerConfigModal',
  'timeEditModal',
  'audioModelsModal',
  'unsupportedFormatModal',
  'xmlExportConfirmModal',
] as const;

/** Container onde todos os modais lazy são injetados */
function getModalRoot(): HTMLElement {
  let root = document.getElementById(MODAL_ROOT_ID);
  if (!root) {
    root = document.createElement('div');
    root.id = MODAL_ROOT_ID;
    // REMOVIDO: aria-hidden="true" — causa aviso de acessibilidade
    // Mantém pointer-events:none para que cliques fora do modal passem,
    // mas cada modal define pointer-events:auto para ser interativo.
    root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2000;';
    document.body.appendChild(root);
  }
  return root;
}

/* ── Templates (fiel ao HTML original) ─────────────────────── */

const templates: Record<string, () => string> = {
  contextMenu: () => `
    <div id="contextMenu" class="context-menu" role="menu" aria-label="Menu de contexto">
      <div class="ctx-item" data-action="edit" role="menuitem" tabindex="0">Editar</div>
      <div class="ctx-item" data-action="annotate" role="menuitem" tabindex="0">Adicionar Anotação</div>
      <div class="ctx-item" data-action="remove_out" role="menuitem" tabindex="0">Remover Tempo Final</div>
      <div class="ctx-item" data-action="remove" role="menuitem" tabindex="0">Remover Tudo</div>
    </div>`,

  pasteAnnotModal: () => `
    <div id="pasteAnnotModal" class="modal" role="dialog" aria-modal="true" aria-labelledby="pasteAnnotTitle">
      <div class="modal-content">
        <span id="pasteAnnotClose" class="modal-close" role="button" tabindex="0" aria-label="Fechar" title="Fechar">&times;</span>
        <h2 id="pasteAnnotTitle">COLAR ANOTAÇÕES</h2>
        <div class="form-group">
          <label for="pasteAnnotText">Cole o texto com as anotações:</label>
          <textarea id="pasteAnnotText" rows="12" placeholder="Cole aqui..." spellcheck="false"></textarea>
        </div>
        <div class="modal-buttons">
          <button id="pasteAnnotImportBtn" class="modal-btn-primary" type="button">Importar</button>
          <button id="pasteAnnotCancelBtn" class="modal-btn-secondary" type="button">Cancelar</button>
        </div>
      </div>
    </div>`,

  annotateModal: () => `
    <div id="annotateModal" class="modal" role="dialog" aria-modal="true" aria-labelledby="annotateModalTitle">
      <div class="modal-content">
        <span id="modalClose" class="modal-close" role="button" tabindex="0" aria-label="Fechar" title="Fechar">×</span>
        <h2 id="annotateModalTitle">ANOTAÇÕES DO SEGMENTO</h2>
        <label for="annotateText" class="sr-only">Anotações</label>
        <textarea id="annotateText" rows="6" placeholder="Digite suas anotações aqui..." aria-label="Anotações" spellcheck="true" lang="pt-BR" autocomplete="on" autocorrect="on"></textarea>
        <div class="modal-buttons">
          <button id="btnOcr" class="modal-btn-secondary" type="button">OCR</button>
          <button id="btnSave" class="modal-btn-primary" type="button">Salvar</button>
          <button id="btnCancel" class="modal-btn-secondary" type="button">Cancelar</button>
        </div>
      </div>
    </div>`,

    tagConfigModal: () => `
    <div id="tagConfigModal" class="modal" role="dialog" aria-modal="true" aria-labelledby="tagModalTitle">
      <div class="modal-content">
        <span id="tagModalClose" class="modal-close" role="button" tabindex="0" aria-label="Fechar" title="Fechar">×</span>
        <h2 id="tagModalTitle">CONFIGURAR TAG</h2>
        <div class="form-group">
          <label for="tagNameInput">Nome da TAG:</label>
          <input type="text" id="tagNameInput" placeholder="Ex: Questão, Bloco, Marcador" aria-label="Nome da tag" />
        </div>
        <div class="form-group">
          <label for="tagHotkeyInput">Atalho:</label>
          <div class="hotkey-capture-row">
            <input type="text" id="tagHotkeyInput" readonly placeholder="Clique em Capturar e pressione a tecla" aria-label="Hotkey" />
            <button id="tagHotkeyCaptureBtn" class="modal-btn-secondary" type="button">Capturar</button>
          </div>
        </div>
        <div class="form-group">
          <label for="tagTypeSelect">Tipo de TAG:</label>
          <select id="tagTypeSelect" aria-label="Tipo de tag">
            <option value="toggle">Trecho (IN/OUT - 1º clique entrada, 2º clique saída)</option>
            <option value="single">Ocorrência (Marcação única - clique marca um ponto)</option>
          </select>
        </div>
        <div class="ocr-checkboxes-inline">
          <div class="form-group checkbox-right-group">
            <label class="checkbox-right-label" title="Captura texto automaticamente usando a região salva">
              <span>OCR Auto</span>
              <input type="checkbox" id="tagOcrAuto" class="checkbox-right" />
            </label>
            <small class="field-hint block">Usa região salva</small>
          </div>
          <div class="form-group checkbox-right-group">
            <label class="checkbox-right-label" title="Sempre abre a seleção de área para OCR manual">
              <span>OCR Manual</span>
              <input type="checkbox" id="tagOcrManual" class="checkbox-right" />
            </label>
            <small class="field-hint block">Seleciona área</small>
          </div>
        </div>
        <button id="tagOcrRedefineBtn" class="modal-btn-secondary" type="button">Redefinir região OCR</button>
        <div class="modal-buttons">
          <button id="tagModalSave" class="modal-btn-primary" type="button">Salvar</button>
          <button id="tagModalCancel" class="modal-btn-secondary" type="button">Cancelar</button>
        </div>
      </div>
    </div>`,

  seekConfigModal: () => `
    <div id="seekConfigModal" class="modal" role="dialog" aria-modal="true" aria-labelledby="seekModalTitle">
      <div class="modal-content">
        <span id="seekModalClose" class="modal-close" role="button" tabindex="0" aria-label="Fechar" title="Fechar">×</span>
        <h2 id="seekModalTitle">CONFIGURAR PULO (SEGUNDOS)</h2>
        <div class="form-group">
          <label for="seekBackSeconds">Retroceder (&lt;&lt;) em segundos:</label>
          <input type="number" id="seekBackSeconds" step="0.1" min="0" placeholder="Ex: 5" />
        </div>
        <div class="form-group">
          <label for="seekNextSeconds">Avançar (&gt;&gt;) em segundos:</label>
          <input type="number" id="seekNextSeconds" step="0.1" min="0" placeholder="Ex: 10" />
        </div>
        <div class="modal-buttons">
          <button id="seekModalSave" class="modal-btn-primary" type="button">Salvar</button>
          <button id="seekModalCancel" class="modal-btn-secondary" type="button">Cancelar</button>
        </div>
      </div>
    </div>`,

  rulerConfigModal: () => `
    <div id="rulerConfigModal" class="modal" role="dialog" aria-modal="true" aria-labelledby="rulerModalTitle">
      <div class="modal-content">
        <span id="rulerModalClose" class="modal-close" role="button" tabindex="0" aria-label="Fechar" title="Fechar">×</span>
        <h2 id="rulerModalTitle">CONFIGURAR RÉGUA (MINUTOS)</h2>
        <div class="form-group">
          <label for="rulerStepMinutesInput">Marcador a cada (minutos):</label>
          <input type="number" id="rulerStepMinutesInput" min="1" step="1" placeholder="Ex: 5" />
        </div>
        <div class="modal-buttons">
          <button id="rulerModalSave" class="modal-btn-primary" type="button">Salvar</button>
          <button id="rulerModalCancel" class="modal-btn-secondary" type="button">Cancelar</button>
        </div>
      </div>
    </div>`,

  timeEditModal: () => `
    <div id="timeEditModal" class="modal" role="dialog" aria-modal="true" aria-labelledby="timeEditModalTitle">
      <div class="modal-content">
        <span id="timeEditModalClose" class="modal-close" role="button" tabindex="0" aria-label="Fechar" title="Fechar">×</span>
        <h2 id="timeEditModalTitle">EDITAR TEMPOS</h2>
        <div class="time-edit-layout">
          <div class="time-edit-preview">
            <div class="form-group time-edit-header-inline">
              <label for="timeEditTagSelect">TAG:</label>
              <select id="timeEditTagSelect" aria-label="Tag do segmento"></select>
            </div>

            <video id="timeEditPreview" class="time-edit-preview-video" muted tabindex="0"></video>

            <div class="time-edit-transport" aria-label="Controles do preview">
              <button id="btnPrevBack" class="ctrl-btn-small" type="button" title="Retroceder">
                <span aria-hidden="true">◀◀</span>
              </button>
              <button id="teFrameBackBtn" class="ctrl-btn-small" type="button" title="Retroceder (1ms)">
                <span aria-hidden="true">◀</span>
              </button>
              <button id="btnPrevPlay" class="ctrl-btn" type="button" title="Play/Pause">Play</button>
              <button id="teFrameNextBtn" class="ctrl-btn-small" type="button" title="Avançar (1ms)">
                <span aria-hidden="true">▶</span>
              </button>
              <button id="btnPrevNext" class="ctrl-btn-small" type="button" title="Avançar">
                <span aria-hidden="true">▶▶</span>
              </button>
              <div class="control-divider"></div>
              <span id="timeEditPrevTc" class="timecode">00:00:00.000</span>
            </div>

            <div class="time-edit-grid">
              <div class="form-group">
                <label for="timeInInput">Início</label>
                <div class="time-input-row">
                  <button type="button" class="time-btn-icon eye-btn" title="Ir para este tempo" onclick="(()=>{let p=document.getElementById('timeInInput').value.split(':'); if(p.length===3) document.getElementById('timeEditPreview').currentTime=(+p[0]*3600 + +p[1]*60 + parseFloat(p[2]));})();">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                  </button>
                  <input type="text" id="timeInInput" placeholder="00:00:00.000" />
                  <button type="button" id="teSetInBtn" class="time-btn-icon" title="Marcar Tempo Inicial" onclick="document.getElementById('timeInInput').value = document.getElementById('timeEditPrevTc').innerText">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><line x1="20" y1="4" x2="8.12" y2="15.88"></line><line x1="14.47" y1="14.48" x2="20" y2="20"></line><line x1="8.12" y1="8.12" x2="12" y2="12"></line></svg>
                  </button>
                </div>
              </div>

              <div class="form-group" id="timeOutGroup">
                <label for="timeOutInput">Fim</label>
                <div class="time-input-row">
                  <button type="button" class="time-btn-icon eye-btn" title="Ir para este tempo" onclick="(()=>{let p=document.getElementById('timeOutInput').value.split(':'); if(p.length===3) document.getElementById('timeEditPreview').currentTime=(+p[0]*3600 + +p[1]*60 + parseFloat(p[2]));})();">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                  </button>
                  <input type="text" id="timeOutInput" placeholder="00:00:00.000" />
                  <button type="button" id="teSetOutBtn" class="time-btn-icon" title="Marcar Tempo Final" onclick="document.getElementById('timeOutInput').value = document.getElementById('timeEditPrevTc').innerText">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><line x1="20" y1="4" x2="8.12" y2="15.88"></line><line x1="14.47" y1="14.48" x2="20" y2="20"></line><line x1="8.12" y1="8.12" x2="12" y2="12"></line></svg>
                  </button>
                </div>
              </div>
            </div>

            <div class="modal-buttons">
              <button id="btnTimeSave" class="modal-btn-primary" type="button">Salvar</button>
              <button id="btnTimeCancel" class="modal-btn-secondary" type="button">Cancelar</button>
            </div>
          </div>
        </div>
      </div>
    </div>`,

  audioModelsModal: () => `
    <div id="audioModelsModal" class="modal" role="dialog" aria-modal="true" aria-labelledby="audioModelsModalTitle">
      <div class="modal-content models-modal">
        <span id="audioModelsModalClose" class="modal-close" role="button" tabindex="0" aria-label="Fechar" title="Fechar">&times;</span>
        <h2 id="audioModelsModalTitle">BUSCAR PADRÃO</h2>

        <div class="models-tabs" role="tablist" aria-label="Buscar padrão">
          <button id="tabAudioModels" class="models-tab active" type="button" role="tab" aria-selected="true" aria-controls="panelAudioModels">Waveform Match</button>
          <button id="tabBlackDetect" class="models-tab" type="button" role="tab" aria-selected="false" aria-controls="panelBlackDetect">Cenas pretas</button>
          <button id="tabSilenceDetect" class="models-tab" type="button" role="tab" aria-selected="false" aria-controls="panelSilenceDetect">Silêncio</button>
          <button id="tabSceneDetect" class="models-tab" type="button" role="tab" aria-selected="false" aria-controls="panelSceneDetect">Mudança de cena</button>
        </div>

        <!-- ABA WAVEFORM MATCH -->
        <div id="panelAudioModels" class="models-panel" role="tabpanel" aria-labelledby="tabAudioModels">
          <div class="models-grid">
            <div class="models-col waveform-match-col">
              <h3 class="models-h3">Cadastrar referência</h3>

              <div class="form-group checkbox-right-group">
                <label class="checkbox-right-label">
                  <span>Selecionar trecho</span>
                  <input type="checkbox" id="audioModelSelectRange" class="checkbox-right" />
                </label>
              </div>
              <div class="form-group range-inputs" id="audioModelRangeInputs" hidden>
                <div class="time-range-row">
                  <div class="time-range-group">
                    <label for="audioModelFromSec">Início</label>
                    <div class="time-input-wrap">
                      <input type="text" id="audioModelFromSec" placeholder="00:00:00" maxlength="8" />
                      <button type="button" class="time-now-btn" data-target="audioModelFromSec" title="Usar tempo atual">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <circle cx="12" cy="12" r="10"/>
                          <polyline points="12 6 12 12 16 14"/>
                        </svg>
                      </button>
                    </div>
                  </div>
                  <div class="time-range-group">
                    <label for="audioModelToSec">Fim</label>
                    <div class="time-input-wrap">
                      <input type="text" id="audioModelToSec" placeholder="00:00:00" maxlength="8" />
                      <button type="button" class="time-now-btn" data-target="audioModelToSec" title="Usar tempo atual">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <circle cx="12" cy="12" r="10"/>
                          <polyline points="12 6 12 12 16 14"/>
                        </svg>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div class="form-group">
                <label>Arquivo (áudio ou vídeo)</label>
                <button id="audioModelPickBtn" class="modal-btn-secondary" type="button">Selecionar arquivo…</button>
                <div id="audioModelPickedLabel" class="models-picked">Nenhum arquivo selecionado</div>
              </div>

              <div class="form-group">
                <label for="audioModelNameInput">Nome da referência</label>
                <input id="audioModelNameInput" type="text" placeholder="Nome da referência">
              </div>

              <div class="form-group">
                <label for="audioModelTagSelect">TAG a aplicar</label>
                <select id="audioModelTagSelect"></select>
              </div>

              <div class="models-row">
                <div class="form-group">
                  <label for="audioModelThreshold">Threshold (0–1)</label>
                  <input id="audioModelThreshold" type="number" min="0" max="1" step="0.01" value="0.70">
                  <small class="field-hint">Padrão: 0.70</small>
                </div>
                <div class="form-group">
                  <label for="audioModelMinDuration">Duração mínima (s)</label>
                  <input id="audioModelMinDuration" type="number" min="0.1" step="0.1" value="1.0">
                  <small class="field-hint">Ignora matches menores</small>
                </div>
              </div>

              <!-- Botões sticky -->
              <div class="modal-buttons">
                <button id="audioModelSaveBtn" class="modal-btn-primary" type="button">Salvar referência</button>
                <button id="audioModelEditBtn" class="modal-btn-warning" type="button">Editar referência</button>
                <button id="audioModelClearDraftBtn" class="modal-btn-secondary" type="button">Limpar</button>
              </div>
              <div class="modal-buttons detection-actions">
                <button id="invertDetectedMarksBtnAudio" class="modal-btn-secondary" type="button">Inverter marcações</button>
                <button id="audioModelsCloseBtn" class="modal-btn-secondary" type="button">Fechar</button>
              </div>
            </div>

            <div class="models-col">
              <h3 class="models-h3">Aplicar no vídeo atual</h3>
              <div class="form-group">
                <label for="audioModelSelect">Referências</label>
                <select id="audioModelSelect" size="10" class="models-list"></select>
              </div>
              <div id="audioModelInfo" class="models-info"></div>
              <div class="modal-buttons">
                <button id="audioModelApplyBtn" class="modal-btn-primary" type="button">Aplicar</button>
                <button id="audioModelDeleteBtn" class="modal-btn-secondary" type="button">Excluir</button>
              </div>
              <div class="log-progress-bar-wrap">
                <div id="audioModelProgressBar" class="log-progress-bar"></div>
                <span id="audioModelProgressText" class="log-progress-text">0%</span>
              </div>
              <div id="audioModelLog" class="models-log" aria-live="polite" aria-label="Log de execução"></div>
            </div>
          </div>
        </div>

        <!-- ABA CENAS PRETAS -->
        <div id="panelBlackDetect" class="models-panel" role="tabpanel" aria-labelledby="tabBlackDetect" hidden>
          <div class="models-grid">
            <div class="models-col detection-col">
              <h3 class="models-h3">Detectar cenas pretas</h3>
              <div class="form-group checkbox-right-group">
                <label class="checkbox-right-label">
                  <span>Selecionar trecho</span>
                  <input type="checkbox" id="blackDetectSelectRange" class="checkbox-right" />
                </label>
              </div>
              <div class="form-group range-inputs" id="blackDetectRangeInputs" hidden>
                <div class="time-range-row">
                  <div class="time-range-group">
                    <label for="blackDetectFromSec">Início</label>
                    <div class="time-input-wrap">
                      <input type="text" id="blackDetectFromSec" placeholder="00:00:00" maxlength="8" />
                      <button type="button" class="time-now-btn" data-target="blackDetectFromSec" title="Usar tempo atual">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <circle cx="12" cy="12" r="10"/>
                          <polyline points="12 6 12 12 16 14"/>
                        </svg>
                      </button>
                    </div>
                  </div>
                  <div class="time-range-group">
                    <label for="blackDetectToSec">Fim</label>
                    <div class="time-input-wrap">
                      <input type="text" id="blackDetectToSec" placeholder="00:00:00" maxlength="8" />
                      <button type="button" class="time-now-btn" data-target="blackDetectToSec" title="Usar tempo atual">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <circle cx="12" cy="12" r="10"/>
                          <polyline points="12 6 12 12 16 14"/>
                        </svg>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              <div class="form-group">
                <label for="blackDetectTagSelect">Tag</label>
                <select id="blackDetectTagSelect"></select>
              </div>
              <div class="models-row">
                <div class="form-group">
                  <label for="blackDetectMinDuration">Duração mínima (s)</label>
                  <input id="blackDetectMinDuration" type="number" min="0.1" step="0.1" value="2.0" />
                  <small class="field-hint">Padrão FFmpeg: 2.0s</small>
                </div>
                <div class="form-group">
                  <label for="blackDetectPicThreshold">Picture black ratio (0–1)</label>
                  <input id="blackDetectPicThreshold" type="number" min="0" max="1" step="0.01" value="0.98" />
                  <small class="field-hint">Padrão FFmpeg: 0.98</small>
                </div>
              </div>
              <div class="models-row">
                <div class="form-group">
                  <label for="blackDetectPixThreshold">Pixel black threshold (0–1)</label>
                  <input id="blackDetectPixThreshold" type="number" min="0" max="1" step="0.01" value="0.10" />
                  <small class="field-hint">Padrão FFmpeg: 0.10</small>
                </div>
              </div>
              <div class="modal-buttons detection-actions">
                <button id="blackDetectRunBtn" class="modal-btn-primary" type="button">Detectar</button>
                <button id="invertDetectedMarksBtn" class="modal-btn-secondary" type="button">Inverter</button>
                <button id="blackDetectCloseBtn" class="modal-btn-secondary" type="button">Fechar</button>
              </div>
            </div>
            <div class="models-col">
              <h3 class="models-h3">Log</h3>
              <div class="log-progress-bar-wrap">
                <div id="blackDetectProgressBar" class="log-progress-bar"></div>
                <span id="blackDetectProgressText" class="log-progress-text">0%</span>
              </div>
              <div id="blackDetectLog" class="models-log" aria-live="polite" aria-label="Log da detecção de cenas pretas"></div>
            </div>
          </div>
        </div>

        <!-- ABA SILÊNCIO -->
        <div id="panelSilenceDetect" class="models-panel" role="tabpanel" aria-labelledby="tabSilenceDetect" hidden>
          <div class="models-grid">
            <div class="models-col detection-col">
              <h3 class="models-h3">Detectar silêncio</h3>
              <div class="form-group checkbox-right-group">
                <label class="checkbox-right-label">
                  <span>Selecionar trecho</span>
                  <input type="checkbox" id="silenceSelectRange" class="checkbox-right" />
                </label>
              </div>
              <div class="form-group range-inputs" id="silenceRangeInputs" hidden>
                <div class="time-range-row">
                  <div class="time-range-group">
                    <label for="silenceFromSec">Início</label>
                    <div class="time-input-wrap">
                      <input type="text" id="silenceFromSec" placeholder="00:00:00" maxlength="8" />
                      <button type="button" class="time-now-btn" data-target="silenceFromSec" title="Usar tempo atual">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <circle cx="12" cy="12" r="10"/>
                          <polyline points="12 6 12 12 16 14"/>
                        </svg>
                      </button>
                    </div>
                  </div>
                  <div class="time-range-group">
                    <label for="silenceToSec">Fim</label>
                    <div class="time-input-wrap">
                      <input type="text" id="silenceToSec" placeholder="00:00:00" maxlength="8" />
                      <button type="button" class="time-now-btn" data-target="silenceToSec" title="Usar tempo atual">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <circle cx="12" cy="12" r="10"/>
                          <polyline points="12 6 12 12 16 14"/>
                        </svg>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              <div class="form-group">
                <label for="silenceDetectTagSelect">Tag</label>
                <select id="silenceDetectTagSelect"></select>
              </div>
              <div class="models-row">
                <div class="form-group">
                  <label for="silenceThreshold">Threshold de ruído (dB)</label>
                  <input id="silenceThreshold" type="number" step="1" value="-60" />
                  <small class="field-hint">Padrão FFmpeg: -60dB</small>
                </div>
                <div class="form-group">
                  <label for="silenceDuration">Duração mínima (s)</label>
                  <input id="silenceDuration" type="number" min="0.1" step="0.1" value="2.0" />
                  <small class="field-hint">Padrão FFmpeg: 2s</small>
                </div>
              </div>
              <div class="form-group checkbox-right-group">
                <label class="checkbox-right-label">
                  <span>Processar canais separadamente (mono)</span>
                  <input type="checkbox" id="silenceDetectMono" class="checkbox-right" />
                </label>
                <small class="field-hint block">Útil para áudio estéreo onde um canal pode estar mudo</small>
              </div>
              <div class="modal-buttons detection-actions">
                <button id="silenceDetectRunBtn" class="modal-btn-primary" type="button">Detectar</button>
                <button id="invertDetectedMarksBtnSilence" class="modal-btn-secondary" type="button">Inverter</button>
                <button id="silenceDetectCloseBtn" class="modal-btn-secondary" type="button">Fechar</button>
              </div>
            </div>
            <div class="models-col">
              <h3 class="models-h3">Log</h3>
              <div class="log-progress-bar-wrap">
                <div id="silenceDetectProgressBar" class="log-progress-bar"></div>
                <span id="silenceDetectProgressText" class="log-progress-text">0%</span>
              </div>
              <div id="silenceDetectLog" class="models-log" aria-live="polite" aria-label="Log da detecção de silêncio"></div>
            </div>
          </div>
        </div>

        <!-- ABA MUDANÇA DE CENA -->
        <div id="panelSceneDetect" class="models-panel" role="tabpanel" aria-labelledby="tabSceneDetect" hidden>
          <div class="models-grid">
            <div class="models-col detection-col">
              <h3 class="models-h3">Detectar mudança de cena</h3>
              <div class="form-group checkbox-right-group">
                <label class="checkbox-right-label">
                  <span>Selecionar trecho</span>
                  <input type="checkbox" id="sceneSelectRange" class="checkbox-right" />
                </label>
              </div>
              <div class="form-group range-inputs" id="sceneRangeInputs" hidden>
                <div class="time-range-row">
                  <div class="time-range-group">
                    <label for="sceneFromSec">Início</label>
                    <div class="time-input-wrap">
                      <input type="text" id="sceneFromSec" placeholder="00:00:00" maxlength="8" />
                      <button type="button" class="time-now-btn" data-target="sceneFromSec" title="Usar tempo atual">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <circle cx="12" cy="12" r="10"/>
                          <polyline points="12 6 12 12 16 14"/>
                        </svg>
                      </button>
                    </div>
                  </div>
                  <div class="time-range-group">
                    <label for="sceneToSec">Fim</label>
                    <div class="time-input-wrap">
                      <input type="text" id="sceneToSec" placeholder="00:00:00" maxlength="8" />
                      <button type="button" class="time-now-btn" data-target="sceneToSec" title="Usar tempo atual">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <circle cx="12" cy="12" r="10"/>
                          <polyline points="12 6 12 12 16 14"/>
                        </svg>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              <div class="form-group">
                <label for="sceneDetectTagSelect">Tag</label>
                <select id="sceneDetectTagSelect"></select>
              </div>
              <div class="form-group">
                <label for="sceneMinChange">Sensibilidade (0–1)</label>
                <input id="sceneMinChange" type="number" min="0" max="1" step="0.01" value="0.30" />
              </div>
              
              <div class="form-group">
                <label for="sceneMinBlockDuration">Duração mínima do bloco</label>
                <input id="sceneMinBlockDuration" type="text" placeholder="00:05:30.000" maxlength="12" />
                <small class="field-hint">
                  Só marca blocos com duração igual ou maior. Vazio = marca todos.
                </small>
              </div>
              
              <div class="form-group checkbox-right-group">
                <label class="checkbox-right-label">
                  <span>Incluir segmento final até o fim do intervalo</span>
                  <input type="checkbox" id="sceneIncludeLastSegment" class="checkbox-right" />
                </label>
              </div>

              <div class="form-group checkbox-right-group">
                <label class="checkbox-right-label" title="Compara apenas keyframes: muito mais rápido, porém aproximado. Ideal para revisão manual.">
                  <span>Modo rápido (revisão manual)</span>
                  <input type="checkbox" id="sceneFastMode" class="checkbox-right" />
                </label>
                <small class="field-hint block">Analisa só keyframes. Mais rápido, porém aproximado.</small>
              </div>

              <div class="modal-buttons detection-actions">
                <button id="sceneDetectRunBtn" class="modal-btn-primary" type="button">Detectar</button>
                <button id="invertDetectedMarksBtnScene" class="modal-btn-secondary" type="button">Inverter</button>
                <button id="sceneDetectCloseBtn" class="modal-btn-secondary" type="button">Fechar</button>
              </div>
            </div>
            <div class="models-col">
              <h3 class="models-h3">Log</h3>
              <div class="log-progress-bar-wrap">
                <div id="sceneDetectProgressBar" class="log-progress-bar"></div>
                <span id="sceneDetectProgressText" class="log-progress-text">0%</span>
              </div>
              <div id="sceneDetectLog" class="models-log" aria-live="polite" aria-label="Log da detecção de mudança de cena"></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `,

  unsupportedFormatModal: () => `
  <div id="unsupportedFormatModal" class="modal" role="dialog" aria-modal="true" aria-labelledby="unsupportedFormatTitle">
    <div class="modal-content unsupported-format-modal">
      <span id="unsupportedFormatClose" class="modal-close" role="button" tabindex="0" aria-label="Fechar" title="Fechar">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <line x1="18" y1="6" x2="6" y2="18"></line>
          <line x1="6" y1="6" x2="18" y2="18"></line>
        </svg>
      </span>

      <div class="unsupported-format-icon" aria-hidden="true">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"></path>
          <line x1="12" y1="9" x2="12" y2="13"></line>
          <line x1="12" y1="17" x2="12.01" y2="17"></line>
        </svg>
      </div>

      <h2 id="unsupportedFormatTitle">Formato não suportado</h2>
      <p id="unsupportedFormatReason" class="unsupported-format-reason">
        O codec de vídeo deste arquivo não é suportado.
      </p>

      <div class="unsupported-format-file">
        <div class="unsupported-format-file-name" id="unsupportedFormatName">—</div>
        <div class="unsupported-format-file-meta" id="unsupportedFormatMeta">—</div>
      </div>

      <div class="unsupported-format-codecs">
        <div class="unsupported-format-codec-col">
          <span class="unsupported-format-codec-label">Detectado</span>
          <div class="unsupported-format-codec-row detected">
            <span class="codec-chip-dot"></span>
            <span id="unsupportedFormatDetectedVideo">—</span>
          </div>
          <div class="unsupported-format-codec-row detected" id="unsupportedFormatDetectedAudioRow">
            <span class="codec-chip-dot"></span>
            <span id="unsupportedFormatDetectedAudio">—</span>
          </div>
        </div>

        <div class="unsupported-format-arrow" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <line x1="5" y1="12" x2="19" y2="12"></line>
            <polyline points="12 5 19 12 12 19"></polyline>
          </svg>
        </div>

        <div class="unsupported-format-codec-col">
          <span class="unsupported-format-codec-label">Recomendado</span>
          <div class="unsupported-format-codec-row recommended">
            <span class="codec-chip-dot"></span>
            <span id="unsupportedFormatRecVideo">H.264 (AVC)</span>
          </div>
          <div class="unsupported-format-codec-row recommended">
            <span class="codec-chip-dot"></span>
            <span id="unsupportedFormatRecAudio">AAC</span>
          </div>
        </div>
      </div>

      <div class="unsupported-format-hint">
        Converta o arquivo para <strong>MP4</strong> (<span id="unsupportedFormatRecContainer">MP4</span>) usando
        o codec de vídeo <strong>H.264</strong> no seu software de preferência
        (ex: HandBrake, FFmpeg, Adobe Media Encoder) e abra-o novamente.
      </div>

      <div class="modal-buttons unsupported-format-actions">
        <button id="unsupportedFormatOkBtn" class="modal-btn-primary" type="button">Entendi</button>
      </div>
    </div>
  </div>`,

  xmlExportConfirmModal: () => `
<div id="xmlExportConfirmModal" class="modal" role="dialog" aria-modal="true" aria-labelledby="xmlExportConfirmTitle">
  <div class="modal-content">
    <span id="xmlExportConfirmClose" class="modal-close" role="button" tabindex="0" aria-label="Fechar" title="Fechar">×</span>
    <h2 id="xmlExportConfirmTitle">EXPORTAR XML</h2>
    <p class="xml-export-confirm-hint">Como deseja tratar os trechos marcados para remoção?</p>
    <div class="xml-export-confirm-options">
      <button id="xmlExportGapBtn" class="xml-export-option-btn" type="button">
        <span class="xml-export-option-title">Com espaçamento</span>
        <span class="xml-export-option-desc">Mantém cada trecho na posição original. Onde havia "remover" fica um espaço vazio na timeline (não unifica).</span>
      </button>
      <button id="xmlExportRippleBtn" class="xml-export-option-btn" type="button">
        <span class="xml-export-option-title">Remover e juntar</span>
        <span class="xml-export-option-desc">Corta os trechos "remover" e aproxima os restantes, fechando os espaços (unifica).</span>
      </button>
    </div>
    <div class="modal-buttons">
      <button id="xmlExportCancelBtn" class="modal-btn-secondary" type="button">Cancelar</button>
    </div>
  </div>
</div>`,

};


/* ── Re-hidratação de refs ───────────────────────────────── */

/** Re-hidrata propriedades do objeto DOM que ainda estão null
 *  após novos elementos serem injetados no document. */
function syncDomRefs(): void {
  if (!DOM) return;
  for (const key of Object.keys(DOM) as Array<string>) {
    if ((DOM as any)[key] === null) {
      const el = document.getElementById(key);
      if (el) (DOM as any)[key] = el;
    }
  }
}

/* ── API Pública ───────────────────────────────────────────── */

/** Injeta o modal no DOM se ainda não existir. Retorna o elemento. */
export function ensureModal(modalId: string): HTMLElement | null {
  const existing = document.getElementById(modalId);
  if (existing) return existing;

  const tpl = templates[modalId];
  if (!tpl) {
    console.error(`[ModalManager] Template inexistente: ${modalId}`);
    return null;
  }

  const wrapper = document.createElement('div');
  wrapper.innerHTML = tpl().trim();
  const el = wrapper.querySelector<HTMLElement>(`#${modalId}`);
  if (!el) {
    console.error(`[ModalManager] Template de ${modalId} não renderizou elemento raiz`);
    return null;
  }

  getModalRoot().appendChild(el);
  RENDERED.add(modalId);

  // Garante que o modal seja acessível para interação (pointer-events volta no .modal)
  el.style.pointerEvents = 'auto';

  // Atualiza o objeto DOM com refs recém-criadas (seguro se DOM ainda não existir)
  syncDomRefs();

  return el;
}

/** Verifica se o modal já foi renderizado alguma vez. */
export function isModalRendered(modalId: string): boolean {
  return RENDERED.has(modalId) || !!document.getElementById(modalId);
}

/** Mostra o modal (adiciona classe .show). Renderiza se necessário. */
export function showModal(modalId: string): HTMLElement | null {
  const el = ensureModal(modalId);
  if (el) el.classList.add('show');
  return el;
}

/** Esconde o modal (remove classe .show). */
export function hideModal(modalId: string): void {
  const el = document.getElementById(modalId);
  if (el) el.classList.remove('show');
}

/** Toggle da visibilidade. */
export function toggleModal(modalId: string): HTMLElement | null {
  const el = ensureModal(modalId);
  if (el) el.classList.toggle('show');
  return el;
}

/** Remove todos os modais renderizados do DOM (útil para hot-reload). */
export function purgeAllModals(): void {
  const root = document.getElementById(MODAL_ROOT_ID);
  if (root) root.innerHTML = '';
  RENDERED.clear();
}

/** Lista os IDs de modais já renderizados. */
export function getRenderedModalIds(): string[] {
  return Array.from(RENDERED);
}