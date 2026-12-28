import JSZip from 'jszip';
import { UDFConverter } from '../src/core/UDFConverter';
import { parseUdf, renderUdfHtml, type ParsedUdfDocument } from '../src/parsers/UDFParser';
import { IFile, IFileSystem } from '../src/interfaces/IFileSystem';

function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

class MemoryFile implements IFile {
  uri: string;
  name: string;
  exists = false;
  size = 0;
  private content: Uint8Array = new Uint8Array(0);

  constructor(path: string) {
    this.uri = path;
    this.name = path.split('/').pop() || path;
  }

  async write(content: Uint8Array | string): Promise<void> {
    this.content =
      typeof content === 'string' ? new TextEncoder().encode(content) : content;
    this.size = this.content.length;
    this.exists = true;
  }

  async bytes(): Promise<Uint8Array> {
    return this.content;
  }

  async toBase64(): Promise<string> {
    return base64(this.content);
  }

  async info() {
    return {
      uri: this.uri,
      size: this.size,
      exists: this.exists,
      modificationTime: Date.now(),
    };
  }
}

class MemoryFileSystem implements IFileSystem {
  private files = new Map<string, MemoryFile>();

  getFile(path: string): IFile {
    if (!this.files.has(path)) this.files.set(path, new MemoryFile(path));
    return this.files.get(path)!;
  }

  getDocumentDirectory(): string {
    return '/documents';
  }

  getCacheDirectory(): string {
    return '/cache';
  }

  join(...paths: string[]): string {
    return paths.join('/');
  }
}

async function convert(html: string) {
  const fs = new MemoryFileSystem();
  const converter = new UDFConverter(fs);
  const file = await converter.convert(html, '/output/test.udf');
  const zip = await JSZip.loadAsync(await file.bytes());
  const xml = await zip.file('content.xml')!.async('string');
  return { xml, bytes: await file.bytes() };
}

describe('UDF biçim paritesi', () => {
  it('alt/üst simgeyi XML’e ve geri HTML’e taşır', async () => {
    const { xml, bytes } = await convert('<p>H<sub>2</sub>O m<sup>2</sup></p>');
    expect(xml).toMatch(/subscript="true"/);
    expect(xml).toMatch(/superscript="true"/);

    const doc = await parseUdf(bytes);
    const paragraph = doc.elements.find((element) => element.type === 'paragraph');
    if (!paragraph || paragraph.type !== 'paragraph') throw new Error('paragraph yok');
    const flags = paragraph.contents.map((content) => ({
      text: doc.content.slice(content.startOffset, content.startOffset + content.length),
      sub: content.subscript,
      sup: content.superscript,
    }));
    expect(flags).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: '2', sub: true }),
        expect.objectContaining({ text: '2', sup: true }),
      ]),
    );

    const html = renderUdfHtml(doc);
    expect(html).toContain('<sub>');
    expect(html).toContain('<sup>');
  });

  it('satır aralığını UDF ek aralığı olarak yazar (2.0 → 1, 1.5 → 0.5)', async () => {
    const twice = await convert('<p style="line-height: 2.0">Çift</p>');
    expect(twice.xml).toMatch(/LineSpacing="1"/);
    const parsedTwice = await parseUdf(twice.bytes);
    const p1 = parsedTwice.elements.find((element) => element.type === 'paragraph');
    if (!p1 || p1.type !== 'paragraph') throw new Error('paragraph yok');
    expect(p1.lineSpacing).toBe(2);

    const oneAndHalf = await convert('<p style="line-height: 1.5">BirBuçuk</p>');
    expect(oneAndHalf.xml).toMatch(/LineSpacing="0.5"/);
  });

  it('tek satır aralığında LineSpacing yazmaz', async () => {
    const { xml } = await convert('<p style="line-height: 1.0">Tek</p>');
    expect(xml).not.toMatch(/LineSpacing=/);
  });

  it('madde işareti türünü ve liste kimliğini yazar', async () => {
    const { xml } = await convert(
      '<ul style="list-style-type: square"><li>a</li><li>b</li></ul>',
    );
    expect(xml).toMatch(/Bulleted="true"/);
    expect(xml).toMatch(/BulletType="BULLET_TYPE_RECTANGLE"/);
    expect(xml).toMatch(/ListId="\d+"/);
  });

  it('numaralandırma biçimi ve başlangıç değerini yazar', async () => {
    const { xml } = await convert(
      '<ol start="7" style="list-style-type: upper-roman"><li>a</li></ol>',
    );
    expect(xml).toMatch(/Numbered="true"/);
    expect(xml).toMatch(/NumberType="NUMBER_TYPE_ROMAN_BIG_DOT"/);
    expect(xml).toMatch(/NumberSetted="6"/);
  });

  /**
   * Rev 2026-12-13 (2) — yazıcı bayt-stabilitesi.
   *
   * `renderUdfHtml`'e inline metrik eklemek **yazıcıyı etkilemez**: aynı HTML
   * aynı `content.xml`'i üretir, varsayılan paragraf `LineSpacing` yazmaz
   * (UYAP editörünün varsayılanı korunur). Bu test, resmî UDF formatından
   * sapma olmadığını gözlemlenebilir kılar.
   */
  it('render değişikliği UDF yazıcısını etkilemez (LineSpacing yazılmaz)', async () => {
    const { xml } = await convert('<p>Varsayılan aralık</p><p>İkinci</p>');

    expect(xml).not.toContain('LineSpacing=');
    expect(xml).toContain('Alignment="0"');
  });

  it('render çıktısı aynı UDF için deterministiktir', async () => {
    const { bytes } = await convert('<p>Deterministik</p>');
    const first = await parseUdf(bytes);
    const second = await parseUdf(bytes);

    expect(renderUdfHtml(first)).toBe(renderUdfHtml(second));
  });

  const firstParagraph = async (html: string) => {
    const { bytes } = await convert(html);
    const doc = await parseUdf(bytes);
    const paragraph = doc.elements.find((element) => element.type === 'paragraph');
    if (!paragraph || paragraph.type !== 'paragraph') throw new Error('paragraph yok');
    return { doc, paragraph };
  };

  const flagsOf = (
    doc: ParsedUdfDocument,
    paragraph: {
      contents: Array<{
        startOffset: number;
        length: number;
        bold?: boolean;
        italic?: boolean;
        underline?: boolean;
        strikethrough?: boolean;
      }>;
    },
  ) =>
    paragraph.contents.map((content) => ({
      text: doc.content.slice(content.startOffset, content.startOffset + content.length),
      bold: content.bold,
      italic: content.italic,
      underline: content.underline,
      strikethrough: content.strikethrough,
    }));

  it('semantik satır içi etiketleri (strong/b/em/i/u/s) biçim olarak yazar', async () => {
    const { doc, paragraph } = await firstParagraph(
      '<p><strong>Kalın</strong><b>B</b><em>İtalik</em><i>I</i><u>Altı</u><s>Çizili</s></p>',
    );

    expect(flagsOf(doc, paragraph)).toEqual([
      expect.objectContaining({ text: 'Kalın', bold: true }),
      expect.objectContaining({ text: 'B', bold: true }),
      expect.objectContaining({ text: 'İtalik', italic: true }),
      expect.objectContaining({ text: 'I', italic: true }),
      expect.objectContaining({ text: 'Altı', underline: true }),
      expect.objectContaining({ text: 'Çizili', strikethrough: true }),
      expect.objectContaining({ text: '\n' }),
    ]);
  });

  it('satır içi CSS semantik etiket varsayılanını ezer (font-weight: normal)', async () => {
    const { doc, paragraph } = await firstParagraph(
      '<p><strong style="font-weight: normal">Düz</strong></p>',
    );

    const first = flagsOf(doc, paragraph)[0];
    expect(first.text).toBe('Düz');
    expect(first.bold).toBeFalsy();
  });

  // UYAP paragraf içindeki satır sonunu göstermez, kelimeleri bitiştirir.
  it('br ile ayrılan satırları ayrı paragraf yazar', async () => {
    const { xml, bytes } = await convert('<p>Satır 1<br/>Satır 2</p>');
    expect(xml).toContain('Satır 1\nSatır 2\n');
    expect(xml.match(/<paragraph /g)).toHaveLength(2);

    const html = renderUdfHtml(await parseUdf(bytes));
    expect(html).toMatch(/Satır 1[\s\S]*?<\/p>[\s\S]*?Satır 2/);
  });

  it('strong HTML çıktısında kalın (<span> font-weight:bold) olur', async () => {
    const { bytes } = await convert('<p><strong>44618</strong> numarası</p>');
    const html = renderUdfHtml(await parseUdf(bytes));

    expect(html).toMatch(/font-weight:bold[^>]*>44618</);
  });

  it('satır içi span sınıfları (.bold/.bold-italic/.underline) davet maddelerinde uygulanır', async () => {
    const { doc, paragraph } = await firstParagraph(
      '<style>.bold{font-weight:bold}.bold-italic{font-weight:bold;font-style:italic}.underline{text-decoration:underline}</style>' +
        '<p class="item"><span class="bold">1.1.</span> Metin <span class="bold">2.1.</span> ' +
        '<span class="bold-italic">3.1.</span> <span class="underline">altı</span></p>',
    );

    expect(flagsOf(doc, paragraph)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: '1.1.', bold: true }),
        expect.objectContaining({ text: '2.1.', bold: true }),
        expect.objectContaining({ text: '3.1.', bold: true, italic: true }),
        expect.objectContaining({ text: 'altı', underline: true }),
      ]),
    );
  });

  /**
   * Run bazlı `size`/`foreground` (ör. UDF'de `EMRE TAŞ'ın`: size=10,
   * foreground=-13421773 → #333333) HTML → UDF → HTML turunda korunur; çevre
   * metin paragrafın 12pt varsayılanında kalır.
   */
  it('satır içi font-size ve rengi UDF’e yazar ve HTML’e geri taşır', async () => {
    const { xml, bytes } = await convert(
      '<p>yetkili <span style="font-size:10pt;color:#333333">EMRE TAŞ\'ın</span> güncel</p>',
    );
    expect(xml).toMatch(/size="10"/);
    expect(xml).toMatch(/foreground="-13421773"/);

    const doc = await parseUdf(bytes);
    const paragraph = doc.elements.find((element) => element.type === 'paragraph');
    if (!paragraph || paragraph.type !== 'paragraph') throw new Error('paragraph yok');
    const runs = paragraph.contents.map((content) => ({
      text: doc.content.slice(content.startOffset, content.startOffset + content.length),
      size: content.size,
      foreground: content.foreground,
    }));
    expect(runs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: "EMRE TAŞ'ın", size: 10, foreground: -13421773 }),
        expect.objectContaining({ text: 'yetkili ', size: 12, foreground: undefined }),
      ]),
    );

    const html = renderUdfHtml(doc, { layout: 'flow' });
    expect(html).toContain(
      `<span style="font-family:'Times New Roman';font-size:10pt;color:#333333">EMRE TAŞ&#39;ın</span>`,
    );
    expect(html).toContain(`font-size:12pt">yetkili </span>`);
  });
});
