import { UYAP_LINE_HEIGHT_SCRIPT } from '../utils/line-height';
import { UYAP_WORD_WRAP_SCRIPT } from '../utils/word-wrap';

/**
 * UDF tab durakları (`TabSet`) → HTML.
 *
 * UDF `TabSet` mutlak durakları (pt) ve UYAP'ın varsayılan 72pt (1 inç) sekme
 * ızgarası HTML/CSS ile tek başına ifade edilemez (`tab-size` yalnız tek
 * karakter genişliği verir; tarayıcı varsayılanı 8 karakterdir). Bu yüzden:
 *
 * 1. Renderer, `TabSet` duraklarını `data-tab-stops="36,105"` olarak taşır.
 * 2. Tarayıcıda küçük bir betik her sekmenin genişliğini hedef durağa (veya
 *    `TabSet` yoksa 72pt ızgarasına) göre ölçüp ayarlar (`.udf-tab` span'i
 *    `inline-block` genişliği). Ham `\t` metinleri önce `.udf-tab`'a sarılır.
 *
 * `TabSet` olmayan paragraflarda ham `\t` yoksa dokunulmaz.
 */

/**
 * Durak listesini sayıya çözer (pt).
 *
 * Toleranslıdır: virgül **veya** boşluk ayırıcı, `pt` soneki ve `TabSet`
 * üçlüsü (`36.0:0:0`) kabul edilir. Geçersiz/≤0 değerler atlanır, sıralanır.
 *
 * @example
 * parseTabStopList('70.87pt 212.6pt') // [70.87, 212.6]
 */
export function parseTabStopList(value: string | null | undefined): number[] {
  if (!value) return [];
  return String(value)
    .split(/[\s,]+/)
    .map((token) => Number.parseFloat(token))
    .filter((pt) => Number.isFinite(pt) && pt > 0)
    .sort((a, b) => a - b);
}

/** `"36.0:0:0,105.0:0:0"` → `[36, 105]` (pt). Geçersiz parçalar atlanır. */
export function parseTabStops(value: string | null | undefined): number[] {
  return parseTabStopList(value);
}

/**
 * UDF `TabSet` girdisi — tam üçlü (`konum:hiza:dolgu`).
 *
 * Kabul edilen yazımlar:
 * - `"221.0:0:0"` → `{ pos: 221, align: 'left' }`
 * - `"221"`       → `{ pos: 221, align: 'left' }` (kısa yazım; DOCX yolu bunu
 *   `data-tab-stops` attribute'undan alır)
 *
 * `pos`pt cinsindendir; metin alanının sol kenarından ölçülür (UDF ve Word
 * aynı referansı kullanır — sol kenar boşluğu hesaba katılmaz).
 *
 * Girdi biçimleri: `pos` · `pos:align` · `pos:align:leader`; ayırıcı virgül
 * **veya** boşluk (`"36,105"`, `"70.87pt 212.6pt"` — `pt` yok sayılır). Editör
 * HTML'i `tab-stops` stilini virgüllü de yazabildiği için ikisi de kabul edilir.
 */
export interface UdfTabStop {
  /** Durak konumu (pt). */
  pos: number;
  /** Hizalama; UDF (Java `TabStop`) 0 left, 1 right, 2 center, 4 decimal. Varsayılan `left`. */
  align: 'left' | 'center' | 'right' | 'decimal';
  /** Dolgu karakteri; UDF `1..3` → dot/hyphen/underscore. Yoksa dolgu yok. */
  leader?: 'dot' | 'hyphen' | 'underscore';
}

/**
 * Word/OOXML tab durağı (`w:tab`).
 *
 * `pos` **twip** (1/20 pt) cinsindendir ve `w:pos` doğrudan bu değeri alır.
 */
export interface WordTabStop {
  /** `w:pos`: metin alanının sol kenarından twip. */
  pos: number;
  /** `w:val`: hizalama. */
  val: UdfTabStop['align'];
  /** `w:leader`: dolgu; `none` yazılmaz. */
  leader?: UdfTabStop['leader'];
}

const ALIGNMENTS: Record<number, UdfTabStop['align']> = {
  0: 'left',
  1: 'right',
  2: 'center',
  4: 'decimal',
};

const LEADERS: Record<number, NonNullable<UdfTabStop['leader']>> = {
  1: 'dot',
  2: 'hyphen',
  3: 'underscore',
};

/** 1 pt = 20 twip. */
export const TWIPS_PER_PT = 20;

/**
 * `TabSet` değerini tam duraklara çözer (pt).
 *
 * Geçersiz girdi (boş, `NaN`, `pos <= 0`) atlanır; sonuç konuma göre artan
 * sıralanır. Bilinmeyen `align`/`leader` kodları varsayılana düşer
 * (`left`, dolgu yok).
 *
 * @example
 * parseTabStopsFull('221.0:0:0') // [{ pos: 221, align: 'left' }]
 */
export function parseTabStopsFull(value: string | null | undefined): UdfTabStop[] {
  if (!value) return [];
  const stops: UdfTabStop[] = [];
  for (const entry of value.split(/[\s,]+/)) {
    const [posPart, alignPart, leaderPart] = entry.split(':');
    const pos = Number.parseFloat(posPart ?? '');
    if (!Number.isFinite(pos) || pos <= 0) continue;
    const stop: UdfTabStop = {
      pos,
      align: ALIGNMENTS[Number.parseInt(alignPart ?? '0', 10)] ?? 'left',
    };
    const leader = LEADERS[Number.parseInt(leaderPart ?? '0', 10)];
    if (leader) stop.leader = leader;
    stops.push(stop);
  }
  return stops.sort((a, b) => a.pos - b.pos);
}

/**
 * UDF `TabSet` → OOXML `w:tab` durakları (twip).
 *
 * Yalnız **eşleme** yapar; DOCX üretimi/zip yaması çağıranın işidir (bkz.
 * `docs/Docs.md` — DOCX tesisatı uygulama katmanında). Böylece kütüphane
 * UDF↔HTML sınırında kalır, `@turbodocx/html-to-docx` bağımlılığı dışarıda
 * tutulur.
 *
 * @example
 * tabSetToWordTabStops('221.0:0:0') // [{ pos: 4420, val: 'left' }]
 */
export function tabSetToWordTabStops(value: string | null | undefined): WordTabStop[] {
  return parseTabStopsFull(value).map((stop) => {
    const mapped: WordTabStop = {
      pos: Math.round(stop.pos * TWIPS_PER_PT),
      val: stop.align,
    };
    if (stop.leader) mapped.leader = stop.leader;
    return mapped;
  });
}

/**
 * Bütün durakları `offsetPt` kadar kaydırır; hiza ve dolgu olduğu gibi kalır.
 *
 * @example
 * shiftTabStops('36.0:0:0,105.0:2:0', 40) // '76:0:0,145:2:0'
 */
export function shiftTabStops(value: string, offsetPt: number): string {
  if (!offsetPt) return value;
  return value
    .split(/[\s,]+/)
    .map((stop) => /^([\d.]+)(?:pt)?(.*)$/.exec(stop))
    .filter((match): match is RegExpExecArray => match !== null)
    .map(([, position, rest]) => ({
      position: Math.round((Number.parseFloat(position) + offsetPt) * 1e4) / 1e4,
      rest,
    }))
    .filter(({ position }) => position > 0)
    .map(({ position, rest }) => `${position}${rest}`)
    .join(',');
}

/** 1 pt = 96/72 CSS px. */
export const PT_TO_PX = 96 / 72;

/**
 * Sekmeleri hedef duraklara oturtan tarayıcı betiği.
 *
 * `p[data-tab-stops]` içindeki `.udf-tab` span'lerinin sol kenarı ölçülür ve
 * bir sonraki durağa kadar olan fark `inline-block` genişliği olarak yazılır.
 * Böylece `:` ile ayrılmış kolonlar UDF'deki gibi hizalanır.
 */
/**
 * Sekmeleri hedef duraklara oturtan **gerçek** DOM fonksiyonu.
 *
 * Hem tarayıcı tarafında (editör) doğrudan çağrılır hem de aşağıdaki betik
 * dizesine serileştirilir. Kendi kendine yeter: dış değişken kullanmaz.
 */
function expandUdfTabStopsImpl(root: any): void {
  const PT = 96 / 72;
  // UYAP Doküman Editörü (Java Swing `TabSet`) varsayılan sekme durağı
  // 72pt = 1 inçtir (UYAP PDF ölçümü: baştaki `\t` sonrası metin sayfa sol
  // kenarından 72pt, `:` sütunları 144/216pt = 72pt katları). UYAP belgeleri
  // `TabSet`/`<tab/>` yazmadan CDATA'da ham `\t` taşır; tarayıcının `tab-size`
  // varsayılanı (8 karakter) UYAP hizasını bozar.
  const DEFAULT_TAB_STOP = 72 * PT;
  const LAST_TAB_ADVANCE = 5 * PT;
  const BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, li, td, th';

  /**
   * Durakları okur (px): `data-tab-stops="70.87,212.6:2:0"` **veya**
   * `style="tab-stops: 70.87pt 212.6pt"`. Ayırıcı virgül ya da boşluktur; hiza
   * UYAP'ınkidir (1 sağ, 2 orta, 4 ondalık).
   */
  function readStops(paragraph: any): { at: number; align: number }[] {
    const attribute = paragraph.getAttribute('data-tab-stops') || '';
    const inline =
      (paragraph.style && paragraph.style.getPropertyValue
        ? paragraph.style.getPropertyValue('tab-stops')
        : '') || '';
    const raw = attribute || inline;
    if (!raw) return [];
    return String(raw)
      .split(/[\s,]+/)
      .map(function (value: any) {
        const parts = value.split(':');
        return { at: parseFloat(parts[0]) * PT, align: parseInt(parts[1], 10) || 0 };
      })
      .filter(function (stop: any) {
        return isFinite(stop.at) && stop.at > 0;
      })
      .sort(function (a: any, b: any) {
        return a.at - b.at;
      });
  }

  /**
   * Sekmeden sonraki sekmeye (ya da satır sonuna) kadar olan yazının eni (px,
   * küçültülmemiş). Ondalık hizada ilk nokta ya da virgülde durur.
   */
  function widthAfter(paragraph: any, tab: any, scale: number, decimal: boolean): number {
    const doc = paragraph.ownerDocument;
    const walker = doc.createTreeWalker(paragraph, 5 /* öğe + metin */);
    walker.currentNode = tab;
    let width = 0;
    let node: any = walker.nextNode();
    while (node) {
      if (node.nodeType === 1) {
        if (node.tagName === 'BR' || (node.classList && node.classList.contains('udf-tab'))) break;
        if (node.tagName === 'IMG') width += node.getBoundingClientRect().width;
      } else if (!tab.contains(node)) {
        const stop = decimal ? node.nodeValue.search(/[.,]/) : -1;
        const range = doc.createRange();
        range.setStart(node, 0);
        range.setEnd(node, stop < 0 ? node.nodeValue.length : stop);
        const rects = range.getClientRects();
        for (let r = 0; r < rects.length; r += 1) width += rects[r].width;
        if (stop >= 0) break;
      }
      node = walker.nextNode();
    }
    return width / scale;
  }

  function wrapRawTabs(paragraph: any): void {
    const doc = paragraph.ownerDocument;
    const walker = doc.createTreeWalker(paragraph, 4 /* SHOW_TEXT */);
    const textNodes: any[] = [];
    let node: any;
    while ((node = walker.nextNode())) {
      const value = node.nodeValue;
      const parent = node.parentNode;
      if (parent && parent.classList && parent.classList.contains('udf-tab')) continue;
      if (value && value.indexOf('	') !== -1) textNodes.push(node);
    }
    for (let n = 0; n < textNodes.length; n += 1) {
      const current = textNodes[n];
      const parts = (current.nodeValue ?? '').split('	');
      const fragment = doc.createDocumentFragment();
      for (let part = 0; part < parts.length; part += 1) {
        if (part > 0) {
          const span = doc.createElement('span');
          span.className = 'udf-tab';
          span.appendChild(doc.createTextNode('	'));
          fragment.appendChild(span);
        }
        if (parts[part]) fragment.appendChild(doc.createTextNode(parts[part]));
      }
      current.parentNode?.replaceChild(fragment, current);
    }
  }
  function apply(paragraph: any): void {
    const stops = readStops(paragraph);
    wrapRawTabs(paragraph);
    const tabs = paragraph.querySelectorAll('.udf-tab');
    const hasDefaultGrid = stops.length === 0;
    if (hasDefaultGrid && tabs.length === 0) return;
    const box = paragraph.getBoundingClientRect();
    const base = box.left;
    // Editör sayfayı `transform: scale()` ile küçültebilir: ölçüm küçültülmüş,
    // yazılan genişlik küçültülmemiş pikseldir. Ölçüm orana bölünür.
    const scale =
      paragraph.offsetWidth > 0 && box.width > 0 ? box.width / paragraph.offsetWidth : 1;
    const style = paragraph.ownerDocument.defaultView?.getComputedStyle(paragraph);
    // Duraklar metin alanının sol kenarından ölçülür (Word `w:pos`); paragrafın
    // kendi `margin-left` girintisi referansı kaydırmaz. `box.left` border
    // kutusudur; metin alanına dönmek için girinti eklenir.
    const marginLeft = parseFloat(style?.marginLeft || '0') || 0;
    const lineEnd = box.width / scale + marginLeft;
    // Durak yoksa UYAP ızgarayı paragrafın girintisinden başlatır; asılı
    // girintide bu, ilk satırın yeridir.
    const textIndent = parseFloat(style?.textIndent || '0') || 0;
    const gridStart =
      textIndent < 0 && marginLeft + textIndent > -0.5 ? marginLeft + textIndent : marginLeft;
    const startOf = function (tab: any): number {
      return (tab.getBoundingClientRect().left - base) / scale + marginLeft;
    };
    /** Verilen konumdan sonraki ilk durak (px); durak kalmadıysa `null`. */
    const nextStop = function (start: number): { at: number; align: number } | null {
      if (hasDefaultGrid) {
        // Izgaranın solunda başlayan sekme de ilk durağa gider.
        const steps = Math.max(0, Math.floor((start - gridStart + 0.5) / DEFAULT_TAB_STOP));
        return { at: gridStart + (steps + 1) * DEFAULT_TAB_STOP, align: 0 };
      }
      for (let s = 0; s < stops.length; s += 1) {
        if (stops[s].at > start + 0.5) return stops[s];
      }
      return null;
    };
    /** Sekmenin biteceği yer (px): sağa ve ortaya hizalı durak ardındaki yazıya göre kayar. */
    const targetOf = function (tab: any, start: number): number {
      const stop = nextStop(start);
      // Son durağı geçen sekme UYAP'ta 5 punto ilerler.
      if (!stop) return start + LAST_TAB_ADVANCE;
      if (stop.align !== 1 && stop.align !== 2 && stop.align !== 4) return stop.at;
      const width = widthAfter(paragraph, tab, scale, stop.align === 4);
      return Math.max(start, stop.at - (stop.align === 2 ? width / 2 : width));
    };
    // Sekme, satır yaslanmadan ya da ortalanmadan önceki yerinden ölçülür (UYAP
    // gibi); yaslamanın açtığı boşluklar onu yanlış durağa ya da alt satıra atar.
    const aligned = /justify|center|right|end/.test(style?.textAlign || '');
    const align = aligned ? paragraph.style.textAlign : '';
    const alignLast = aligned ? paragraph.style.textAlignLast : '';
    if (aligned) {
      paragraph.style.textAlign = 'left';
      paragraph.style.textAlignLast = 'auto';
    }
    for (let t = 0; t < tabs.length; t += 1) {
      const tab = tabs[t];
      // Önceki ölçümden kalan genişlik sekmeyi alt satırda tutmasın.
      tab.style.display = 'inline-block';
      tab.style.width = '0px';
      let start = startOf(tab);
      let target = targetOf(tab, start);
      if (target > lineEnd) {
        // Durağı satıra sığmayan sekme alt satıra geçer ve oradan ölçülür.
        tab.style.width = target - start + 'px';
        const wrapped = startOf(tab);
        if (wrapped < start) {
          start = wrapped;
          target = targetOf(tab, wrapped);
        }
      }
      tab.style.width = Math.max(0, target - start) + 'px';
      tab.style.whiteSpace = 'pre';
    }
    if (aligned) {
      paragraph.style.textAlign = align;
      paragraph.style.textAlignLast = alignLast;
    }
  }
  const paragraphs = root.querySelectorAll(
    '[data-tab-stops], [style*="tab-stops"], ' + BLOCK_SELECTOR,
  );
  for (let i = 0; i < paragraphs.length; i += 1) {
    const paragraph = paragraphs[i];
    // Kapsayıcı blok (ör. `li`/`td`) içinde gerçek paragraf varsa yalnız en
    // içteki işlenir; aksi hâlde sekmeler iki kez ölçülür.
    if (paragraph.querySelector && paragraph.querySelector(BLOCK_SELECTOR)) continue;
    apply(paragraph);
  }
}

/** Editör/tarayıcı tarafında doğrudan çağrılabilir (ölçüp genişlik yazar). */
export function expandUdfTabStops(root?: any): void {
  expandUdfTabStopsImpl(root ?? (globalThis as any).document);
}

/**
 * Aynı davranışın kendi kendine yeten betik sürümü (HTML'e gömülür); satır
 * yüksekliğini ve satır bölmeyi de UYAP'ınkine getirir (`line-height.ts`,
 * `word-wrap.ts`).
 * `document.readyState` hazırsa hemen, değilse DOMContentLoaded'da çalışır.
 */
const TAB_STOP_RERUN =
  UYAP_WORD_WRAP_SCRIPT +
  UYAP_LINE_HEIGHT_SCRIPT +
  '(' +
  expandUdfTabStopsImpl.toString() +
  ')(document);';

export const UDF_TAB_STOP_SCRIPT =
  TAB_STOP_RERUN +
  'if(document.readyState==="loading"){document.addEventListener("DOMContentLoaded",function(){' +
  TAB_STOP_RERUN +
  '});}' +
  '(function(){var view=document.defaultView||window;if(view&&view.addEventListener){' +
  'var align=function(){' +
  TAB_STOP_RERUN +
  '};view.addEventListener("load",align);view.addEventListener("resize",align);}})();';

/** Betiği HTML'e gömer (kendi ürettiğimiz belgeler; dış girdi yok). */
export function injectTabStopScript(html: string): string {
  if (html.includes('data-udf-tab-stop-script')) return html;
  const tag = `<script data-udf-tab-stop-script>${UDF_TAB_STOP_SCRIPT}</script>`;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${tag}</body>`) : `${html}${tag}`;
}
