import JSZip from 'jszip';
import { DocxReadError, docxToHtml, docxToUdf } from '../src/docx-read';
import { parseUdf } from '../src/parsers/UDFParser';
import { renderHtmlToDocx } from '../src/formats/docx';

/**
 * DOCX → HTML/UDF davranış sözleşmesi.
 *
 * Sentetik fixture: paragraf stilleri (kalın/italik/altı çizili/boyut/renk),
 * tab durakları + `w:tab`, tablo (colspan/rowspan/arka plan), `w:pgMar`.
 */
async function buildDocx(parts: {
  document: string;
  styles?: string;
  numbering?: string;
}): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
  );
  zip.file('word/document.xml', parts.document);
  if (parts.styles) zip.file('word/styles.xml', parts.styles);
  if (parts.numbering) zip.file('word/numbering.xml', parts.numbering);
  return zip.generateAsync({ type: 'uint8array' });
}

const NAMESPACE = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

const SAMPLE_DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${NAMESPACE}><w:body>
  <w:p>
    <w:pPr><w:jc w:val="center"/><w:tabs><w:tab w:val="left" w:pos="3300"/></w:tabs></w:pPr>
    <w:r><w:rPr><w:b/><w:i/><w:u w:val="single"/><w:sz w:val="26"/><w:color w:val="333333"/><w:rFonts w:ascii="Times New Roman"/></w:rPr><w:t>Baslik</w:t></w:r>
    <w:r><w:t xml:space="preserve"> normal</w:t></w:r>
  </w:p>
  <w:p>
    <w:pPr><w:tabs><w:tab w:val="left" w:pos="3300"/></w:tabs></w:pPr>
    <w:r><w:t>Ad</w:t><w:tab/><w:t>: Ali</w:t></w:r>
  </w:p>
  <w:p><w:r><w:rPr><w:strike/></w:rPr><w:t>Cizili</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>2</w:t></w:r></w:p>
  <w:tbl>
    <w:tr>
      <w:tc><w:tcPr><w:gridSpan w:val="2"/><w:shd w:fill="EEEEEE"/></w:tcPr><w:p><w:r><w:t>Hucre</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>Dikey</w:t></w:r></w:p></w:tc>
    </w:tr>
    <w:tr>
      <w:tc><w:tcPr/><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr/><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc>
      <w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc>
    </w:tr>
  </w:tbl>
  <w:sectPr><w:pgMar w:top="1440" w:right="1134" w:bottom="1440" w:left="850"/></w:sectPr>
</w:body></w:document>`;

const SAMPLE_STYLES = `<?xml version="1.0" encoding="UTF-8"?>
<w:styles ${NAMESPACE}>
  <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman"/><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:rPr><w:sz w:val="22"/></w:rPr></w:style>
  <w:style w:type="character" w:styleId="StrongChar"><w:rPr><w:b/></w:rPr></w:style>
</w:styles>`;

const SAMPLE_NUMBERING = `<?xml version="1.0" encoding="UTF-8"?>
<w:numbering ${NAMESPACE}>
  <w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
</w:numbering>`;

describe('docxToHtml', () => {
  it('paragraf, run stilleri, tab durakları, tablo ve vMerge/colspan üretir', async () => {
    const html = await docxToHtml(await buildDocx({ document: SAMPLE_DOCUMENT, styles: SAMPLE_STYLES }));
    expect(html).toContain('Baslik');
    expect(html).toContain('font-weight:bold');
    expect(html).toContain('font-style:italic');
    expect(html).toContain('text-decoration:underline');
    expect(html).toContain('font-size:13pt');
    expect(html).toContain('color:#333333');
    expect(html).toContain('text-align:center');
    expect(html).toContain('tab-stops:165pt');
    expect(html).toContain('<span class="udf-tab">&#9;</span>');
    expect(html).toContain('text-decoration:line-through');
    expect(html).toContain('<sup>');
    expect(html).toContain('<table>');
    expect(html).toContain('colspan="2"');
    expect(html).toContain('rowspan="2"');
    expect(html).toContain('background-color:#eeeeee');
    // docDefaults/stil zinciri: Normal 11pt, doğrudan `w:sz` 13pt ezer.
    expect(html).toContain('font-family:\'Times New Roman\'');
  });

  it('karakter stilini (rStyle) uygular', async () => {
    const document = `<?xml version="1.0"?>
<w:document ${NAMESPACE}><w:body><w:p><w:r><w:rPr><w:rStyle w:val="StrongChar"/></w:rPr><w:t>Stil</w:t></w:r></w:p></w:body></w:document>`;
    const html = await docxToHtml(await buildDocx({ document, styles: SAMPLE_STYLES }));
    expect(html).toContain('font-weight:bold');
    expect(html).toContain('Stil');
  });

  it('numPr + numbering.xml bullet → <ul><li>', async () => {
    const document = `<?xml version="1.0"?>
<w:document ${NAMESPACE}><w:body>
  <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Bir</w:t></w:r></w:p>
  <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>İki</w:t></w:r></w:p>
  <w:p><w:r><w:t>Normal</w:t></w:r></w:p>
</w:body></w:document>`;
    const html = await docxToHtml(
      await buildDocx({ document, styles: SAMPLE_STYLES, numbering: SAMPLE_NUMBERING }),
    );
    expect(html).toContain('<ul><li');
    expect(html).toContain('Bir');
    expect(html).toContain('İki');
    expect(html).toContain('</ul><p');
  });

  it('bozuk/eksik DOCX → DocxReadError', async () => {
    await expect(docxToHtml(new Uint8Array([1, 2, 3, 4]))).rejects.toBeInstanceOf(DocxReadError);
    const zip = new JSZip();
    zip.file('word/document.xml', '<not-xml');
    await expect(
      docxToHtml(await zip.generateAsync({ type: 'uint8array' })),
    ).rejects.toBeInstanceOf(DocxReadError);
  });
});

describe('docxToUdf', () => {
  it('stil, tab ve tabloyu UDF modeline taşır; pgMar → pageFormat', async () => {
    const udf = await docxToUdf(
      await buildDocx({ document: SAMPLE_DOCUMENT, styles: SAMPLE_STYLES }),
    );
    const parsed = await parseUdf(udf);
    const paragraphs = parsed.elements.filter((element) => element.type === 'paragraph');
    const first = paragraphs.find((paragraph) =>
      paragraph.contents.some(
        (content) =>
          parsed.content.slice(content.startOffset, content.startOffset + content.length) ===
          'Baslik',
      ),
    );
    if (!first || first.type !== 'paragraph') throw new Error('baslik paragrafi yok');
    expect(first.alignment).toBe(1);
    const titlePiece = first.contents.find(
      (content) =>
        parsed.content.slice(content.startOffset, content.startOffset + content.length) ===
        'Baslik',
    );
    expect(titlePiece).toEqual(
      expect.objectContaining({
        bold: true,
        italic: true,
        underline: true,
        size: 13,
        foreground: expect.any(Number),
      }),
    );

    const tabParagraph = paragraphs.find((paragraph) =>
      paragraph.contents.some((content) => content.isTab),
    );
    expect(tabParagraph?.tabStops).toBe('165.0:0:0');
    expect(tabParagraph?.contents.filter((content) => content.isTab)).toHaveLength(1);

    const table = parsed.elements.find((element) => element.type === 'table');
    if (!table || table.type !== 'table') throw new Error('tablo yok');
    expect(table.rows).toHaveLength(2);
    expect(table.rows[0].cells[0].colspan).toBe(2);
    expect(table.rows[0].cells[0].fillColor).toBeDefined();
    expect(table.rows[0].cells[1].rowspan).toBe(2);

    // 1440 twip = 2.54 cm; 1134 twip = 2 cm; 850 twip = 1.5 cm
    expect(parsed.properties.pageFormat.topMargin).toBeCloseTo(72, 1);
    expect(parsed.properties.pageFormat.rightMargin).toBeCloseTo(56.69, 1);
    expect(parsed.properties.pageFormat.leftMargin).toBeCloseTo(42.52, 1);
  });

  it('options.margins belgenin pgMar değerini ezer', async () => {
    const udf = await docxToUdf(
      await buildDocx({ document: SAMPLE_DOCUMENT, styles: SAMPLE_STYLES }),
      { margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    );
    const parsed = await parseUdf(udf);
    expect(parsed.properties.pageFormat.topMargin).toBeCloseTo(28.35, 1);
  });

  it('renderHtmlToDocx → docxToUdf turu stil ve tab duraklarını korur', async () => {
    const html =
      '<style>.bold{font-weight:bold}.italic{font-style:italic}.underline{text-decoration:underline}</style>' +
      '<p style="tab-stops: 165pt">Ad<span class="udf-tab">\t</span>: <span class="bold italic">Ali</span> ' +
      '<span class="underline">Veli</span></p>';
    const docx = await renderHtmlToDocx(html);
    const parsed = await parseUdf(await docxToUdf(docx));
    const paragraph = parsed.elements.find(
      (element) =>
        element.type === 'paragraph' && element.contents.some((content) => content.isTab),
    );
    if (!paragraph || paragraph.type !== 'paragraph') throw new Error('paragraf yok');
    expect(paragraph.tabStops).toBe('165.0:0:0');
    expect(paragraph.contents.filter((content) => content.isTab)).toHaveLength(1);
    const pieces = paragraph.contents.map((content) => ({
      text: parsed.content.slice(content.startOffset, content.startOffset + content.length),
      bold: content.bold,
      italic: content.italic,
      underline: content.underline,
    }));
    expect(pieces).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: 'Ali', bold: true, italic: true }),
        expect.objectContaining({ text: 'Veli', underline: true }),
      ]),
    );
  });
});

describe('w:pBdr alt kenarlık → footer (SPEC §9.5)', () => {
  const bottomBorder =
    '<w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1"/></w:pBdr></w:pPr>';

  const docWith = (body: string) =>
    `<?xml version="1.0"?>\n<w:document ${NAMESPACE}><w:body>${body}</w:body></w:document>`;

  it('son anlamlı paragrafın alt kenarlığını footer pageNumber-spec’e eşler', async () => {
    const bytes = await buildDocx({
      document: docWith(
        '<w:p><w:r><w:t>Govde paragrafi</w:t></w:r></w:p>' +
          `<w:p>${bottomBorder}<w:r><w:t>Alt bilgi satiri</w:t></w:r></w:p>` +
          '<w:p/>',
      ),
    });

    const html = await docxToHtml(bytes);
    expect(html).toContain('<footer data-page-number-spec="BSP32_2088">');
    expect(html).toContain('Alt bilgi satiri');

    const parsed = await parseUdf(await docxToUdf(bytes));
    const footer = parsed.elements.find((element) => element.type === 'footer');
    if (!footer || footer.type !== 'footer') throw new Error('footer yok');
    expect(footer.pageNumberSpec).toBe('BSP32_2088');
    const footerText = footer.paragraphs
      .flatMap((paragraph) => paragraph.contents)
      .map((content) => parsed.content.slice(content.startOffset, content.startOffset + content.length))
      .join('');
    expect(footerText).toContain('Alt bilgi satiri');

    const bodyText = parsed.elements
      .filter((element) => element.type === 'paragraph')
      .flatMap((paragraph) => paragraph.contents)
      .map((content) => parsed.content.slice(content.startOffset, content.startOffset + content.length))
      .join(' ');
    expect(bodyText).toContain('Govde paragrafi');
    expect(bodyText).not.toContain('Alt bilgi satiri');
  });

  it('yalnız çizgi paragrafında boş footer yine pageNumber-spec taşır', async () => {
    const bytes = await buildDocx({
      document: docWith(
        '<w:p><w:r><w:t>Govde</w:t></w:r></w:p>' + `<w:p>${bottomBorder}</w:p>`,
      ),
    });
    const html = await docxToHtml(bytes);
    expect(html).toContain('<footer data-page-number-spec="BSP32_2088">');
    const parsed = await parseUdf(await docxToUdf(bytes));
    const footer = parsed.elements.find((element) => element.type === 'footer');
    if (!footer || footer.type !== 'footer') throw new Error('footer yok');
    expect(footer.pageNumberSpec).toBe('BSP32_2088');
  });

  it('iç içe w:sdt içeriği (belge ortası/sonu) footer üretmez', async () => {
    const mid = await buildDocx({
      document: docWith(
        '<w:p><w:r><w:t>Once</w:t></w:r></w:p>' +
          `<w:sdt><w:sdtContent><w:p>${bottomBorder}<w:r><w:t>Sdt ic</w:t></w:r></w:p></w:sdtContent></w:sdt>` +
          '<w:p><w:r><w:t>Son</w:t></w:r></w:p>',
      ),
    });
    expect(await docxToHtml(mid)).not.toContain('<footer');
    const midParsed = await parseUdf(await docxToUdf(mid));
    expect(midParsed.elements.some((element) => element.type === 'footer')).toBe(false);

    const trailing = await buildDocx({
      document: docWith(
        '<w:p><w:r><w:t>Once</w:t></w:r></w:p>' +
          `<w:sdt><w:sdtContent><w:p>${bottomBorder}<w:r><w:t>Sdt son</w:t></w:r></w:p></w:sdtContent></w:sdt>`,
      ),
    });
    expect(await docxToHtml(trailing)).not.toContain('<footer');
  });

  it('gövde ortası, top ve val=none kenarlıkları footer üretmez', async () => {
    const mid = await buildDocx({
      document: docWith(
        `<w:p>${bottomBorder}<w:r><w:t>Orta</w:t></w:r></w:p>` +
          '<w:p><w:r><w:t>Son</w:t></w:r></w:p>',
      ),
    });
    const midHtml = await docxToHtml(mid);
    expect(midHtml).not.toContain('<footer');
    const midParsed = await parseUdf(await docxToUdf(mid));
    expect(midParsed.elements.some((element) => element.type === 'footer')).toBe(false);

    const topOnly = await buildDocx({
      document: docWith(
        '<w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="6"/></w:pBdr></w:pPr>' +
          '<w:r><w:t>Ust cizgi</w:t></w:r></w:p>',
      ),
    });
    expect(await docxToHtml(topOnly)).not.toContain('<footer');

    const noneVal = await buildDocx({
      document: docWith(
        '<w:p><w:pPr><w:pBdr><w:bottom w:val="none"/></w:pBdr></w:pPr>' +
          '<w:r><w:t>Kenarliksiz</w:t></w:r></w:p>',
      ),
    });
    expect(await docxToHtml(noneVal)).not.toContain('<footer');
  });
});
