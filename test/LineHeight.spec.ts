import JSZip from 'jszip';
import * as browserEntry from '../src/browser';
import { convertHtmlToUdfBytes } from '../src/adapters/browser';
import { parseUdf, renderUdfHtml } from '../src/parsers/UDFParser';

/**
 * docs/UDF_EDITOR.md §21, madde 9 ve 10 (AK11, AK13).
 *
 * Beklenen değerler UYAP Doküman Editörü 5.4.20'nin PDF çıktısında ölçüldü:
 * bir satırın yüksekliği = yukarı yuvarla(punto × yazı tipi oranı).
 */
type LineHeight = (family: string | undefined, sizePt: number, lineSpacing?: number) => number;

function uyapLineHeight(...args: Parameters<LineHeight>): number {
  const fn = (browserEntry as unknown as { uyapLineHeightPt?: LineHeight }).uyapLineHeightPt;
  expect(typeof fn).toBe('function');
  return fn!(...args);
}

describe('uyapLineHeightPt', () => {
  it.each([
    ['Times New Roman', 14],
    ['Arial', 14],
    ['Calibri', 15],
    ['Cambria', 15],
    ['Verdana', 15],
    ['Tahoma', 15],
    ['Courier New', 14],
    ['Consolas', 15],
  ])('%s 12 punto satırı %d pt', (family, expected) => {
    expect(uyapLineHeight(family, 12)).toBe(expected);
  });

  it.each([
    [8, 10],
    [10, 12],
    [11, 13],
    [14, 17],
    [16, 19],
    [24, 28],
  ])('Times New Roman %d punto satırı %d pt', (size, expected) => {
    expect(uyapLineHeight('Times New Roman', size)).toBe(expected);
  });

  it.each([
    [1.5, 20],
    [2, 28],
    [2.5, 34],
  ])('%d aralık ölçülenden en çok 1 pt farklıdır', (spacing, measured) => {
    expect(Math.abs(uyapLineHeight('Times New Roman', 12, spacing) - measured)).toBeLessThanOrEqual(
      1,
    );
  });

  it('CSS yazı tipi listesini ve tırnaklı adı tanır', () => {
    expect(uyapLineHeight("'Calibri', sans-serif", 12)).toBe(15);
  });

  it('bilinmeyen yazı tipinde oran 1,15 alınır', () => {
    expect(uyapLineHeight('Bilinmeyen Yazı', 20)).toBe(23);
    expect(uyapLineHeight(undefined, 20)).toBe(23);
  });
});

describe('paragraf boşluğu (SpaceAbove / SpaceBelow)', () => {
  async function udf(attrs: string): Promise<Uint8Array> {
    const zip = new JSZip();
    zip.file(
      'content.xml',
      '<?xml version="1.0" encoding="UTF-8" ?><template format_id="1.8"><content><![CDATA[metin\n]]></content>' +
        '<properties><pageFormat mediaSizeName="1" leftMargin="42.5" rightMargin="42.5" topMargin="42.5" bottomMargin="42.5" paperOrientation="1" /></properties>' +
        `<elements resolver="hvl-default"><paragraph Alignment="0" ${attrs}><content startOffset="0" length="6" /></paragraph></elements>` +
        '<styles><style name="hvl-default" family="Times New Roman" size="12" /></styles></template>',
    );
    return zip.generateAsync({ type: 'uint8array' });
  }

  const htmlOf = async (attrs: string) => renderUdfHtml(await parseUdf(await udf(attrs)));

  it('UYAP adlarıyla yazılan boşluk okunur', async () => {
    const html = await htmlOf('SpaceAbove="3.0" SpaceBelow="1.5"');
    expect(html).toMatch(/margin-top:\s*3pt/);
    expect(html).toMatch(/margin-bottom:\s*1\.5pt/);
  });

  it('eski dosyalarımızdaki SpaceBefore / SpaceAfter okunmaya devam eder', async () => {
    const html = await htmlOf('SpaceBefore="4" SpaceAfter="2"');
    expect(html).toMatch(/margin-top:\s*4pt/);
    expect(html).toMatch(/margin-bottom:\s*2pt/);
  });

  it('boşluk UYAP adlarıyla geri yazılır, satır aralığı değeri değişmez', async () => {
    const html = await htmlOf('SpaceAbove="3.0" SpaceBelow="1.5" LineSpacing="0.5"');
    const zip = await JSZip.loadAsync(await convertHtmlToUdfBytes(html));
    const paragraph = (await zip.file('content.xml')!.async('string')).match(
      /<paragraph[^>]*>/,
    )![0];

    expect(paragraph).toMatch(/SpaceAbove="3(\.0)?"/);
    expect(paragraph).toContain('SpaceBelow="1.5"');
    expect(paragraph).toContain('LineSpacing="0.5"');
    expect(paragraph).not.toMatch(/SpaceBefore|SpaceAfter/);
  });
});
