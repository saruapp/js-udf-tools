import sanitizeHtml from 'sanitize-html';
import { wrapA4Html, type DocumentSpacingOptions } from '../utils/wrap-a4';
import {
  A4_HEIGHT_PT,
  A4_WIDTH_PT,
  DEFAULT_A4_MARGINS,
  cmToPt,
  uyapSideMargins,
  type CmMargins,
} from './margins';
import { compactImageSource } from '../utils/image-source';
import { PARAGRAPH_END_CSS } from '../utils/line-height';
import { LIST_CSS } from '../utils/list-types';
import { pageNumberCss, pageNumberView, parsePageNumber } from '../utils/page-number';
import { fitImage } from '../utils/image-fit';
import { verificationImage } from '../utils/verification';
import { pageBackgroundCss, takePageSetup, type PageSetup } from '../utils/page-setup';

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
 * `mark` editörün vurgusudur; `colgroup`/`col` tablonun sütun genişlikleridir.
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
  'mark',
  'br',
  'table',
  'colgroup',
  'col',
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
  'text-align-last',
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
      td: ['colspan', 'rowspan', 'colwidth'],
      th: ['colspan', 'rowspan', 'colwidth'],
      ol: ['start', 'data-number-type'],
      ul: ['data-bullet-type'],
      li: ['data-tab-stops'],
      table: ['border', 'cellpadding', 'cellspacing'],
      p: ['data-tab-stops', 'data-split'],
      h1: ['data-tab-stops'],
      h2: ['data-tab-stops'],
      h3: ['data-tab-stops'],
      h4: ['data-tab-stops'],
      h5: ['data-tab-stops'],
      h6: ['data-tab-stops'],
      section: ['data-page', 'data-udf-signature', 'data-qualified'],
      div: [
        'data-page-break',
        'data-page-setup',
        'data-background-margins',
        'data-web-id',
        'data-verification-code',
        'data-registry',
      ],
      header: ['data-page-number'],
      footer: ['data-page-number-spec', 'data-page-number'],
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

/** Üst/alt bilginin kâğıt kenarına uzaklığı (UYAP `headerFOffset`/`footerFOffset`). */
const DECORATION_OFFSET = '20pt';

/**
 * Sayfanın kâğıdı bölümün kendisidir: UYAP'ın alt kenar boşluğuna indirdiği
 * satır, üst/alt bilgi ve arka plan resmi boşluğun içinde durur. Tarayıcı
 * `@page` boşluğuna çizmediği için sayfalar boşluksuz basılır, boşluğu bölüm
 * verir; adlı sayfa tanımayan tarayıcıda her şey yazı alanında kalır.
 */
function sheetCss({ top, right, bottom, left }: CmMargins, setup: PageSetup): string {
  const width = setup.landscape ? A4_HEIGHT_PT : A4_WIDTH_PT;
  const side = uyapSideMargins(cmToPt(left), cmToPt(right), width);
  const [sheetWidth, height] = setup.landscape ? ['29.7cm', '21cm'] : ['21cm', '29.7cm'];
  return `@page udf-kagit { size: A4${setup.landscape ? ' landscape' : ''}; margin: 0; }
@supports (page: udf-kagit) {
section[data-page] { page: udf-kagit; position: relative; box-sizing: border-box; width: ${sheetWidth}; height: calc(${height} - 1px); min-height: 0; padding: ${top}cm ${side.right}pt ${bottom}cm ${side.left}pt; }
section[data-page] > * { flex: none; }
section[data-page] > header, section[data-page] > footer { display: flex; flex-direction: column; }
section[data-page] > header { position: relative; min-height: calc(${top}cm - ${DECORATION_OFFSET}); margin: calc(${DECORATION_OFFSET} - ${top}cm) 0 0; }
section[data-page] > footer { position: absolute; right: ${side.right}pt; bottom: ${DECORATION_OFFSET}; left: ${side.left}pt; justify-content: flex-end; min-height: calc(${bottom}cm - ${DECORATION_OFFSET}); margin: 0; }
}
${pageBackgroundCss(setup)}`;
}

const PAGE_SECTION = /<section\b[^>]*\bdata-page="[^"]*"[^>]*>[\s\S]*?<\/section>/g;
const NUMBERED_DECORATION =
  /<(header|footer)\b([^>]*\sdata-page-number="([^"]*)"[^>]*)>([\s\S]*?)<\/\1>/g;

/**
 * Sayfa numarasını sayfalara ayrılmış belgenin (PDF, DOCX) üst/alt bilgisine
 * yazar. Tek parça UDF girdisinde sayfa yoktur, numara öznitelikte kalır.
 */
function writePageNumbers(html: string): string {
  const total = (html.match(PAGE_SECTION) ?? []).length;
  let page = 0;
  return html.replace(PAGE_SECTION, (section) => {
    page += 1;
    return section.replace(
      NUMBERED_DECORATION,
      (whole, tag: 'header' | 'footer', attributes: string, value: string, content: string) => {
        const view = pageNumberView(parsePageNumber(decodeEntities(value)), page, total);
        if (!view) return whole;
        const text = view.text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
        return `<${tag}${attributes}>${content}<div class="udf-page-number" style="${pageNumberCss(tag, view)}">${text}</div></${tag}>`;
      },
    );
  });
}

function decodeEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * Editöre özel CSS (iş belgesi sınıfları + A4 sayfa modeli).
 *
 * Taban kurallar (`@page`, body/Times, `p`, tablo, `td/th`, `img`) kütüphaneden
 * gelir (`wrapA4Html` → `a4BaseCss`); burada yalnız editörün sayfa/iş-belgesi
 * sınıfları durur.
 */
export function editorA4Css(margins: CmMargins, landscape = false): string {
  return [
    LIST_CSS,
    // Yan yana boşluklar ekrandaki gibi kalır; satır sonundaki boşluk da yer
    // kaplar (UYAP kelimeyi ardındaki boşlukla birlikte sığdırır).
    'section[data-page] p, section[data-page] td, section[data-page] th { white-space: break-spaces; }',
    PARAGRAPH_END_CSS,
    `section[data-page] { display: flex; flex-direction: column; padding: 0; min-height: calc(${landscape ? 21 : 29.7}cm - ${margins.top + margins.bottom}cm); }`,
    'section[data-page] { font-kerning: none; text-rendering: geometricPrecision; overflow-wrap: break-word; }',
    'section[data-page] header { margin-bottom: 10pt; }',
    'section[data-page] footer { margin-top: auto; }',
    '.title { margin-bottom: 18pt; font-size: 13pt; font-weight: bold; text-align: center; }',
    '.center { text-align: center; }',
    '.center-bold { font-weight: bold; text-align: center; }',
    '.label { font-weight: bold; }',
    // Künye satırlarında anahtar (`<strong>`) kalın, değer normaldir; sınıf
    // satırı bütünüyle kalın yapmaz (editördeki kalın/italik ayarı belgeye aynen geçer).
    '.info, .meta { margin-bottom: 0; }',
    '.party { font-weight: bold; text-decoration: underline; margin-bottom: 0; }',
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
    '.small-bold { font-size: 10pt; }',
    '.kvkk-title { margin-top: 12pt; margin-bottom: 6pt; font-size: 10pt; font-weight: bold; text-align: center; }',
    '.kvkk { font-size: 9pt; text-align: justify; }',
    '.blank-line { height: 12pt; margin: 0; }',
    '.blank { height: 10pt; }',
    '.article, .article-flush { margin-bottom: 6pt; text-align: justify; }',
    '.due-line, .sign-line { margin-bottom: 2pt; }',
  ].join('\n');
}

/** Doğrulama satırı ve karekod her sayfanın kendi kâğıdına basılır. */
function writeVerification(html: string, { verification, landscape }: PageSetup): string {
  if (!verification?.webId && !verification?.code) return html;
  const src = verificationImage(verification, { landscape });
  const image =
    `<img class="udf-verification" alt="" src="${src}" style="position:absolute;top:0;left:0;` +
    `width:100%;height:calc(${landscape ? 21 : 29.7}cm - 1px);max-width:none">`;
  return html.replace(PAGE_SECTION, (section) =>
    section.replace(/<\/section>$/i, `${image}</section>`),
  );
}

/** Yazı alanına sığmayan resim, editörde ve UYAP'ta olduğu gibi küçük basılır. */
function fitImages(html: string, margins: CmMargins, landscape: boolean): string {
  const side = uyapSideMargins(
    cmToPt(margins.left),
    cmToPt(margins.right),
    landscape ? A4_HEIGHT_PT : A4_WIDTH_PT,
  );
  const area = {
    width: (landscape ? A4_HEIGHT_PT : A4_WIDTH_PT) - side.left - side.right,
    height: (landscape ? A4_WIDTH_PT : A4_HEIGHT_PT) - cmToPt(margins.top + margins.bottom),
  };
  return html.replace(/<img\b[^>]*>/gi, (tag) => {
    const pt = (name: string): number =>
      Number(new RegExp(`\\s${name}="([\\d.]+)"`, 'i').exec(tag)?.[1] ?? 0) * 0.75;
    const size = { width: pt('width'), height: pt('height') };
    if (!(size.width > 0 && size.height > 0)) return tag;
    const fitted = fitImage(size, area);
    if (fitted === size) return tag;
    const css = `width:${fitted.width.toFixed(2)}pt;height:${fitted.height.toFixed(2)}pt`;
    return tag.replace(/\sstyle="[^"]*"/i, '').replace(/^<img/i, `<img style="${css}"`);
  });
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
  const { setup } = takePageSetup(html);
  return wrapA4Html(
    writeVerification(fitImages(writePageNumbers(html), margins, setup.landscape), setup),
    {
      margins,
      css: `${editorA4Css(margins, setup.landscape)}\n${sheetCss(margins, setup)}`,
      landscape: setup.landscape,
      ...options,
    },
  );
}
