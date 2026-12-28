/**
 * Başlık ölçüleri. UYAP'ın hazır stil dosyası başlık adını taşımaz; punto,
 * kalınlık ve boşluk UDF'ye değer olarak yazılır (UDF_EDITOR.md §24).
 */
const HEADINGS = [
  { tag: 'h1', size: 16, after: 8 },
  { tag: 'h2', size: 14, after: 8 },
  { tag: 'h3', size: 13, after: 6 },
  { tag: 'h4', size: 12, after: 6 },
  { tag: 'h5', size: 11, after: 6 },
  { tag: 'h6', size: 10, after: 6 },
] as const;

/** Başlık düzeyi (1–6) → punto. */
export const HEADING_SIZES_PT: Readonly<Record<number, number>> = Object.fromEntries(
  HEADINGS.map(({ size }, index) => [index + 1, size]),
);

/** Başlık etiketlerinin stil varsayılanları (HTML okuyucusu). */
export const HEADING_STYLES: Record<string, Record<string, string>> = Object.fromEntries(
  HEADINGS.map(({ tag, size, after }) => [
    tag,
    { 'font-size': `${size}pt`, 'font-weight': 'bold', 'margin-bottom': `${after}pt` },
  ]),
);

/** Aynı ölçüler, PDF ve önizleme CSS'i olarak. */
export const HEADING_CSS = HEADINGS.map(
  ({ tag, size, after }) =>
    `${tag} { font-size: ${size}pt; font-weight: bold; margin: 0 0 ${after}pt; }`,
).join('\n');
