/**
 * Download dos binários ffmpeg, ffprobe e exiftool.
 * 
 * URLs diretos (sem redirecionamento HTML):
 *   - ffmpeg:    BtbN/FFmpeg-Builds (GitHub Releases)
 *   - exiftool:  downloads.sourceforge.net (mirror direto)
 * 
 * Uso: node scripts/download-binaries.js
 */

import { createWriteStream, existsSync, mkdirSync, renameSync, unlinkSync, chmodSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';
import { get } from 'https';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BINARIES_DIR = join(__dirname, '..', 'src-tauri', 'binaries');

const EXIFTOOL_VERSION = '13.27';

// URLs DIRETOS (sem página HTML intermediária)
const URLS = {
  win32: {
    ffmpeg: [
      'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip',
    ],
    exiftool: [
      // Mirror direto do SourceForge (funciona com https.get)
      `https://downloads.sourceforge.net/project/exiftool/Image-ExifTool-${EXIFTOOL_VERSION}.zip`,
      // Fallback: exiftool.org direto
      `https://exiftool.org/Image-ExifTool-${EXIFTOOL_VERSION}.zip`,
    ],
    ext: '.exe',
  },
  darwin: {
    ffmpeg: [
      'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-macos-arm64.zip',
      'https://evermeet.cx/ffmpeg/getrelease/zip',
    ],
    exiftool: [
      `https://downloads.sourceforge.net/project/exiftool/Image-ExifTool-${EXIFTOOL_VERSION}.tar.gz`,
      `https://exiftool.org/Image-ExifTool-${EXIFTOOL_VERSION}.tar.gz`,
    ],
    ext: '',
  },
  linux: {
    ffmpeg: [
      'https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz',
      'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux64-gpl.tar.xz',
    ],
    exiftool: [
      `https://downloads.sourceforge.net/project/exiftool/Image-ExifTool-${EXIFTOOL_VERSION}.tar.gz`,
      `https://exiftool.org/Image-ExifTool-${EXIFTOOL_VERSION}.tar.gz`,
    ],
    ext: '',
  },
};

function log(msg) { console.log(`[binaries] ${msg}`); }
function err(msg) { console.error(`[binaries] ❌ ${msg}`); }
function warn(msg) { console.warn(`[binaries] ⚠️ ${msg}`); }

function ensureDir(dir) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

/** Download com retry e múltiplos URLs */
async function downloadWithFallback(urls, dest, maxRetries = 2) {
  for (const url of urls) {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        log(`tentando ${url} (tentativa ${attempt}/${maxRetries})`);
        await download(url, dest);
        // Valida que não é HTML (SourceForge às vezes retorna página de erro)
        const size = (await import('fs')).statSync(dest).size;
        if (size < 1000) {
          warn(`arquivo muito pequeno (${size} bytes), provavelmente HTML de erro`);
          unlinkSync(dest);
          continue;
        }
        log(`✅ download concluído: ${dest} (${size} bytes)`);
        return true;
      } catch (e) {
        warn(`falha: ${e.message}`);
        try { unlinkSync(dest); } catch {}
        if (attempt < maxRetries) {
          log(`aguardando 2s antes de retry...`);
          await new Promise(r => setTimeout(r, 2000));
        }
      }
    }
  }
  return false;
}

/** Download via https com suporte a redirects */
async function download(url, dest) {
  return new Promise((resolve, reject) => {
    get(url, { 
      headers: { 
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'accept': '*/*',
      },
      timeout: 30000,
    }, (res) => {
      // Segue redirects (3xx)
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        let nextUrl = res.headers.location;
        // Se for URL relativo, monta absoluto
        if (nextUrl.startsWith('/')) {
          const u = new URL(url);
          nextUrl = `${u.protocol}//${u.host}${nextUrl}`;
        }
        download(nextUrl, dest).then(resolve).catch(reject);
        return;
      }
      if (res.statusCode !== 200) {
        reject(new Error(`HTTP ${res.statusCode} para ${url}`));
        return;
      }
      const file = createWriteStream(dest);
      res.pipe(file);
      file.on('finish', () => { file.close(); resolve(); });
      file.on('error', reject);
    }).on('error', reject).on('timeout', () => {
      reject(new Error('Timeout 30s'));
    });
  });
}

/** Extrai ZIP via PowerShell (Windows) ou unzip (Mac/Linux) */
function extractZip(zipPath, destDir) {
  ensureDir(destDir);
  log(`extraindo ${zipPath} → ${destDir}`);
  const platform = process.platform;
  if (platform === 'win32') {
    execSync(
      `powershell -NoProfile -Command "Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${destDir}' -Force"`,
      { stdio: 'inherit' }
    );
  } else {
    execSync(`unzip -o '${zipPath}' -d '${destDir}'`, { stdio: 'inherit' });
  }
}

/** Extrai tar.gz ou tar.xz (Linux/Mac) */
function extractTar(archivePath, destDir) {
  ensureDir(destDir);
  log(`extraindo ${archivePath} → ${destDir}`);
  execSync(`tar -xf '${archivePath}' -C '${destDir}'`, { stdio: 'inherit' });
}

/** Move arquivo e define permissão de execução no Linux/Mac */
function moveFile(src, dest) {
  if (!existsSync(src)) {
    err(`arquivo esperado não encontrado: ${src}`);
    return false;
  }
  ensureDir(dirname(dest));
  renameSync(src, dest);
  if (process.platform !== 'win32') {
    chmodSync(dest, 0o755);
  }
  log(`movido: ${src} → ${dest}`);
  return true;
}

/** Procura pasta bin/ dentro da árvore extraída */
function findBinDir(root) {
  const fs = require('fs');
  function walk(dir) {
    for (const entry of fs.readdirSync(dir)) {
      const full = join(dir, entry);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) {
        if (entry.toLowerCase() === 'bin') return full;
        const found = walk(full);
        if (found) return found;
      }
    }
    return null;
  }
  return walk(root);
}

/** Procura arquivo por regex dentro da árvore */
function findFile(root, re) {
  const fs = require('fs');
  function walk(dir) {
    for (const entry of fs.readdirSync(dir)) {
      const full = join(dir, entry);
      const stat = fs.statSync(full);
      if (stat.isFile() && re.test(entry)) return full;
      if (stat.isDirectory()) {
        const found = walk(full);
        if (found) return found;
      }
    }
    return null;
  }
  return walk(root);
}

async function main() {
  const platform = process.platform;
  const urls = URLS[platform];
  if (!urls) {
    err(`Plataforma não suportada: ${platform}`);
    process.exit(1);
  }

  ensureDir(BINARIES_DIR);
  const tmpDir = join(BINARIES_DIR, '.tmp');
  ensureDir(tmpDir);

  let allSuccess = true;

  // ── 1. ffmpeg + ffprobe ──────────────────────────────────
  log('=== Baixando ffmpeg/ffprobe ===');
  if (platform === 'linux') {
    const ffmpegTar = join(tmpDir, 'ffmpeg.tar.xz');
    const ok = await downloadWithFallback(urls.ffmpeg, ffmpegTar);
    if (!ok) {
      err('falha ao baixar ffmpeg');
      allSuccess = false;
    } else {
      const ffmpegExtracted = join(tmpDir, 'ffmpeg-extracted');
      extractTar(ffmpegTar, ffmpegExtracted);
      const binDir = findBinDir(ffmpegExtracted);
      if (!binDir) {
        err('não encontrei pasta bin/ no ffmpeg');
        allSuccess = false;
      } else {
        moveFile(join(binDir, 'ffmpeg'), join(BINARIES_DIR, `ffmpeg${urls.ext}`));
        moveFile(join(binDir, 'ffprobe'), join(BINARIES_DIR, `ffprobe${urls.ext}`));
      }
      try { unlinkSync(ffmpegTar); } catch {}
    }
  } else {
    const ffmpegZip = join(tmpDir, 'ffmpeg.zip');
    const ok = await downloadWithFallback(urls.ffmpeg, ffmpegZip);
    if (!ok) {
      err('falha ao baixar ffmpeg');
      allSuccess = false;
    } else {
      const ffmpegExtracted = join(tmpDir, 'ffmpeg-extracted');
      extractZip(ffmpegZip, ffmpegExtracted);
      const binDir = findBinDir(ffmpegExtracted);
      if (!binDir) {
        err('não encontrei pasta bin/ no ffmpeg');
        allSuccess = false;
      } else {
        moveFile(join(binDir, `ffmpeg${urls.ext}`), join(BINARIES_DIR, `ffmpeg${urls.ext}`));
        moveFile(join(binDir, `ffprobe${urls.ext}`), join(BINARIES_DIR, `ffprobe${urls.ext}`));
      }
      try { unlinkSync(ffmpegZip); } catch {}
    }
  }

  // ── 2. exiftool ──────────────────────────────────────────
  log('=== Baixando exiftool ===');
  if (platform === 'linux') {
    const exifTar = join(tmpDir, 'exiftool.tar.gz');
    const ok = await downloadWithFallback(urls.exiftool, exifTar);
    if (!ok) {
      err('falha ao baixar exiftool');
      allSuccess = false;
    } else {
      const exifExtracted = join(tmpDir, 'exiftool-extracted');
      extractTar(exifTar, exifExtracted);
      const exifSrc = findFile(exifExtracted, /^exiftool$/i);
      if (exifSrc) {
        moveFile(exifSrc, join(BINARIES_DIR, `exiftool${urls.ext}`));
      } else {
        err('não encontrei exiftool no arquivo');
        allSuccess = false;
      }
      try { unlinkSync(exifTar); } catch {}
    }
  } else {
    const exifZip = join(tmpDir, 'exiftool.zip');
    const ok = await downloadWithFallback(urls.exiftool, exifZip);
    if (!ok) {
      err('falha ao baixar exiftool');
      allSuccess = false;
    } else {
      const exifExtracted = join(tmpDir, 'exiftool-extracted');
      extractZip(exifZip, exifExtracted);
      const exifSrc = findFile(exifExtracted, /^exiftool.*\.exe$/i);
      if (exifSrc) {
        moveFile(exifSrc, join(BINARIES_DIR, `exiftool${urls.ext}`));
      } else {
        err('não encontrei exiftool.exe no ZIP');
        allSuccess = false;
      }
      try { unlinkSync(exifZip); } catch {}
    }
  }

  // ── 3. Limpeza ──────────────────────────────────────────
  log('limpando temporários...');
  try { 
    if (platform === 'win32') {
      execSync(`powershell -NoProfile -Command "Remove-Item -Recurse -Force '${tmpDir}'"`, { stdio: 'ignore' });
    } else {
      execSync(`rm -rf '${tmpDir}'`);
    }
  } catch {}

  // ── 4. Validação final ───────────────────────────────────
  const results = {
    ffmpeg: existsSync(join(BINARIES_DIR, `ffmpeg${urls.ext}`)),
    ffprobe: existsSync(join(BINARIES_DIR, `ffprobe${urls.ext}`)),
    exiftool: existsSync(join(BINARIES_DIR, `exiftool${urls.ext}`)),
  };

  console.log('\n[binaries] resultado final:');
  for (const [name, ok] of Object.entries(results)) {
    console.log(`  ${ok ? '✅' : '❌'} ${name}${urls.ext}`);
  }

  if (!Object.values(results).every(Boolean)) {
    err('alguns binários faltando.');
    console.log('\n=== DOWNLOAD MANUAL (Windows) ===');
    console.log('1. ffmpeg/ffprobe:');
    console.log('   https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip');
    console.log('   → Extraia bin/ffmpeg.exe e bin/ffprobe.exe para src-tauri/binaries/');
    console.log('\n2. exiftool:');
    console.log('   https://exiftool.org/ (clique em "Windows Executable")');
    console.log('   → Renomeie exiftool(-k).exe para exiftool.exe');
    console.log('   → Coloque em src-tauri/binaries/');
    process.exit(1);
  }

  log('🎉 todos os binários prontos!');
}

main().catch((e) => {
  err(e.message || e);
  process.exit(1);
});