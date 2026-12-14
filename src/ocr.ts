/**
 * `js-udf-tools/ocr` — tesseract.js sarmalayıcısı.
 *
 * Ayrı giriş noktasıdır: `tesseract.js` yalnız buradan yüklenir (isteğe bağlı
 * peer bağımlılık). Varsayılan CDN; `workerPath`/`langPath` ile self-host.
 */
export { recognizeText, type OcrOptions } from './formats/ocr';
export { OcrUnavailableError } from './formats/pdf-errors';
