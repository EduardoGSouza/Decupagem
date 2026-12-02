# Decupagem

> Documentação em português.

Aplicativo desktop para anotação e segmentação temporal de vídeos e áudios. Permite marcar eventos, criar segmentos, adicionar anotações e exportar dados de minutagem sem alterar os arquivos de mídia.

Construído com Tauri, Rust e TypeScript, com reprodução precisa por quadro, waveform interativa e recursos de detecção automática baseados em FFmpeg.

## Recursos

### Segmentos e tags

* **Tags de intervalo:** primeiro clique define o IN e o segundo define o OUT.
* **Tags de ponto:** marcam um instante específico.
* **Tag de bloco fixo:** segmento-base usado como referência.
* Criação e remoção dinâmica de tags.
* Atalhos de teclado personalizáveis.
* Cores automáticas para visualização dos tipos de tag.
* Seleção múltipla com `Ctrl+Click`.
* Operações em lote: mesclar, alterar tag e excluir.

### Waveform

* Modo em que a waveform se desloca e o playhead permanece fixo.
* Modo em que a waveform permanece em páginas e o playhead percorre a página.
* Zoom horizontal e vertical independentes.
* Pan e arraste com o mouse.
* Tooltip com indicação de tempo.
* Clique na timeline ou waveform pode pausar a reprodução.

### Detecção automática

Recursos baseados em FFmpeg:

* Detecção de tela preta (`blackdetect`).
* Detecção de silêncio (`silencedetect`).
* Detecção de mudança de cena (`scene`).
* Comparação de waveform para localizar um trecho de áudio.
* Inversão das detecções para transformar intervalos não detectados em segmentos.

### OCR

* OCR do segmento selecionado com `Ctrl+Shift+O`.
* Utiliza Tesseract.js.

### Importação e exportação

* Exportação dos segmentos em texto com início e fim.
* Cópia para a área de transferência.
* Importação de arquivos `.txt` ou texto colado.
* Extração de anotações incorporadas nos metadados do vídeo via `ffprobe`/ExifTool.

### Reprodução

* Velocidade de `0,25x` a `3x`.
* Avanço e retrocesso quadro a quadro, respeitando o FPS do vídeo.
* Pulos de tempo configuráveis.
* Controle de volume.
* Pausa automática ao interagir com timeline/waveform.

## Atalhos de teclado

|Tecla|Ação|
|-|-|
|`Space`|Reproduzir / pausar|
|`I`|Marcar IN|
|`O`|Marcar OUT|
|`← / →`|Avançar / retroceder 1 quadro|
|`Shift + ← / →`|Avançar / retroceder 1 segundo|
|`Ctrl + ← / →`|Pulo configurável|
|`↑ / ↓`|Selecionar segmento anterior / próximo|
|`Shift + ↑ / ↓`|Aumentar / diminuir velocidade|
|`Backspace`|Remover OUT e transformar em ponto|
|`Delete`|Excluir segmento selecionado|
|`Ctrl + Shift + O`|Executar OCR no segmento selecionado|
|`Ctrl + Z / Ctrl + Y`|Desfazer / refazer|
|`Ctrl + W`|Mostrar / ocultar waveform|
|`Ctrl + Shift + F`|Fechar vídeo|
|`Ctrl + Shift + E`|Exportar|
|`Ctrl + Shift + C`|Copiar|
|`F1–F12 / 1–9`|Atalhos das tags|
|`Esc`|Cancelar modo de mesclagem|

> Clique com o botão direito na régua da timeline para alterar o intervalo dos marcadores de tempo.

## Requisitos

* Node.js `>= 18`
* Rust toolchain
* Git (opcional)

As ferramentas externas necessárias — FFmpeg, ffprobe e ExifTool — são preparadas pelo projeto.

## Instalação

```bash
git clone https://github.com/EduardoGSouza/Decupagem.git

cd Decupagem
npm install
npm run setup:binaries
```

O script de configuração prepara os binários para **Windows, macOS e Linux**. Eles ficam em `src-tauri/binaries/` e não devem ser versionados no repositório.

### Instalação manual dos binários

Caso a configuração automática falhe:

**Windows**

1. Baixe FFmpeg/ffprobe.
2. Coloque `ffmpeg.exe` e `ffprobe.exe` em `src-tauri/binaries/`.
3. Baixe o executável do ExifTool.
4. Renomeie `exiftool(-k).exe` para `exiftool.exe` e coloque-o em `src-tauri/binaries/`.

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

## Desenvolvimento

```bash
npm run tauri dev
```

## Build de produção

```bash
npm run tauri build
```

O instalador gerado inclui os recursos e binários configurados como `externalBin` no `tauri.conf.json`.

### macOS

Pré-requisitos: Xcode Command Line Tools (`xcode-select --install`), Node.js 18+ e Rust.

```bash
bash scripts/setup-binaries-mac.sh   # baixa FFmpeg/FFprobe (build estático) e ExifTool
npm ci
npm run tauri build
```

O `.app` e o `.dmg` ficam em `src-tauri/target/release/bundle/`. A configuração específica do Mac está em `src-tauri/tauri.macos.conf.json` (o build do Windows não muda). O ExifTool roda via `/usr/bin/perl`, que acompanha o macOS. O app não é assinado: em outro Mac, abra com clique direito → Abrir na primeira vez.

## Arquitetura

|Camada|Tecnologia|
|-|-|
|Frontend|TypeScript + Canvas 2D API|
|Backend|Rust + Tauri v1|
|Vídeo / áudio|FFmpeg|
|Waveform|Rust (`generate\_waveform`)|
|Comparação de áudio|Rust (`match\_waveform`)|
|OCR|Tesseract.js|

## Estrutura do projeto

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

## Configuração persistente

As configurações da aplicação são armazenadas no `localStorage`.

|Chave|Descrição|
|-|-|
|`decupagem\_tags\_v3`|Definições personalizadas de tags|
|`decupagem\_nextTagId`|Próximo ID de tag|
|`decupagem\_seek\_back\_seconds`|Duração do retrocesso|
|`decupagem\_seek\_next\_seconds`|Duração do avanço|
|`decupagem\_ruler\_step\_minutes`|Intervalo da régua da timeline|
|`decupagem\_waveform\_view\_v1`|Zoom e posição da waveform|
|`decupagem\_shortcuts\_v1`|Atalhos personalizados|
|`decupagem\_splitters\_timeline\_v1`|Posições dos painéis da timeline|
|`decupagem\_splitters\_waveform\_v1`|Posições dos painéis da waveform|

## Fluxo de uso

1. Abra um vídeo por arrastar e soltar ou pelo seletor de arquivos.
2. Crie ou configure as tags necessárias.
3. Ative a waveform quando precisar de maior precisão.
4. Use os atalhos para marcar os segmentos durante a reprodução.
5. Edite os tempos com duplo clique no segmento.
6. Use o botão direito para adicionar anotações ou executar operações.
7. Use OCR quando necessário.
8. Exporte ou copie a minutagem final.

## Tecnologias

* [Tauri](https://tauri.app/) — aplicação desktop multiplataforma.
* [FFmpeg](https://ffmpeg.org/) — reprodução, detecção e processamento de mídia.
* [ExifTool](https://exiftool.org/) — leitura e escrita de metadados.
* [Tesseract.js](https://github.com/naptha/tesseract.js) — OCR.
* TypeScript — frontend.
* Canvas 2D API — renderização da waveform.
* Rust — backend e processamento de áudio.

## Licença e atribuições

O projeto utiliza a licença definida no arquivo `LICENSE`.

Os componentes de terceiros possuem suas próprias licenças. Consulte `ATTRIBUTION.md` para os créditos e textos completos das licenças.

Principais componentes:

* FFmpeg — GPL.
* ExifTool — Perl Artistic License.
* Tesseract OCR — Apache 2.0.

