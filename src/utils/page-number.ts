/**
 * Üst/alt bilgideki sayfa numarası.
 *
 * UYAP numarayı `<header>`/`<footer>` özniteliklerinde tutar, yazının içinde
 * değil:
 *
 * `pageNumber-spec="BSP32_2088" pageNumber-seperator="/" pageNumber-foreStr=""`
 *
 * `BSP32_` ardındaki sayı bit toplamıdır (UYAP 5.4.20'de tek tek denenerek
 * ölçüldü): 4 üst bilgi, 8 alt bilgi, 16 sol, 32 orta, 64 sağ, 2048 toplam sayfa
 * sayısı, 4096 ilk sayfada gösterme. Çizgi bitleri (32768 sol, 65536 üst)
 * çizilmez, ama öznitelikler olduğu gibi taşındığı için kayıtta korunur.
 */

/** UDF öznitelikleri, dosyadaki adlarıyla (`pageNumber-spec`, …). */
export type UDFPageNumber = Record<string, string>;

export type PageNumberAlign = 'left' | 'center' | 'right';

const LEFT = 16;
const CENTER = 32;
const TOTAL = 2048;
const NOT_ON_FIRST = 4096;
const ATTRIBUTE_NAME = /^(?:pageNumber-[\w-]+|color-boundary)$/;

/** Sayfa numarasının ekrana yazılacak hâli. */
export interface PageNumberView {
  text: string;
  align: PageNumberAlign;
  family: string;
  sizePt: number;
  bold: boolean;
  italic: boolean;
  /** `#rrggbb` */
  color: string;
}

/** Yalnız sayfa numarası özniteliklerini alır; `pageNumber-spec` yoksa tanımsız. */
export function pickPageNumber(
  attributes: Iterable<readonly [string, unknown]>,
): UDFPageNumber | undefined {
  const picked: UDFPageNumber = {};
  for (const [name, value] of attributes) {
    if (ATTRIBUTE_NAME.test(name) && typeof value === 'string') picked[name] = value;
  }
  return picked['pageNumber-spec'] ? picked : undefined;
}

/** `data-page-number` değeri (JSON) → öznitelikler; okunamayan değer yok sayılır. */
export function parsePageNumber(value: string | null | undefined): UDFPageNumber | undefined {
  if (!value) return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== 'object' || parsed === null) return undefined;
    return pickPageNumber(Object.entries(parsed));
  } catch {
    return undefined;
  }
}

/** Yeni sayfa numarası, UYAP'ın kendi yazdığı özniteliklerle. */
export function createPageNumber(
  kind: 'header' | 'footer',
  align: PageNumberAlign,
  options: { total?: boolean } = {},
): UDFPageNumber {
  const alignBit = { left: LEFT, center: CENTER, right: 64 }[align];
  const spec = (kind === 'header' ? 4 : 8) + alignBit + (options.total === false ? 0 : TOTAL);
  return {
    'pageNumber-spec': `BSP32_${spec}`,
    'pageNumber-seperator': '/',
    'pageNumber-fontBold': 'false',
    'pageNumber-fontItalic': 'false',
    'pageNumber-fontFace': 'Arial',
    'pageNumber-fontSize': '9',
    'pageNumber-color': '-16777216',
    'pageNumber-foreStr': '',
    'pageNumber-pageStartNumStr': '',
  };
}

/**
 * Bir sayfada görünen numara; o sayfada numara yoksa `null`.
 *
 * Başlangıç numarası yalnız sayfa numarasını kaydırır, toplam sayfa sayısı
 * değişmez (UYAP 5'ten başlatılan üç sayfalık belgeye `5/3` yazar).
 *
 * @param page sayfanın sırası (1'den başlar)
 */
export function pageNumberView(
  attributes: UDFPageNumber | undefined,
  page: number,
  total: number,
): PageNumberView | null {
  const spec = Number(/^BSP32_(\d+)$/.exec(attributes?.['pageNumber-spec'] ?? '')?.[1]);
  if (!attributes || !Number.isFinite(spec)) return null;
  if (page === 1 && spec & NOT_ON_FIRST) return null;

  const start = Number.parseInt(attributes['pageNumber-pageStartNumStr'] ?? '', 10);
  const number = page + (Number.isFinite(start) ? start - 1 : 0);
  const suffix = spec & TOTAL ? `${attributes['pageNumber-seperator'] ?? '/'}${total}` : '';
  const color = Number.parseInt(attributes['pageNumber-color'] ?? '', 10);
  const size = Number.parseFloat(attributes['pageNumber-fontSize'] ?? '');
  return {
    text: `${attributes['pageNumber-foreStr'] ?? ''}${number}${suffix}`,
    align: spec & LEFT ? 'left' : spec & CENTER ? 'center' : 'right',
    family: attributes['pageNumber-fontFace'] || 'Arial',
    sizePt: size > 0 ? size : 11,
    bold: attributes['pageNumber-fontBold'] === 'true',
    italic: attributes['pageNumber-fontItalic'] === 'true',
    color: `#${((Number.isFinite(color) ? color : 0) >>> 0).toString(16).padStart(8, '0').slice(-6)}`,
  };
}

/** Yazının taban çizgisi satır ortasının bu kadar altındadır (punto çarpanı). */
const BASELINE_FROM_CENTER = 0.3465;
/** UYAP alt bilgideki numarayı alt bilginin dibinden 4 pt yukarı yazar. */
const FOOTER_BASELINE = 4;

/**
 * Numaranın üst/alt bilgi kutusundaki yeri ve yazı biçimi (satır içi CSS).
 *
 * Kutu `position: relative` olmalıdır; üst bilgi kâğıdın üstünden, alt bilgi
 * altından 20 pt içeride durur. UYAP üstte yazının tepesini üst bilginin tepesine
 * koyar, altta taban çizgisini sabit tutar.
 */
export function pageNumberCss(kind: 'header' | 'footer', view: PageNumberView): string {
  const hasDescender = /[gjpqyçğşQ,;()[\]]/.test(view.text);
  const inkHeight = view.sizePt * (hasDescender ? 0.93 : 0.73);
  const middle = view.sizePt * BASELINE_FROM_CENTER;
  const place =
    kind === 'header'
      ? `top:${round(Math.ceil(inkHeight) - middle)}pt`
      : `bottom:${round(FOOTER_BASELINE + middle)}pt`;
  const family = view.family.replace(/[^\p{L}\p{N} _-]/gu, '');
  return [
    'position:absolute',
    'left:0',
    'right:1.5pt',
    place,
    'height:0',
    'margin:0',
    'line-height:0',
    'white-space:pre',
    `text-align:${view.align}`,
    `font-family:${family},Arial,sans-serif`,
    `font-size:${view.sizePt}pt`,
    `font-weight:${view.bold ? 'bold' : 'normal'}`,
    `font-style:${view.italic ? 'italic' : 'normal'}`,
    `color:${view.color}`,
  ].join(';');
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
