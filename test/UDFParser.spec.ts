import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { convertHtmlToUdfBytes } from '../src/adapters/browser';
import { UDFConverter } from '../src/core/UDFConverter';
import { NodeFileSystem } from '../src/adapters/node/NodeFileSystem';
import type { UDFParagraph } from '../src/models/UDFElements';
import { parseUdf, renderUdfHtml, type ParsedUdfDocument } from '../src/parsers/UDFParser';

/**
 * UDF → HTML parser contract (docs/Docs.md — UDFParser SPEC).
 *
 * The parser is the inverse of the writer: ZIP + content.xml → UDFDocument →
 * standalone HTML. It must preserve visible content, structure and formatting,
 * fail-soft on unknown elements and reject non-UDF input.
 */
describe('parseUdf', () => {
  let workDir: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'udf-parser-'));
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it('parses a generated UDF back into the document model', async () => {
    const converter = new UDFConverter(new NodeFileSystem());
    const path = join(workDir, 'ornek.udf');
    await converter.convert(
      '<html><body><h1>BAŞLIK</h1><p>Merhaba <strong>dünya</strong></p></body></html>',
      path,
    );

    const doc = await parseUdf(await readFile(path));

    expect(doc.content).toContain('BAŞLIK');
    expect(doc.content).toContain('Merhaba');
    expect(doc.template.format_id).toBeTruthy();
    expect(doc.styles.some((style) => style.name === 'hvl-default')).toBe(true);
    expect(doc.elements.some((element) => element.type === 'paragraph')).toBe(true);
    expect(doc.properties.pageFormat.mediaSizeName).toBeTruthy();
  });

  it('rejects input that is not a UDF zip', async () => {
    await expect(parseUdf(Buffer.from('bu bir udf degil'))).rejects.toThrow(/UDF/);
  });

  it('rejects a zip without content.xml', async () => {
    const zip = new JSZip();
    zip.file('baska.txt', 'x');
    const bytes = await zip.generateAsync({ type: 'nodebuffer' });

    await expect(parseUdf(bytes)).rejects.toThrow(/content\.xml/);
  });

  it('rejects malformed content.xml', async () => {
    const zip = new JSZip();
    zip.file('content.xml', '<template><content');
    const bytes = await zip.generateAsync({ type: 'nodebuffer' });

    await expect(parseUdf(bytes)).rejects.toThrow(/UDF/);
  });

  it('reads new cell attributes and legacy vAlign/bgColor as fallback', async () => {
    const zip = new JSZip();
    zip.file(
      'content.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
<template format_id="1.8"><content><![CDATA[A
]]></content>
<elements resolver="hvl-default">
<table tableName="Sabit" columnCount="2" border="borderCell">
<row rowName="row1" rowType="dataRow">
<cell border="borderCell" borderSpec="15" align="vcenter" fillColor="-65536"><paragraph Alignment="0"><content startOffset="0" length="1"/></paragraph></cell>
<cell vAlign="middle" bgColor="-256" hAlign="center"><paragraph Alignment="0"><content startOffset="0" length="1"/></paragraph></cell>
</row></table></elements><styles/></template>`,
    );
    const bytes = await zip.generateAsync({ type: 'nodebuffer' });
    const doc = await parseUdf(bytes);
    const table = doc.elements.find((element) => element.type === 'table');
    if (!table || table.type !== 'table') throw new Error('tablo bulunamadı');
    const [newCell, legacyCell] = table.rows[0].cells;

    expect(newCell).toMatchObject({
      border: 'borderCell',
      borderSpec: '15',
      align: 'vcenter',
      fillColor: -65536,
    });
    expect(legacyCell).toMatchObject({
      align: 'vcenter',
      fillColor: -256,
      hAlign: 'center',
    });
  });
});

describe('renderUdfHtml', () => {
  const doc = (overrides: Partial<ParsedUdfDocument> = {}): ParsedUdfDocument => ({
    template: { format_id: 'test' },
    content: 'Merhaba dünya\nİkinci satır\n',
    properties: {
      pageFormat: {
        mediaSizeName: '1',
        leftMargin: 70.86,
        rightMargin: 70.86,
        topMargin: 56.69,
        bottomMargin: 56.69,
        paperOrientation: 'portrait',
      },
    },
    styles: [
      { name: 'default', family: 'Dialog', size: 12 },
      { name: 'hvl-default', family: 'Times New Roman', size: 12 },
    ],
    elements: [
      {
        type: 'paragraph',
        alignment: 3,
        leftIndent: 36,
        spaceAfter: 6,
        lineSpacing: 1.5,
        contents: [
          { startOffset: 0, length: 7 },
          { startOffset: 8, length: 5, bold: true, foreground: -16777216 },
        ],
      },
    ],
    ...overrides,
  });

  it('renders a standalone HTML document with page format and paragraph styles', () => {
    const html = renderUdfHtml(doc());

    expect(html).toContain('<!doctype html>');
    expect(html).toContain('@page');
    expect(html).toContain('size:A4');
    expect(html).toContain('margin:56.69pt 70.86pt 56.69pt 70.86pt');
    expect(html).toContain('text-align:justify');
    expect(html).toContain('margin-left:36pt');
    expect(html).toContain('margin-bottom:6pt');
    expect(html).toContain('line-height:1.5');
    expect(html).toContain('Merhaba');
    expect(html).toContain('dünya');
    expect(html).toContain('font-weight:bold');
    expect(html).toContain('color:#000000');
  });

  it('keeps per-run font size and foreground over the paragraph style', () => {
    const html = renderUdfHtml(
      doc({
        content: "yetkili EMRE TAŞ'ın güncel\n",
        styles: [
          {
            name: 'hvl-default',
            family: 'Times New Roman',
            size: 12,
            foreground: -16777216,
          },
        ],
        elements: [
          {
            type: 'paragraph',
            alignment: 0,
            style: 'hvl-default',
            contents: [
              { startOffset: 0, length: 8 },
              { startOffset: 8, length: 11, size: 10, foreground: -13421773 },
              { startOffset: 19, length: 7 },
            ],
          },
        ],
      }),
    );

    expect(html).toContain(
      `<span style="font-family:'Times New Roman';font-size:12pt;color:#000000">yetkili </span>`,
    );
    expect(html).toContain(
      `<span style="font-family:'Times New Roman';font-size:10pt;color:#333333">EMRE TAŞ&#39;ın</span>`,
    );
    expect(html).toContain(
      `<span style="font-family:'Times New Roman';font-size:12pt;color:#000000"> güncel</span>`,
    );
  });

  it('renders bullets, tabs, page breaks, header/footer and images', () => {
    const html = renderUdfHtml(
      doc({
        content: 'Madde\tSon\n',
        elements: [
          {
            type: 'header',
            paragraphs: [{ type: 'paragraph', alignment: 1, contents: [] }],
          },
          {
            type: 'paragraph',
            alignment: 0,
            bulleted: true,
            contents: [
              { startOffset: 0, length: 5 },
              { startOffset: 5, length: 1, isTab: true },
              { startOffset: 6, length: 3 },
            ],
          },
          { type: 'page-break' },
          {
            type: 'paragraph',
            alignment: 0,
            contents: [{ startOffset: 0, length: 5 }],
            image: { type: 'image', imageData: '/9j/4AAQSkZJRg==' },
          },
          {
            type: 'footer',
            paragraphs: [{ type: 'paragraph', alignment: 2, contents: [] }],
          },
        ],
      }),
    );

    expect(html).toContain('<header>');
    expect(html).toContain('<footer>');
    expect(html).toContain('<li style=');
    expect(html).toContain('class="udf-tab"');
    expect(html).toContain('break-after:page');
    expect(html).toContain('src="data:image/jpeg;base64,/9j/4AAQSkZJRg=="');
  });

  it('renders whole-page image paragraph as bare block img (no p wrapper)', () => {
    const html = renderUdfHtml(
      doc({
        content: '\n\n',
        elements: [
          {
            type: 'paragraph',
            alignment: 0,
            contents: [{ startOffset: 0, length: 1 }],
            image: {
              type: 'image',
              imageData: '/9j/4AAQSkZJRg==',
              width: 520,
              height: 767,
            },
          },
        ],
      }),
    );
    expect(html).toContain('src="data:image/jpeg;base64,/9j/4AAQSkZJRg=="');
    // UDF 520×767 pt → HTML px (×96/72)
    expect(html).toContain('width="693.33"');
    expect(html).toContain('height="1022.67"');
    expect(html).not.toMatch(/<p[^>]*>\s*<img/);
  });

  it('renders tables with spans and cell formatting', () => {
    const html = renderUdfHtml(
      doc({
        content: 'A\nB\n',
        elements: [
          {
            type: 'table',
            rows: [
              {
                cells: [
                  {
                    colspan: 2,
                    fillColor: -65536,
                    align: 'vcenter',
                    hAlign: 'center',
                    paragraphs: [
                      {
                        type: 'paragraph',
                        alignment: 0,
                        contents: [{ startOffset: 0, length: 1 }],
                      },
                    ],
                  },
                  {
                    paragraphs: [
                      {
                        type: 'paragraph',
                        alignment: 0,
                        contents: [{ startOffset: 2, length: 1 }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      }),
    );

    expect(html).toContain('<table');
    expect(html).toContain('colspan="2"');
    expect(html).toContain('background:#ff0000');
    expect(html).toContain('vertical-align:middle');
    expect(html).toContain('text-align:center');
    expect(html).toContain('>B<');
  });

  it('renders cell borders for borderCell and skips borderNone', () => {
    const html = renderUdfHtml(
      doc({
        content: 'A\nB\nC\n',
        elements: [
          {
            type: 'table',
            rows: [
              {
                cells: [
                  {
                    border: 'borderCell',
                    align: 'vcenter',
                    fillColor: -65536,
                    paragraphs: [
                      {
                        type: 'paragraph',
                        alignment: 0,
                        contents: [{ startOffset: 0, length: 1 }],
                      },
                    ],
                  },
                  {
                    border: 'borderNone',
                    paragraphs: [
                      {
                        type: 'paragraph',
                        alignment: 0,
                        contents: [{ startOffset: 2, length: 1 }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      }),
    );

    expect(html).toContain('border:1px solid #000');
    expect(html).toContain('background:#ff0000');
    expect(html).toContain('vertical-align:middle');
    // borderNone hücresinde kenarlık stili yok.
    expect(html).toMatch(/<td><p[^>]*>B</);
  });

  it('escapes HTML from the document text', () => {
    const html = renderUdfHtml(
      doc({
        content: '<script>alert(1)</script>\n',
        elements: [
          {
            type: 'paragraph',
            alignment: 0,
            contents: [{ startOffset: 0, length: 25 }],
          },
        ],
      }),
    );

    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;');
  });

  it('survives unknown elements and slices past the content end', () => {
    const html = renderUdfHtml(
      doc({
        content: 'abc\n',
        elements: [
          { type: 'weird' } as never,
          {
            type: 'paragraph',
            alignment: 0,
            contents: [{ startOffset: 10, length: 5 }],
          },
        ],
      }),
    );

    expect(html).toContain('<p');
  });

  it('maps landscape orientation and unknown media sizes', () => {
    const landscape = renderUdfHtml(
      doc({
        properties: {
          pageFormat: {
            mediaSizeName: '2',
            leftMargin: 20,
            rightMargin: 20,
            topMargin: 20,
            bottomMargin: 20,
            paperOrientation: 'landscape',
          },
        },
      }),
    );
    expect(landscape).toContain('size:Letter landscape');

    const fallback = renderUdfHtml(
      doc({
        properties: {
          pageFormat: {
            mediaSizeName: 'bilinmiyor',
            leftMargin: 20,
            rightMargin: 20,
            topMargin: 20,
            bottomMargin: 20,
            paperOrientation: 'portrait',
          },
        },
      }),
    );
    expect(fallback).toContain('size:A4');
  });
});

describe('renderUdfHtml — paper layout (SPEC 9.27 Rev)', () => {
  const doc = (): ParsedUdfDocument => ({
    template: { format_id: 'test' },
    content: 'Merhaba dünya\n',
    properties: {
      pageFormat: {
        mediaSizeName: '1',
        leftMargin: 70.86,
        rightMargin: 70.86,
        topMargin: 56.69,
        bottomMargin: 56.69,
        paperOrientation: 'portrait',
      },
    },
    styles: [{ name: 'default', family: 'Times New Roman', size: 12 }],
    elements: [
      {
        type: 'paragraph',
        alignment: 0,
        contents: [{ startOffset: 0, length: 7 }],
      },
    ],
  });

  it('defaults to the flow layout (PDF path unchanged)', () => {
    const html = renderUdfHtml(doc());
    expect(html).not.toContain('udf-page');
    expect(html).not.toContain('udf-sheet-viewport');
    expect(html).toContain('@page');
  });

  it('wraps the content in an A4 paper sheet with page margins', () => {
    const html = renderUdfHtml(doc(), { layout: 'paper' });

    expect(html).toContain('class="udf-sheet-viewport"');
    expect(html).toContain('class="udf-page"');
    expect(html).toContain('width:21cm');
    expect(html).toContain('min-height:29.7cm');
    expect(html).toContain('background:#e9edf2');
    expect(html).toContain('box-shadow');
    // pt → px: 56.69pt ≈ 75.59px, 70.86pt ≈ 94.48px
    expect(html).toContain('padding:75.59px 94.48px 75.59px 94.48px');
    // Betik gerekmeden dar kapsayıcıya sığdırma.
    expect(html).toContain('zoom:min(1, calc(100cqw / 21cm))');
    expect(html).not.toContain('<script');
  });
});

describe('renderUdfHtml — sayfa ayrımı (Rev 2026-12-13)', () => {
  const longDoc = (): ParsedUdfDocument => ({
    template: { format_id: 'test' },
    content: 'Kisa',
    properties: {
      pageFormat: {
        mediaSizeName: '1',
        leftMargin: 70.86,
        rightMargin: 70.86,
        topMargin: 56.69,
        bottomMargin: 56.69,
        paperOrientation: 'portrait',
      },
    },
    styles: [{ name: 'default', family: 'Times New Roman', size: 12 }],
    elements: [
      { type: 'header', paragraphs: [{ type: 'paragraph', alignment: 1, contents: [] }] },
      ...Array.from({ length: 60 }, () => ({
        type: 'paragraph' as const,
        alignment: 0,
        contents: [{ startOffset: 0, length: 4 }],
      })),
      { type: 'footer', paragraphs: [{ type: 'paragraph', alignment: 2, contents: [] }] },
    ],
  });

  const count = (html: string, needle: string) => html.split(needle).length - 1;

  it('paper düzeninde taşan gövdeyi birden çok .udf-page olarak üretir', () => {
    const html = renderUdfHtml(longDoc(), { layout: 'paper' });

    expect(count(html, 'class="udf-page"')).toBeGreaterThan(1);
    // üstbilgi/altbilgi her sayfada tekrarlanır
    expect(count(html, '<header>')).toBe(count(html, 'class="udf-page"'));
    expect(count(html, '<footer>')).toBe(count(html, 'class="udf-page"'));
    // yazdırmada her sayfa ayrı kâğıt
    expect(html).toContain('break-after:page');
  });

  it('tek sayfaya sığan belgede tek .udf-page kalır', () => {
    const html = renderUdfHtml(
      {
        ...longDoc(),
        elements: [
          {
            type: 'paragraph',
            alignment: 0,
            contents: [{ startOffset: 0, length: 4 }],
          },
        ],
      },
      { layout: 'paper' },
    );

    expect(count(html, 'class="udf-page"')).toBe(1);
  });

  it('paginate:false ile paper tek sayfaya döner (geri uyum)', () => {
    const html = renderUdfHtml(longDoc(), { layout: 'paper', paginate: false });

    expect(count(html, 'class="udf-page"')).toBe(1);
    expect(count(html, '<header>')).toBe(1);
  });

  it('flow düzeninin varsayılan çıktısı değişmez (tahmini kesme yok)', () => {
    const html = renderUdfHtml(longDoc());

    expect(html).not.toContain('udf-page');
    expect(html).not.toContain('udf-sheet-viewport');
    expect(html).not.toContain('break-after:page');
    expect(count(html, '<header>')).toBe(1);
  });

  it('flow düzeninde paginate:true tahmini kesme noktaları ekler', () => {
    const html = renderUdfHtml(longDoc(), { paginate: true });

    expect(html).not.toContain('udf-page');
    expect(count(html, 'break-after:page')).toBeGreaterThan(0);
  });
});

describe('renderUdfHtml — self-contained metrikler (Rev 2026-12-13 (2))', () => {
  const doc = (paragraph: Record<string, unknown>): ParsedUdfDocument => ({
    template: { format_id: 'test' },
    content: 'Kisa metin',
    properties: {
      pageFormat: {
        mediaSizeName: '1',
        leftMargin: 70.86,
        rightMargin: 70.86,
        topMargin: 56.69,
        bottomMargin: 56.69,
        paperOrientation: 'portrait',
      },
    },
    styles: [{ name: 'default', family: 'Times New Roman', size: 12 }],
    elements: [
      {
        type: 'paragraph',
        alignment: 0,
        contents: [{ startOffset: 0, length: 10 }],
        ...paragraph,
      },
    ],
  });

  it('varsayılan satır aralığı ve dış boşlukları inline yazar', () => {
    const html = renderUdfHtml(doc({}));

    // `<style>` varsayılanlarıyla aynı değerler artık inline taşınır.
    expect(html).toContain('line-height:1');
    expect(html).toContain('margin-top:0pt');
    expect(html).toContain('margin-bottom:0pt');
  });

  it('verilmiş LineSpacing/SpaceBefore/SpaceAfter değerlerini korur', () => {
    const html = renderUdfHtml(doc({ lineSpacing: 1.5, spaceBefore: 6, spaceAfter: 3 }));

    expect(html).toContain('line-height:1.5');
    expect(html).toContain('margin-top:6pt');
    expect(html).toContain('margin-bottom:3pt');
  });

  it('paper düzeninde de aynı metrikleri taşır', () => {
    const html = renderUdfHtml(doc({}), { layout: 'paper' });

    expect(html).toContain('line-height:1');
    expect(html).toContain('margin-top:0pt');
  });
});

/**
 * UYAP, kendi doldurduğu bilgileri `<content>` yerine `<field>` ile gösterir
 * (docs/UDF_EDITOR.md §20). Alanın yazısı düz yazı gibi okunmalıdır.
 */
describe('UYAP form alanları (<field>)', () => {
  const FIELD =
    'fieldType="1" isList="true" isErasable="true" fieldName="ornekAlan" fieldGroupName="ORNEKGRUP"';

  async function udfWith(text: string, elements: string): Promise<Uint8Array> {
    const zip = new JSZip();
    zip.file(
      'content.xml',
      `<?xml version="1.0" encoding="UTF-8" ?>
<template format_id="1.8"><content><![CDATA[${text}]]></content>
<properties><pageFormat mediaSizeName="1" leftMargin="42.5" rightMargin="42.5" topMargin="42.5" bottomMargin="42.5" paperOrientation="1" /></properties>
<elements resolver="hvl-default">${elements}</elements>
<styles><style name="hvl-default" family="Times New Roman" size="12" /></styles></template>`,
    );
    return zip.generateAsync({ type: 'uint8array' });
  }

  function visibleText(html: string): string {
    return html
      .replace(/^[\s\S]*<body[^>]*>/, '')
      .replace(/<(script|style)[\s\S]*?<\/\1>/g, '')
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .trim();
  }

  it('alanın yazısını belgedeki sırasıyla okur', async () => {
    const doc = await parseUdf(
      await udfWith(
        'Adı: Ayşe Örnek\n',
        `<paragraph><content startOffset="0" length="5" /><field ${FIELD} startOffset="5" length="4" /><space startOffset="9" length="1" /><field ${FIELD} startOffset="10" length="5" /><content startOffset="15" length="1" /></paragraph>`,
      ),
    );

    expect(visibleText(renderUdfHtml(doc))).toBe('Adı: Ayşe Örnek');
  });

  it('alanın kalın, italik, punto ve yazı tipini korur', async () => {
    const doc = await parseUdf(
      await udfWith(
        'Ayşe\n',
        `<paragraph><field ${FIELD} bold="true" italic="true" size="16" family="Arial" startOffset="0" length="4" /><content startOffset="4" length="1" /></paragraph>`,
      ),
    );

    const paragraph = doc.elements[0] as UDFParagraph;
    expect(paragraph.contents[0]).toMatchObject({
      startOffset: 0,
      length: 4,
      bold: true,
      italic: true,
      size: 16,
      family: 'Arial',
    });
  });

  it('boş alan yazıya bir şey eklemez', async () => {
    const doc = await parseUdf(
      await udfWith(
        'Vekili:\n',
        `<paragraph><content startOffset="0" length="7" /><field ${FIELD} startOffset="7" length="0" /><content startOffset="7" length="1" /></paragraph>`,
      ),
    );

    expect(visibleText(renderUdfHtml(doc))).toBe('Vekili:');
  });

  it('tanınmayan öğenin gösterdiği yazı atılmaz, yazı göstermeyen öğe yok sayılır', async () => {
    const doc = await parseUdf(
      await udfWith(
        'Tutar 100 TL\n',
        '<paragraph><content startOffset="0" length="6" /><bilinmeyen startOffset="6" length="6" /><isaret ad="x" /><content startOffset="12" length="1" /></paragraph>',
      ),
    );

    expect(visibleText(renderUdfHtml(doc))).toBe('Tutar 100 TL');
    expect((doc.elements[0] as UDFParagraph).contents).toHaveLength(3);
  });

  it('hücre, üst bilgi ve alt bilgideki alan yazısını okur', async () => {
    const field = (start: number, length: number) =>
      `<paragraph><field ${FIELD} startOffset="${start}" length="${length}" /><content startOffset="${start + length}" length="1" /></paragraph>`;
    const doc = await parseUdf(
      await udfWith(
        'UstAlan\nHucreAlan\nAltAlan\n',
        `<header>${field(0, 7)}</header><table tableName="Sabit" columnCount="1" columnSpans="100" border="borderCell"><row rowName="row1" rowType="dataRow"><cell>${field(8, 9)}</cell></row></table><footer>${field(18, 7)}</footer>`,
      ),
    );

    const html = renderUdfHtml(doc);
    expect(html).toMatch(/<header[^>]*>[\s\S]*UstAlan[\s\S]*<\/header>/);
    expect(html).toMatch(/<td[^>]*>[\s\S]*HucreAlan[\s\S]*<\/td>/);
    expect(html).toMatch(/<footer[^>]*>[\s\S]*AltAlan[\s\S]*<\/footer>/);
  });

  it('okunup yeniden yazılan belgede alanın yazısı kalır', async () => {
    const doc = await parseUdf(
      await udfWith(
        'Adı: Ayşe\n',
        `<paragraph><content startOffset="0" length="5" /><field ${FIELD} bold="true" startOffset="5" length="4" /><content startOffset="9" length="1" /></paragraph>`,
      ),
    );

    const again = await parseUdf(await convertHtmlToUdfBytes(renderUdfHtml(doc)));

    expect(again.content).toContain('Adı: Ayşe');
    const name = (again.elements[0] as UDFParagraph).contents.find(
      (item) => again.content.slice(item.startOffset, item.startOffset + item.length) === 'Ayşe',
    );
    expect(name?.bold).toBe(true);
  });
});
