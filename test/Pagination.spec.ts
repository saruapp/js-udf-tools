import {
  paginateDocument,
  measureElement,
  pageMetrics,
} from '../src/parsers/pagination';
import type { ParsedUdfDocument } from '../src/parsers/UDFParser';
import type { UDFElement, UDFParagraph, UDFTable } from '../src/models/UDFElements';

/**
 * Sayfa ayrımı sözleşmesi (docs/Docs.md — Rev 2026-12-13).
 *
 * `paginateDocument` gövdе elemanlarını A4 içerik yüksekliğine göre sayfalara
 * böler. Model deterministiktir (tarayıcı/DOM ölçümü yok):
 * - paragraf: satır sayısı × satır yüksekliği + paragraf aralıkları,
 * - tablo: satır yükseklikleri toplamı (satır bölünmez, sayfa arasında taşınır),
 * - görsel: `height` px → pt (×0.75),
 * - açık `page-break` elemanı koşulsuz kesme noktasıdır,
 * - boş sayfa üretilmez; boş belge tek sayfadır,
 * - tek başına sayfaya sığmayan eleman yalnız başına sayfada kalır (taşar).
 */

const A4 = {
  mediaSizeName: '1',
  leftMargin: 70.86,
  rightMargin: 70.86,
  topMargin: 56.69,
  bottomMargin: 56.69,
  paperOrientation: 'portrait' as const,
};

const doc = (elements: UDFElement[], content = ''): ParsedUdfDocument => ({
  template: { format_id: 'test' },
  content,
  properties: { pageFormat: { ...A4 } },
  styles: [{ name: 'default', family: 'Times New Roman', size: 12 }],
  elements,
});

/** `n` kısa paragraf (tek satır, 12pt). */
const shortParagraphs = (n: number, text = 'Kisa'): UDFParagraph[] =>
  Array.from({ length: n }, () => ({
    type: 'paragraph',
    alignment: 0,
    contents: [{ startOffset: 0, length: text.length }],
  }));

const tableWithRows = (rows: number): UDFTable => ({
  type: 'table',
  rows: Array.from({ length: rows }, () => ({
    cells: [
      {
        paragraphs: [
          {
            type: 'paragraph',
            alignment: 0,
            contents: [{ startOffset: 0, length: 5 }],
          },
        ],
      },
    ],
  })),
});

describe('pageMetrics', () => {
  it('A4 içerik alanını kenar boşluklarından hesaplar', () => {
    const metrics = pageMetrics({ pageFormat: { ...A4 } });

    expect(Math.round(metrics.pageWidth)).toBe(595);
    expect(Math.round(metrics.pageHeight)).toBe(842);
    expect(Math.round(metrics.contentWidth)).toBe(454);
    // 841.89 − 56.69 − 56.69
    expect(Math.round(metrics.contentHeight)).toBe(729);
  });

  it('üstbilgi/altbilgi yüksekliğini içerik alanından düşer', () => {
    const metrics = pageMetrics(
      { pageFormat: { ...A4 } },
      { headerHeight: 40, footerHeight: 20 },
    );

    expect(Math.round(metrics.contentHeight)).toBe(669);
  });

  it('yatay (landscape) yönelimde genişlik/yükseklik yer değiştirir', () => {
    const metrics = pageMetrics({
      pageFormat: { ...A4, paperOrientation: 'landscape' },
    });

    expect(Math.round(metrics.pageWidth)).toBe(842);
    expect(Math.round(metrics.pageHeight)).toBe(595);
  });
});

describe('measureElement', () => {
  it('paragrafı satır × satır yüksekliği + aralıklar olarak ölçer', () => {
    const height = measureElement(
      doc([]),
      {
        type: 'paragraph',
        alignment: 0,
        spaceBefore: 6,
        spaceAfter: 6,
        contents: [{ startOffset: 0, length: 10 }],
      },
      454,
    );

    // 1 satır × (12 × 1.0) + 6 + 6
    expect(Math.round(height)).toBe(24);
  });

  it('uzun metni birden çok satır sayar', () => {
    const height = measureElement(
      doc([]),
      {
        type: 'paragraph',
        alignment: 0,
        lineSpacing: 2,
        contents: [{ startOffset: 0, length: 900 }],
      },
      454,
    );

    // 900 karakter / 75 kolon ≈ 12 satır × (12 × 2)
    expect(Math.round(height)).toBeGreaterThan(200);
  });

  it('tablo yüksekliğini satırların toplamı olarak ölçer', () => {
    const height = measureElement(doc([]), tableWithRows(3), 454);

    // her satır: 1 satır metin (12 × 1.0) + dolgu (4)
    expect(Math.round(height)).toBe(48);
  });

  it('paragraf içindeki görseli px → pt çevirerek ekler', () => {
    const height = measureElement(
      doc([]),
      {
        type: 'paragraph',
        alignment: 0,
        contents: [],
        image: { type: 'image', imageData: 'AA==', height: 100 },
      },
      454,
    );

    // 1 satır (12) + görsel 100px × 0.75 = 75 → 87
    expect(Math.round(height)).toBe(87);
  });
});

describe('paginateDocument', () => {
  it('tek sayfaya sığan belgeyi tek sayfada bırakır', () => {
    const pages = paginateDocument(doc(shortParagraphs(3)));

    expect(pages).toHaveLength(1);
    expect(pages[0]).toHaveLength(3);
  });

  it('taşan içeriği birden çok sayfaya böler; hiçbir sayfa sınırı aşılmaz', () => {
    const pages = paginateDocument(doc(shortParagraphs(80)));
    const { contentHeight } = pageMetrics({ pageFormat: { ...A4 } });

    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) {
      const used = page.reduce(
        (total, element) => total + measureElement(doc([]), element, 454),
        0,
      );
      expect(used).toBeLessThanOrEqual(contentHeight + 0.5);
    }
    // hiçbir paragraf kaybolmaz
    expect(pages.reduce((total, page) => total + page.length, 0)).toBe(80);
  });

  it('açık page-break elemanını koşulsuz kesme noktası sayar', () => {
    const pages = paginateDocument(
      doc([
        ...shortParagraphs(1),
        { type: 'page-break' },
        ...shortParagraphs(1),
      ]),
    );

    expect(pages).toHaveLength(2);
    expect(pages[0]).toHaveLength(1);
    expect(pages[1]).toHaveLength(1);
  });

  it('sondaki ve ardışık page-break elemanlarından boş sayfa üretmez', () => {
    const pages = paginateDocument(
      doc([
        ...shortParagraphs(1),
        { type: 'page-break' },
        { type: 'page-break' },
        ...shortParagraphs(1),
        { type: 'page-break' },
      ]),
    );

    expect(pages).toHaveLength(2);
    for (const page of pages) expect(page.length).toBeGreaterThan(0);
  });

  it('tabloyu satır sınırından böler; satır çoğaltmaz/kaybetmez', () => {
    const pages = paginateDocument(doc([tableWithRows(60)]));
    const tables = pages
      .flat()
      .filter((element): element is UDFTable => element.type === 'table');

    expect(pages.length).toBeGreaterThan(1);
    expect(tables.reduce((total, table) => total + table.rows.length, 0)).toBe(60);
    for (const table of tables) expect(table.rows.length).toBeGreaterThan(0);
  });

  it('sayfaya sığmayan görsel paragrafını sonraki sayfaya taşır', () => {
    const filler = shortParagraphs(50);
    const withImage: UDFParagraph = {
      type: 'paragraph',
      alignment: 0,
      contents: [],
      image: { type: 'image', imageData: 'AA==', height: 900 },
    };
    const pages = paginateDocument(doc([...filler, withImage]));

    expect(pages).toHaveLength(2);
    expect(pages[1]).toHaveLength(1);
  });

  it('boş belgeyi tek (boş) sayfa olarak döner', () => {
    const pages = paginateDocument(doc([]));

    expect(pages).toHaveLength(1);
    expect(pages[0]).toHaveLength(0);
  });

  it('üstbilgi/altbilgi elemanlarını gövde sayfalarına koymaz', () => {
    const pages = paginateDocument(
      doc([
        { type: 'header', paragraphs: shortParagraphs(1) },
        ...shortParagraphs(2),
        { type: 'footer', paragraphs: shortParagraphs(1) },
      ]),
    );

    expect(pages).toHaveLength(1);
    expect(pages[0]).toHaveLength(2);
    expect(pages[0].some((element) => element.type === 'header')).toBe(false);
  });
});
