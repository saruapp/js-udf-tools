import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { convertHtmlToUdfBytes } from '../src/adapters/browser';
import { UDFConverter } from '../src/core/UDFConverter';
import { NodeFileSystem } from '../src/adapters/node/NodeFileSystem';
import type { UDFParagraph } from '../src/models/UDFElements';
import { sanitizeEditorHtml } from '../src/formats/editor-html';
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
    expect(html).toMatch(/<td style="padding:0"><p[^>]*>B</);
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
    // pt → px: 56.69pt ≈ 75.59px. Yan boşluklar UYAP'ın yazı alanını verir:
    // soldan 71 pt (94.67px), en yukarı yuvarlanmış 454 pt.
    expect(html).toContain('padding:75.59px 93.71px 75.59px 94.67px');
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

// docs/UDF_EDITOR.md §21, AK2, AK8, AK9: UYAP'tan gelen biçim okunur ve geri yazılır.
describe('parseUdf / renderUdfHtml — UYAP listesi, kesmesi ve vurgusu', () => {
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

  const item = (attrs: string, start: number, length: number) =>
    `<paragraph Alignment="3" ${attrs}><content startOffset="${start}" length="${length}" /></paragraph>`;

  async function rewritten(bytes: Uint8Array): Promise<string> {
    const html = sanitizeEditorHtml(renderUdfHtml(await parseUdf(bytes)));
    const zip = await JSZip.loadAsync(await convertHtmlToUdfBytes(html));
    return zip.file('content.xml')!.async('string');
  }

  const listAttrs = (xml: string) =>
    [...xml.matchAll(/<paragraph([^>]*)>/g)]
      .map((match) => match[1])
      .filter((attrs) => /Bulleted|Numbered/.test(attrs))
      .map((attrs) =>
        ['BulletType', 'NumberType', 'ListLevel', 'LeftIndent', 'NumberSetted']
          .map((name) => attrs.match(new RegExp(`${name}="([^"]*)"`))?.[1])
          .map((value) => (value && /^[\d.]+$/.test(value) ? Number(value) : value)),
      );

  const LISTS = [
    item(
      'Bulleted="true" BulletType="BULLET_TYPE_ELLIPSE" ListLevel="1" ListId="1" LeftIndent="25.0"',
      0,
      4,
    ),
    item(
      'Bulleted="true" BulletType="BULLET_TYPE_ARROW" ListLevel="2" ListId="1" LeftIndent="50.0"',
      4,
      4,
    ),
    item(
      'Numbered="true" NumberType="NUMBER_TYPE_NUMBER_DOT" ListLevel="1" ListId="2" LeftIndent="25.0"',
      8,
      4,
    ),
    item(
      'Numbered="true" NumberType="NUMBER_TYPE_CHAR_BIG_DOT" ListLevel="1" ListId="3" NumberSetted="2" LeftIndent="25.0"',
      12,
      4,
    ),
  ].join('');
  const LIST_TEXT = 'aaa\nbbb\nccc\nddd\n';

  it('listenin türü, düzeyi ve başlangıcı HTML’e geçer', async () => {
    const html = renderUdfHtml(await parseUdf(await udfWith(LIST_TEXT, LISTS)));

    expect(html).toMatch(/<ul[^>]*data-bullet-type="BULLET_TYPE_ELLIPSE"[^>]*>[\s\S]*aaa/);
    // İkinci düzey, birinci düzeydeki listenin içindedir.
    expect(html).toMatch(
      /aaa(?:(?!<\/ul>)[\s\S])*<ul[^>]*data-bullet-type="BULLET_TYPE_ARROW"[^>]*>[\s\S]*?bbb[\s\S]*?<\/ul>[\s\S]*?<\/ul>/,
    );
    expect(html).toMatch(/<ol[^>]*data-number-type="NUMBER_TYPE_NUMBER_DOT"[^>]*>[\s\S]*?ccc/);
    // Ayrı ListId ayrı listedir.
    expect(html).toMatch(
      /<ol(?=[^>]*data-number-type="NUMBER_TYPE_CHAR_BIG_DOT")(?=[^>]*start="3")[^>]*>[\s\S]*?ddd/,
    );
  });

  it('liste okunup yeniden yazılınca türü, düzeyi, girintisi ve numarası aynı kalır', async () => {
    const bytes = await udfWith(LIST_TEXT, LISTS);

    expect(listAttrs(await rewritten(bytes))).toEqual([
      ['BULLET_TYPE_ELLIPSE', undefined, 1, 25, undefined],
      ['BULLET_TYPE_ARROW', undefined, 2, 50, undefined],
      [undefined, 'NUMBER_TYPE_NUMBER_DOT', 1, 25, undefined],
      [undefined, 'NUMBER_TYPE_CHAR_BIG_DOT', 1, 25, 2],
    ]);
  });

  const BREAK =
    '<paragraph><content startOffset="0" length="4" /></paragraph>' +
    '<page-break><paragraph Alignment="3"><content startOffset="4" length="LEN" /></paragraph></page-break>' +
    '<paragraph><content startOffset="START" length="4" /></paragraph>';

  it('kesmenin içindeki yazı atılmaz, kesmeden sonra gelir', async () => {
    const elements = BREAK.replace('LEN', '6').replace('START', '10');
    const html = renderUdfHtml(await parseUdf(await udfWith('bir\nicyaz\niki\n', elements)));

    expect(html).toMatch(/bir[\s\S]*break-after:\s*page[\s\S]*icyaz[\s\S]*iki/);
  });

  it('UYAP kesmesi okunup yeniden yazılınca dolu kesme olarak kalır', async () => {
    const elements = BREAK.replace('LEN', '1').replace('START', '5');
    const xml = await rewritten(await udfWith('bir\n\niki\n', elements));

    expect(xml.match(/<page-break>\s*<paragraph/g) ?? []).toHaveLength(1);
  });

  it('vurgu rengi okunup yeniden yazılınca kalır, vurgusuz yazıya renk yazılmaz', async () => {
    const xml = await rewritten(
      await udfWith(
        'düz vurgu\n',
        '<paragraph><content startOffset="0" length="4" /><content background="-256" startOffset="4" length="5" /><content startOffset="9" length="1" /></paragraph>',
      ),
    );

    const colors = [...xml.matchAll(/<content[^>]*background="([^"]*)"/g)].map(
      (match) => Number(match[1]) | 0,
    );
    expect(colors).toEqual([-256]);
    expect(xml).toMatch(/<content(?=[^>]*background=)(?=[^>]*length="5")[^>]*\/>/);
  });
});
