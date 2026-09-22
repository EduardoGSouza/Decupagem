// export-formats.ts
// Geração dos formatos de exportação: TXT (legado) e FCPXML (1.9).
// Todo o cálculo de timecode é feito em TypeScript, com aritmética inteira
// (sem floats) para evitar drift de frames.
import { G } from '../globals.js';
import { formatTimeMs } from '../utils/time.js';

export type ExportFormat = 'txt' | 'fcpxml';

export type ExclusionMode = 'none' | 'invert' | 'excludeTag';

export type XmlLayoutMode = 'gap' | 'ripple';

export function getExcludeTagId(): string | null {
  return G.state.tags.find((t) => t.isExcludeTag)?.tag ?? null;
}

export interface CutMarker {
  name: string;
  startMs: number;
  endMs: number;
  isRemove: boolean;
}

/* ═══════════════════════════════════════════════════════════
   MAPEAMENTO Segment[] -> CutMarker[] (sem lógica de exclusão)
   ═══════════════════════════════════════════════════════════ */

function segmentsToCutMarkersRaw(): CutMarker[] {
  const ordered = [...G.state.segments].sort((a, b) => {
    if (a.in !== b.in) return a.in - b.in;
    if (a.out !== b.out) return a.out - b.out;
    return String(a.id).localeCompare(String(b.id));
  });
  return ordered.map((seg) => {
    const tagCfg = G.state.tags.find((t) => t.tag === seg.tag);
    const name = (seg.notes && seg.notes.trim()) || tagCfg?.name || seg.tag;
    const isSingle = !!seg.isSingle || tagCfg?.type === 'single';
    const endMs = isSingle ? seg.in : Math.max(seg.out, seg.in);
    return {
      name,
      startMs: seg.in,
      endMs,
      isRemove: seg.tag === getExcludeTagId(),
    };
  });
}

/**
 * Retorna os clipes que efetivamente devem aparecer no FCPXML,
 * já aplicando o modo de exclusão escolhido.
 *
 * ✅ CORREÇÃO: No modo 'excludeTag':
 *   - Trechos com marcação de nome → mantêm o nome original
 *   - Trechos sem nenhuma marcação → "Bloco 1", "Bloco 2", etc.
 *   - Trechos marcados como REMOVER → excluídos
 */
function computeFinalClips(mode: ExclusionMode): CutMarker[] {
  const durationMs = Math.max(0, Math.round((G.state.duration || 0) * 1000));

  if (mode === 'invert') {
    const normalized = G.state.segments
      .map((s) => ({
        in: Math.max(0, s.in),
        out: Math.min(durationMs || Infinity, Math.max(s.out, s.in)),
      }))
      .filter((s) => s.out > s.in)
      .sort((a, b) => a.in - b.in);

    const merged: Array<{ in: number; out: number }> = [];
    for (const seg of normalized) {
      const last = merged[merged.length - 1];
      if (last && seg.in <= last.out) {
        last.out = Math.max(last.out, seg.out);
      } else {
        merged.push({ ...seg });
      }
    }

    return merged.map((m, idx) => ({
      name: `Bloco ${idx + 1}`,
      startMs: m.in,
      endMs: m.out,
      isRemove: false,
    }));
  }

  if (mode === 'excludeTag') {
    const excludeTagId = getExcludeTagId();
    const allRaw = segmentsToCutMarkersRaw();

    // Separar exclusões e marcações com nome
    const excludes = allRaw.filter((s) => s.isRemove);
    const named = allRaw.filter((s) => !s.isRemove);

    const totalEnd =
      durationMs ||
      Math.max(0, ...excludes.map((e) => e.endMs), ...named.map((n) => n.endMs));

    // Mesclar ranges de exclusão
    const sortedExcludes = excludes
      .map((s) => ({
        in: Math.max(0, s.startMs),
        out: Math.min(totalEnd || Infinity, s.endMs),
      }))
      .filter((s) => s.out > s.in)
      .sort((a, b) => a.in - b.in);

    const mergedExcludes: Array<{ in: number; out: number }> = [];
    for (const r of sortedExcludes) {
      const last = mergedExcludes[mergedExcludes.length - 1];
      if (last && r.in <= last.out) {
        last.out = Math.max(last.out, r.out);
      } else {
        mergedExcludes.push({ ...r });
      }
    }

    // Mesclar marcações com nome
    const sortedNamed = named
      .map((s) => ({
        in: Math.max(0, s.startMs),
        out: Math.min(totalEnd || Infinity, s.endMs),
        name: s.name,
      }))
      .filter((s) => s.out > s.in)
      .sort((a, b) => a.in - b.in);

    const mergedNamed: Array<{ in: number; out: number; name: string }> = [];
    for (const r of sortedNamed) {
      const last = mergedNamed[mergedNamed.length - 1];
      if (last && r.in <= last.out) {
        last.out = Math.max(last.out, r.out);
      } else {
        mergedNamed.push({ ...r });
      }
    }

    // Coletar todos os pontos de interesse (inícios e fins)
    const points = new Set<number>();
    points.add(0);
    points.add(totalEnd);
    for (const e of mergedExcludes) {
      points.add(e.in);
      points.add(e.out);
    }
    for (const n of mergedNamed) {
      points.add(n.in);
      points.add(n.out);
    }

    const sortedPoints = [...points].sort((a, b) => a - b);

    // Percorrer cada intervalo entre pontos consecutivos
    const clips: CutMarker[] = [];
    let blocoNum = 1;

    for (let i = 0; i < sortedPoints.length - 1; i++) {
      const start = sortedPoints[i];
      const end = sortedPoints[i + 1];
      if (end <= start) continue;

      // Verificar se está dentro de uma exclusão → pular
      const isExcluded = mergedExcludes.some((e) => start >= e.in && end <= e.out);
      if (isExcluded) continue;

      // Verificar se está dentro de uma marcação com nome
      const namedSeg = mergedNamed.find((n) => start >= n.in && end <= n.out);

      if (namedSeg) {
        // ✅ Mantém o nome que o usuário escreveu
        clips.push({
          name: namedSeg.name,
          startMs: start,
          endMs: end,
          isRemove: false,
        });
      } else {
        // ✅ Trecho sem marcação → "Bloco N"
        clips.push({
          name: `Bloco ${blocoNum}`,
          startMs: start,
          endMs: end,
          isRemove: false,
        });
        blocoNum++;
      }
    }

    return clips;
  }

  // mode === 'none'
  return segmentsToCutMarkersRaw().filter((m) => !m.isRemove);
}

/* ═══════════════════════════════════════════════════════════
   2. FPS — lido do probe já calculado ao abrir o vídeo
   ═══════════════════════════════════════════════════════════ */

export interface FpsInfo {
  fps: number;
  numerator: number;
  denominator: number;
  isDropFrame: boolean;
}

const KNOWN_NTSC_FPS = [23.976, 29.97, 47.952, 59.94, 119.88];

export function getFpsInfo(): FpsInfo {
  const rawFps = G.lastProbe?.fps || G.detectedVideoFps || 30;
  const isNtsc = KNOWN_NTSC_FPS.some((f) => Math.abs(rawFps - f) < 0.02);

  if (isNtsc) {
    const base = Math.round((rawFps * 1001) / 1000);
    return {
      fps: rawFps,
      numerator: base * 1000,
      denominator: 1001,
      isDropFrame: base === 30 || base === 60,
    };
  }

  const rounded = Math.round(rawFps);
  return {
    fps: rawFps,
    numerator: rounded,
    denominator: 1,
    isDropFrame: false,
  };
}

/* ═══════════════════════════════════════════════════════════
   3. CONVERSÃO ms -> frames (aritmética inteira)
   ═══════════════════════════════════════════════════════════ */

export function msToFrames(ms: number, fpsInfo: FpsInfo): number {
  const { numerator, denominator } = fpsInfo;
  return Math.floor((ms * numerator) / (1000 * denominator));
}

/* ═══════════════════════════════════════════════════════════
   4. FRAMES -> TIMECODE SMPTE (com Drop Frame)
   ═══════════════════════════════════════════════════════════ */

export function framesToTimecodeColon(totalFramesIn: number, fpsInfo: FpsInfo): string {
  const totalFrames = Math.max(0, Math.round(totalFramesIn));
  const fpsRounded = Math.round(fpsInfo.numerator / fpsInfo.denominator);

  const framesPerHour = fpsRounded * 3600;
  const framesPerMinute = fpsRounded * 60;
  const hours = Math.floor(totalFrames / framesPerHour) % 24;
  const minutes = Math.floor((totalFrames % framesPerHour) / framesPerMinute);
  const seconds = Math.floor((totalFrames % framesPerMinute) / fpsRounded);
  const frames = Math.floor(totalFrames % fpsRounded);

  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}:${pad(frames)}`;
}

/* ═══════════════════════════════════════════════════════════
   5. GERADOR: TXT
   ═══════════════════════════════════════════════════════════ */

export function gerarTxt(): string {
  if (G.state.segments.length === 0) return '';
  let txt = '';
  const ordered = [...G.state.segments].sort((a, b) => {
    if (a.in !== b.in) return a.in - b.in;
    if (a.out !== b.out) return a.out - b.out;
    return String(a.id).localeCompare(String(b.id));
  });

  ordered.forEach((seg) => {
    const tagConfig = G.state.tags.find((t) => t.tag === seg.tag);
    const tagName = tagConfig?.name || seg.tag;
    const isSingle = seg.isSingle || tagConfig?.type === 'single';

    if (seg.notes && seg.notes.trim()) {
      txt += `${seg.notes.trim()}\n`;
    }
    if (isSingle) {
      txt += `${tagName.toUpperCase()}: ${formatTimeMs(seg.in / 1000)}\n`;
    } else if (seg.tag === 'BLOCO') {
      txt += `INICIO: ${formatTimeMs(seg.in / 1000)}\n`;
      txt += `FIM: ${formatTimeMs(seg.out / 1000)}\n`;
    } else {
      txt += `INICIO ${tagName.toUpperCase()}: ${formatTimeMs(seg.in / 1000)}\n`;
      txt += `FIM ${tagName.toUpperCase()}: ${formatTimeMs(seg.out / 1000)}\n`;
    }
    txt += '\n';
  });

  return txt;
}

/* ═══════════════════════════════════════════════════════════
   6. GERADOR: XMEML v4 (Final Cut Pro 7 XML Interchange Format)
   ═══════════════════════════════════════════════════════════ */

function xmlEscape(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function getVideoFileName(videoPath: string): string {
  if (!videoPath) return 'video.mp4';
  return videoPath.replace(/\\/g, '/').split('/').pop() || 'video.mp4';
}

function toFileUrl(videoPath: string): string {
  if (!videoPath) return '';
  let normalized = videoPath.replace(/\\/g, '/');
  if (normalized.startsWith('/')) normalized = normalized.substring(1);
  const parts = normalized.split('/');
  const encodedParts = parts.map((part) => encodeURIComponent(part));
  let encodedPath = encodedParts.join('/');
  encodedPath = encodedPath.replace(/%3A/g, '%3a');
  return `file://localhost/${encodedPath}`;
}

function getSequenceTitle(): string {
  const videoPath = G.currentMediaOriginalPath || '';
  if (!videoPath) return 'Sequencia Cortes';
  const baseName = videoPath.replace(/\\/g, '/').split('/').pop() || 'Sequencia Cortes';
  return baseName.replace(/\.[^./\\]+$/, '');
}

export function gerarXmeml(
  videoPath: string,
  exclusionMode: ExclusionMode = 'none',
  layoutMode: XmlLayoutMode = 'ripple'
): string {
  const fpsInfo = getFpsInfo();
  const fpsRounded = Math.round(fpsInfo.numerator / fpsInfo.denominator);
  const markers = computeFinalClips(exclusionMode).filter((m) => m.endMs > m.startMs);
  if (!markers.length) return '';

  const width = G.lastProbe?.width || 1920;
  const height = G.lastProbe?.height || 1080;
  const isNtsc = fpsInfo.denominator === 1001;
  const fileName = getVideoFileName(videoPath);
  const fileUrl = toFileUrl(videoPath);
  const sequenceName = getSequenceTitle();

  const totalDurationFrames = Math.max(
    1,
    msToFrames(Math.round((G.state.duration || 0) * 1000), fpsInfo)
  );

  type ClipCalc = {
    name: string;
    startFrame: number;
    endFrame: number;
    inFrame: number;
    outFrame: number;
  };

  const clips: ClipCalc[] = [];

  if (layoutMode === 'gap') {
    // ── COM ESPAÇAMENTO: mantém posições originais, deixa buracos ──
    markers.forEach((m) => {
      const inFrame = msToFrames(m.startMs, fpsInfo);
      const outFrame = msToFrames(m.endMs, fpsInfo);
      clips.push({
        name: m.name,
        startFrame: inFrame,   // posição original
        endFrame: outFrame,    // posição original
        inFrame,
        outFrame,
      });
    });
  } else {
    // ── REMOVER E JUNTAR (ripple): clipes contíguos, sem buracos ──
    let recCursor = 0;
    markers.forEach((m) => {
      const inFrame = msToFrames(m.startMs, fpsInfo);
      const outFrame = msToFrames(m.endMs, fpsInfo);
      const durationFrames = Math.max(1, outFrame - inFrame);
      clips.push({
        name: m.name,
        startFrame: recCursor,
        endFrame: recCursor + durationFrames,
        inFrame,
        outFrame,
      });
      recCursor += durationFrames;
    });
  }

  // Duração da sequência:
  //  - gap    → duração total do vídeo original (timeline com buracos)
  //  - ripple → fim do último clipe (timeline compacta)
  const totalSequenceFrames =
    layoutMode === 'gap'
      ? totalDurationFrames
      : (clips.length > 0 ? clips[clips.length - 1].endFrame : 0);

  const rateBlock = `<rate><timebase>${fpsRounded}</timebase><ntsc>${isNtsc ? 'TRUE' : 'FALSE'}</ntsc></rate>`;
  const displayFormat = fpsInfo.isDropFrame ? 'DF' : 'NDF';
  const tcSep = fpsInfo.isDropFrame ? ';' : ':';
  const tcString = `00${tcSep}00${tcSep}00${tcSep}00`;

  // ✅ IDs seguindo o padrão do Premiere original:
  // Vídeo: clipitem-1, clipitem-2, ...
  // Áudio track 1: clipitem-{N+1}, clipitem-{N+2}, ...
  // Áudio track 2: clipitem-{2N+1}, clipitem-{2N+2}, ...
  const numClips = clips.length;
  const videoId = (idx: number) => `clipitem-${idx + 1}`;
  const audioLId = (idx: number) => `clipitem-${numClips + idx + 1}`;
  const audioRId = (idx: number) => `clipitem-${numClips * 2 + idx + 1}`;

  // ── Track de vídeo (com 3 links: 1 vídeo + 2 áudio) ──
  const videoClipItems = clips
    .map((c, idx) => {
      const vId = videoId(idx);
      const aL = audioLId(idx);
      const aR = audioRId(idx);

      const fileBlock =
        idx === 0
          ? `<file id="file-1">
              <name>${xmlEscape(fileName)}</name>
              <pathurl>${xmlEscape(fileUrl)}</pathurl>
              ${rateBlock}
              <duration>${totalDurationFrames}</duration>
              <timecode>
                ${rateBlock}
                <string>${tcString}</string>
                <frame>0</frame>
                <displayformat>${displayFormat}</displayformat>
              </timecode>
              <media>
                <video>
                  <samplecharacteristics>
                    ${rateBlock}
                    <width>${width}</width>
                    <height>${height}</height>
                    <anamorphic>FALSE</anamorphic>
                    <pixelaspectratio>square</pixelaspectratio>
                    <fielddominance>none</fielddominance>
                  </samplecharacteristics>
                </video>
                <audio>
                  <samplecharacteristics>
                    <depth>16</depth>
                    <samplerate>48000</samplerate>
                  </samplecharacteristics>
                  <channelcount>2</channelcount>
                </audio>
              </media>
            </file>`
          : `<file id="file-1"/>`;

      return `<clipitem id="${vId}">
          <masterclipid>masterclip-1</masterclipid>
          <name>${xmlEscape(c.name)}</name>
          <enabled>TRUE</enabled>
          <duration>${totalDurationFrames}</duration>
          ${rateBlock}
          <start>${c.startFrame}</start>
          <end>${c.endFrame}</end>
          <in>${c.inFrame}</in>
          <out>${c.outFrame}</out>
          <alphatype>none</alphatype>
          ${fileBlock}
          <link>
            <linkclipref>${vId}</linkclipref>
            <mediatype>video</mediatype>
            <trackindex>1</trackindex>
            <clipindex>${idx + 1}</clipindex>
          </link>
          <link>
            <linkclipref>${aL}</linkclipref>
            <mediatype>audio</mediatype>
            <trackindex>1</trackindex>
            <clipindex>${idx + 1}</clipindex>
            <groupindex>1</groupindex>
          </link>
          <link>
            <linkclipref>${aR}</linkclipref>
            <mediatype>audio</mediatype>
            <trackindex>2</trackindex>
            <clipindex>${idx + 1}</clipindex>
            <groupindex>1</groupindex>
          </link>
        </clipitem>`;
    })
    .join('\n');

  // ── Track de áudio ESQUERDO (trackindex 1) ──
  const audioClipItemsL = clips
    .map((c, idx) => {
      const vId = videoId(idx);
      const aL = audioLId(idx);
      const aR = audioRId(idx);

      return `<clipitem id="${aL}" premiereChannelType="stereo">
          <masterclipid>masterclip-1</masterclipid>
          <name>${xmlEscape(c.name)}</name>
          <enabled>TRUE</enabled>
          <duration>${totalDurationFrames}</duration>
          ${rateBlock}
          <start>${c.startFrame}</start>
          <end>${c.endFrame}</end>
          <in>${c.inFrame}</in>
          <out>${c.outFrame}</out>
          <file id="file-1"/>
          <sourcetrack>
            <mediatype>audio</mediatype>
            <trackindex>1</trackindex>
          </sourcetrack>
          <link>
            <linkclipref>${vId}</linkclipref>
            <mediatype>video</mediatype>
            <trackindex>1</trackindex>
            <clipindex>${idx + 1}</clipindex>
          </link>
          <link>
            <linkclipref>${aL}</linkclipref>
            <mediatype>audio</mediatype>
            <trackindex>1</trackindex>
            <clipindex>${idx + 1}</clipindex>
            <groupindex>1</groupindex>
          </link>
          <link>
            <linkclipref>${aR}</linkclipref>
            <mediatype>audio</mediatype>
            <trackindex>2</trackindex>
            <clipindex>${idx + 1}</clipindex>
            <groupindex>1</groupindex>
          </link>
        </clipitem>`;
    })
    .join('\n');

  // ── Track de áudio DIREITO (trackindex 2) ──
  const audioClipItemsR = clips
    .map((c, idx) => {
      const vId = videoId(idx);
      const aL = audioLId(idx);
      const aR = audioRId(idx);

      return `<clipitem id="${aR}" premiereChannelType="stereo">
          <masterclipid>masterclip-1</masterclipid>
          <name>${xmlEscape(c.name)}</name>
          <enabled>TRUE</enabled>
          <duration>${totalDurationFrames}</duration>
          ${rateBlock}
          <start>${c.startFrame}</start>
          <end>${c.endFrame}</end>
          <in>${c.inFrame}</in>
          <out>${c.outFrame}</out>
          <file id="file-1"/>
          <sourcetrack>
            <mediatype>audio</mediatype>
            <trackindex>2</trackindex>
          </sourcetrack>
          <link>
            <linkclipref>${vId}</linkclipref>
            <mediatype>video</mediatype>
            <trackindex>1</trackindex>
            <clipindex>${idx + 1}</clipindex>
          </link>
          <link>
            <linkclipref>${aL}</linkclipref>
            <mediatype>audio</mediatype>
            <trackindex>1</trackindex>
            <clipindex>${idx + 1}</clipindex>
            <groupindex>1</groupindex>
          </link>
          <link>
            <linkclipref>${aR}</linkclipref>
            <mediatype>audio</mediatype>
            <trackindex>2</trackindex>
            <clipindex>${idx + 1}</clipindex>
            <groupindex>1</groupindex>
          </link>
        </clipitem>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
<sequence id="sequence-1" explodedTracks="true">
<uuid>${cryptoRandomUuid()}</uuid>
<duration>${totalSequenceFrames}</duration>
${rateBlock}
<name>${xmlEscape(sequenceName)}</name>
<media>
<video>
<format>
<samplecharacteristics>
${rateBlock}
<codec><name>Apple ProRes 422</name></codec>
<width>${width}</width>
<height>${height}</height>
<anamorphic>FALSE</anamorphic>
<pixelaspectratio>square</pixelaspectratio>
<fielddominance>none</fielddominance>
<colordepth>24</colordepth>
</samplecharacteristics>
</format>
<track>
${videoClipItems}
<enabled>TRUE</enabled>
<locked>FALSE</locked>
</track>
</video>
<audio>
<numOutputChannels>2</numOutputChannels>
<format>
<samplecharacteristics>
<depth>16</depth>
<samplerate>48000</samplerate>
</samplecharacteristics>
</format>
<outputs>
<group>
<index>1</index>
<numchannels>1</numchannels>
<downmix>0</downmix>
<channel><index>1</index></channel>
</group>
<group>
<index>2</index>
<numchannels>1</numchannels>
<downmix>0</downmix>
<channel><index>2</index></channel>
</group>
</outputs>
<track PannerCurrentValue="0.5" PannerStartKeyframe="-91445760000000000,0.5,0,0,0,0,0,0" PannerName="Balance" currentExplodedTrackIndex="0" totalExplodedTrackCount="2" premiereTrackType="Stereo">
${audioClipItemsL}
<enabled>TRUE</enabled>
<locked>FALSE</locked>
<outputchannelindex>1</outputchannelindex>
</track>
<track PannerCurrentValue="0.5" PannerStartKeyframe="-91445760000000000,0.5,0,0,0,0,0,0" PannerName="Balance" currentExplodedTrackIndex="1" totalExplodedTrackCount="2" premiereTrackType="Stereo">
${audioClipItemsR}
<enabled>TRUE</enabled>
<locked>FALSE</locked>
<outputchannelindex>2</outputchannelindex>
</track>
</audio>
</media>
<timecode>
${rateBlock}
<string>${tcString}</string>
<frame>0</frame>
<displayformat>${displayFormat}</displayformat>
</timecode>
</sequence>
</xmeml>`;
}

function cryptoRandomUuid(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID();
    }
  } catch {}
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/* ═══════════════════════════════════════════════════════════
   7. PONTO DE ENTRADA ÚNICO
   ═══════════════════════════════════════════════════════════ */

export interface ExportOptions {
  formato: ExportFormat;
  videoPath: string;
  exclusionMode?: ExclusionMode;
  xmlLayout?: XmlLayoutMode;
}

export function gerarConteudoExportacao(opts: ExportOptions): { content: string; extension: string } {
  const exclusionMode = opts.formato === 'fcpxml' ? (opts.exclusionMode ?? 'none') : 'none';

  switch (opts.formato) {
    case 'fcpxml':
      return {
        content: gerarXmeml(opts.videoPath, exclusionMode, opts.xmlLayout ?? 'ripple'),
        extension: 'xml',
      };
    case 'txt':
    default:
      return { content: gerarTxt(), extension: 'txt' };
  }
}