import { HEADING_CSS } from './headings';
import { TABLE_CSS } from './table-grid';
import {
  A4_HEIGHT_PT,
  A4_WIDTH_PT,
  DEFAULT_A4_MARGINS,
  cmToPt,
  uyapSideMargins,
  type CmMargins,
} from '../formats/margins';

/**
 * A4 + Times tabanlı HTML sarma.
 *
 * Uygulamalar (portal, udf-editor, mobil WebView) aynı taban stilleri
 * kullanır; belgeye özel sınıflar (`.title`, `.kvkk`, `section[data-page]`…)
 * çağıran taraftan `css` ile eklenir. Böylece tek doğruluk kaynağı burada
 * kalırken iş-belgesi stilleri kütüphaneye sızmaz.
 *
 * Renk/ölçü birimleri: kenar boşlukları **cm**.
 */

/** Belge aralık seçenekleri: paragraf satır yüksekliği + paragraf alt boşluğu. */
export interface DocumentSpacingOptions {
  /** Paragraf satır yüksekliği çarpanı (varsayılan 1.5). */
  lineHeight?: number;
  /** Paragraf alt boşluğu (pt, varsayılan 6). */
  paragraphSpacingPt?: number;
  /** Yatay A4 (varsayılan dikey). */
  landscape?: boolean;
}

/**
 * SARU belge aralığı: tek satır (1.0) + 6pt paragraf alt boşluğu.
 *
 * Uygulamalar `a4BaseCss`/`wrapA4Html`/`wrapEditorHtml` çağrılarında bu değeri
 * geçirir; ekran önizlemesi ve dışa aktarma aynı satır aralığını kullanır.
 * Kütüphane **varsayılanları** değişmez (`lineHeight: 1.5`,
 * `paragraphSpacingPt: 6`) — bunlar geriye uyumludur.
 */
export const DOCUMENT_SPACING: Readonly<Required<Omit<DocumentSpacingOptions, 'landscape'>>> = {
  lineHeight: 1,
  paragraphSpacingPt: 6,
};

const DEFAULT_LINE_HEIGHT = 1.5;
const DEFAULT_PARAGRAPH_SPACING_PT = 6;

/** A4 taban CSS'i (uygulama sözleşmesiyle aynı satırlar). */
export function a4BaseCss(
  margins: CmMargins = DEFAULT_A4_MARGINS,
  options: DocumentSpacingOptions = {},
): string {
  const lineHeight = options.lineHeight ?? DEFAULT_LINE_HEIGHT;
  const paragraphSpacingPt = options.paragraphSpacingPt ?? DEFAULT_PARAGRAPH_SPACING_PT;
  const side = uyapSideMargins(
    cmToPt(margins.left),
    cmToPt(margins.right),
    options.landscape ? A4_HEIGHT_PT : A4_WIDTH_PT,
  );
  return [
    `@page { size: A4${options.landscape ? ' landscape' : ''}; margin: ${margins.top}cm ${margins.right}cm ${margins.bottom}cm ${margins.left}cm; }`,
    // Yazı alanı UYAP'ınkiyle aynı enden başlar ve biter.
    `@page { margin-left: ${side.left}pt; margin-right: ${side.right}pt; }`,
    'body { font-family: "Times New Roman", "Liberation Serif", Tinos, serif; font-size: 12pt; color: #000; margin: 0; padding: 0; }',
    `p { margin: 0 0 ${paragraphSpacingPt}pt; line-height: ${lineHeight}; }`,
    HEADING_CSS,
    TABLE_CSS,
    'img { max-width: 100%; }',
    'img { vertical-align: bottom; }',
    'a { color: #0b5cad; text-decoration: underline; }',
  ].join('\n');
}

export interface WrapA4Options extends DocumentSpacingOptions {
  /** Kenar boşlukları (cm). Varsayılan: 2.5 üst/alt, 1.5 sol/sağ. */
  margins?: CmMargins;
  /** Taban CSS'ten sonra eklenecek ek CSS (iş belgesi sınıfları). */
  css?: string;
  /** `<html lang>` değeri. Varsayılan `tr`. */
  lang?: string;
}

/**
 * Gövde HTML'ini tam A4 belgesine sarar.
 *
 * Girdi zaten `<html>` içeriyorsa **dokunulmaz** (çağıran tam belge verdiyse
 * ikinci kez sarmalanmaz).
 *
 * @example
 * wrapA4Html('<p>Merhaba</p>', { margins: { top: 2, right: 2, bottom: 2, left: 2 } });
 * // Tek satır aralığı: wrapA4Html(html, DOCUMENT_SPACING)
 */
export function wrapA4Html(html: string, options: WrapA4Options = {}): string {
  if (/<html[\s>]/i.test(html)) return html;
  const margins = options.margins ?? DEFAULT_A4_MARGINS;
  const css = [a4BaseCss(margins, options), options.css ?? '']
    .filter((part) => part.trim().length > 0)
    .join('\n');
  return (
    `<!doctype html>\n<html lang="${options.lang ?? 'tr'}"><head><meta charset="utf-8" />\n` +
    `<style>\n${css}\n</style></head><body>${html}</body></html>`
  );
}
