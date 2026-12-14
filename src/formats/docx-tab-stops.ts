import JSZip from 'jszip';
import { tabSetToWordTabStops, type WordTabStop } from '../parsers/tab-stops';

/**
 * DOCX tab durakları (`w:tabs`) tesisatı — kütüphane içi tek doğruluk kaynağı.
 *
 * Neden gerekli: `@turbodocx/html-to-docx` bir tab karakterini (`\t`) doğru
 * biçimde `<w:tab/>` elemanına çevirir, ama renderer'ın bastığı
 * `data-tab-stops="221"` attribute'unu **silip atar**. Sonuçta Word, tab'ı
 * `settings.xml`'deki varsayılan durağa (`defaultTabStop=720 twip`) oturtur ve
 * UDF'deki `TabSet` (mutlak durak) kaybolur — `:` kolonları kayar.
 *
 * Çözüm iki adım:
 * 1. `injectTabStopMarkers` — durakları taşıyan görünmez bir metin işareti
 *    (sentinel) paragrafın başına eklenir. Attribute'lar silinse de **metin**
 *    korunur.
 * 2. `applyTabStopMarkers` — üretilen DOCX zip'i açılır, `word/document.xml`
 *    içinde sentineli paragraf bulunur, `<w:pPr>`'a `<w:tabs>` yazılır ve
 *    sentinel metni temizlenir.
 *
 * Eşleme `../parsers/tab-stops`'taki `tabSetToWordTabStops`'tur; zip tesisatı
 * bu modülde durur ve `./docx` subpath'inden (`renderHtmlToDocx`) kullanılır.
 * Yalnız `jszip` bağımlılığı vardır — tarayıcıda da çalışır.
 */

/**
 * Sentinel çerçevesi. Paylaşılan içerikle çakışmaması için ASCII ve `#`
 * sınırlayıcı; durak değeri iki `#` arasında taşınır.
 */
const SENTINEL_START = 'UDFDOCXTABS#';
const SENTINEL_END = '#';
const SENTINEL_MARKER = new RegExp(`${SENTINEL_START}[^#]*${SENTINEL_END}`, 'g');
/** Sentinel metnini taşıyan `<w:r>` bloğu (boş run bırakmamak için silinir). */
const SENTINEL_RUN = new RegExp(
  `<w:r(?:\\s[^>]*)?>(?:(?!<\\/w:r>)[\\s\\S])*?` +
    `${SENTINEL_START}[^#]*${SENTINEL_END}` +
    `(?:(?!<\\/w:r>)[\\s\\S])*?<\\/w:r>`,
  'g',
);

/** `style="…"` taşıyan elemanlar (editör HTML'i `tab-stops` stilini yazar). */
const STYLE_TAG = /<([a-zA-Z][\w-]*)([^>]*?)\sstyle="([^"]*)"([^>]*)>/g;
/** Stil içindeki `tab-stops` değeri. */
const STYLE_TAB_STOPS = /(?:^|;)\s*tab-stops\s*:\s*([^;]+)/i;

/**
 * OOXML `w:pPr` çocuk elemanlarının şema sırası (WordprocessingML).
 *
 * `w:tabs` bu sırada `w:spacing`, `w:ind`, `w:jc`, `w:rPr`… **önce**,
 * `w:pStyle`, `w:numPr`, `w:pBdr`… **sonra** gelir. Yanlış sıra yazılırsa
 * Word belgeyi "onarılacak" sayabilir.
 */
const PPR_ORDER = [
  'pStyle',
  'keepNext',
  'keepLines',
  'pageBreakBefore',
  'framePr',
  'widowControl',
  'numPr',
  'suppressLineNumbers',
  'pBdr',
  'shd',
  'tabs',
  'suppressAutoHyphens',
  'kinsoku',
  'wordWrap',
  'overflowPunct',
  'topLinePunct',
  'autoSpaceDE',
  'autoSpaceDN',
  'bidi',
  'adjustRightInd',
  'snapToGrid',
  'spacing',
  'ind',
  'contextualSpacing',
  'mirrorIndents',
  'suppressOverlap',
  'jc',
  'textDirection',
  'textAlignment',
  'textboxTightWrap',
  'outlineLvl',
  'divId',
  'cnfStyle',
  'rPr',
  'sectPr',
  'pPrChange',
];

/** `w:tabs`'ın şema sırasındaki yeri. */
const TABS_ORDER = PPR_ORDER.indexOf('tabs');
/**
 * `data-tab-stops` taşıyan her elemanın başına görünmez sentinel ekler.
 *
 * İki kaynak desteklenir:
 * - renderer çıktısı: `data-tab-stops="221"` (UDF `TabSet`).
 * - editör çıktısı: `style="… tab-stops: 36,105"` (`data-*` → `style`
 *   dönüşümü `udf-editor` `applyTabStops`'ta yapılır; iki stil değeri de aynı
 *   metin alanı referansını kullanır).
 *
 * İdempotent: HTML zaten sentinel içeriyorsa dokunulmaz. Sentinel
 * `display:none` span içinde düz metindir; OOXML'e `<w:t>` olarak taşınır ve
 * `applyTabStopMarkers` tarafından silinir — çıktıda iz bırakmaz.
 */
export function injectTabStopMarkers(html: string): string {
  if (html.includes(SENTINEL_START)) return html;
  return html
    .replace(
      /<([a-zA-Z][\w-]*)([^>]*?)data-tab-stops="([^"]*)"([^>]*)>/g,
      (_match, tag: string, before: string, stops: string, after: string) =>
        `<${tag}${before}data-tab-stops="${stops}"${after}>${sentinel(stops)}`,
    )
    .replace(STYLE_TAG, (match, tag: string, before: string, style: string, after: string) => {
      if (`${before}${after}`.includes('data-tab-stops=')) return match;
      const found = STYLE_TAB_STOPS.exec(style);
      if (!found?.[1]) return match;
      const stops = found[1].trim();
      return `<${tag}${before} style="${style}"${after}>${sentinel(stops)}`;
    });
}

/** Sentinel span'i (görünmez; yalnız OOXML'e taşınacak metin). */
function sentinel(stops: string): string {
  return `<span style="display:none">${SENTINEL_START}${stops}${SENTINEL_END}</span>`;
}

/**
 * Sentinel'i OOXML tab duraklarına çevirir.
 *
 * Sentineli her `<w:p>` için: duraklar `w:tabs` olarak `<w:pPr>`'a yazılır
 * (şema sırası korunur) ve sentinel metni kaldırılır. Sentinel yoksa DOCX
 * **aynen** döner (zip yeniden yazılmaz).
 */
export async function applyTabStopMarkers(docx: Uint8Array): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(docx);
  const file = zip.file('word/document.xml');
  if (!file) return docx;

  const xml = await file.async('string');
  if (!xml.includes(SENTINEL_START)) return docx;

  const patched = xml
    .replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, patchParagraph)
    .replace(SENTINEL_RUN, '')
    .replace(SENTINEL_MARKER, '');

  zip.file('word/document.xml', patched);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** Sentineli paragrafa `w:tabs` ekler; sentinel metni ana geçişte silinir. */
function patchParagraph(block: string): string {
  const stops = tabSetToWordTabStops(extractStops(block));
  if (stops.length === 0) return block;
  const tabs = tabsXml(stops);
  const pPr = block.match(/<w:pPr>([\s\S]*?)<\/w:pPr>/);
  if (!pPr) {
    // Paragraf özelliği yok: açılış etiketinden hemen sonra kur.
    return block.replace(/(<w:p(?:\s[^>]*)?>)/, `$1<w:pPr>${tabs}</w:pPr>`);
  }
  const inner = pPr[1];
  if (inner.includes('<w:tabs>')) return block;
  const at = firstAfterTabsIndex(inner);
  const next = `${inner.slice(0, at)}${tabs}${inner.slice(at)}`;
  return block.replace(pPr[0], `<w:pPr>${next}</w:pPr>`);
}

/** Sentinel'den durak değerini okur (`"221"` veya `"221.0:0:0"`). */
function extractStops(block: string): string | null {
  const at = block.indexOf(SENTINEL_START);
  if (at === -1) return null;
  const rest = block.slice(at + SENTINEL_START.length);
  const end = rest.indexOf(SENTINEL_END);
  if (end === -1) return null;
  return rest.slice(0, end);
}

/** `w:tabs` şema sırasına uygun `<w:tabs>` bloğu. */
function tabsXml(stops: WordTabStop[]): string {
  const entries = stops
    .map(
      (stop) =>
        `<w:tab w:val="${stop.val}" w:pos="${stop.pos}"` +
        `${stop.leader ? ` w:leader="${stop.leader}"` : ''}/>`,
    )
    .join('');
  return `<w:tabs>${entries}</w:tabs>`;
}

/** `w:tabs`'ın girmesi gereken en erken konum (`w:pPr` iç metni). */
function firstAfterTabsIndex(inner: string): number {
  for (const child of inner.matchAll(/<w:([A-Za-z]+)/g)) {
    const order = PPR_ORDER.indexOf(child[1]);
    if (order > TABS_ORDER) return child.index ?? inner.length;
  }
  return inner.length;
}
