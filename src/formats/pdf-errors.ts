/**
 * PDF/OCR dönüşüm hataları.
 *
 * Tüketici bu sınıfları `instanceof` ile ayırır; mesajlar kullanıcıya
 * gösterilebilir (Türkçe).
 */

/** `pdfjs-dist` kurulu değil (isteğe bağlı peer bağımlılık). */
export class PdfUnavailableError extends Error {
  constructor() {
    super(
      "PDF motoru kurulu değil: 'pdfjs-dist' paketini yükleyin " +
        '(js-udf-tools/pdf isteğe bağlı peer bağımlılık kullanır).',
    );
    this.name = 'PdfUnavailableError';
  }
}

/** PDF okunamadı: bozuk/şifreli dosya ya da desteklenmeyen içerik. */
export class PdfParseError extends Error {
  constructor(detail?: string) {
    super(`PDF okunamadı${detail ? `: ${detail}` : ''}. Dosya bozuk veya şifreli olabilir.`);
    this.name = 'PdfParseError';
  }
}

/** `tesseract.js` kurulu değil (isteğe bağlı peer bağımlılık). */
export class OcrUnavailableError extends Error {
  constructor() {
    super(
      "OCR motoru kurulu değil: 'tesseract.js' paketini yükleyin " +
        '(js-udf-tools/ocr isteğe bağlı peer bağımlılık kullanır).',
    );
    this.name = 'OcrUnavailableError';
  }
}
