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

  // UYAP ağırlıkları tablonun enine böler: önemli olan toplam değil orandır (§24).
  it('writes equal columnSpans as whole numbers close to the page content width', async () => {
    // A4 = 21cm = 595.2756pt; varsayılan sol/sağ 42.525pt → 511pt (yukarı yuvarlanır) / 2
    const bytes = await convertHtmlToUdfBytes('<table><tr><td>A</td><td>B</td></tr></table>');
    expect(await contentXml(bytes)).toContain('columnSpans="256,256"');
  });

  it('accounts for custom left/right margins in columnSpans', async () => {
    // 595.2756 - 100 - 100 = 395.2756 → 396pt / 3
    const bytes = await convertHtmlToUdfBytes(
      '<table><tr><td>A</td><td>B</td><td>C</td></tr></table>',
      { margins: { top: 50, bottom: 50, left: 100, right: 100 } },
    );
    const spans = columnSpansFrom(await contentXml(bytes));
    expect(spans).toEqual([132, 132, 132]);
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
    const bytes = await convertHtmlToUdfBytes(
      '<table><colgroup><col style="width:25%"><col style="width:75%"></colgroup>' +
        '<tr><td>A</td><td>B</td></tr></table>',
    );
    const spans = columnSpansFrom(await contentXml(bytes));
    expect(spans).toEqual([128, 384]);
  });

  it('gives remaining width to columns without a declared width', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<table><colgroup><col style="width:25%"><col></colgroup>' +
        '<tr><td>A</td><td>B</td></tr></table>',
    );
    const spans = columnSpansFrom(await contentXml(bytes));
    expect(spans).toEqual([128, 384]);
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
    expect(spans).toEqual([227, 227]);
  });

  it('round-trips cell borders via the viewer stylesheet (td border)', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<table><tr><td>A</td><td>B</td><td>C</td></tr>' +
        '<tr><td>D</td><td>E</td><td>F</td></tr></table>',
    );
    const html = await udfToHtml(bytes);

    expect(html).toContain('td, th { outline: 1px solid #000');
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
    const topLevelParagraphs = doc.elements.filter((element) => element.type === 'paragraph');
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

/** Çizgisiz tablo: SARU belgelerinin anteti (SPEC §9.74, AK7). */
describe('çizgisiz tablo', () => {
  const cells = '<tr><td style="border:none">A</td><td style="border:none">B</td></tr>';

  it.each([
    'border:none',
    'border: none;border-collapse:collapse',
    'border:0',
    // Editör kaydederken `border: none` değerini böyle açar.
    'width: 100%; border-width: medium; border-style: none; border-color: currentcolor',
  ])('%s stilli tablo UDF içine borderNone olarak yazılır', async (style) => {
    const xml = await contentXml(
      await convertHtmlToUdfBytes(`<table style="${style}">${cells}</table>`),
    );
    expect(xml).toMatch(/<table[^>]*border="borderNone"/);
  });

  it('kaydedilip yeniden açılınca da çizgisizdir; çizgili tablo çizgili kalır', async () => {
    const html = renderUdfHtml(
      await parseUdf(
        await convertHtmlToUdfBytes(
          `<table style="border:none">${cells}</table><table><tr><td>C</td></tr></table>`,
        ),
      ),
    );
    const [plain, lined] = html.match(/<table[\s\S]*?<\/table>/g)!;
    const tags = plain.match(/<td[^>]*>/g)!;
    expect(tags).toHaveLength(2);
    for (const tag of tags) expect(tag).toMatch(/border:\s*none/);
    expect(lined).not.toMatch(/border:\s*none/);
  });

  it('üst bilgideki antet tablosu da çizgisiz kalır', async () => {
    const source = `<header><table style="border:none">${cells}</table></header><p>Gövde</p>`;
    const first = await convertHtmlToUdfBytes(source);
    const html = renderUdfHtml(await parseUdf(first));
    const second = await convertHtmlToUdfBytes(html);
    for (const bytes of [first, second]) {
      expect(await contentXml(bytes)).toMatch(
        /<header>[\s\S]*<table[^>]*border="borderNone"[\s\S]*<\/header>/,
      );
    }
    expect(html.match(/<td[^>]*>/g)).toEqual(Array(2).fill('<td style="border:none;padding:0">'));
  });

  it('ikinci kayıtta da çizgisiz kalır', async () => {
    const once = renderUdfHtml(
      await parseUdf(await convertHtmlToUdfBytes(`<table style="border:none">${cells}</table>`)),
    );
    const xml = await contentXml(await convertHtmlToUdfBytes(once));
    expect(xml).toMatch(/<table[^>]*border="borderNone"/);
  });
});

// docs/UDF_EDITOR.md §21, AK5: hücrede alt alta satırlar ayrı paragraf kalır.
describe('çok satırlı hücre', () => {
  async function cellTexts(html: string): Promise<string[][]> {
    const xml = await contentXml(await convertHtmlToUdfBytes(html));
    const content = xml.match(/<content><!\[CDATA\[([\s\S]*?)\]\]><\/content>/)![1];
    return xml.match(/<cell[^>]*>[\s\S]*?<\/cell>/g)!.map((cell) =>
      cell.match(/<paragraph[^>]*?(?:\/>|>[\s\S]*?<\/paragraph>)/g)!.map((paragraph) =>
        [...paragraph.matchAll(/startOffset="(\d+)" length="(\d+)"/g)]
          .map((item) => content.slice(Number(item[1]), Number(item[1]) + Number(item[2])))
          .join('')
          .trim(),
      ),
    );
  }

  it('her satır ayrı paragraf olur, aradaki boş satır kalır', async () => {
    expect(
      await cellTexts(
        '<table><tr><td><p>Ayşe Örnek</p><p></p><p>Başvurucu</p></td><td><p>Tek</p></td></tr></table>',
      ),
    ).toEqual([['Ayşe Örnek', '', 'Başvurucu'], ['Tek']]);
  });

  it('paragrafsız hücre bugünkü gibi tek paragraftır', async () => {
    expect(await cellTexts('<table><tr><td>A <b>B</b></td><td></td></tr></table>')).toEqual([
      ['A B'],
      [''],
    ]);
  });

  it('kaydedilip yeniden açılınca satır sayısı değişmez', async () => {
    const once = renderUdfHtml(
      await parseUdf(
        await convertHtmlToUdfBytes(
          '<table><tr><td><p style="text-align:center">Bir</p><p style="text-align:center">İki</p></td></tr></table>',
        ),
      ),
    );
    expect(await cellTexts(once)).toEqual([['Bir', 'İki']]);
    expect(once.match(/text-align:\s*center/g)).toHaveLength(2);
  });
});
