/**
 * Ölçü birimleri ve sayfa kenar boşlukları.
 *
 * **Tek kural:** bu kütüphanenin genel girişlerinde kenar boşlukları **cm**
 * cinsindendir (`CmMargins`). pt/twip dönüşümü burada yapılır; uygulama
 * katmanı dönüşüm yapmaz.
 */

/** Santimetre cinsinden sayfa kenar boşlukları. */
export interface CmMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** 1 cm = 72/2.54 pt (≈ 28.3465 pt). */
export const CM_TO_PT = 72 / 2.54;

/** 1 pt = 20 twip (OOXML `w:pos` birimi). */
export const PT_TO_TWIP = 20;

/** A4 için varsayılan kenar boşlukları (cm) — 2.5 üst/alt, 1.5 sol/sağ. */
export const DEFAULT_A4_MARGINS: CmMargins = {
  top: 2.5,
  right: 1.5,
  bottom: 2.5,
  left: 1.5,
};

/** cm → pt. */
export function cmToPt(value: number): number {
  return value * CM_TO_PT;
}

/** cm → twip (OOXML). Tam sayıya yuvarlanır. */
export function cmToTwip(value: number): number {
  return Math.round(value * CM_TO_PT * PT_TO_TWIP);
}

/** Bir kenar boşluğu kümesini twip'e çevirir (DOCX marjları). */
export function marginsToTwip(margins: CmMargins): CmMargins {
  return {
    top: cmToTwip(margins.top),
    right: cmToTwip(margins.right),
    bottom: cmToTwip(margins.bottom),
    left: cmToTwip(margins.left),
  };
}

/**
 * Bir kenar boşluğu kümesini pt'e çevirir (UDF `pageFormat`).
 *
 * UYAP puntoyu aşağı yuvarlar: 80 pt yerine 79,99 yazılırsa sayfaya bir punto
 * daha sığar. İki ondalığa yuvarlamak dosyadan okunan sayıyı geri verir.
 */
export function marginsToPt(margins: CmMargins): CmMargins {
  const toPt = (cm: number) => Math.round(cmToPt(cm) * 100) / 100;
  return {
    top: toPt(margins.top),
    right: toPt(margins.right),
    bottom: toPt(margins.bottom),
    left: toPt(margins.left),
  };
}

/**
 * Kenar boşluğu pt → cm: puntoyu değiştirmiyorsa iki, değiştiriyorsa dört ondalık.
 *
 * @example
 * marginPtToCm(85.04) // 3
 * marginPtToCm(80) // 2.8222
 */
export function marginPtToCm(pt: number): number {
  const cm = pt / CM_TO_PT;
  const short = Math.round(cm * 100) / 100;
  return Math.abs(cmToPt(short) - pt) < 0.02 ? short : Math.round(cm * 1e4) / 1e4;
}

/** UDF `pageFormat` (pt) → cm. */
export function udfMarginsCm(format: {
  topMargin: number;
  rightMargin: number;
  bottomMargin: number;
  leftMargin: number;
}): CmMargins {
  return {
    top: marginPtToCm(format.topMargin),
    right: marginPtToCm(format.rightMargin),
    bottom: marginPtToCm(format.bottomMargin),
    left: marginPtToCm(format.leftMargin),
  };
}

/** A4'ün eni (pt). */
export const A4_WIDTH_PT = cmToPt(21);
/** A4'ün boyu (pt); yatay sayfanın enidir. */
export const A4_HEIGHT_PT = cmToPt(29.7);

/**
 * Yatay sayfada dosyadaki kenar boşlukları kâğıtla birlikte döner: UYAP dikey
 * kâğıdın sol boşluğunu üste, üst boşluğunu sağa koyar (`paperOrientation="0"`).
 */
export function landscapeMarginsFromFile(file: CmMargins): CmMargins {
  return { top: file.left, right: file.top, bottom: file.right, left: file.bottom };
}

/** `landscapeMarginsFromFile`'ın tersi: ekrandaki boşluklar → dosyadaki alanlar. */
export function landscapeMarginsToFile(visual: CmMargins): CmMargins {
  return { top: visual.right, right: visual.bottom, bottom: visual.left, left: visual.top };
}

/**
 * UYAP'ın yan boşlukları (pt): yazı tam puntodan başlar, yazı alanının eni bir
 * üst tam sayıya yuvarlanır (42,525 pt boşlukta 510,2 değil 511 pt). Bir
 * puntonun altındaki fark bazı satırları başka kelimeden böler.
 *
 * @example
 * uyapSideMargins(42.525, 42.525) // { left: 43, right: 41.28 }
 */
export function uyapSideMargins(
  leftPt: number,
  rightPt: number,
  pageWidthPt = A4_WIDTH_PT,
): { left: number; right: number } {
  const left = Math.round(leftPt);
  const width = Math.ceil(pageWidthPt - leftPt - rightPt - 1e-3);
  return { left, right: Math.max(0, Math.round((pageWidthPt - left - width) * 100) / 100) };
}
