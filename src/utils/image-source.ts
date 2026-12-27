/**
 * Resim verisi yardımcıları (docs/UDF_EDITOR.md §15).
 *
 * UYAP Doküman Editörü `imageData` base64'ünü satırlara bölerek yazar; veri
 * her girişte boşluksuz hâle getirilir ve UDF'e yalnız geçerli base64 yazılır
 * (geçersiz `imageData` UYAP'ta "Dosya açılamadı" hatası verir).
 */
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Base64 metnindeki boşluk ve satır sonlarını siler. */
export function compactBase64(value: string): string {
  return value.replace(/\s+/g, '');
}

/** `data:image/...` adresindeki boşluk ve satır sonlarını siler; başka adrese dokunmaz. */
export function compactImageSource(src: string): string {
  const trimmed = src.trim();
  return /^data:image\//i.test(trimmed) ? compactBase64(trimmed) : trimmed;
}

/** `data:image/...;base64,` adresinin ham base64 verisi; geçerli değilse `null`. */
export function imageDataOf(src: string): string | null {
  const match = /^data:image\/[^,]*;base64,/i.exec(src.trim());
  if (!match) return null;
  const data = compactBase64(src.trim().slice(match[0].length));
  return BASE64.test(data) ? data : null;
}

/** Resim UDF'e gömülebilir mi? (uzak adres, `#` ve boş veri gömülemez) */
export function isEmbeddableImageSource(src: string): boolean {
  return imageDataOf(src) !== null;
}
