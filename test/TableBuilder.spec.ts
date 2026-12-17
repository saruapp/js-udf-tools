import JSZip from 'jszip';
import { convertHtmlToUdfBytes } from '../src/adapters/browser';
import { udfToHtml } from '../src/formats/html';
import { parseUdf, renderUdfHtml } from '../src/parsers/UDFParser';

const A4_WIDTH_PT = (21 * 72) / 2.54;
const MARGIN_25CM_PT = (2.5 * 72) / 2.54;
const CONTENT_WIDTH_PT = A4_WIDTH_PT - 2 * MARGIN_25CM_PT;
const MARGINS_25CM = {
  top: MARGIN_25CM_PT,
  bottom: MARGIN_25CM_PT,
  left: MARGIN_25CM_PT,
  right: MARGIN_25CM_PT,
};

async function contentXml(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  return zip.file('content.xml')!.async('string');
}

function columnSpansFrom(xml: string): number[] {
  const match = xml.match(/columnSpans="([^"]*)"/);
  return (match?.[1] ?? '').split(',').map(Number);
}

describe('table output (UYAP format)', () => {
  it('writes table and row attributes with UYAP defaults', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<table><tr><th>Ad</th><th>Soyad</th></tr><tr><td>Ali</td><td>Veli</td></tr></table>',
    );
    const xml = await contentXml(bytes);

    expect(xml).toContain('tableName="Sabit"');
    expect(xml).toContain('columnCount="2"');
    expect(xml).toContain('border="borderCell"');
    expect(xml).toContain('rowName="row1"');
    expect(xml).toContain('rowName="row2"');
    expect(xml.match(/rowType="dataRow"/g)).toHaveLength(2);
  });

  it('writes UYAP table border (borderCell) without geometry attributes and leaves cells bare', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<table>' +
        '<tr><td>A</td><td>B</td><td>C</td></tr>' +
        '<tr><td style="vertical-align:middle">D</td><td>E</td><td>F</td></tr>' +
        '</table>',
    );
    const xml = await contentXml(bytes);
    const tableTag = xml.match(/<table[^>]*>/)?.[0] ?? '';

    expect(tableTag).toContain('tableName="Sabit"');
    expect(tableTag).toContain('border="borderCell"');
    // Varsayılan tabloda kenarlık yalnız `border="borderCell"` ile gelir.
    expect(tableTag).not.toContain('borderStyle');
    expect(tableTag).not.toContain('borderWidth');
    expect(tableTag).not.toContain('borderColor');
    expect(tableTag).not.toContain('borderSpec');
    expect(xml.match(/<cell>/g)).toHaveLength(6);
    expect(xml).not.toMatch(/<cell[^>]*border=/);
    expect(xml).not.toMatch(/<cell[^>]*align=/);
    expect(xml).not.toMatch(/<cell[^>]*borderSpec/);
    expect(xml).not.toContain('vAlign=');
    expect(xml).not.toContain('hAlign=');
    expect(xml).not.toContain('bgColor=');
  });

  it('writes fillColor only for cells with a background color', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<table><tr><td style="background-color:#fff">A</td><td>B</td></tr></table>',
    );
    const xml = await contentXml(bytes);

    expect(xml).toContain('<cell fillColor="-1">');
    expect(xml.match(/fillColor="/g)).toHaveLength(1);
  });

  it('writes rowspan only when greater than 1 and keeps colspan', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<table><tr><td colspan="2">A</td><td rowspan="1">B</td></tr>' +
        '<tr><td>C</td><td rowspan="2">D</td></tr></table>',
    );
    const xml = await contentXml(bytes);

    expect(xml).toContain('colspan="2"');
    expect(xml).toContain('rowspan="2"');
    expect(xml).not.toContain('rowspan="1"');
  });

  it('computes equal columnSpans as whole points from the page content width', async () => {
    // A4 = 21cm = 595.2756pt; varsayılan sol/sağ 42.525pt → 510.2256pt / 2 = 255.1 → 255
    const bytes = await convertHtmlToUdfBytes(
      '<table><tr><td>A</td><td>B</td></tr></table>',
    );
    expect(await contentXml(bytes)).toContain('columnSpans="255,255"');
  });

  it('accounts for custom left/right margins in columnSpans', async () => {
    // 595.2756 - 100 - 100 = 395.2756pt / 3 = 131.7585 → 132,132,131 (toplam 395)
    const bytes = await convertHtmlToUdfBytes(
      '<table><tr><td>A</td><td>B</td><td>C</td></tr></table>',
      { margins: { top: 50, bottom: 50, left: 100, right: 100 } },
    );
    const spans = columnSpansFrom(await contentXml(bytes));
    expect(spans).toEqual([132, 132, 131]);
    expect(spans.reduce((sum, value) => sum + value, 0)).toBe(395);
  });

  it('keeps 3-column columnSpans total within the content width (453pt)', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<table><tr><td>A</td><td>B</td><td>C</td></tr>' +
        '<tr><td>D</td><td>E</td><td>F</td></tr></table>',
      { margins: MARGINS_25CM },
    );
    const spans = columnSpansFrom(await contentXml(bytes));

    expect(spans).toEqual([151, 151, 151]);
    const total = spans.reduce((sum, value) => sum + value, 0);
    expect(total).toBe(453);
    expect(total).toBeLessThanOrEqual(CONTENT_WIDTH_PT);
  });

  it('uses colgroup/col widths as ratios when present', async () => {
    // 510.2256pt × %25 = 127.5564 → 128; × %75 = 382.6692 → 383 (toplam 510)
    const bytes = await convertHtmlToUdfBytes(
      '<table><colgroup><col style="width:25%"><col style="width:75%"></colgroup>' +
        '<tr><td>A</td><td>B</td></tr></table>',
    );
    const spans = columnSpansFrom(await contentXml(bytes));
    expect(spans).toEqual([128, 382]);
    expect(spans.reduce((sum, value) => sum + value, 0)).toBe(510);
  });

  it('gives remaining width to columns without a declared width', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<table><colgroup><col style="width:25%"><col></colgroup>' +
        '<tr><td>A</td><td>B</td></tr></table>',
    );
    const spans = columnSpansFrom(await contentXml(bytes));
    expect(spans).toEqual([128, 382]);
  });

  it('ignores col min-width and inherited table width when computing columnSpans', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<style>table { width: 100%; }</style>' +
        '<table><colgroup>' +
        '<col style="min-width: 25px"><col style="min-width: 25px">' +
        '<col style="min-width: 25px"></colgroup>' +
        '<tbody><tr><td>A</td><td>B</td><td>C</td></tr></tbody></table>',
      { margins: MARGINS_25CM },
    );
    const spans = columnSpansFrom(await contentXml(bytes));

    expect(spans).toEqual([151, 151, 151]);
    expect(spans.reduce((sum, value) => sum + value, 0)).toBe(453);
  });

  it('shrinks columnSpans proportionally when declared widths exceed the content width', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<table><colgroup><col style="width: 300pt"><col style="width: 300pt"></colgroup>' +
        '<tr><td>A</td><td>B</td></tr></table>',
      { margins: MARGINS_25CM },
    );
    const spans = columnSpansFrom(await contentXml(bytes));
    const total = spans.reduce((sum, value) => sum + value, 0);

    expect(spans).toEqual([227, 226]);
    expect(total).toBe(453);
    expect(total).toBeLessThanOrEqual(CONTENT_WIDTH_PT);
  });

  it('round-trips cell borders via the viewer stylesheet (td border)', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<table><tr><td>A</td><td>B</td><td>C</td></tr>' +
        '<tr><td>D</td><td>E</td><td>F</td></tr></table>',
    );
    const html = await udfToHtml(bytes);

    expect(html).toContain('td{border:0.5pt solid #000');
    expect((html.match(/<td/g) ?? []).length).toBe(6);
  });
});

describe('table paragraphs', () => {
  it('keeps an empty table (all cells empty) in the output', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<table><tbody>' +
        '<tr><th><p></p></th><th><p></p></th><th><p></p></th></tr>' +
        '<tr><td><p></p></td><td><p></p></td><td><p></p></td></tr>' +
        '</tbody></table>',
    );
    const xml = await contentXml(bytes);

    expect(xml).toMatch(/<table[^>]*border="borderCell"/);
    expect(xml.match(/<cell>/g)).toHaveLength(6);
  });

  const HTML =
    '<p>Üst</p>' +
    '<table><tr><td>Sol üst</td><td></td></tr>' +
    '<tr><td>Sol alt</td><td>Sağ alt</td></tr></table>' +
    '<p>Alt</p>';

  it('does not emit cell paragraphs again as top-level blocks', async () => {
    const bytes = await convertHtmlToUdfBytes(HTML);
    const doc = await parseUdf(bytes);
    const topLevelParagraphs = doc.elements.filter(
      (element) => element.type === 'paragraph',
    );
    const tables = doc.elements.filter((element) => element.type === 'table');

    expect(topLevelParagraphs).toHaveLength(2);
    expect(tables).toHaveLength(1);
  });

  it('round-trips each cell text exactly once and keeps an empty paragraph in empty cells', async () => {
    const bytes = await convertHtmlToUdfBytes(HTML);
    const doc = await parseUdf(bytes);
    const table = doc.elements.find((element) => element.type === 'table');
    expect(table && table.type === 'table' ? table.rows : []).toHaveLength(2);
    if (!table || table.type !== 'table') return;

    // Boş hücrede en az bir paragraf ve içerik referansı olmalı (<cell/> yazılmaz).
    const emptyCell = table.rows[0].cells[1];
    expect(emptyCell.paragraphs.length).toBeGreaterThanOrEqual(1);
    expect(emptyCell.paragraphs[0].contents.length).toBeGreaterThanOrEqual(1);
    const xml = await contentXml(bytes);
    expect(xml).not.toContain('<cell/>');
    expect(xml).not.toContain('<paragraph Alignment="0" LeftIndent="0" RightIndent="0"/>');

    const html = renderUdfHtml(doc, { layout: 'flow' });
    expect((html.match(/Sol üst/g) ?? []).length).toBe(1);
    expect((html.match(/Sol alt/g) ?? []).length).toBe(1);
    expect((html.match(/Sağ alt/g) ?? []).length).toBe(1);
  });
});
