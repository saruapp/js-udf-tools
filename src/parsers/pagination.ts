import type { UDFProperties } from '../models/UDFProperties';
import type {
  UDFElement,
  UDFFooter,
  UDFHeader,
  UDFImage,
  UDFParagraph,
  UDFTable,
} from '../models/UDFElements';
import { decorationBlocks, pageBreakText, paragraphContents } from '../models/UDFElements';
import type { ParsedUdfDocument } from './UDFParser';
import { uyapLineHeightPt } from '../utils/line-height';

/**
 * Deterministic page-splitting model for `renderUdfHtml` (docs/Docs.md —
 * Rev 2026-12-13).
 *
 * The viewer has no browser/DOM layout engine, so heights are *estimated*
 * from the UDF model: text length × average glyph width, paragraph spacing,
 * line spacing, tables and image sizes. The goal is a stable A4 page count for
 * on-screen reading — not typographic precision. PDF/DOCX pagination is left
 * to Chromium/Word; explicit `<page-break>` elements are always honoured.
 */

/** Ortalama karakter genişliği / punto (serif varsayımı). */
const CHAR_WIDTH_RATIO = 0.5;
const DEFAULT_FONT_SIZE = 12;
/** Varsayılan satır aralığı — `renderUdfHtml` ile aynı (tek satır, 1.0). */
const DEFAULT_LINE_SPACING = 1;
/** Tablo hücresi dolgusu (2pt üst + 2pt alt). */
const CELL_PADDING = 4;
/** Sekme karakterinin yaklaşık genişliği (punto çarpanı). */
const TAB_WIDTH_RATIO = 2;

const PAGE_SIZES_PT: Record<string, { width: number; height: number }> = {
  A4: { width: 595.28, height: 841.89 },
  Letter: { width: 612, height: 792 },
  Legal: { width: 612, height: 1008 },
};

const SIZE_ALIASES: Record<string, string> = {
  '1': 'A4',
  '2': 'Letter',
  '3': 'Legal',
};

export interface PageMetrics {
  /** Kâğıt genişliği (pt). */
  pageWidth: number;
  /** Kâğıt yüksekliği (pt). */
  pageHeight: number;
  /** Metin alanı genişliği (pt): kâğıt − sol/sağ kenar boşluğu. */
  contentWidth: number;
  /** Metin alanı yüksekliği (pt): kâğıt − üst/alt kenar boşluğu − üst/altbilgi. */
  contentHeight: number;
}

export interface PageDecorationHeights {
  headerHeight?: number;
  footerHeight?: number;
}

export interface PaginationOptions {
  /** İçerik yüksekliğini geçersiz kıl (test/önizleme). */
  maxHeight?: number;
}

/** Kâğıt boyutu + kenar boşluklarından metin alanını hesaplar. */
export function pageMetrics(
  properties: UDFProperties,
  decorations: PageDecorationHeights = {},
): PageMetrics {
  const format = properties.pageFormat;
  const size =
    PAGE_SIZES_PT[SIZE_ALIASES[format.mediaSizeName] ?? format.mediaSizeName] ?? PAGE_SIZES_PT.A4;
  const landscape = format.paperOrientation === 'landscape';
  const pageWidth = landscape ? size.height : size.width;
  const pageHeight = landscape ? size.width : size.height;
  const contentWidth = Math.max(1, pageWidth - format.leftMargin - format.rightMargin);
  const contentHeight = Math.max(
    1,
    pageHeight -
      format.topMargin -
      format.bottomMargin -
      (decorations.headerHeight ?? 0) -
      (decorations.footerHeight ?? 0),
  );
  return { pageWidth, pageHeight, contentWidth, contentHeight };
}

/**
 * Tek bir gövde elemanının tahmini yüksekliği (pt).
 *
 * `contentWidth` metin alanı genişliğidir; girintiler bu genişlikten düşülür.
 * `header`/`footer`/`page-break` gövde akışında yer kaplamaz → 0.
 */
export function measureElement(
  doc: ParsedUdfDocument,
  element: UDFElement,
  contentWidth: number,
): number {
  switch (element.type) {
    case 'paragraph':
      return measureParagraph(doc, element, contentWidth);
    case 'table':
      return measureTable(doc, element, contentWidth);
    case 'image':
      return imageHeight(element);
    default:
      return 0;
  }
}

/**
 * Gövde elemanlarını sayfalara böler.
 *
 * - `page-break` koşulsuz keser; boş sayfa üretmez.
 * - Tablo satır sınırından bölünür (satır iki sayfaya yayılmaz).
 * - Tek başına sığmayan eleman yalnız kaldığı sayfada taşar (sonsuz döngü yok).
 * - Boş belge `[[]]` döner (tek boş sayfa).
 */
export function paginateDocument(
  doc: ParsedUdfDocument,
  options: PaginationOptions = {},
): UDFElement[][] {
  const base = pageMetrics(doc.properties, {
    headerHeight: decorationHeight(doc, doc.elements, 'header'),
    footerHeight: decorationHeight(doc, doc.elements, 'footer'),
  });
  const contentHeight = options.maxHeight ?? base.contentHeight;
  const contentWidth = base.contentWidth;
  const body = doc.elements.filter(
    (element) => element.type !== 'header' && element.type !== 'footer',
  );

  const pages: UDFElement[][] = [];
  let current: UDFElement[] = [];
  let used = 0;

  const flush = () => {
    if (current.length > 0) {
      pages.push(current);
      current = [];
      used = 0;
    }
  };

  for (const element of body) {
    if (element.type === 'page-break') {
      flush();
      for (const paragraph of pageBreakText(doc.content, element)) {
        current.push(paragraph);
        used += measureElement(doc, paragraph, contentWidth);
      }
      continue;
    }

    let remaining: UDFElement | null = element;
    while (remaining) {
      const available = contentHeight - used;
      const height = measureElement(doc, remaining, contentWidth);

      if (height <= available) {
        current.push(remaining);
        used += height;
        remaining = null;
        continue;
      }

      // Sığmadı: tablo ise satır sınırından bölmeyi dene (sayfa boş olsa bile).
      if (remaining.type === 'table') {
        const split = splitTable(doc, remaining, available, contentWidth);
        if (split.head && split.tail) {
          current.push(split.head);
          flush();
          remaining = split.tail;
          continue;
        }
      }

      // Sığmayan atomik eleman (bölünemeyen satır/görsel) yalnız kaldığı
      // sayfada taşar; aksi halde sayfayı kapat ve yeniden dene.
      if (current.length === 0) {
        current.push(remaining);
        used += height;
        remaining = null;
        continue;
      }

      flush();
    }
  }

  flush();
  return pages.length > 0 ? pages : [[]];
}

/** Üstbilgi/altbilgi bloklarının toplam yüksekliği. */
function decorationHeight(
  doc: ParsedUdfDocument,
  elements: UDFElement[],
  kind: 'header' | 'footer',
): number {
  const width = pageMetrics(doc.properties).contentWidth;
  return elements
    .filter((element): element is UDFHeader | UDFFooter => element.type === kind)
    .flatMap((block) => decorationBlocks(block))
    .reduce((total, block) => total + measureElement(doc, block, width), 0);
}

/** Paragraf yüksekliği: satır sayısı × satır yüksekliği + aralıklar + görsel. */
function measureParagraph(
  doc: ParsedUdfDocument,
  paragraph: UDFParagraph,
  contentWidth: number,
): number {
  const references = paragraphContents(paragraph);
  let textWidth = 0;
  let fontSize = styleSize(doc, paragraph.style) ?? 0;
  const family = references.find((reference) => reference.family)?.family ?? 'Times New Roman';

  for (const reference of references) {
    if (reference.image) continue;
    const size =
      reference.size ??
      styleSize(doc, reference.style) ??
      (fontSize === 0 ? DEFAULT_FONT_SIZE : fontSize);
    fontSize = Math.max(fontSize, size);
    if (reference.isTab) {
      textWidth += size * TAB_WIDTH_RATIO;
      continue;
    }
    const length = Math.max(0, reference.length);
    if (length === 0) continue;
    textWidth += length * size * CHAR_WIDTH_RATIO;
  }

  if (fontSize === 0) fontSize = DEFAULT_FONT_SIZE;

  const available = Math.max(
    fontSize,
    contentWidth - (paragraph.leftIndent ?? 0) - (paragraph.rightIndent ?? 0),
  );
  const lines = Math.max(1, Math.ceil(textWidth / available));
  const lineSpacing =
    paragraph.lineSpacing && paragraph.lineSpacing > 0
      ? paragraph.lineSpacing
      : DEFAULT_LINE_SPACING;

  return (
    lines * uyapLineHeightPt(family, fontSize, lineSpacing) +
    (paragraph.spaceBefore ?? 0) +
    (paragraph.spaceAfter ?? 0) +
    imageRowsHeight(
      references.flatMap((reference) => reference.image ?? []),
      available,
    )
  );
}

/** Tablo yüksekliği: satırların (hücre paragrafları + dolgu) toplamı. */
function measureTable(doc: ParsedUdfDocument, table: UDFTable, contentWidth: number): number {
  return table.rows.reduce((total, row) => total + measureRow(doc, row, contentWidth, table), 0);
}

function measureRow(
  doc: ParsedUdfDocument,
  row: UDFTable['rows'][number],
  contentWidth: number,
  table: UDFTable,
): number {
  const columns = Math.max(1, table.columnCount ?? row.cells.length);
  const cellWidth = Math.max(1, contentWidth / columns);
  const tallest = row.cells.reduce(
    (max, cell) =>
      Math.max(
        max,
        decorationBlocks(cell).reduce(
          (sum, block) =>
            sum +
            (block.type === 'table'
              ? measureTable(doc, block, cellWidth)
              : measureParagraph(doc, block, cellWidth)),
          0,
        ),
      ),
    0,
  );
  return tallest + CELL_PADDING;
}

/** Yan yana resimler: satıra sığanlar en yükseği kadar, sığmayan yeni satır kadar yer kaplar. */
function imageRowsHeight(images: UDFImage[], available: number): number {
  let total = 0;
  let rowWidth = 0;
  let rowHeight = 0;
  for (const image of images) {
    const width = image.width ?? 0;
    if (rowWidth > 0 && rowWidth + width > available) {
      total += rowHeight;
      rowWidth = 0;
      rowHeight = 0;
    }
    rowWidth += width;
    rowHeight = Math.max(rowHeight, imageHeight(image));
  }
  return total + rowHeight;
}

/** Görsel yüksekliği (pt); yükseklik yoksa 0. */
function imageHeight(image: UDFImage): number {
  // UDF `width`/`height` nokta (pt) birimindedir; doğrudan sayfa yüksekliğine
  // eklenir.
  return image.height ?? 0;
}

/** Stil adından punto okur (bilinmeyen stil → undefined). */
function styleSize(doc: ParsedUdfDocument, name: string | undefined): number | undefined {
  if (!name) return undefined;
  return doc.styles.find((style) => style.name === name)?.size;
}

/**
 * Tabloyu kalan yüksekliğe göre ikiye böler.
 *
 * `head`: mevcut sayfaya sığan satırlar (en az bir satır), `tail`: kalanlar
 * (kalan yoksa `null`). Hiç satır sığmıyorsa `head` `null` döner ve çağıran
 * tabloyu bütün olarak sonraki sayfaya taşır.
 */
function splitTable(
  doc: ParsedUdfDocument,
  table: UDFTable,
  available: number,
  contentWidth: number,
): { head: UDFTable | null; tail: UDFTable | null } {
  const headRows: UDFTable['rows'] = [];
  let used = 0;

  for (const row of table.rows) {
    const height = measureRow(doc, row, contentWidth, table);
    if (headRows.length > 0 && used + height > available) break;
    if (headRows.length === 0 && height > available) {
      return { head: null, tail: table };
    }
    headRows.push(row);
    used += height;
  }

  if (headRows.length === table.rows.length) {
    return { head: table, tail: null };
  }
  return {
    head: { ...table, rows: headRows },
    tail: { ...table, rows: table.rows.slice(headRows.length) },
  };
}
