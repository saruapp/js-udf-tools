import JSZip from 'jszip';
import { pPrInsertIndex } from './docx-tab-stops';

/**
 * Word paragrafında dönüştürücünün yazmadığı iki kural:
 *
 * - **İlk satır girintisi.** `@turbodocx/html-to-docx` `text-indent`'i ya hiç
 *   yazmaz (1.24) ya da cm değerini eksik yuvarlar (1.25). Sekme duraklarındaki
 *   gibi görünmez bir işaretle taşınır, üretimden sonra `w:ind` olarak yazılır.
 * - **Sayfa sonunda tek satır.** Word varsayılanı paragrafı en az iki satır
 *   birlikte tutar; UYAP ve editör tek satıra kadar böler (`w:widowControl`
 *   kapalı).
 */

const INDENT_START = 'UDFDOCXINDENT#';
const INDENT_RUN = new RegExp(
  `<w:r(?:\\s[^>]*)?>(?:(?!<\\/w:r>)[\\s\\S])*?${INDENT_START}-?\\d+#(?:(?!<\\/w:r>)[\\s\\S])*?<\\/w:r>`,
  'g',
);
/** Girinti yalnız metin taşıyan paragrafa işlenir; kapsayıcıya işaret konmaz. */
const INDENTED_TAG = /<(p|h[1-6]|li)\b([^>]*?\sstyle="([^"]*)"[^>]*)>/gi;
const TEXT_INDENT = /(?:^|;)\s*text-indent\s*:\s*(-?[\d.]+)(pt|cm|mm|in|px)\b/i;

const TWIPS_PER_UNIT: Record<string, number> = {
  pt: 20,
  cm: 1440 / 2.54,
  mm: 1440 / 25.4,
  in: 1440,
  px: 15,
};

/** `text-indent` taşıyan paragrafların başına görünmez girinti işareti koyar. */
export function injectIndentMarkers(html: string): string {
  return html.replace(INDENTED_TAG, (match, _tag: string, _attributes: string, style: string) => {
    const found = TEXT_INDENT.exec(style);
    if (!found) return match;
    const twips = Math.round(Number(found[1]) * TWIPS_PER_UNIT[found[2].toLowerCase()]);
    if (!twips) return match;
    return `${match}<span style="display:none">${INDENT_START}${twips}#</span>`;
  });
}

/** Girinti işaretlerini `w:ind`'e çevirir ve satır bölme kuralını yazar. */
export async function applyParagraphRules(docx: Uint8Array): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(docx);
  const document = zip.file('word/document.xml');
  const styles = zip.file('word/styles.xml');
  if (!document || !styles) return docx;

  const xml = await document.async('string');
  if (xml.includes(INDENT_START)) {
    zip.file(
      'word/document.xml',
      xml.replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, indentParagraph).replace(INDENT_RUN, ''),
    );
  }
  zip.file('word/styles.xml', allowSingleLines(await styles.async('string')));
  // Node'da dönüştürücünün verdiği `Buffer` türü korunur.
  const type = typeof Buffer !== 'undefined' && Buffer.isBuffer(docx) ? 'nodebuffer' : 'uint8array';
  return zip.generateAsync({ type, compression: 'DEFLATE' });
}

/** Eksi değer asılı girintidir; dönüştürücünün kendi yazdığı değer silinir. */
function indentParagraph(block: string): string {
  const found = new RegExp(`${INDENT_START}(-?\\d+)#`).exec(block);
  if (!found) return block;
  const twips = Number(found[1]);
  const first = twips < 0 ? ` w:hanging="${-twips}"` : ` w:firstLine="${twips}"`;

  const pPr = /<w:pPr>([\s\S]*?)<\/w:pPr>/.exec(block);
  if (!pPr) {
    return block.replace(/(<w:p(?:\s[^>]*)?>)/, `$1<w:pPr><w:ind${first}/></w:pPr>`);
  }
  const inner = pPr[1];
  const existing = /<w:ind\b([^>]*?)\/>/.exec(inner);
  let next: string;
  if (existing) {
    const rest = existing[1].replace(/\s*w:(?:firstLine|hanging)(?:Chars)?="[^"]*"/g, '');
    next = inner.replace(existing[0], `<w:ind${rest}${first}/>`);
  } else {
    const at = pPrInsertIndex(inner, 'ind');
    next = `${inner.slice(0, at)}<w:ind${first}/>${inner.slice(at)}`;
  }
  return block.replace(pPr[0], () => `<w:pPr>${next}</w:pPr>`);
}

/** Belgenin varsayılan paragraf özelliğine `widowControl` kapalı yazar. */
function allowSingleLines(styles: string): string {
  const off = '<w:widowControl w:val="0"/>';
  if (/<w:pPrDefault>[\s\S]*?<w:widowControl\b[\s\S]*?<\/w:pPrDefault>/.test(styles)) {
    return styles.replace(
      /(<w:pPrDefault>[\s\S]*?)<w:widowControl\b[^>]*\/>/,
      (_match, before: string) => `${before}${off}`,
    );
  }
  return styles.replace(/(<w:pPrDefault>\s*<w:pPr>)/, `$1${off}`);
}
