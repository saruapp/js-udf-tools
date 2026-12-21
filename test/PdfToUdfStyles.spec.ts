import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import { pdfToUdf } from '../src/pdf';
import { parseUdf } from '../src/parsers/UDFParser';
import type { UDFFooter, UDFParagraph } from '../src/models/UDFElements';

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

/* ---------------------------------------------------------------- SPEC §9 */

type ParsedUdf = Awaited<ReturnType<typeof parseUdf>>;

async function drawStyledPdf(draw: (page: PDFPage, font: PDFFont) => void): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const page = document.addPage([595, 842]);
  draw(page, font);
  return document.save();
}

async function parsePdf(bytes: Uint8Array): Promise<ParsedUdf> {
  return parseUdf(await pdfToUdf(bytes, { pdfjs, embedImages: false }));
}

function bodyParagraphs(parsed: ParsedUdf): UDFParagraph[] {
  return parsed.elements.filter(
    (element): element is UDFParagraph => element.type === 'paragraph',
  );
}

function paragraphText(parsed: ParsedUdf, paragraph: UDFParagraph): string {
  return paragraph.contents
    .map((item) =>
      item.isTab ? '<TAB>' : parsed.content.slice(item.startOffset, item.startOffset + item.length),
    )
    .join('');
}

describe('pdfToUdf — paragraf hizalama sentezi (SPEC §9.2)', () => {
  it('geometriden sol/justify/center/right sınıflar', async () => {
    const leftText = 'Sol satir';
    const longText = 'Uzun govde satiri iki kenara yapisik uzun metin';
    const titleText = 'BASLIK';
    const rightText = 'Imza Sahibi';
    const bytes = await drawStyledPdf((page, font) => {
      const size = 11;
      const leftX = 57;
      const longWidth = font.widthOfTextAtSize(longText, size);
      const rightEdge = leftX + longWidth;
      page.drawText(leftText, { x: leftX, y: 780, size, font });
      page.drawText(longText, { x: leftX, y: 765, size, font });
      const titleWidth = font.widthOfTextAtSize(titleText, size);
      page.drawText(titleText, {
        x: leftX + longWidth / 2 - titleWidth / 2,
        y: 750,
        size,
        font,
      });
      const rightWidth = font.widthOfTextAtSize(rightText, size);
      page.drawText(rightText, { x: rightEdge - rightWidth, y: 735, size, font });
    });

    const parsed = await parsePdf(bytes);
    const paragraphs = bodyParagraphs(parsed);
    expect(paragraphs.map((paragraph) => paragraphText(parsed, paragraph).trim())).toEqual([
      leftText,
      longText,
      titleText,
      rightText,
    ]);
    // left=0, justify=3, center=1, right=2
    expect(paragraphs.map((paragraph) => paragraph.alignment)).toEqual([0, 3, 1, 2]);
  });

  it('girintili justify ilk satırını devam-satırı korumasıyla sağa yaslı saymaz', async () => {
    const bytes = await drawStyledPdf((page, font) => {
      const size = 11;
      page.drawText('Girintili ilk satir sag kenara uzanan metin', {
        x: 78,
        y: 780,
        size,
        font,
      });
      page.drawText('Devam', { x: 57, y: 765, size, font });
    });

    const parsed = await parsePdf(bytes);
    const paragraphs = bodyParagraphs(parsed);
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs.map((paragraph) => paragraph.alignment)).toEqual([0, 0]);
  });

  it('indentli bloğun iç satırını center saymaz (sol kenar ortaklığı koruması)', async () => {
    const titleText = 'BASLIK';
    const longText = 'Uzun govde satiri iki kenara yapisik uzun metin';
    const bytes = await drawStyledPdf((page, font) => {
      const size = 11;
      const leftX = 57;
      const longWidth = font.widthOfTextAtSize(longText, size);
      const contentCenter = leftX + longWidth / 2;
      const titleWidth = font.widthOfTextAtSize(titleText, size);
      const titleX = contentCenter - titleWidth / 2;
      page.drawText(longText, { x: leftX, y: 780, size, font });
      // Ortalanmış başlık: önceki satırla sol kenarı ortak değil → center kalır.
      page.drawText(titleText, { x: titleX, y: 765, size, font });
      // İç satır: hem önceki hem sonraki kontinüasyonla aynı sol kenar (3/1 pt),
      // geometrik merkez içerik merkezine 3 pt yakın → yine de sol.
      page.drawText(titleText, { x: titleX + 3, y: 750, size, font });
      page.drawText(titleText, { x: titleX + 4, y: 735, size, font });
      page.drawText(longText, { x: leftX, y: 720, size, font });
    });

    const parsed = await parsePdf(bytes);
    const paragraphs = bodyParagraphs(parsed);
    expect(paragraphs).toHaveLength(5);
    expect(paragraphs[1].alignment).toBe(1);
    expect(paragraphs[2].alignment).toBe(0);
  });

  it('tek gövde satırlı sayfada hizalama sol kalır', async () => {
    const bytes = await drawStyledPdf((page, font) => {
      page.drawText('Tek satir', { x: 200, y: 500, size: 11, font });
    });
    const parsed = await parsePdf(bytes);
    const paragraphs = bodyParagraphs(parsed);
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0].alignment).toBe(0);
  });
});

describe('pdfToUdf — satır ve paragraf aralığı sentezi (SPEC §9.3)', () => {
  it('kontinüasyon dy/font oranından LineSpacing, paragraf kırılmasından SpaceBefore üretir', async () => {
    const bytes = await drawStyledPdf((page, font) => {
      const size = 11;
      page.drawText('Birinci satir', { x: 57, y: 780, size, font });
      page.drawText('Devam satiri', { x: 57, y: 765, size, font });
      page.drawText('Ikinci paragraf', { x: 57, y: 735, size, font });
    });

    const parsed = await parsePdf(bytes);
    const paragraphs = bodyParagraphs(parsed);
    expect(paragraphs).toHaveLength(3);
    // step = 15 (dy 30 > 2.5×11 = 27.5 → medyana girmez); 15/11 = 1.36
    expect(paragraphs[0].lineSpacing).toBeCloseTo(1.36, 2);
    expect(paragraphs[0].spaceBefore).toBeUndefined();
    expect(paragraphs[1].lineSpacing).toBeCloseTo(1.36, 2);
    expect(paragraphs[1].spaceBefore).toBeUndefined();
    expect(paragraphs[2].lineSpacing).toBeCloseTo(1.36, 2);
    // kırılma: 30 > 1.6×15 = 24 → margin-top = 30 − 15 = 15
    expect(paragraphs[2].spaceBefore).toBe(15);
  });

  it('1.0’a yakın oran LineSpacing yazmaz', async () => {
    const bytes = await drawStyledPdf((page, font) => {
      const size = 12;
      page.drawText('Tek aralik bir', { x: 57, y: 780, size, font });
      page.drawText('Tek aralik iki', { x: 57, y: 768, size, font });
    });

    const parsed = await parsePdf(bytes);
    const paragraphs = bodyParagraphs(parsed);
    expect(paragraphs).toHaveLength(2);
    // dy 12 / font 12 = 1.0 → |mult − 1| < 0.05 → LineSpacing yok
    expect(paragraphs.every((paragraph) => paragraph.lineSpacing === undefined)).toBe(true);
  });

  it('tek satırlı sayfada fallback adımı, büyük boşlukta 72 pt kırpması uygulanır', async () => {
    const single = await drawStyledPdf((page, font) => {
      page.drawText('Tek satir', { x: 57, y: 500, size: 11, font });
    });
    const singleParsed = await parsePdf(single);
    const singleParagraphs = bodyParagraphs(singleParsed);
    expect(singleParagraphs).toHaveLength(1);
    // aday dy yok → step = 11 × 1.2 = 13.2 → 13.2 / 11 = 1.2
    expect(singleParagraphs[0].lineSpacing).toBeCloseTo(1.2, 2);
    expect(singleParagraphs[0].spaceBefore).toBeUndefined();

    const capped = await drawStyledPdf((page, font) => {
      page.drawText('Ust satir', { x: 57, y: 780, size: 11, font });
      page.drawText('Alt satir', { x: 57, y: 680, size: 11, font });
    });
    const cappedParsed = await parsePdf(capped);
    const cappedParagraphs = bodyParagraphs(cappedParsed);
    expect(cappedParagraphs).toHaveLength(2);
    // dy 100 > 2.5×11 → aday yok → step 13.2; kırılma → min(100−13.2, 72) = 72
    expect(cappedParagraphs[1].spaceBefore).toBe(72);
  });
});

describe('pdfToUdf — alt bilgi çizgisi (SPEC §9.4)', () => {
  it('sayfa altı yatay stroked çizgi + altındaki metni footer pageNumber-spec yapar', async () => {
    const bytes = await drawStyledPdf((page, font) => {
      const size = 11;
      page.drawText('Govde birinci satir', { x: 57, y: 780, size, font });
      page.drawText('Govde ikinci satir', { x: 57, y: 765, size, font });
      page.drawLine({ start: { x: 57, y: 60 }, end: { x: 538, y: 60 }, thickness: 0.5 });
      page.drawText('Alt bilgi metni', { x: 57, y: 30, size: 7, font });
    });

    const parsed = await parsePdf(bytes);
    const footers = parsed.elements.filter(
      (element): element is UDFFooter => element.type === 'footer',
    );
    expect(footers).toHaveLength(1);
    expect(footers[0].pageNumberSpec).toBe('BSP32_2088');
    expect(footers[0].paragraphs).toHaveLength(1);
    expect(paragraphText(parsed, footers[0].paragraphs[0])).toContain('Alt bilgi metni');
    expect(footers[0].paragraphs[0].alignment).toBe(0);

    const bodyText = bodyParagraphs(parsed)
      .map((paragraph) => paragraphText(parsed, paragraph))
      .join(' ');
    expect(bodyText).toContain('Govde birinci satir');
    expect(bodyText).not.toContain('Alt bilgi metni');
  });

  it('kural yoksa/kısa, dikey veya üst bölge çizgisinde footer üretmez', async () => {
    const noRule = await drawStyledPdf((page, font) => {
      page.drawText('Yalniz govde', { x: 57, y: 780, size: 11, font });
    });
    expect((await parsePdf(noRule)).elements.some((element) => element.type === 'footer')).toBe(
      false,
    );

    const shortRule = await drawStyledPdf((page, font) => {
      page.drawText('Govde', { x: 57, y: 780, size: 11, font });
      page.drawLine({ start: { x: 57, y: 60 }, end: { x: 150, y: 60 }, thickness: 0.5 });
      page.drawText('Alt satir', { x: 57, y: 30, size: 7, font });
    });
    const shortParsed = await parsePdf(shortRule);
    expect(shortParsed.elements.some((element) => element.type === 'footer')).toBe(false);
    expect(
      bodyParagraphs(shortParsed)
        .map((paragraph) => paragraphText(shortParsed, paragraph))
        .join(' '),
    ).toContain('Alt satir');

    const vertical = await drawStyledPdf((page, font) => {
      page.drawText('Govde', { x: 57, y: 780, size: 11, font });
      page.drawLine({ start: { x: 300, y: 90 }, end: { x: 300, y: 20 }, thickness: 0.5 });
      page.drawText('Alt satir', { x: 57, y: 30, size: 7, font });
    });
    expect((await parsePdf(vertical)).elements.some((element) => element.type === 'footer')).toBe(
      false,
    );

    const upper = await drawStyledPdf((page, font) => {
      page.drawText('Govde', { x: 57, y: 780, size: 11, font });
      page.drawLine({ start: { x: 57, y: 700 }, end: { x: 538, y: 700 }, thickness: 0.5 });
      page.drawText('Orta satir', { x: 57, y: 650, size: 7, font });
    });
    expect((await parsePdf(upper)).elements.some((element) => element.type === 'footer')).toBe(
      false,
    );
  });

  it('footer sayfa parçalarının sonuna (görsellerden sonra) yazılır', async () => {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    const page = document.addPage([595, 842]);
    const image = await document.embedPng(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    );
    page.drawText('Govde', { x: 57, y: 780, size: 11, font });
    page.drawImage(image, { x: 57, y: 500, width: 10, height: 10 });
    page.drawLine({ start: { x: 57, y: 60 }, end: { x: 538, y: 60 }, thickness: 0.5 });
    page.drawText('Alt bilgi', { x: 57, y: 30, size: 7, font });
    const bytes = await document.save();

    const parsed = await parseUdf(
      await pdfToUdf(bytes, {
        pdfjs,
        rasterizer: {
          imageToDataUrl: async () => 'data:image/png;base64,SU1H',
          pageToDataUrl: async () => 'data:image/png;base64,UE5H',
        },
      }),
    );
    const footerIndex = parsed.elements.findIndex((element) => element.type === 'footer');
    const imageIndex = parsed.elements.findIndex(
      (element) => 'image' in element && Boolean(element.image),
    );
    expect(imageIndex).toBeGreaterThan(-1);
    expect(footerIndex).toBeGreaterThan(-1);
    expect(footerIndex).toBeGreaterThan(imageIndex);
  });

  it('getOperatorList hata verirse çizgi tespiti atlanır, metin dönüşümü sürer', async () => {
    const page = {
      getTextContent: async () => ({
        items: [
          {
            str: 'Hata olsa da metin',
            transform: [11, 0, 0, 11, 57, 780],
            width: 100,
            height: 11,
          },
        ],
        styles: {},
      }),
      getOperatorList: async () => {
        throw new Error('operator list yok');
      },
      objs: { get: () => undefined },
      getViewport: () => ({ width: 595, height: 842 }),
    };
    const fakePdfjs = {
      getDocument: () => ({
        promise: Promise.resolve({ numPages: 1, getPage: async () => page }),
      }),
    };
    const udf = await pdfToUdf(new Uint8Array([1]), {
      pdfjs: fakePdfjs as never,
      embedImages: false,
    });
    const parsed = await parseUdf(udf);
    expect(parsed.elements.some((element) => element.type === 'footer')).toBe(false);
    expect(parsed.content).toContain('Hata olsa da metin');
  });
});
