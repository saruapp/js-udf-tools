import { DEFAULT_A4_MARGINS, type CmMargins } from '../formats/margins';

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

/** A4 taban CSS'i (uygulama sözleşmesiyle aynı satırlar). */
export function a4BaseCss(margins: CmMargins = DEFAULT_A4_MARGINS): string {
  return [
    `@page { size: A4; margin: ${margins.top}cm ${margins.right}cm ${margins.bottom}cm ${margins.left}cm; }`,
    'body { font-family: "Times New Roman", "Liberation Serif", Tinos, serif; font-size: 12pt; color: #000; margin: 0; padding: 0; }',
    'p { margin: 0 0 6pt; line-height: 1.5; }',
    'table { border-collapse: collapse; width: 100%; }',
    'td, th { border: 1px solid #000; padding: 4pt; overflow-wrap: anywhere; word-break: normal; }',
    'img { max-width: 100%; }',
  ].join('\n');
}

export interface WrapA4Options {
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
 */
export function wrapA4Html(html: string, options: WrapA4Options = {}): string {
  if (/<html[\s>]/i.test(html)) return html;
  const margins = options.margins ?? DEFAULT_A4_MARGINS;
  const css = [a4BaseCss(margins), options.css ?? '']
    .filter((part) => part.trim().length > 0)
    .join('\n');
  return (
    `<!doctype html>\n<html lang="${options.lang ?? 'tr'}"><head><meta charset="utf-8" />\n` +
    `<style>\n${css}\n</style></head><body>${html}</body></html>`
  );
}
