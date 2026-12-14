/**
 * `js-udf-tools/docx` — HTML → DOCX (OOXML).
 *
 * Ayrı giriş noktasıdır: `@turbodocx/html-to-docx` yalnız buradan yüklenir
 * (isteğe bağlı peer bağımlılık). Çekirdek `js-udf-tools` girişi bu paketi
 * içermez; tarayıcı tarafında DOCX üretmek isteyenler bu yolu kullanır.
 */
export { DocxUnavailableError, renderHtmlToDocx, type HtmlToDocxOptions } from './formats/docx';
