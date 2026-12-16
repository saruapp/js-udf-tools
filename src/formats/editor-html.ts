import { wrapA4Html, type DocumentSpacingOptions } from '../utils/wrap-a4';
import { DEFAULT_A4_MARGINS, type CmMargins } from './margins';

/**
 * Editör belgesi HTML boru hattı (tarayıcı-güvenli).
 *
 * `udf-editor` bileşeni ve backend `editor-export` aynı çıktıyı üretmek için bu
 * yardımcıları paylaşır: güvenlik temizliği → editör A4 CSS'i ile sarma.
 * Taban CSS (`wrapA4Html`) generic kalır; iş-belgesi sınıfları buradadır.
 * SPEC: `docs/Docs.md` Rev 2026-12-15 (37).
 */

/**
 * GÜVENLİK: kullanıcı HTML'i Chromium'a (PDF), html-to-docx'e (DOCX) ve
 * js-udf-tools'a verilir. Betik/iframe/nesne ve uzak kaynaklar (SSRF)
 * temizlenir; yalnız gömülü `data:` görselleri ve satır içi stiller kalır.
 */
export function sanitizeEditorHtml(html: string): string {
  return html
    .replace(/<(script|style|iframe|object|embed)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|style|iframe|object|embed|link|meta)\b[^>]*>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(src|href)\s*=\s*(["'])\s*(?!data:|#)[^"']*\2/gi, '$1="#"')
    .replace(/javascript:/gi, '');
}

/**
 * Editöre özel CSS (iş belgesi sınıfları + A4 sayfa modeli).
 *
 * Taban kurallar (`@page`, body/Times, `p`, tablo, `td/th`, `img`) kütüphaneden
 * gelir (`wrapA4Html` → `a4BaseCss`); burada yalnız editörün sayfa/iş-belgesi
 * sınıfları durur.
 */
export function editorA4Css(margins: CmMargins): string {
  return [
    `section[data-page] { display: flex; flex-direction: column; padding: 0; min-height: calc(29.7cm - ${margins.top + margins.bottom}cm); }`,
    'section[data-page] header { margin-bottom: 10pt; }',
    'section[data-page] footer { margin-top: auto; }',
    '.title { margin-bottom: 18pt; font-size: 13pt; font-weight: bold; text-align: center; }',
    '.center { text-align: center; }',
    '.center-bold { font-weight: bold; text-align: center; }',
    '.label { font-weight: bold; }',
    '.info, .party, .meta { font-weight: bold; margin-bottom: 0; }',
    '.party { text-decoration: underline; }',
    '.signature { font-weight: bold; }',
    '.signature-block { margin-top: 10pt; }',
    '.section, .section-title { margin-top: 10pt; margin-bottom: 4pt; font-weight: bold; }',
    '.subheading { font-weight: bold; text-decoration: underline; }',
    '.gap { margin-top: 8pt; }',
    '.bold { font-weight: bold; }',
    '.italic { font-style: italic; }',
    '.bold-italic { font-weight: bold; font-style: italic; }',
    '.underline { text-decoration: underline; }',
    '.item { margin-bottom: 3pt; text-indent: 1.25cm; text-align: justify; }',
    '.body { margin-bottom: 3pt; text-indent: 1.25cm; text-align: justify; }',
    '.body-bold { margin-bottom: 6pt; font-weight: bold; text-align: justify; }',
    '.body-bold-italic { margin-bottom: 6pt; font-style: italic; font-weight: bold; text-align: justify; }',
    '.right { text-align: right; }',
    '.right-bold { font-weight: bold; text-align: right; }',
    '.small { font-size: 10pt; }',
    '.small-bold { font-size: 10pt; font-weight: bold; }',
    '.kvkk-title { margin-top: 12pt; margin-bottom: 6pt; font-size: 10pt; font-weight: bold; text-align: center; }',
    '.kvkk { font-size: 9pt; text-align: justify; }',
    '.blank-line { height: 12pt; margin: 0; }',
    '.blank { height: 10pt; }',
    '.article, .article-flush { margin-bottom: 6pt; text-align: justify; }',
    '.due-line, .sign-line { margin-bottom: 2pt; }',
  ].join('\n');
}

/**
 * Editör gövdesini A4, Times New Roman tam HTML dokümanına sarar.
 *
 * Kenar boşlukları PDF adapter'ında (`page.pdf`) ve UDF `pageFormat`'ında
 * uygulanır; gövdede ek dolgu verilmez (çift boşluk olmasın). Taban sarma
 * kütüphanededir (`wrapA4Html`), editöre özel CSS burada eklenir.
 *
 * Aralık seçenekleri (`DocumentSpacingOptions`: `lineHeight`,
 * `paragraphSpacingPt`) üçüncü parametreyle iletilir; verilmezse kütüphane
 * varsayılanları (1.5 / 6pt) kullanılır. SARU tek satır aralığı için
 * `DOCUMENT_SPACING` geçirir.
 */
export function wrapEditorHtml(
  html: string,
  margins: CmMargins = DEFAULT_A4_MARGINS,
  options: DocumentSpacingOptions = {},
): string {
  return wrapA4Html(html, { margins, css: editorA4Css(margins), ...options });
}
