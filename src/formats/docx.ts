import { applyTabStopMarkers, injectTabStopMarkers } from './docx-tab-stops';
import { applyParagraphRules, injectIndentMarkers } from './docx-paragraphs';
import { prepareHtmlForDocx } from './docx-styles';
import { DEFAULT_A4_MARGINS, marginsToTwip, type CmMargins } from './margins';
import { takePageSetup } from '../utils/page-setup';
import { DOCX_TABLE_CSS, TABLE_CSS } from '../utils/table-grid';

/**
 * HTML → DOCX (OOXML) üretimi.
 *
 * `@turbodocx/html-to-docx` **isteğe bağlı peer bağımlılıktır**: yalnız bu
 * modül (`js-udf-tools/docx`) kullanıldığında gerekir; `js-udf-tools` çekirdeği
 * ve `./browser` girişi bu paketi **yüklemez**. Paket kurulu değilse
 * `DocxUnavailableError` fırlatılır.
 *
 * UDF `TabSet` durakları (`data-tab-stops` / `tab-stops` stili) burada
 * kaybolmaz: sentinel ile taşınıp üretim sonrası OOXML `w:tabs` olarak yazılır
 * (`docx-tab-stops.ts`). İlk satır girintisi aynı yolla taşınır
 * (`docx-paragraphs.ts`).
 */

/** A4 (twip): 21 cm × 29.7 cm. */
const A4_TWIPS = { width: 11906, height: 16838 };

/** DOCX motoru kurulu değilken fırlatılır (isteğe bağlı peer bağımlılık). */
export class DocxUnavailableError extends Error {
  constructor() {
    super(
      "DOCX motoru kurulu değil: '@turbodocx/html-to-docx' paketini yükleyin " +
        '(js-udf-tools/docx isteğe bağlı peer bağımlılık kullanır).',
    );
    this.name = 'DocxUnavailableError';
  }
}

export interface HtmlToDocxOptions {
  /** Kenar boşlukları (cm). Varsayılan: 2.5 üst/alt, 1.5 sol/sağ. */
  margins?: CmMargins;
  /** Belge başlığı (meta). */
  title?: string;
}

type DocxConverter = (
  html: string,
  headerHTML?: string | null,
  documentOptions?: Record<string, unknown>,
  footerHTML?: string | null,
) => Promise<unknown>;

/**
 * HTML → DOCX baytları.
 *
 * @example
 * ```typescript
 * import { renderHtmlToDocx } from 'js-udf-tools/docx';
 * const bytes = await renderHtmlToDocx(html, { margins: { top: 2, right: 2, bottom: 2, left: 2 } });
 * ```
 */
export async function renderHtmlToDocx(
  html: string,
  options: HtmlToDocxOptions = {},
): Promise<Uint8Array> {
  const convert = await loadConverter();
  const margins = marginsToTwip(options.margins ?? DEFAULT_A4_MARGINS);
  // Word arka plan resmi taşınmaz; yalnız kâğıdın yönü uygulanır.
  const { html: content, setup } = takePageSetup(html);
  const prepared = injectIndentMarkers(
    injectTabStopMarkers(
      legacyBreaks(prepareHtmlForDocx(content.replace(TABLE_CSS, DOCX_TABLE_CSS))),
    ),
  );
  const result = await convert(prepared, null, {
    orientation: setup.landscape ? 'landscape' : 'portrait',
    pageSize: A4_TWIPS,
    margins,
    browserLayout: true,
    ...(options.title ? { title: options.title } : {}),
    // Görseller data-URI olarak gelir; uzak kaynak indirilmez (SSRF yok).
    imageProcessing: { maxRetries: 0 },
  });
  return applyParagraphRules(await applyTabStopMarkers(await toBytes(result)));
}

/** `@turbodocx/html-to-docx`'i yükler (opsiyonel bağımlılık). */
async function loadConverter(): Promise<DocxConverter> {
  const module = await loadOptionalDocx();
  const convert =
    typeof module === 'function'
      ? (module as DocxConverter)
      : (module as { default?: DocxConverter }).default;
  if (typeof convert !== 'function') throw new DocxUnavailableError();
  return convert;
}

/**
 * Opsiyonel modülü iki ortamda da yükler.
 *
 * - **CJS** (Node, Jest, Electron main, `next start`): `require` kullanılır;
 *   Jest dinamik `import()`'u sanal makinede çözemez.
 * - **ESM** (bundler/tarayıcı): `import()` kullanılır; tüketici `./docx`
 *   girişini seçtiyse paket zaten bağımlılıktır.
 *
 * İkisi de başarısızsa paket kurulu değildir → `DocxUnavailableError`.
 */
async function loadOptionalDocx(): Promise<unknown> {
  if (typeof require === 'function') {
    try {
      // CJS ortamı (Node/Jest/Next server): dinamik import Jest VM'inde çözülmez.
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- opsiyonel CJS yüklemesi
      return require('@turbodocx/html-to-docx');
    } catch {
      /* ESM ortamı ya da paket yok: aşağıdaki dinamik import'a düş */
    }
  }
  try {
    return await import('@turbodocx/html-to-docx');
  } catch {
    throw new DocxUnavailableError();
  }
}

/**
 * CSS3 `break-after/before: page` → eski `page-break-*`.
 *
 * Kütüphane yalnız `page-break-*` bildirimini OOXML `w:br w:type="page"`'a
 * çevirir.
 */
function legacyBreaks(html: string): string {
  return html
    .replace(/break-after\s*:\s*page/gi, 'page-break-after: always')
    .replace(/break-before\s*:\s*page/gi, 'page-break-before: always');
}

async function toBytes(result: unknown): Promise<Uint8Array> {
  if (result instanceof Uint8Array) return result;
  if (result instanceof ArrayBuffer) return new Uint8Array(result);
  // Tarayıcı derlemesi (`@turbodocx/html-to-docx` browser) Blob döndürebilir.
  if (typeof Blob !== 'undefined' && result instanceof Blob) {
    return new Uint8Array(await result.arrayBuffer());
  }
  if (ArrayBuffer.isView(result)) {
    const view = result;
    return new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength));
  }
  throw new Error('Beklenmeyen DOCX çıktısı (Blob/bilinmeyen)');
}
