/**
 * UYAP Doküman Editörü'nün satır yüksekliği (docs/UDF_EDITOR.md §21, madde 9).
 *
 * UYAP satırı yazı tipinin kendi ölçüsüyle açar: `yukarı yuvarla(punto × oran)`.
 * CSS `line-height: 1` ise puntonun kendisidir; aynı belge ekranda UYAP'takinden
 * kısa kalır ve sayfalar başka satırdan bölünür. Oranlar UYAP 5.4.20'nin PDF
 * çıktısında ölçüldü.
 */

/** Yazı tipi (küçük harf) → satır yüksekliği / punto. */
const FONT_LINE_RATIOS: Readonly<Record<string, number>> = {
  'times new roman': 1.149,
  arial: 1.15,
  calibri: 1.221,
  cambria: 1.172,
  verdana: 1.215,
  tahoma: 1.207,
  'courier new': 1.133,
  consolas: 1.17,
};

/** Yazı tipi tanınmıyor ve ölçülemiyorsa kullanılan oran. */
const DEFAULT_LINE_RATIO = 1.15;

/** Satır yüksekliği (pt). Betiğe de gömülür; dış değişken kullanmaz. */
function lineHeightFor(ratio: number, sizePt: number, lineSpacing: number): number {
  const single = Math.ceil(sizePt * ratio - 1e-6);
  // Ek aralık satırın üstüne ve altına eşit, tam sayı bölünür (14 pt satırda
  // 1,5 → 20, 2 → 28, 2,5 → 34).
  const extra = lineSpacing - 1;
  return extra === 0 ? single : single + 2 * Math.floor((single * extra) / 2 + 1e-6);
}

/** Tarayıcıda yazı tipinin kendi oranı; ölçülemezse `fallback`. Betiğe de gömülür. */
function measureFontRatio(name: string, fallback: number): number {
  const doc = (globalThis as any).document;
  if (!name || !doc || !doc.body) return fallback;
  const probe = doc.createElement('span');
  probe.textContent = 'x';
  probe.style.cssText =
    'position:absolute;visibility:hidden;display:block;margin:0;padding:0;border:0;line-height:normal;font-size:200px';
  probe.style.fontFamily = '"' + name.replace(/["\\]/g, '') + '", "Times New Roman", serif';
  doc.body.appendChild(probe);
  const ratio = probe.offsetHeight / 200;
  probe.remove();
  return ratio > 0.8 && ratio < 2.5 ? ratio : fallback;
}

/** CSS yazı tipi listesindeki ilk ad: `"'Calibri', sans-serif"` → `Calibri`. */
function firstFamily(family: string | undefined): string {
  return (family ?? '').split(',')[0].replace(/["']/g, '').trim();
}

const measuredRatios = new Map<string, number>();

function ratioOf(family: string | undefined): number {
  const name = firstFamily(family);
  const key = name.toLowerCase();
  const known = FONT_LINE_RATIOS[key] ?? measuredRatios.get(key);
  if (known !== undefined) return known;
  const ratio = measureFontRatio(name, DEFAULT_LINE_RATIO);
  if (typeof (globalThis as any).document !== 'undefined') measuredRatios.set(key, ratio);
  return ratio;
}

/**
 * Bir satırın UYAP'taki yüksekliği (pt).
 *
 * @param family - Yazı tipi adı ya da CSS `font-family` listesi
 * @param sizePt - Punto
 * @param lineSpacing - Satır aralığı çarpanı (1 = tek satır)
 *
 * @example
 * uyapLineHeightPt('Times New Roman', 12) // 14
 */
export function uyapLineHeightPt(
  family: string | undefined,
  sizePt: number,
  lineSpacing = 1,
): number {
  return lineHeightFor(ratioOf(family), sizePt, lineSpacing);
}

/**
 * Paragrafların satır yüksekliğini UYAP kuralına getiren DOM fonksiyonu.
 *
 * Satırı içindeki yazılar açar: her yazıya kendi yüksekliği verilir, paragrafın
 * kendisi 0 olur (yoksa küçük puntolu satır paragrafın 12 puntosuna göre
 * açılır). Betik olarak gömüldüğü için dış değişken kullanmaz; art arda
 * çalıştırılabilir.
 */
function applyLineHeightsImpl(
  root: any,
  ratios: Record<string, number>,
  fallback: number,
  heightFor: (ratio: number, sizePt: number, lineSpacing: number) => number,
  measure: (name: string, fallback: number) => number,
): void {
  const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li, td, th';
  const measured: Record<string, number> = {};
  const view = (root.ownerDocument || root).defaultView;
  if (!view) return;

  function heightOf(element: any, spacing: number): string {
    const style = view.getComputedStyle(element);
    const name = String(style.fontFamily || '')
      .split(',')[0]
      .replace(/["']/g, '')
      .trim();
    const key = name.toLowerCase();
    if (ratios[key] === undefined && measured[key] === undefined) {
      measured[key] = measure(name, fallback);
    }
    const ratio = ratios[key] !== undefined ? ratios[key] : measured[key];
    const size = Math.round((parseFloat(style.fontSize) || 16) * 75) / 100;
    return heightFor(ratio, size, spacing) + 'pt';
  }

  function wrap(node: any): any {
    const span = node.ownerDocument.createElement('span');
    span.setAttribute('data-uyap-line', '');
    node.parentNode.replaceChild(span, node);
    span.appendChild(node);
    return span;
  }

  /** Paragraf boşlukları birleşmesin, UYAP'taki gibi toplansın. */
  function keepSpacing(block: any): void {
    if (block.tagName === 'TD' || block.tagName === 'TH' || !block.parentElement) return;
    if (/flex|grid/.test(view.getComputedStyle(block.parentElement).display)) return;
    const style = view.getComputedStyle(block);
    ['Top', 'Bottom'].forEach(function (side) {
      const margin = style['margin' + side];
      if (!(parseFloat(margin) > 0)) return;
      block.style['padding' + side] = margin;
      block.style['margin' + side] = '0';
    });
  }

  function apply(block: any): void {
    let spacing = parseFloat(block.getAttribute('data-uyap-spacing') || '');
    if (!(spacing > 0)) {
      // `20pt` gibi mutlak bir yükseklik yazarın kendi kararıdır.
      if (/[a-z%]/.test(String(block.style.lineHeight).replace('normal', ''))) return;
      const style = view.getComputedStyle(block);
      const ratio = parseFloat(style.lineHeight) / parseFloat(style.fontSize);
      spacing = ratio > 0 ? Math.round(ratio * 1000) / 1000 : 1;
      block.setAttribute('data-uyap-spacing', String(spacing));
    }
    const nodes: any[] = [];
    const inline: any[] = [];
    const walker = block.ownerDocument.createTreeWalker(block, 5 /* öğe + metin */);
    let node = walker.nextNode();
    while (node) {
      if (node.nodeType === 1) {
        if (node.tagName === 'BR') nodes.push(node);
        else if (node.tagName !== 'IMG') inline.push(node);
      } else if (node.nodeValue && !/^[ \t]*[\r\n]\s*$/.test(node.nodeValue)) {
        nodes.push(node);
      }
      node = walker.nextNode();
    }
    const height = heightOf(block, spacing);
    for (let i = 0; i < inline.length; i += 1) inline[i].style.lineHeight = '0';
    for (let i = 0; i < nodes.length; i += 1) {
      let holder = nodes[i].parentNode;
      if (nodes[i].nodeType === 1 && !holder.hasAttribute('data-uyap-line')) {
        holder = wrap(nodes[i]);
      } else if (holder === block) {
        holder = wrap(nodes[i]);
      }
      holder.style.lineHeight = heightOf(holder, spacing);
    }
    if (nodes.length === 0) {
      if (!block.querySelector('img')) {
        if (/^(P|H[1-6])$/.test(block.tagName)) block.style.minHeight = height;
        return;
      }
      // Yalnız resim taşıyan satır resmin boyu kadardır; yazının taban payı eklenmez.
      block.style.fontSize = '0';
    }
    block.style.lineHeight = '0';
  }

  const blocks = root.querySelectorAll(BLOCKS);
  for (let i = 0; i < blocks.length; i += 1) {
    if (!blocks[i].closest || blocks[i].closest('.udf-signature')) continue;
    // Asıl paragrafı içinde taşıyan `li`/`td` atlanır.
    if (blocks[i].querySelector(BLOCKS)) continue;
    apply(blocks[i]);
    keepSpacing(blocks[i]);
  }
}

/** Satır yüksekliği betiği (sekme betiğiyle birlikte HTML'e gömülür). */
export const UYAP_LINE_HEIGHT_SCRIPT =
  `(${applyLineHeightsImpl.toString()})(document,${JSON.stringify(FONT_LINE_RATIOS)},` +
  `${DEFAULT_LINE_RATIO},${lineHeightFor.toString()},${measureFontRatio.toString()});`;

/**
 * Paragraf sonu işareti de satırda yer ister: UYAP son kelimeyi ancak ardında
 * 1 pt kalıyorsa o satıra koyar (UDF_EDITOR.md §23). U+2060 işareti kelimeden
 * ayrılmaz; boş satırla biten paragrafta yeni satır açmasın diye çizilmez.
 * `data-split`: sayfa sonunda bölünen paragrafın ilk parçası, sonu değildir.
 */
export const PARAGRAPH_END_CSS =
  "p:not([data-split],:has(> br:last-child))::after{content:'\\2060';font-size:0;line-height:0;padding-right:1pt}";
