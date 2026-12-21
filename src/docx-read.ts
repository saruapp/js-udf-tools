/**
 * `js-udf-tools/docx-read` — DOCX (OOXML) → HTML / UDF.
 *
 * Ayrı giriş noktasıdır: DOCX okuma yalnız buradan gelir; çekirdek
 * `js-udf-tools` ve `./browser` girişleri bu modülü içermez. Yalnız mevcut
 * bağımlılıklar (`jszip`, `xmlbuilder2`) kullanılır.
 */
export { DocxReadError, docxToHtml, docxToUdf, type DocxToUdfOptions } from './formats/docx-read';
