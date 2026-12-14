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
  getTextContent(): Promise<{ items: PdfTextItemLike[] }>;
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
  objs: { get(name: string): unknown };
  getViewport(params: { scale: number }): unknown;
  render(params: Record<string, unknown>): { promise: Promise<void> } | void;
  cleanup?(): void;
}

interface PdfTextItemLike {
  str: string;
  transform: number[];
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
      const lines = textLinesOf(await page.getTextContent());

      if (lines.length === 0 && options.ocr && rasterizer) {
        lines.push(...splitLines(await ocrPage(page, rasterizer, options.ocr)));
      }

      const firstStyle =
        index > 1 && options.pageBreaks !== false ? ' style="page-break-before: always"' : '';
      lines.forEach((line, lineIndex) => {
        parts.push(`<p${lineIndex === 0 ? firstStyle : ''}>${escapeHtml(line)}</p>`);
      });

      if (options.embedImages !== false && rasterizer) {
        for (const image of await imagesOf(page, pdfjs)) {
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

/** Metin öğelerini y-toleransıyla satırlara gruplar. */
function textLinesOf(content: { items: PdfTextItemLike[] }): string[] {
  const TOLERANCE = 2;
  const items = content.items
    .filter((item) => typeof item.str === 'string' && item.str.length > 0)
    .map((item) => ({
      x: item.transform[4] ?? 0,
      y: item.transform[5] ?? 0,
      str: item.str,
    }))
    .sort((a, b) => b.y - a.y || a.x - b.x);

  const lines: { y: number; parts: { x: number; str: string }[] }[] = [];
  for (const item of items) {
    const current = lines[lines.length - 1];
    if (current && Math.abs(current.y - item.y) <= TOLERANCE) {
      current.parts.push({ x: item.x, str: item.str });
    } else {
      lines.push({ y: item.y, parts: [{ x: item.x, str: item.str }] });
    }
  }
  return lines
    .map((line) =>
      line.parts
        .sort((a, b) => a.x - b.x)
        .map((part) => part.str)
        .join('')
        .trim(),
    )
    .filter((line) => line.length > 0);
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

function splitLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/** Sayfadaki gömülü raster görselleri toplar (hata → atlanır). */
async function imagesOf(page: PdfPageLike, pdfjs: PdfJsModule): Promise<PdfRasterImage[]> {
  const paintImage = pdfjs.OPS?.paintImageXObject;
  if (paintImage === undefined) return [];
  const images: PdfRasterImage[] = [];
  try {
    const operators = await page.getOperatorList();
    for (let index = 0; index < operators.fnArray.length; index += 1) {
      if (operators.fnArray[index] !== paintImage) continue;
      const name = operators.argsArray[index]?.[0];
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
