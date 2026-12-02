#!/bin/bash
# Prepara FFmpeg, FFprobe e ExifTool para o build do Decupagem no macOS.
set -euo pipefail
cd "$(dirname "$0")/.."
ARCH=$(uname -m); [ "$ARCH" = "arm64" ] && T=aarch64-apple-darwin || T=x86_64-apple-darwin
[ "$ARCH" = "arm64" ] && MR=arm64 || MR=amd64
BIN=src-tauri/binaries; TMP=$(mktemp -d)
mkdir -p "$BIN"

get_ff() { # $1 = ffmpeg|ffprobe
  local out="$BIN/$1-$T"
  [ -x "$out" ] && { echo "✅ $1 já existe"; return; }
  echo "⬇️  Baixando $1 (build estático para macOS $MR)..."
  if curl -fL --retry 3 -o "$TMP/$1.zip" "https://ffmpeg.martin-riedl.de/redirect/latest/macos/$MR/release/$1.zip" \
     && unzip -oq "$TMP/$1.zip" -d "$TMP/$1" && [ -f "$TMP/$1/$1" ]; then
    cp "$TMP/$1/$1" "$out"
  elif command -v "$1" >/dev/null; then
    echo "⚠️  Download falhou; usando o $1 já instalado ($(command -v "$1"))"
    cp "$(command -v "$1")" "$out"
  else
    echo "❌ Não consegui obter o $1. Instale com: brew install ffmpeg"; exit 1
  fi
  chmod +x "$out"; xattr -c "$out" 2>/dev/null || true
}
get_ff ffmpeg
get_ff ffprobe

if [ ! -f src-tauri/exiftool-mac/dist/exiftool ]; then
  echo "⬇️  Baixando ExifTool..."
  V=$(curl -fsL https://exiftool.org/ver.txt)
  curl -fL --retry 3 -o "$TMP/et.tgz" "https://exiftool.org/Image-ExifTool-$V.tar.gz" \
    || curl -fL --retry 3 -o "$TMP/et.tgz" "https://sourceforge.net/projects/exiftool/files/Image-ExifTool-$V.tar.gz/download"
  tar -xzf "$TMP/et.tgz" -C "$TMP"
  mkdir -p src-tauri/exiftool-mac/dist
  cp -R "$TMP/Image-ExifTool-$V/exiftool" "$TMP/Image-ExifTool-$V/lib" src-tauri/exiftool-mac/dist/
fi
cp src-tauri/exiftool-mac/exiftool-wrapper.sh "$BIN/exiftool-$T"; chmod +x "$BIN/exiftool-$T"
"$BIN/ffmpeg-$T" -hide_banner -version | head -1
/usr/bin/perl src-tauri/exiftool-mac/dist/exiftool -ver | sed 's/^/ExifTool /'
rm -rf "$TMP"
echo "✅ Binários do macOS prontos."
