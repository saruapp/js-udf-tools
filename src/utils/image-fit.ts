/**
 * UYAP yazı alanına sığmayan resmi, oranını koruyarak küçük çizer; dosyadaki
 * ölçüyü değiştirmez (UDF_EDITOR.md §24).
 */

/** Resmin satırında altta kalan pay (pt); yüksek resim buna göre küçülür. */
export const IMAGE_LINE_PT = 12;

export interface BoxSize {
  width: number;
  height: number;
}

/** Resim ölçüsünü yazı alanına indirir (hepsi pt); sığan resim aynen döner. */
export function fitImage(size: BoxSize, area: BoxSize): BoxSize {
  const scale = Math.min(1, area.width / size.width, (area.height - IMAGE_LINE_PT) / size.height);
  if (!(scale > 0 && scale < 1)) return size;
  return { width: size.width * scale, height: size.height * scale };
}
