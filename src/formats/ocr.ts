import { OcrUnavailableError } from './pdf-errors';

/**
 * OCR (tesseract.js) sarmalayıcısı.
 *
 * `tesseract.js` **isteğe bağlı peer bağımlılıktır**; yalnız bu modül
 * (`js-udf-tools/ocr`) kullanıldığında yüklenir. Varsayılan olarak worker +
 * Türkçe dil verisi CDN'den çalışma anında iner; `workerPath` / `langPath`
 * verilerek **self-host** (çevrimdışı) kuruluma geçilebilir.
 */

/** tesseract.js'in kullandığımız alt kümesi (statik import yok). */
interface TesseractWorker {
  recognize(image: string | Uint8Array | Blob): Promise<{ data: { text: string } }>;
  terminate(): Promise<unknown>;
}

interface TesseractModule {
  createWorker(
    langs: string,
    oem?: unknown,
    options?: Record<string, unknown>,
  ): Promise<TesseractWorker>;
}

export interface OcrOptions {
  /** Dil(lar); varsayılan `tur`. Birden fazla için `tur+eng`. */
  lang?: string;
  /** Worker betiğinin yolu (self-host). Verilmezse CDN. */
  workerPath?: string;
  /** Dil verisi (`*.traineddata.gz`) kökü (self-host). Verilmezse CDN. */
  langPath?: string;
  /** İlerleme günlükçüsü (tesseract `logger`). */
  logger?: (message: unknown) => void;
  /** Motor enjeksiyonu (test/özel kurulum). Verilmezse `tesseract.js` yüklenir. */
  tesseract?: TesseractModule;
}

/**
 * Görselden metin çıkarır (OCR).
 *
 * @example
 * ```typescript
 * import { recognizeText } from 'js-udf-tools/ocr';
 * const text = await recognizeText(dataUrl);            // CDN
 * const local = await recognizeText(dataUrl, { langPath: '/tessdata' }); // self-host
 * ```
 */
export async function recognizeText(
  image: string | Uint8Array | Blob,
  options: OcrOptions = {},
): Promise<string> {
  const tesseract = options.tesseract ?? (await loadTesseract());
  const worker = await tesseract.createWorker(options.lang ?? 'tur', undefined, {
    ...(options.workerPath ? { workerPath: options.workerPath } : {}),
    ...(options.langPath ? { langPath: options.langPath } : {}),
    ...(options.logger ? { logger: options.logger } : {}),
  });
  try {
    const { data } = await worker.recognize(image);
    return data.text.replace(/\r\n/g, '\n').trim();
  } finally {
    await worker.terminate().catch(() => undefined);
  }
}

/** `tesseract.js`'i yükler (CJS'te require, ESM'de dinamik import). */
async function loadTesseract(): Promise<TesseractModule> {
  if (typeof require === 'function') {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- opsiyonel CJS yüklemesi
      return require('tesseract.js') as TesseractModule;
    } catch {
      /* ESM ortamı ya da paket yok */
    }
  }
  try {
    const mod: unknown = await import('tesseract.js');
    return mod as TesseractModule;
  } catch {
    throw new OcrUnavailableError();
  }
}
