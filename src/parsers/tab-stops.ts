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
 * UDF `TabSet` girdisi — tam üçlü (`konum:yalnızca:yalnızca`).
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
  /** Hizalama; UDF `0..3` → left/center/right/decimal. Varsayılan `left`. */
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
  1: 'center',
  2: 'right',
  3: 'decimal',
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
  const BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, li, td, th';

  /**
   * Durakları okur (pt): `data-tab-stops="70.87,212.6"` **veya**
   * `style="tab-stops: 70.87pt 212.6pt"`. Her iki ayırıcı (`virgül/boşluk`) ve
   * `pt` soneki kabul edilir; tüm duraklar kullanılır.
   */
  function readStops(paragraph: any): any[] {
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
        return parseFloat(value);
      })
      .filter(function (value: any) {
        return isFinite(value) && value > 0;
      })
      .sort(function (a: any, b: any) {
        return a - b;
      });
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
    // UDF `TabSet` (Word `w:pos`) metin alanının sol kenarından ölçülür;
    // paragrafın kendi `margin-left` girintisi referansı kaydırmaz. `box.left`
    // border kutusudur; margin-box soluna (metin alanı) dönmek için girinti
    // eklenir. `padding`/`border` içeride kaldığı için çıkarılmaz.
    const marginLeft = parseFloat(style?.marginLeft || '0') || 0;
    for (let t = 0; t < tabs.length; t += 1) {
      const tab = tabs[t];
      const start = (tab.getBoundingClientRect().left - base) / scale + marginLeft;
      let target = -1;
      if (hasDefaultGrid) {
        // Varsayılan 72pt (1 inç) ızgarası: başlangıçtan büyük ilk kat.
        target = (Math.floor((start + 0.5) / DEFAULT_TAB_STOP) + 1) * DEFAULT_TAB_STOP;
      } else {
        for (let s = 0; s < stops.length; s += 1) {
          const candidate = stops[s] * PT;
          if (candidate > start + 0.5) {
            target = candidate;
            break;
          }
        }
      }
      if (target < 0) {
        // Son durağı taşan etiket (font genişliği farkı): varsayılan 8 boşlukluk
        // taba düşmek yerine tek boşluk kadar ilerle → değer `:` yanında kalır.
        tab.style.display = 'inline-block';
        tab.style.width = '0.28em';
        tab.style.whiteSpace = 'pre';
        continue;
      }
      tab.style.display = 'inline-block';
      tab.style.width = Math.max(0, target - start) + 'px';
      tab.style.whiteSpace = 'pre';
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
 * Aynı davranışın kendi kendine yeten betik sürümü (HTML'e gömülür).
 * `document.readyState` hazırsa hemen, değilse DOMContentLoaded'da çalışır.
 */
const TAB_STOP_RERUN = '(' + expandUdfTabStopsImpl.toString() + ')(document);';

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
