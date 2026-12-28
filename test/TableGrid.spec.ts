import JSZip from 'jszip';
import { convertHtmlToUdfBytes } from '../src/adapters/browser';
import { parseUdf, renderUdfHtml } from '../src/parsers/UDFParser';
import { sanitizeEditorHtml } from '../src/formats/editor-html';
import { fitImage } from '../src/utils/image-fit';
import { columnWeights } from '../src/utils/table-grid';

/**
 * docs/UDF_EDITOR.md §24 — tablo, hücre ve resim. Beklenen değerler UYAP Doküman
 * Editörü 5.4.20'de açılan belgelerin PDF çıktısında ölçüldü.
 */

async function table(
  rows: Array<{ cells: string[]; spans?: string }>,
  attrs: string,
): Promise<Uint8Array> {
  let text = '';
  const cell = (value: string) => {
    const start = text.length;
    text += `${value}\n`;
    return `<cell><paragraph><content startOffset="${start}" length="${value.length + 1}" /></paragraph></cell>`;
  };
  const xmlRows = rows
    .map(
      ({ cells, spans }, index) =>
        `<row rowName="row${index + 1}" rowType="dataRow"${spans ? ` columnSpans="${spans}"` : ''}>${cells.map(cell).join('')}</row>`,
    )
    .join('');
  const zip = new JSZip();
  zip.file(
    'content.xml',
    `<?xml version="1.0"?><template format_id="1.8"><content><![CDATA[${text}]]></content>
<properties><pageFormat mediaSizeName="1" leftMargin="70.875" rightMargin="70.875" topMargin="70.875" bottomMargin="70.875" paperOrientation="1" /></properties>
<elements><table tableName="Sabit" ${attrs}>${xmlRows}</table></elements>
<styles><style name="hvl-default" family="Times New Roman" size="12" /></styles></template>`,
  );
  return zip.generateAsync({ type: 'uint8array' });
}

const xmlOf = async (bytes: Uint8Array) =>
  (await JSZip.loadAsync(bytes)).file('content.xml')!.async('string');
const render = async (bytes: Uint8Array) => renderUdfHtml(await parseUdf(bytes));
const reopen = async (bytes: Uint8Array) =>
  xmlOf(
    await convertHtmlToUdfBytes(await render(bytes), {
      margins: { top: 70.87, right: 70.87, bottom: 70.87, left: 70.87 },
    }),
  );
const spansOf = (xml: string) =>
  [...xml.matchAll(/columnSpans="([^"]*)"/g)].map((match) => match[1].split(',').map(Number));
const ratios = (weights: number[]) => {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => Math.round((weight / total) * 1000) / 1000);
};

describe('columnWeights', () => {
  it('oranı puntoya yuvarlamaz', () => {
    expect(columnWeights([56.75, 227, 170.25])).toEqual([57, 228, 171]);
    expect(columnWeights([227, 227])).toEqual([227, 227]);
  });

  it('hiçbir sütunu sıfıra indirmez', () => {
    expect(Math.min(...columnWeights([0.2, 453.8]))).toBeGreaterThan(0);
  });
});

describe('sütun genişlikleri', () => {
  it('açıp kaydedince oranlar değişmez', async () => {
    const bytes = await table(
      [{ cells: ['a', 'b', 'c'] }],
      'columnCount="3" columnSpans="50,200,150" border="borderCell"',
    );
    expect(ratios(spansOf(await reopen(bytes))[0])).toEqual(ratios([50, 200, 150]));
  });

  it('editör temizliği colgroup ve col etiketlerini korur', () => {
    const html =
      '<table><colgroup><col style="width: 75.67px;"><col></colgroup><tbody><tr><td colwidth="75.67">a</td><td>b</td></tr></tbody></table>';
    const clean = sanitizeEditorHtml(html);
    expect(clean).toMatch(/<colgroup><col style="width: ?75\.67px;?"/);
    expect(clean).toContain('colwidth="75.67"');
  });

  it('satırın kendi ağırlığı birleşik hücre olarak açılır ve öyle yazılır', async () => {
    const bytes = await table(
      [{ cells: ['a', 'b', 'c'] }, { cells: ['geniş', 'd'], spans: '200,100' }],
      'columnCount="3" columnSpans="100,100,100" border="borderCell"',
    );
    expect(await render(bytes)).toMatch(/<td colspan="2"[^>]*>(?:(?!<\/td>).)*geniş/s);
    const spans = spansOf(await reopen(bytes));
    expect(ratios(spans[spans.length - 1])).toEqual(ratios([200, 100]));
  });
});

describe('tablo çizgisi ve hücre girintisi', () => {
  it('alt bilgideki tablonun çizgisi dosyada kalır, UYAP gibi çizilmez', async () => {
    const html = '<p>x</p><footer><table><tr><td>a</td><td>b</td></tr></table></footer>';
    const doc = await parseUdf(await convertHtmlToUdfBytes(html));
    expect(JSON.stringify(doc.elements)).toContain('borderCell');
    expect(renderUdfHtml(doc)).toContain('footer td, footer th { outline: none !important; }');
  });

  it('UYAP çizgiyi yalnız borderCell ile çizer', async () => {
    const lines = '<table border="1"><tr><td>a</td><td>b</td></tr></table>';
    expect(await xmlOf(await convertHtmlToUdfBytes(lines))).toContain('border="borderCell"');
    const bare = '<table style="border:none"><tr><td>a</td><td>b</td></tr></table>';
    expect(await xmlOf(await convertHtmlToUdfBytes(bare))).toContain('border="borderNone"');
  });

  it('aşağı birleşik hücrenin altına boş hücre yazar: sonraki hücreler kaymaz', async () => {
    const xml = await xmlOf(
      await convertHtmlToUdfBytes(
        '<table><tr><td rowspan="2">a</td><td>b</td></tr><tr><td>c</td></tr></table>',
      ),
    );
    const rows = xml.match(/<row [\s\S]*?<\/row>/g)!;
    expect(rows.map((row) => row.match(/<cell/g)!.length)).toEqual([2, 2]);
  });
});

describe('fitImage', () => {
  const area = { width: 454, height: 701 };

  it('sığan resme dokunmaz', () => {
    expect(fitImage({ width: 300, height: 200 }, area)).toEqual({ width: 300, height: 200 });
  });

  it('geniş resmi oranını bozmadan yazı alanına indirir', () => {
    expect(fitImage({ width: 908, height: 400 }, area)).toEqual({ width: 454, height: 200 });
  });

  it('uzun resmin altında satır payı kalır', () => {
    expect(fitImage({ width: 100, height: 1378 }, area).height).toBeCloseTo(689, 5);
  });
});
