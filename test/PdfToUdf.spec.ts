import { PDFDocument, StandardFonts } from 'pdf-lib';
import { pdfToUdf, type PdfRasterizer } from '../src/pdf';
import { PdfParseError } from '../src/formats/pdf-errors';
import { parseUdf } from '../src/parsers/UDFParser';

/**
 * PDF → UDF davranış sözleşmesi.
 *
 * - Her metin satırı ayrı `<paragraph>`; sayfalar arası `<page-break>`.
 * - Gömülü görseller base64 `<image>` (rasterleştirici enjekte edilebilir).
 * - Metinsiz sayfa + `ocr` → OCR metni gövdeye girer.
 * - Marjlar cm; UDF `pageFormat` pt'ye çevrilir.
 * - Bozuk/şifreli PDF → `PdfParseError`.
 */
// pdfjs Node'da `legacy` build ile yüklenir; testte doğrudan enjekte edilir.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');

const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function textPdf(pages: string[][]): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = document.addPage([595, 842]);
    lines.forEach((line, index) => {
      page.drawText(line, { x: 50, y: 780 - index * 20, size: 12, font });
    });
  }
  return document.save();
}

/** Deterministik test rasterleştiricisi (canvas gerekmez). */
const stubRasterizer = (pagePng = 'data:image/png;base64,UE5H'): PdfRasterizer => ({
  imageToDataUrl: async () => 'data:image/png;base64,SU1H',
  pageToDataUrl: async () => pagePng,
});

const udfText = (elements: unknown[], content: string): string =>
  JSON.stringify(elements) + content;

describe('pdfToUdf', () => {
  it('iki sayfalı metin PDF’ini satır bazında paragraflara çevirir', async () => {
    const bytes = await textPdf([
      ['Birinci satir', 'Ikinci satir'],
      ['Ucuncu sayfa'],
    ]);

    const udf = await pdfToUdf(bytes, { pdfjs, embedImages: false });
    const document = await parseUdf(udf);
    const paragraphs = document.elements.filter(
      (element) => element.type === 'paragraph',
    );
    const text = udfText(document.elements, document.content);

    expect(paragraphs.length).toBeGreaterThanOrEqual(3);
    expect(text).toContain('Birinci satir');
    expect(text).toContain('Ikinci satir');
    expect(text).toContain('Ucuncu sayfa');
  });

  it('sayfalar arası `<page-break>` yazar; kapatılabilir', async () => {
    const bytes = await textPdf([['A'], ['B']]);

    const withBreaks = await parseUdf(
      await pdfToUdf(bytes, { pdfjs, embedImages: false }),
    );
    expect(
      withBreaks.elements.some((element) => element.type === 'page-break'),
    ).toBe(true);

    const withoutBreaks = await parseUdf(
      await pdfToUdf(bytes, {
        pdfjs,
        embedImages: false,
        pageBreaks: false,
      }),
    );
    expect(
      withoutBreaks.elements.some((element) => element.type === 'page-break'),
    ).toBe(false);
  });

  it('gömülü görseli base64 `<image>` olarak yazar; embedImages:false atlar', async () => {
    const document = await PDFDocument.create();
    const page = document.addPage([595, 842]);
    const image = await document.embedPng(PNG_1X1);
    page.drawImage(image, { x: 50, y: 700, width: 20, height: 20 });
    const bytes = await document.save();

    const embedded = await parseUdf(
      await pdfToUdf(bytes, { pdfjs, rasterizer: stubRasterizer() }),
    );
    expect(
      embedded.elements.some(
        (element) => 'image' in element && Boolean(element.image),
      ),
    ).toBe(true);

    const skipped = await parseUdf(
      await pdfToUdf(bytes, {
        pdfjs,
        embedImages: false,
        rasterizer: stubRasterizer(),
      }),
    );
    expect(
      skipped.elements.some(
        (element) => 'image' in element && Boolean(element.image),
      ),
    ).toBe(false);
  });

  it('metinsiz sayfada OCR metnini gövdeye yazar', async () => {
    const document = await PDFDocument.create();
    document.addPage([595, 842]);
    const bytes = await document.save();
    const seen: string[] = [];

    const udf = await pdfToUdf(bytes, {
      pdfjs,
      embedImages: false,
      rasterizer: stubRasterizer('data:image/png;base64,T0NS'),
      ocr: async (png) => {
        seen.push(png);
        return 'OCR ile bulunan metin\nikinci OCR satırı';
      },
    });

    expect(seen).toEqual(['data:image/png;base64,T0NS']);
    const parsed = await parseUdf(udf);
    const text = udfText(parsed.elements, parsed.content);
    expect(text).toContain('OCR ile bulunan metin');
    expect(text).toContain('ikinci OCR satırı');
  });

  it('metin varsa OCR çağrılmaz', async () => {
    const bytes = await textPdf([['Sayfada metin var']]);
    let called = false;

    await pdfToUdf(bytes, {
      pdfjs,
      embedImages: false,
      rasterizer: stubRasterizer(),
      ocr: async () => {
        called = true;
        return 'olmamalı';
      },
    });

    expect(called).toBe(false);
  });

  it('cm marjları UDF pageFormat’a pt olarak yazar', async () => {
    const bytes = await textPdf([['Marj testi']]);
    const document = await parseUdf(
      await pdfToUdf(bytes, {
        pdfjs,
        embedImages: false,
        margins: { top: 2, right: 1.5, bottom: 2, left: 1.5 },
      }),
    );
    expect(document.properties.pageFormat.topMargin).toBeCloseTo(56.69, 1);
  });

  it('bozuk PDF’te PdfParseError fırlatır', async () => {
    await expect(
      pdfToUdf(new Uint8Array([1, 2, 3, 4]), { pdfjs }),
    ).rejects.toBeInstanceOf(PdfParseError);
  });

  it('boş PDF’te görünür bir paragraf üretir', async () => {
    const document = await PDFDocument.create();
    document.addPage([595, 842]);
    const bytes = await document.save();
    const parsed = await parseUdf(
      await pdfToUdf(bytes, {
        pdfjs,
        embedImages: false,
        rasterizer: stubRasterizer(),
      }),
    );
    expect(parsed.elements.some((element) => element.type === 'paragraph')).toBe(
      true,
    );
  });
});
