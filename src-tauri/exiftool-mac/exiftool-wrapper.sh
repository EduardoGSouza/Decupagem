#!/bin/sh
# Wrapper do ExifTool para macOS: o ExifTool é um script Perl que precisa da
# pasta lib/ ao lado. No .app ele fica em Contents/Resources/exiftool-mac.
D="$(cd "$(dirname "$0")" && pwd)"
for p in "$D/../Resources/exiftool-mac/dist/exiftool" "$D/../../exiftool-mac/dist/exiftool"; do
  [ -f "$p" ] && exec /usr/bin/perl "$p" "$@"
done
exec exiftool "$@"
