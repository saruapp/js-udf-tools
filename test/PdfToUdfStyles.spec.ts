import { PDFDocument, StandardFonts } from 'pdf-lib';
import { pdfToUdf } from '../src/pdf';
import { parseUdf } from '../src/parsers/UDFParser';

/**
 * PDF → UDF parça/stil/tab davranışı.
 *
 * - Font adı (`Helvetica-Bold`, `Helvetica-Oblique`) → UDF kalın/italik.
 * - Birden çok satırda hizalanan sütun boşlukları → TabSet + `<tab/>`.
 * - Küçük aralıklar tab olmaz; kelime boşluğu korunur.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');

describe('pdfToUdf — stiller ve tab sentezi', () => {
  it('font adından kalın/italik çıkarır', async () => {
    const document = await PDFDocument.create();
    const bold = await document.embedFont(StandardFonts.HelveticaBold);
    const italic = await document.embedFont(StandardFonts.HelveticaOblique);
    const page = document.addPage([595, 842]);
    page.drawText('Kalin', { x: 50, y: 780, size: 12, font: bold });
    page.drawText('Italik', { x: 50, y: 760, size: 12, font: italic });
    const bytes = await document.save();

    const parsed = await parseUdf(await pdfToUdf(bytes, { pdfjs, embedImages: false }));
    const contents = parsed.elements
      .filter((element) => element.type === 'paragraph')
      .flatMap((element) => ('contents' in element ? element.contents : []));
    const flags = contents.map((content) => ({
      text: parsed.content.slice(content.startOffset, content.startOffset + content.length),
      bold: Boolean(content.bold),
      italic: Boolean(content.italic),
    }));
    expect(flags).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: 'Kalin', bold: true, italic: false }),
        expect.objectContaining({ text: 'Italik', bold: false, italic: true }),
      ]),
    );
  });

  it('çok satırda hizalanan sütun boşluklarını TabSet + tab yapar', async () => {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    const page = document.addPage([595, 842]);
    const rows = [
      ['Ad', ': Ali Veli'],
      ['Dosya No', ': 2026/10'],
      ['Basvuru', ': 2026/11'],
    ];
    rows.forEach(([label, value], index) => {
      const y = 780 - index * 18;
      page.drawText(label, { x: 50, y, size: 12, font });
      page.drawText(value, { x: 230, y, size: 12, font });
    });
    const bytes = await document.save();

    const parsed = await parseUdf(await pdfToUdf(bytes, { pdfjs, embedImages: false }));
    const paragraphs = parsed.elements.filter((element) => element.type === 'paragraph');
    const withTabs = paragraphs.filter((paragraph) => paragraph.tabStops);
    expect(withTabs.length).toBeGreaterThanOrEqual(3);
    expect(withTabs[0].tabStops).toBe('180.0:0:0');
    expect(
      withTabs.every(
        (paragraph) => paragraph.contents.filter((content) => content.isTab).length === 1,
      ),
    ).toBe(true);
    const first = withTabs[0];
    const text = first.contents
      .map((content) =>
        content.isTab
          ? '<TAB>'
          : parsed.content.slice(content.startOffset, content.startOffset + content.length),
      )
      .join('');
    expect(text.replace(/\n$/, '')).toBe('Ad<TAB>: Ali Veli');
  });

  it('küçük aralıkları tab saymaz, kelime boşluğu olarak korur', async () => {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    const page = document.addPage([595, 842]);
    const width = font.widthOfTextAtSize('A', 12);
    for (const y of [780, 760]) {
      page.drawText('A', { x: 50, y, size: 12, font });
      page.drawText('B', { x: 50 + width + 3, y, size: 12, font });
    }
    const bytes = await document.save();

    const parsed = await parseUdf(await pdfToUdf(bytes, { pdfjs, embedImages: false }));
    const paragraphs = parsed.elements.filter((element) => element.type === 'paragraph');
    expect(paragraphs.some((paragraph) => paragraph.tabStops)).toBe(false);
    expect(paragraphs.flatMap((paragraph) => paragraph.contents).some((content) => content.isTab)).toBe(false);
    expect(parsed.content).toContain('A B');
  });
});
