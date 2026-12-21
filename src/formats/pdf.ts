import { htmlToUdfBytes } from './html';
import type { CmMargins } from './margins';
import { PdfParseError, PdfUnavailableError } from './pdf-errors';

/**
 * PDF → UDF (metin + gömülü görseller, isteğe bağlı OCR).
 *
 * `pdfjs-dist` **isteğe bağlı peer bağımlılıktır**; yalnız bu modül
 * (`js-udf-tools/pdf`) kullanıldığında yüklenir. Metin satır bazında ayrı
 * `<paragraph>` olur; sayfalar arası `<page-break>`; gömülü görseller base64
 * `<image>` olarak yazılır. UDF üretimi mevcut yazıcıyı kullanır
 * (`htmlToUdfBytes`).
 *
 * **OCR enjeksiyonu:** `ocr` verilmezse tesseract yüklenmez. Metinsiz sayfa
 * + `ocr` verilmişse sayfa PNG'ye çevrilip `ocr(png)` çağrılır
 * (`js-udf-tools/ocr` ile birlikte kullanılır).
 */

/** Rasterleştirilmiş görsel (pdfjs `page.objs` çıktısı). */
export interface PdfRasterImage {
  width: number;
  height: number;
  /** pdfjs `ImageKind`: 1 gri, 2 RGB, 3 RGBA. */
  kind: number;
  data: Uint8Array | Uint8ClampedArray;
}

/** Görsel/sayfa rasterleştirici (tarayıcı canvas veya Node `canvas`). */
export interface PdfRasterizer {
  imageToDataUrl(image: PdfRasterImage): Promise<string>;
  pageToDataUrl(page: PdfPageLike): Promise<string>;
}

/** pdfjs `PDFPageProxy`'nin kullandığımız alt kümesi. */
export interface PdfPageLike {
  getTextContent(): Promise<PdfTextContentLike>;
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
  objs: { get(name: string): unknown };
  /** Çözülmüş font nesneleri (`fontName` → `{ name }`); yoksa font adı kullanılmaz. */
  commonObjs?: { get(name: string): unknown };
  getViewport(params: { scale: number }): unknown;
  render(params: Record<string, unknown>): { promise: Promise<void> } | void;
  cleanup?(): void;
}

interface PdfTextItemLike {
  str: string;
  transform: number[];
  width?: number;
  height?: number;
  fontName?: string;
}

interface PdfTextStyleLike {
  fontFamily?: string;
  bold?: boolean;
  italic?: boolean;
}

interface PdfTextContentLike {
  items: PdfTextItemLike[];
  styles?: Record<string, PdfTextStyleLike>;
}

interface PdfDocumentLike {
  numPages: number;
  getPage(page: number): Promise<PdfPageLike>;
  destroy?(): Promise<void>;
}

/** pdfjs modülünün kullandığımız alt kümesi. */
export interface PdfJsModule {
  getDocument(source: Record<string, unknown>): {
    promise: Promise<PdfDocumentLike>;
  };
  OPS?: Record<string, number>;
}

export interface PdfToUdfOptions {
  /** Kenar boşlukları (cm). Varsayılan: 2.5 üst/alt, 1.5 sol/sağ. */
  margins?: CmMargins;
  /** Gömülü görselleri UDF'e yaz (varsayılan `true`). */
  embedImages?: boolean;
  /** Sayfalar arası `<page-break>` (varsayılan `true`). */
  pageBreaks?: boolean;
  /** Metinsiz sayfalar için OCR (PNG data URL → metin). */
  ocr?: (imageDataUrl: string) => Promise<string>;
  /** Motor enjeksiyonu (Node/test). Verilmezse `pdfjs-dist` yüklenir. */
  pdfjs?: PdfJsModule;
  /** Rasterleştirici enjeksiyonu (test/özel). */
  rasterizer?: PdfRasterizer;
}

/**
 * PDF baytları → UDF baytları.
 *
 * @example
 * ```typescript
 * import { pdfToUdf } from 'js-udf-tools/pdf';
 * import { recognizeText } from 'js-udf-tools/ocr';
 *
 * const udf = await pdfToUdf(pdfBytes, {
 *   ocr: (png) => recognizeText(png), // taranmış sayfalar için
 * });
 * ```
 */
export async function pdfToUdf(
  bytes: Uint8Array,
  options: PdfToUdfOptions = {},
): Promise<Uint8Array> {
  const pdfjs = options.pdfjs ?? (await loadPdfjs());
  const needsRaster = options.embedImages !== false || options.ocr !== undefined;
  const rasterizer = needsRaster ? (options.rasterizer ?? (await createDefaultRasterizer())) : null;

  let document: PdfDocumentLike;
  try {
    document = await pdfjs.getDocument({ data: bytes }).promise;
  } catch (error) {
    throw new PdfParseError(messageOf(error));
  }

  try {
    const parts: string[] = [];
    for (let index = 1; index <= document.numPages; index += 1) {
      const page = await document.getPage(index);
      // Font nesneleri `commonObjs`'a operatör listesi işlenince düşer; kalın/italik
      // tespiti için operatör listesini metinden önce al (görsellerde yeniden kullan).
      const operators = await safeOperatorList(page);
      const lines = textLinesOf(await page.getTextContent(), page);

      if (lines.length === 0 && options.ocr && rasterizer) {
        lines.push(...splitLines(await ocrPage(page, rasterizer, options.ocr)));
      }

      const pageBreak = index > 1 && options.pageBreaks !== false;
      lines.forEach((line, lineIndex) => {
        const styles: string[] = [];
        if (lineIndex === 0 && pageBreak) styles.push('page-break-before: always');
        if (line.tabStops.length > 0) {
          styles.push(`tab-stops:${line.tabStops.map((stop) => `${stop}pt`).join(' ')}`);
        }
        const style = styles.length > 0 ? ` style="${styles.join(';')}"` : '';
        parts.push(`<p${style}>${line.html}</p>`);
      });

      if (options.embedImages !== false && rasterizer) {
        for (const image of await imagesOf(page, pdfjs, operators)) {
          parts.push(`<img src="${await rasterizer.imageToDataUrl(image)}">`);
        }
      }
      page.cleanup?.();
    }

    // Boş PDF (yalnız boş sayfalar): UYAP editörü boş belgeyi reddetmesin diye
    // sıfır genişlikli boşlukla görünür bir paragraf üret (UDF-Toolkit deseni).
    const html = parts.length > 0 ? parts.join('') : '<p>​</p>';
    return htmlToUdfBytes(html, options.margins ? { margins: options.margins } : undefined);
  } catch (error) {
    if (error instanceof PdfParseError) throw error;
    throw new PdfParseError(messageOf(error));
  } finally {
    await document.destroy?.().catch(() => undefined);
  }
}

interface PdfRun {
  x: number;
  y: number;
  width: number;
  size: number;
  str: string;
  bold: boolean;
  italic: boolean;
  whitespace: boolean;
}

interface PdfRenderedRun extends PdfRun {
  end: number;
  spaceBefore: boolean;
}

interface PdfLine {
  y: number;
  html: string;
  tabStops: number[];
}

const LINE_TOLERANCE = 2;
/** Tab sütunu sayılmak için satır içi boşluk eşiği (satır yüksekliği katı). */
const TAB_GAP_FACTOR = 1.5;
/** Tab olarak yorumlanacak en küçük boşluk (satır yüksekliği katı). */
const TAB_MIN_FACTOR = 0.75;
/** Aynı sütun sayılan x konumları arasındaki tolerans (pt). */
const TAB_COLUMN_TOLERANCE = 3;

async function safeOperatorList(
  page: PdfPageLike,
): Promise<{ fnArray: number[]; argsArray: unknown[][] } | null> {
  try {
    return await page.getOperatorList();
  } catch {
    return null;
  }
}

/**
 * PDF metin öğelerini satırlara ve satır içi **parçalara** gruplar.
 *
 * - Satır içi boşluklar (`" "` öğeleri veya belirgin x aralıkları) korunur;
 *   eski `join('')` parçaları yapıştırıyordu.
 * - Font adından (`commonObjs` font nesnesi: `LiberationSerif-Bold`,
 *   `TimesNewRomanPS-ItalicMT`…) kalın/italik çıkarılır.
 * - Birden çok satırda aynı x hizasına düşen büyük boşluklar **tab durağı**
 *   (TabSet) olur ve o konumdaki boşluk `\t`'ye çevrilir (heuristik).
 */
function textLinesOf(content: PdfTextContentLike, page: PdfPageLike): PdfLine[] {
  const raw: PdfRun[] = content.items
    .filter((item) => typeof item.str === 'string' && item.str.length > 0)
    .map((item) => rawRunOf(item, content, page));

  raw.sort((a, b) => b.y - a.y || a.x - b.x);

  const groups: { y: number; parts: PdfRun[] }[] = [];
  for (const item of raw) {
    const current = groups[groups.length - 1];
    if (current && Math.abs(current.y - item.y) <= LINE_TOLERANCE) {
      current.parts.push(item);
    } else {
      groups.push({ y: item.y, parts: [item] });
    }
  }

  const lineRuns: { y: number; runs: PdfRenderedRun[] }[] = [];
  for (const group of groups) {
    const sorted = [...group.parts].sort((a, b) => a.x - b.x);
    const runs: PdfRenderedRun[] = [];
    let pendingSpace = false;
    for (const part of sorted) {
      if (part.whitespace) {
        pendingSpace = true;
        continue;
      }
      const width = part.width > 0 ? part.width : estimateWidth(part.str, part.size);
      runs.push({
        ...part,
        width,
        end: part.x + width,
        spaceBefore: pendingSpace && runs.length > 0,
      });
      pendingSpace = false;
    }
    if (runs.length > 0) lineRuns.push({ y: group.y, runs });
  }

  let leftEdge = Number.POSITIVE_INFINITY;
  for (const line of lineRuns) {
    for (const run of line.runs) {
      if (Number.isFinite(run.x)) leftEdge = Math.min(leftEdge, run.x);
    }
  }
  if (!Number.isFinite(leftEdge)) leftEdge = 0;

  const stopColumns = detectTabColumns(lineRuns, leftEdge);

  const rendered: PdfLine[] = [];
  for (const line of lineRuns) {
    const runs = line.runs.map((run) => ({ ...run }));
    runs[0].str = runs[0].str.replace(/^\s+/, '');
    runs[runs.length - 1].str = runs[runs.length - 1].str.replace(/\s+$/, '');

    let html = '';
    let previous: PdfRenderedRun | null = null;
    const usedStops = new Set<number>();
    for (const run of runs) {
      if (!run.str) continue;
      if (previous) {
        const gap = run.x - previous.end;
        const fontSize = Math.max(previous.size, run.size, 1);
        const stop = stopColumns.find(
          (column) =>
            Math.abs(column.x - run.x) <= TAB_COLUMN_TOLERANCE &&
            gap >= Math.max(fontSize * TAB_MIN_FACTOR, 6),
        );
        if (stop) {
          html += '<span class="udf-tab">&#9;</span>';
          usedStops.add(stop.pos);
        } else if (
          (run.spaceBefore || gap >= Math.max(fontSize * 0.2, 1.5)) &&
          !/\s$/.test(previous.str) &&
          !/^\s/.test(run.str)
        ) {
          run.str = ` ${run.str}`;
        }
      }
      html += renderPdfRun(run);
      previous = run;
    }
    if (html.length > 0) {
      rendered.push({
        y: line.y,
        html,
        tabStops: [...usedStops].sort((a, b) => a - b),
      });
    }
  }
  return rendered;
}

function rawRunOf(item: PdfTextItemLike, content: PdfTextContentLike, page: PdfPageLike): PdfRun {
  const transform = item.transform ?? [];
  const x = transform[4] ?? 0;
  const y = transform[5] ?? 0;
  const matrixSize = Math.hypot(transform[2] ?? 0, transform[3] ?? 0);
  const height = typeof item.height === 'number' && item.height > 0 ? item.height : undefined;
  const size = height ?? (matrixSize > 0 ? matrixSize : 12);
  const style = detectFontStyle(item.fontName, content.styles, page);
  const whitespace = item.str.trim().length === 0;
  const width =
    typeof item.width === 'number' && item.width > 0 ? item.width : estimateWidth(item.str, size);
  return {
    x,
    y,
    width,
    size,
    str: item.str,
    bold: style.bold,
    italic: style.italic,
    whitespace,
  };
}

function estimateWidth(text: string, size: number): number {
  return text.length * size * 0.5;
}

function detectFontStyle(
  fontName: string | undefined,
  styles: Record<string, PdfTextStyleLike> | undefined,
  page: PdfPageLike,
): { bold: boolean; italic: boolean } {
  const style = fontName ? styles?.[fontName] : undefined;
  if (style && (style.bold !== undefined || style.italic !== undefined)) {
    return { bold: Boolean(style.bold), italic: Boolean(style.italic) };
  }
  let name = '';
  if (fontName && page.commonObjs) {
    try {
      const font = page.commonObjs.get(fontName) as { name?: unknown } | undefined;
      if (font && typeof font.name === 'string') name = font.name;
    } catch {
      /* font henüz çözülmemiş olabilir */
    }
  }
  if (!name && style?.fontFamily) name = style.fontFamily;
  if (!name) name = fontName ?? '';
  const cleaned = name.replace(/^[A-Z]{6}\+/, '');
  return {
    bold: /bold|black|heavy|semibold|demibold|extrabold|ultrabold/i.test(cleaned),
    italic: /italic|oblique/i.test(cleaned),
  };
}

/** Birden çok satırda hizalanan büyük x boşluklarını tab durağı adayı yapar. */
function detectTabColumns(
  lines: { y: number; runs: PdfRenderedRun[] }[],
  leftEdge: number,
): { x: number; pos: number }[] {
  const clusters: { positions: number[]; lines: Set<number> }[] = [];
  lines.forEach((line, lineIndex) => {
    for (let index = 1; index < line.runs.length; index += 1) {
      const previous = line.runs[index - 1];
      const run = line.runs[index];
      const gap = run.x - previous.end;
      const fontSize = Math.max(previous.size, run.size, 1);
      if (gap < fontSize * TAB_GAP_FACTOR) continue;
      if (run.x - leftEdge <= 0) continue;
      const cluster = clusters.find((item) =>
        item.positions.some((x) => Math.abs(x - run.x) <= TAB_COLUMN_TOLERANCE),
      );
      if (cluster) {
        cluster.positions.push(run.x);
        cluster.lines.add(lineIndex);
      } else {
        clusters.push({ positions: [run.x], lines: new Set([lineIndex]) });
      }
    }
  });
  return clusters
    .filter((cluster) => cluster.lines.size >= 2)
    .map((cluster) => {
      const average =
        cluster.positions.reduce((total, value) => total + value, 0) / cluster.positions.length;
      return { x: average, pos: roundPt(average - leftEdge) };
    })
    .filter((column) => column.pos > 0)
    .sort((a, b) => a.pos - b.pos);
}

function roundPt(value: number): number {
  return Math.round(value * 10) / 10;
}

function renderPdfRun(run: PdfRun): string {
  let html = escapeHtml(run.str).replace(/\t/g, '<span class="udf-tab">&#9;</span>');
  if (Math.abs(run.size - 12) > 0.5 && run.size >= 4) {
    html = `<span style="font-size:${roundPt(run.size)}pt">${html}</span>`;
  }
  if (run.italic) html = `<em>${html}</em>`;
  if (run.bold) html = `<strong>${html}</strong>`;
  return html;
}

/** Sayfayı PNG'ye çevirip OCR metnini döndürür. */
async function ocrPage(
  page: PdfPageLike,
  rasterizer: PdfRasterizer,
  ocr: (imageDataUrl: string) => Promise<string>,
): Promise<string> {
  const png = await rasterizer.pageToDataUrl(page);
  const text = await ocr(png);
  return text.replace(/\r\n/g, '\n').trim();
}

function splitLines(text: string): PdfLine[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => ({ y: 0, html: escapeHtml(line), tabStops: [] }));
}

/** Sayfadaki gömülü raster görselleri toplar (hata → atlanır). */
async function imagesOf(
  page: PdfPageLike,
  pdfjs: PdfJsModule,
  operators?: { fnArray: number[]; argsArray: unknown[][] } | null,
): Promise<PdfRasterImage[]> {
  const paintImage = pdfjs.OPS?.paintImageXObject;
  if (paintImage === undefined) return [];
  const images: PdfRasterImage[] = [];
  try {
    const list = operators ?? (await page.getOperatorList());
    for (let index = 0; index < list.fnArray.length; index += 1) {
      if (list.fnArray[index] !== paintImage) continue;
      const name = list.argsArray[index]?.[0];
      if (typeof name !== 'string') continue;
      const image = asRasterImage(page.objs.get(name));
      if (image) images.push(image);
    }
  } catch {
    // Görsel çıkarımı başarısızsa metinle devam et (fail-soft).
  }
  return images;
}

function asRasterImage(value: unknown): PdfRasterImage | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<PdfRasterImage>;
  if (
    typeof candidate.width !== 'number' ||
    typeof candidate.height !== 'number' ||
    typeof candidate.kind !== 'number' ||
    !candidate.data
  ) {
    return null;
  }
  return {
    width: candidate.width,
    height: candidate.height,
    kind: candidate.kind,
    data: candidate.data,
  };
}

/** `pdfjs-dist`'i yükler (CJS'te require, ESM'de dinamik import). */
async function loadPdfjs(): Promise<PdfJsModule> {
  if (typeof require === 'function') {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- opsiyonel CJS yüklemesi
      return require('pdfjs-dist') as PdfJsModule;
    } catch {
      /* ESM ortamı ya da paket yok */
    }
  }
  try {
    const mod: unknown = await import('pdfjs-dist');
    return mod as PdfJsModule;
  } catch {
    throw new PdfUnavailableError();
  }
}

/** Varsayılan rasterleştirici: tarayıcı canvas'ı, yoksa Node `canvas`. */
async function createDefaultRasterizer(): Promise<PdfRasterizer | null> {
  if (browserDocument()) return browserRasterizer();
  try {
    const canvasModule = (await import('canvas')) as unknown as {
      createCanvas(width: number, height: number): CanvasLike;
    };
    return nodeRasterizer(canvasModule);
  } catch {
    return null;
  }
}

interface CanvasLike {
  width: number;
  height: number;
  getContext(type: '2d'): CanvasContextLike;
  toDataURL(type?: string): string;
}

interface CanvasContextLike {
  createImageData(width: number, height: number): { data: Uint8ClampedArray };
  putImageData(image: unknown, x: number, y: number): void;
  drawImage?(image: unknown, x: number, y: number): void;
}

function writeImageData(context: CanvasContextLike, image: PdfRasterImage): void {
  const pixels = toRgba(image);
  const imageData = context.createImageData(image.width, image.height);
  imageData.data.set(pixels);
  context.putImageData(imageData, 0, 0);
}

/** pdfjs görsel türlerini RGBA'ya açar. */
function toRgba(image: PdfRasterImage): Uint8ClampedArray {
  const count = image.width * image.height;
  const source = image.data;
  if (image.kind === 3) return new Uint8ClampedArray(source);
  const rgba = new Uint8ClampedArray(count * 4);
  if (image.kind === 2) {
    for (let i = 0; i < count; i += 1) {
      rgba[i * 4] = source[i * 3] ?? 0;
      rgba[i * 4 + 1] = source[i * 3 + 1] ?? 0;
      rgba[i * 4 + 2] = source[i * 3 + 2] ?? 0;
      rgba[i * 4 + 3] = 255;
    }
    return rgba;
  }
  // 1 = 1bpp gri: bit başına piksel.
  for (let i = 0; i < count; i += 1) {
    const byte = source[i >> 3] ?? 0;
    const bit = (byte >> (7 - (i & 7))) & 1;
    const value = bit ? 255 : 0;
    rgba[i * 4] = value;
    rgba[i * 4 + 1] = value;
    rgba[i * 4 + 2] = value;
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}

interface BrowserDocumentLike {
  createElement(tag: 'canvas'): CanvasLike;
}

/** Tarayıcı DOM varsa döner (lib DOM tipleri olmadan da derlenir). */
function browserDocument(): BrowserDocumentLike | null {
  const candidate = (globalThis as unknown as { document?: BrowserDocumentLike }).document;
  return candidate ?? null;
}

function browserRasterizer(): PdfRasterizer {
  return {
    imageToDataUrl(image) {
      const canvas = browserDocument()!.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      writeImageData(context, image);
      return Promise.resolve(canvas.toDataURL('image/png'));
    },
    async pageToDataUrl(page) {
      const viewport = page.getViewport({ scale: 2 }) as {
        width: number;
        height: number;
      };
      const canvas = browserDocument()!.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext('2d');
      const output = page.render({ canvasContext: context, viewport });
      if (output && typeof output.promise === 'object') {
        await output.promise;
      }
      return canvas.toDataURL('image/png');
    },
  };
}

function nodeRasterizer(module: {
  createCanvas(width: number, height: number): CanvasLike;
}): PdfRasterizer {
  return {
    imageToDataUrl(image) {
      const canvas = module.createCanvas(image.width, image.height);
      const context = canvas.getContext('2d');
      writeImageData(context, image);
      return Promise.resolve(canvas.toDataURL('image/png'));
    },
    async pageToDataUrl(page) {
      const viewport = page.getViewport({ scale: 2 }) as {
        width: number;
        height: number;
      };
      const canvas = module.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const context = canvas.getContext('2d');
      const output = page.render({ canvasContext: context, viewport });
      if (output && typeof output.promise === 'object') {
        await output.promise;
      }
      return canvas.toDataURL('image/png');
    },
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function messageOf(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}
