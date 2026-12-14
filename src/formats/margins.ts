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

/** Bir kenar boşluğu kümesini pt'e çevirir (UDF `pageFormat`). */
export function marginsToPt(margins: CmMargins): CmMargins {
  return {
    top: cmToPt(margins.top),
    right: cmToPt(margins.right),
    bottom: cmToPt(margins.bottom),
    left: cmToPt(margins.left),
  };
}

/** UDF `pageFormat` (pt) → cm, 2 ondalık. */
export function udfMarginsCm(format: {
  topMargin: number;
  rightMargin: number;
  bottomMargin: number;
  leftMargin: number;
}): CmMargins {
  const toCm = (pt: number) => Math.round(((pt * 2.54) / 72) * 100) / 100;
  return {
    top: toCm(format.topMargin),
    right: toCm(format.rightMargin),
    bottom: toCm(format.bottomMargin),
    left: toCm(format.leftMargin),
  };
}
