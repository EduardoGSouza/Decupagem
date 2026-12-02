import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createWriteStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BIN_DIR = path.resolve(__dirname, '../src-tauri/binaries');
const TMP_DIR = path.join(BIN_DIR, '.tmp');

const BINARIES = {
  ffmpeg: {
    url: 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip',
    zip: 'ffmpeg.zip',
  },
  exiftool: {
    url: 'https://sourceforge.net/projects/exiftool/files/exiftool-13.59_64.zip/download',
    zip: 'exiftool.zip',
    fallbackUrl: 'https://exiftool.org/exiftool-13.59_64.zip',
  },
};

async function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

async function downloadFile(url, dest) {
  console.log(`[binaries] baixando: ${url}`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`HTTP ${response.status} ao baixar ${url}`);
  if (!response.body) throw new Error('Resposta sem conteúdo.');
  await pipeline(response.body, createWriteStream(dest));
  console.log(`[binaries] ✅ download concluído: ${dest}`);
}

async function extractZip(zipPath, extractTo) {
  console.log(`[binaries] extraindo: ${zipPath}`);
  const zip = new AdmZip(zipPath);
  zip.extractAllTo(extractTo, true);
  console.log(`[binaries] ✅ extração concluída: ${extractTo}`);
}

// Procura recursivamente por um arquivo .exe cujo nome (sem extensão) contenha baseName (case-insensitive)
function findExeContaining(dir, baseName) {
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      const found = findExeContaining(fullPath, baseName);
      if (found) return found;
    } else if (stat.isFile() && file.toLowerCase().endsWith('.exe')) {
      const nameWithoutExt = file.slice(0, -4).toLowerCase();
      if (nameWithoutExt.includes(baseName.toLowerCase())) {
        return fullPath;
      }
    }
  }
  return null;
}

// Procura a pasta que contém o arquivo exe (para copiar toda a estrutura)
function findParentDirContainingExe(dir, baseName) {
  const exePath = findExeContaining(dir, baseName);
  if (!exePath) return null;
  return path.dirname(exePath);
}

// Verifica se o arquivo deve ser ignorado (README, .txt, .md, etc.)
function shouldIgnoreFile(filename) {
  const lower = filename.toLowerCase();
  return (
    lower === 'readme.txt' ||
    lower === 'readme' ||
    lower === 'license.txt' ||
    lower === 'license' ||
    lower.endsWith('.md') ||
    lower.endsWith('.txt') ||
    lower.endsWith('.html') ||
    lower.endsWith('.htm') ||
    lower.endsWith('.pdf')
  );
}

async function installFFmpeg() {
  const zipPath = path.join(TMP_DIR, BINARIES.ffmpeg.zip);
  const extractDir = path.join(TMP_DIR, 'ffmpeg-extracted');

  await downloadFile(BINARIES.ffmpeg.url, zipPath);
  await extractZip(zipPath, extractDir);

  const ffmpegPath = findExeContaining(extractDir, 'ffmpeg');
  const ffprobePath = findExeContaining(extractDir, 'ffprobe');

  if (!ffmpegPath) throw new Error('ffmpeg.exe não encontrado no ZIP.');
  if (!ffprobePath) throw new Error('ffprobe.exe não encontrado no ZIP.');

  fs.copyFileSync(ffmpegPath, path.join(BIN_DIR, 'ffmpeg-x86_64-pc-windows-msvc.exe'));
  fs.copyFileSync(ffprobePath, path.join(BIN_DIR, 'ffprobe-x86_64-pc-windows-msvc.exe'));

  console.log('[binaries] ✅ ffmpeg-x86_64-pc-windows-msvc.exe instalado');
  console.log('[binaries] ✅ ffprobe-x86_64-pc-windows-msvc.exe instalado');
}

async function installExifTool() {
  const zipPath = path.join(TMP_DIR, BINARIES.exiftool.zip);
  const extractDir = path.join(TMP_DIR, 'exiftool-extracted');

  try {
    await downloadFile(BINARIES.exiftool.url, zipPath);
    await extractZip(zipPath, extractDir);
  } catch (err) {
    console.warn('[binaries] ⚠️ Falha ao baixar do SourceForge, tentando fallback...');
    const fallbackZip = path.join(TMP_DIR, 'exiftool-fallback.zip');
    await downloadFile(BINARIES.exiftool.fallbackUrl, fallbackZip);
    await extractZip(fallbackZip, extractDir);
  }

  // Localiza a pasta que contém o exiftool.exe
  const parentDir = findParentDirContainingExe(extractDir, 'exiftool');
  if (!parentDir) {
    throw new Error('exiftool.exe não encontrado em nenhuma fonte.');
  }

  // Copia TODO o conteúdo da pasta pai para BIN_DIR, ignorando arquivos desnecessários
  const files = fs.readdirSync(parentDir);
  for (const file of files) {
    if (shouldIgnoreFile(file)) {
      console.log(`[binaries] ⏭️ ignorado: ${file}`);
      continue;
    }
    const src = path.join(parentDir, file);
    const dest = path.join(BIN_DIR, file);
    if (fs.statSync(src).isDirectory()) {
      // Copia recursivamente a pasta (ex: exiftool_files)
      fs.cpSync(src, dest, { recursive: true });
      console.log(`[binaries] ✅ pasta copiada: ${file}`);
    } else {
      // Copia arquivos, mas renomeia o exe para o nome esperado
      if (file.toLowerCase().endsWith('.exe') && file.toLowerCase().includes('exiftool')) {
        const destExe = path.join(BIN_DIR, 'exiftool-x86_64-pc-windows-msvc.exe');
        fs.copyFileSync(src, destExe);
        console.log('[binaries] ✅ exiftool-x86_64-pc-windows-msvc.exe instalado');
      } else {
        // Ignora outros arquivos que não sejam exe (já que só queremos o exe e a pasta exiftool_files)
        console.log(`[binaries] ⏭️ ignorado arquivo extra: ${file}`);
      }
    }
  }

  console.log('[binaries] ✅ exiftool (com pasta exiftool_files) instalado');
}

async function main() {
  if (process.platform === 'darwin') {
    // No macOS os binários são preparados por scripts/setup-binaries-mac.sh
    const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
    const triple = `${arch}-apple-darwin`;
    const need = ['ffmpeg', 'ffprobe', 'exiftool'].map(n => path.join(BIN_DIR, `${n}-${triple}`));
    const missing = need.filter(f => !fs.existsSync(f));
    if (missing.length) {
      console.error('[binaries] ❌ Faltando no macOS:', missing.join(', '));
      console.error('[binaries] Rode: bash scripts/setup-binaries-mac.sh');
      process.exit(1);
    }
    console.log('[binaries] ✅ Binários do macOS presentes.');
    return;
  }

  console.log('[binaries] ========================================');
  console.log('[binaries]   Download dos binários do Decupagem');
  console.log('[binaries] ========================================');

  await ensureDir(BIN_DIR);
  await ensureDir(TMP_DIR);

  const requiredFiles = [
    path.join(BIN_DIR, 'ffmpeg-x86_64-pc-windows-msvc.exe'),
    path.join(BIN_DIR, 'ffprobe-x86_64-pc-windows-msvc.exe'),
    path.join(BIN_DIR, 'exiftool-x86_64-pc-windows-msvc.exe'),
    path.join(BIN_DIR, 'exiftool_files'), // verifica se a pasta existe
  ];

  const allExist = requiredFiles.every(file => fs.existsSync(file));

  if (allExist) {
    console.log('[binaries] ✅ Todos os binários já estão presentes.');
    return;
  }

  console.log('[binaries] ⚠️ Binários faltando.');
  console.log('[binaries] Iniciando download...\n');

  await installFFmpeg();
  await installExifTool();

  console.log('\n[binaries] ========================================');
  console.log('[binaries] ✅ Todos os binários foram instalados.');
  console.log('[binaries] ========================================');

  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  console.log('[binaries] 🧹 Arquivos temporários removidos.');
}

main().catch(error => {
  console.error('\n[binaries] ❌ Erro:', error.message);
  process.exit(1);
});