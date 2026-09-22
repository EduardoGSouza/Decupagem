import { buildExportText } from '../segments/index.js';
import { parseEmbeddedCopyTextToDrafts, importDraftsToState } from '../segments/index.js';
import { isTauriRuntime } from '../utils/common.js';

export async function importAnnotationsFromText(text: string, mode: "replace" | "merge" = "replace") {
  if (!text.trim()) { alert("Arquivo vazio."); return; }
  const drafts = parseEmbeddedCopyTextToDrafts(text);
  if (!drafts.length) { alert("Nenhuma anotação encontrada no arquivo."); return; }
  const ok = await confirm(`${drafts.length} anotações encontradas. Importar?`);
  if (ok) importDraftsToState(drafts, mode);
}

export async function importAnnotationsFromFile(filePath: string) {
  if (!isTauriRuntime()) return;
  const { readTextFile } = await import("@tauri-apps/api/fs");
  const text = await readTextFile(filePath);
  await importAnnotationsFromText(text);
}

export async function exportSegments() {
  // Delega para o novo fluxo de exportação (respeita o formato padrão
  // escolhido pelo usuário: TXT, EDL ou FCPXML). Mantido por compatibilidade
  // com o atalho Ctrl+Shift+E e menus que ainda chamam exportSegments().
  const { getDefaultFormat, exportInFormat } = await import('../ui/export-menu.js');
  await exportInFormat(getDefaultFormat());
}

export async function copySegmentsToClipboard() {
  const txt = buildExportText();
  if (!txt) {
    alert("Nenhum segmento para copiar");
    return;
  }
  try {
    await navigator.clipboard.writeText(txt);
    alert("Copiado para a área de transferência!");
  } catch {
    const ta = document.createElement("textarea");
    ta.value = txt;
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    alert("Copiado para a área de transferência!");
  }
}

export function downloadTextFile(content: string, filename: string) {
  const blob = new Blob([content], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function importFromTxtFile() {
  if (isTauriRuntime()) {
    const { open } = await import("@tauri-apps/api/dialog");
    const picked = await open({ multiple: false, filters: [{ name: "Texto", extensions: ["txt"] }] });
    if (!picked || Array.isArray(picked)) return;
    await importAnnotationsFromFile(picked as string);
  } else {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".txt,text/plain";
    input.addEventListener("change", async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const text = await file.text();
      await importAnnotationsFromText(text);
    });
    input.click();
  }
}