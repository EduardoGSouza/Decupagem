# Decoupling

> Documentation in Portuguese.

Desktop application for annotating and time-segmenting videos and audio. Allows you to mark events, create segments, add annotations, and export timing data without modifying the media files.

Built using Tauri, Rust, and TypeScript, featuring precise frame-by-frame playback, an interactive waveform, and automatic detection capabilities based on FFmpeg.

## Resources

### Segments and tags

*   Interval tags: the first click defines the IN, and the second defines the OUT.
*   Point tags: mark a specific moment in time.
*   Fixed block tag: a base segment used as a reference.
*   Dynamic creation and removal of tags.
*   Customizable keyboard shortcuts.
*   Automatic cores for displaying tag types.
*   Multiple choice question with `Ctrl+Click` .
*   Batch operations: merge, modify tags, and delete.

### Waveform

*   The way the waveform moves and the playhead remains stationary.
*   The way the waveform remains on the pages, and the playhead moves along the page.
*   Independent horizontal and vertical zoom.
*   Pan and drag with the mouse.
*   Tooltip with time indicator.
*   Clicking on the timeline or waveform can pause playback.

### Automatic detection

Resources based on FFmpeg:

*   Black screen detection ( `blackdetect` ).
*   Silence detection ( `silencedetect` ).
*   Scene change detection ( `scene` ).
*   Waveform comparison to identify a specific audio segment.
*   Inverting the detections to transform undetected intervals into segments.

### Optical Character Recognition

*   OCR on the selected segment with `Ctrl+Shift+O` .
*   Utilizes Tesseract.js.

### Import and export

*   Exporting segments in text format, with start and end markers.
*   Copy to clipboard.
*   Import of files `.txt` or pasted text.
*   Extracting notes embedded in the video's metadata via `ffprobe` /ExifTool.

### Reproduction

*   Speed from `0,25x` to `3x` .
*   Moving forward and backward frame by frame, while maintaining the video's frame rate.
*   Adjustable time delays.
*   Volume control.
*   Automatic pause when interacting with the timeline/waveform.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| Space | Play/Pause |
| I | Mark as In |
| O | Mark as Out |
| ← / → | Move forward/backward, 1 frame |
| Shift + ← / → | Move forward/backward 1 second |
| Ctrl + ← / → | Configurable control |
| ↑ / ↓ | Select previous/next segment |
| Shift + ↑ / ↓ | Increase/decrease speed |
| Backspace | Remove "OUT" and convert it into a point. |
| Delete | Exclude selected segment |
| Ctrl + Shift + O | Run OCR on the selected segment |
| Ctrl + Z / Ctrl + Y | Undo / redo |
| Ctrl + W | Show/hide waveform |
| Ctrl + Shift + F | Close video |
| Ctrl + Shift + E | Export |
| Ctrl + Shift + C | Copy |
| F1–F12 / 1–9 | Tag shortcuts |
| Esc | Disable merge mode |

> Right-click on the timeline ruler to change the time marker interval.

## Requirements

*   Node.js `>= 18`
*   Rust toolchain
*   Git (optional)

The necessary external tools – FFmpeg, ffprobe, and ExifTool – are prepared by the project.

## Installation

```bash
git clone https://github.com/EduardoGSouza/Decupagem.git

cd Decupagem
npm install
npm run setup:binaries
```

The configuration script prepares binaries for Windows, macOS, and Linux. These files are located at \` `src-tauri/binaries/` \` and should not be versioned in the repository.

### Manual installation of binaries

If automatic configuration fails:

**Windows**

1.  Download FFmpeg/ffprobe.
2.  Place `ffmpeg.exe` and `ffprobe.exe` in `src-tauri/binaries/` .
3.  Download the ExifTool executable.
4.  Rename `exiftool(-k).exe` to `exiftool.exe` and place it in `src-tauri/binaries/` .

**macOS**

```bash
brew install ffmpeg exiftool
cp "$(which ffmpeg)" src-tauri/binaries/
cp "$(which ffprobe)" src-tauri/binaries/
cp "$(which exiftool)" src-tauri/binaries/
```

**Linux (Debian/Ubuntu)**

```bash
sudo apt install ffmpeg exiftool
cp "$(which ffmpeg)" src-tauri/binaries/
cp "$(which ffprobe)" src-tauri/binaries/
cp "$(which exiftool)" src-tauri/binaries/
```

## Development

```bash
npm run tauri dev
```

## Production process

```bash
npm run tauri build
```

The generated installer includes the features and binaries configured as `externalBin` on `tauri.conf.json` .

### macOS

Prerequisites: Xcode Command Line Tools (`xcode-select --install`), Node.js 18+ and Rust.

```bash
bash scripts/setup-binaries-mac.sh   # downloads FFmpeg/FFprobe (static build) and ExifTool
npm ci
npm run tauri build
```

The `.app` and `.dmg` are written to `src-tauri/target/release/bundle/`. Mac-specific settings live in `src-tauri/tauri.macos.conf.json` (the Windows build is unchanged). ExifTool runs through `/usr/bin/perl`, which ships with macOS. The app is not signed: on another Mac, right-click → Open the first time.

## Architecture

| Layer | Technology |
| --- | --- |
| Frontend | TypeScript + Canvas 2D API |
| Backend | Rust + Tauri v1 |
| Video/Audio | FFmpeg |
| Waveform | Rust (generate\\\_waveform) |
| Audio comparison | Rust (match\\\_waveform) |
| OCR | Tesseract.js |

## Project structure

```text
decupagem/
├── src/
│   ├── events/              # Manipulação de eventos
│   ├── ui/                  # Componentes de interface
│   ├── player/              # Reprodução de vídeo
│   ├── segments/            # Gerenciamento de segmentos
│   ├── tags/                # Sistema de tags
│   ├── waveform/            # Waveform (Canvas 2D)
│   ├── ffmpeg/              # Integração com FFmpeg
│   ├── queue/               # Fila de transcodificação
│   ├── audio-models/        # Comparação de padrões de áudio
│   ├── pipeline/            # Pipeline de carregamento de vídeo
│   ├── io/                  # Importação e exportação
│   ├── dom/                 # Referências do DOM
│   ├── store.ts             # Store central (pub/sub)
│   ├── globals.ts           # Estado global
│   └── types.ts             # Tipos TypeScript
├── src-tauri/
│   ├── src/
│   │   ├── main.rs          # Comandos Tauri
│   │   └── audio\_matcher.rs # Correlação FFT
│   ├── binaries/            # Binários externos (não versionados)
│   └── tauri.conf.json
├── scripts/
│   └── download-binaries.js # Configuração dos binários
├── package.json
├── Cargo.toml
└── README.md
```

## Persistent configuration

The application settings are stored in `localStorage` .

| Key | Description |
| --- | --- |
| decupagem\\\_tags\\\_v3 | Custom tag definitions |
| decupagem\\\_nextTagId | Next tag ID |
| decupagem\\\_seek\\\_back\\\_seconds | Duration of the setback |
| decupagem\\\_seek\\\_next\\\_seconds | Duration of advancement |
| decupagem\\\_ruler\\\_step\\\_minutes | The interval on the timeline |
| decupagem\\\_waveform\\\_view\\\_v1 | Zoom and position of the waveform |
| decupagem\\\_shortcuts\\\_v1 | Custom shortcuts |
| decupagem\\\_splitters\\\_timeline\\\_v1 | Placement of timeline panels |
| decupagem\\\_splitters\\\_waveform\\\_v1 | Locations of the waveform panels |

## Usage flow

1.  Open a video by dragging and dropping, or by using the file selector.
2.  Create or configure the necessary tags.
3.  Enable waveform mode for greater accuracy.
4.  Use the shortcuts to mark segments during playback.
5.  Edit the time by double-clicking on the segment.
6.  Use the right-click button to add notes or perform actions.
7.  Use OCR when necessary.
8.  Export or copy the final layout.

## Technologies

*   Tauri — a cross-platform desktop application.
*   FFmpeg — for media reproduction, detection, and processing.
*   ExifTool — for reading and writing metadata.
*   [Tesseract.js](https://github.com/naptha/tesseract.js) — OCR.
*   TypeScript — frontend.
*   Canvas 2D API — rendering of the waveform.
*   Rust — for backend and audio processing.

## Licenses and Responsibilities

The project uses the license defined in the file `LICENSE` .

Third-party components have their own licenses. Please contact `ATTRIBUTION.md` for the complete terms and conditions of the licenses.

Main components:

*   FFmpeg – GPL.
*   ExifTool — Perl Artistic License.
*   Tesseract OCR — Apache 2.0.