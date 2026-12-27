import sanitizeHtml from 'sanitize-html';
import { wrapA4Html, type DocumentSpacingOptions } from '../utils/wrap-a4';
import { DEFAULT_A4_MARGINS, type CmMargins } from './margins';
import { compactImageSource } from '../utils/image-source';

/**
 * Editör belgesi HTML boru hattı (tarayıcı-güvenli).
 *
 * `udf-editor` bileşeni ve backend `editor-export` aynı çıktıyı üretmek için bu
 * yardımcıları paylaşır: güvenlik temizliği → editör A4 CSS'i ile sarma.
 * Taban CSS (`wrapA4Html`) generic kalır; iş-belgesi sınıfları buradadır.
 * SPEC: `docs/Docs.md` Rev 2026-12-15 (37).
 */

/**
 * Editör çıktısının izinli etiketleri (SPEC 9.65).
 *
 * `section`/`div`/`header`/`footer` editörün A4 sayfa sarmalayıcılarıdır
 * (`data-page`, `page-break-after`); `s/strike/del/sub/sup` editörün biçim
 * işaretleridir. `footer` üzerindeki `data-page-number-spec` (UDF
 * `pageNumber-spec`, SPEC §9.4) turda korunur. SPEC §10.3: `renderUdfHtml`
 * imza bloğunun `udf-signature*` sınıfları ile `section` üzerindeki
 * `data-udf-signature` / `data-qualified` nitelikleri de allowlist'te korunur.
 * Betik/çerçeve/medya gömme etiketleri kesinlikle dışarıdadır.
 */
const ALLOWED_TAGS = [
  'p',
  'span',
  'strong',
  'em',
  'u',
  's',
  'strike',
  'del',
  'sub',
  'sup',
  'br',
  'table',
  'tbody',
  'thead',
  'tr',
  'td',
  'th',
  'ol',
  'ul',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'img',
  'a',
  'section',
  'div',
  'header',
  'footer',
];

/** İçeriğiyle birlikte atılan tehlikeli kapsayıcılar. */
const NON_TEXT_TAGS = [
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'base',
  'form',
  'input',
  'link',
  'meta',
  'textarea',
  'select',
  'option',
  'button',
  'noscript',
  'template',
];

/** Editörün kullandığı CSS sınıfları (editorA4Css + sayfa/tab sınıfları). */
const ALLOWED_CLASSES = new Set([
  'title',
  'center',
  'center-bold',
  'label',
  'info',
  'party',
  'meta',
  'signature',
  'signature-block',
  'section',
  'section-title',
  'subheading',
  'gap',
  'bold',
  'italic',
  'bold-italic',
  'underline',
  'item',
  'body',
  'body-bold',
  'body-bold-italic',
  'right',
  'right-bold',
  'small',
  'small-bold',
  'kvkk-title',
  'kvkk',
  'blank-line',
  'blank',
  'article',
  'article-flush',
  'due-line',
  'sign-line',
  'uyap-page',
  'uyap-template',
  'udf-tab',
  'udf-signature',
  'udf-signature-seal',
  'udf-signature-body',
  'udf-signature-title',
  'udf-signature-name',
  'udf-signature-meta',
  'page-break',
]);

const ALLOWED_STYLE_PROPERTIES = new Set([
  'tab-stops',
  'font-weight',
  'font-style',
  'font-size',
  'font-family',
  'text-decoration',
  'text-decoration-line',
  'text-align',
  'text-indent',
  'line-height',
  'letter-spacing',
  'white-space',
  'color',
  'background',
  'background-color',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'max-height',
  'border',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'border-color',
  'border-style',
  'border-width',
  'border-collapse',
  'vertical-align',
  'display',
  'page-break-before',
  'page-break-after',
  'break-before',
  'break-after',
]);

const DANGEROUS_STYLE_VALUE =
  /url\s*\(|expression\s*\(|@import|javascript\s*:|vbscript\s*:|-moz-binding|behavior\s*:/i;

function filterClasses(value: string): string | undefined {
  const kept = value
    .split(/\s+/)
    .map((item) => item.trim())
    .filter((item) => item && ALLOWED_CLASSES.has(item));
  return kept.length > 0 ? [...new Set(kept)].join(' ') : undefined;
}

function filterStyle(value: string): string | undefined {
  const kept: string[] = [];
  for (const declaration of value.split(';')) {
    const trimmed = declaration.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(':');
    if (colon <= 0) continue;
    const property = trimmed.slice(0, colon).trim().toLowerCase();
    const cssValue = trimmed.slice(colon + 1).trim();
    if (!ALLOWED_STYLE_PROPERTIES.has(property)) continue;
    if (!cssValue || DANGEROUS_STYLE_VALUE.test(cssValue)) continue;
    if (/[<>"']/.test(cssValue)) continue;
    kept.push(trimmed);
  }
  return kept.length > 0 ? kept.join('; ') : undefined;
}

function isAllowedImageSource(value: string): boolean {
  return /^data:image\/[a-z0-9.+-]+(?:;[^"'<>\s]+)?(?:;base64)?,[^"'<>\s]*$/i.test(value.trim());
}

/** Bağlantı adresi: yalnız http(s), mailto veya belge içi `#...` çapa. */
export function isAllowedLinkHref(value: string): boolean {
  const href = value.trim();
  if (!href) return false;
  if (href.startsWith('#')) return true;
  return /^(https?:\/\/|mailto:)/i.test(href);
}

function sanitizeAttributes(
  tagName: string,
  attribs: Record<string, string>,
): { tagName: string; attribs: Record<string, string> } {
  const tag = tagName.toLowerCase();
  const clean: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(attribs)) {
    const key = rawKey.toLowerCase();
    if (key.startsWith('on')) continue;
    const value = typeof rawValue === 'string' ? rawValue : String(rawValue ?? '');
    if (key === 'class') {
      const classes = filterClasses(value);
      if (classes) clean.class = classes;
      continue;
    }
    if (key === 'style') {
      const style = filterStyle(value);
      if (style) clean.style = style;
      continue;
    }
    if (tag === 'img' && key === 'src') {
      const src = compactImageSource(value);
      clean.src = isAllowedImageSource(src) ? src : '#';
      continue;
    }
    if (tag === 'a' && key === 'href') {
      const href = value.trim();
      clean.href = isAllowedLinkHref(href) ? href : '#';
      continue;
    }
    clean[key] = value;
  }
  return { tagName, attribs: clean };
}

/**
 * GÜVENLİK: kullanıcı HTML'i Chromium'a (PDF), html-to-docx'e (DOCX) ve
 * js-udf-tools'a verilir. Regex değil, `sanitize-html` izinli listesiyle
 * temizlik: betik/iframe/nesne/svg/math/base/form/input/link/meta/style ve
 * tüm `on*` olay öznitelikleri, `javascript:`/`vbscript:` adresleri atılır;
 * `img` yalnız `data:image/...` kaynağıyla kalır (uzak kaynak `#`'e düşer),
 * bağlantılar yalnız `http(s)://`, `mailto:` veya `#...` olabilir. Editörün
 * sınıf/stil değerleri allowlist'e göre filtrelenir.
 */
export function sanitizeEditorHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    nonTextTags: NON_TEXT_TAGS,
    disallowedTagsMode: 'discard',
    allowedAttributes: {
      '*': ['class', 'style', 'title'],
      a: ['href', 'target', 'rel', 'title'],
      img: ['src', 'alt', 'width', 'height'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan'],
      ol: ['start'],
      table: ['border', 'cellpadding', 'cellspacing'],
      p: ['data-tab-stops'],
      h1: ['data-tab-stops'],
      h2: ['data-tab-stops'],
      h3: ['data-tab-stops'],
      h4: ['data-tab-stops'],
      h5: ['data-tab-stops'],
      h6: ['data-tab-stops'],
      section: ['data-page', 'data-udf-signature', 'data-qualified'],
      div: ['data-page-break'],
      footer: ['data-page-number-spec'],
    },
    allowedSchemes: ['data', 'http', 'https', 'mailto'],
    allowedSchemesByTag: { img: ['data'], a: ['http', 'https', 'mailto'] },
    allowProtocolRelative: false,
    // Stil allowlist'i transformTags içinde satır bazında filtrelenir;
    // postcss'in yeniden biçimlendirmesi editör stilini bozmasın.
    parseStyleAttributes: false,
    transformTags: {
      '*': (tagName, attribs) => sanitizeAttributes(tagName, attribs),
    },
  });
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
