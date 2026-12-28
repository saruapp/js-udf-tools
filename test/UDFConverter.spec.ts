import JSZip from 'jszip';
import { UDFConverter } from '../src/core/UDFConverter';
import { parseUdf, renderUdfHtml } from '../src/parsers/UDFParser';
import { IFile, IFileSystem } from '../src/interfaces/IFileSystem';

function bytesToBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const a = bytes[i];
    const b = i + 1 < len ? bytes[i + 1] : 0;
    const c = i + 2 < len ? bytes[i + 2] : 0;
    result += chars[a >> 2];
    result += chars[((a & 3) << 4) | (b >> 4)];
    result += i + 1 < len ? chars[((b & 15) << 2) | (c >> 6)] : '=';
    result += i + 2 < len ? chars[c & 63] : '=';
  }
  return result;
}

class InMemoryFile implements IFile {
  uri: string;
  name: string;
  exists = false;
  size = 0;
  private content: Uint8Array = new Uint8Array(0);

  constructor(filePath: string) {
    this.uri = filePath;
    this.name = filePath.split('/').pop() || filePath;
  }

  async write(content: Uint8Array | string): Promise<void> {
    if (typeof content === 'string') {
      const encoder = new TextEncoder();
      this.content = encoder.encode(content);
    } else {
      this.content = content;
    }
    this.size = this.content.length;
    this.exists = true;
  }

  async bytes(): Promise<Uint8Array> {
    return this.content;
  }

  async toBase64(): Promise<string> {
    return bytesToBase64(this.content);
  }

  async info() {
    return {
      uri: this.uri,
      size: this.size,
      exists: this.exists,
      modificationTime: Date.now(),
    };
  }

  getContentAsString(): string {
    const decoder = new TextDecoder();
    return decoder.decode(this.content);
  }
}

class InMemoryFileSystem implements IFileSystem {
  private files = new Map<string, InMemoryFile>();

  getFile(path: string): IFile {
    if (!this.files.has(path)) {
      this.files.set(path, new InMemoryFile(path));
    }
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

describe('UDFConverter', () => {
  let fs: InMemoryFileSystem;
  let converter: UDFConverter;

  beforeEach(() => {
    fs = new InMemoryFileSystem();
    converter = new UDFConverter(fs);
  });

  it('should convert a simple paragraph to UDF', async () => {
    const html = '<p>Merhaba Dünya</p>';
    const file = await converter.convert(html, '/output/test.udf');

    expect(file.exists).toBe(true);
    expect(file.size).toBeGreaterThan(0);
  });

  it('should convert HTML with styles', async () => {
    const html = `
      <style>
        .center { text-align: center; }
      </style>
      <p class="center"><strong>Başlık</strong></p>
    `;
    const file = await converter.convert(html, '/output/styled.udf');

    expect(file.exists).toBe(true);
    expect(file.size).toBeGreaterThan(0);
  });

  it('should convert HTML with a table', async () => {
    const html = `
      <table>
        <tr><th>Ad</th><th>Soyad</th></tr>
        <tr><td>Ali</td><td>Veli</td></tr>
      </table>
    `;
    const file = await converter.convert(html, '/output/table.udf');

    expect(file.exists).toBe(true);
    expect(file.size).toBeGreaterThan(0);
  });

  it('should convert HTML with an image', async () => {
    const html =
      '<p><img src="data:image/png;base64,iVBORw0KGgo=" alt="test" width="100" height="100" /></p>';
    const file = await converter.convert(html, '/output/image.udf');

    expect(file.exists).toBe(true);
    expect(file.size).toBeGreaterThan(0);
    const zip = await JSZip.loadAsync(await file.bytes());
    const xml = await zip.file('content.xml')!.async('string');
    // HTML px → UDF pt (100px = 75pt) + resim paragrafı kapanış `\n` içeriği.
    expect(xml).toContain('width="75"');
    expect(xml).toContain('height="75"');
    expect(xml).toMatch(/<image[^>]*startOffset="0" length="1"/);
    expect(xml).toMatch(/<content startOffset="1" length="1"/);
  });

  it('emits the UYAP int mediaSizeName for A4 (editor rejects "A4")', async () => {
    const html = '<p>Test</p>';
    const file = await converter.convert(html, '/output/a4.udf', {
      pageSize: 'A4',
    });

    expect(file.exists).toBe(true);
    const zip = await JSZip.loadAsync(await file.bytes());
    const xml = await zip.file('content.xml')!.async('string');
    expect(xml).toContain('mediaSizeName="1"');
    expect(xml).not.toContain('mediaSizeName="A4"');
  });

  it('defaults mediaSizeName to the same int without options', async () => {
    const file = await converter.convert('<p>Test</p>', '/output/default.udf');

    const zip = await JSZip.loadAsync(await file.bytes());
    const xml = await zip.file('content.xml')!.async('string');
    expect(xml).toContain('mediaSizeName="1"');
  });

  it('keeps CSS rules that follow comments (UYAP style regression)', async () => {
    const file = await converter.convert(
      '<style>/* Header */ h1 { font-size: 20pt; }</style><h1>Baslik</h1>',
      '/output/comments.udf',
    );
    const xml = await (async () => {
      const zip = await JSZip.loadAsync(await file.bytes());
      return zip.file('content.xml')!.async('string');
    })();
    expect(xml).toContain('size="20"');
  });

  it('expands margin shorthand into UDF spacing', async () => {
    const file = await converter.convert(
      '<style>p { margin: 10px 0 20px; }</style><p>metin</p>',
      '/output/shorthand.udf',
    );
    const zip = await JSZip.loadAsync(await file.bytes());
    const xml = await zip.file('content.xml')!.async('string');
    expect(xml).toContain('SpaceAbove="7.5"');
    expect(xml).toContain('SpaceBelow="15"');
  });

  it('applies simple descendant selectors (.box p)', async () => {
    const file = await converter.convert(
      '<style>.box p { font-size: 18pt; }</style><div class="box"><p>metin</p></div>',
      '/output/descendant.udf',
    );
    const zip = await JSZip.loadAsync(await file.bytes());
    const xml = await zip.file('content.xml')!.async('string');
    expect(xml).toContain('size="18"');
  });

  it('parses inline style attributes', async () => {
    const file = await converter.convert(
      '<p style="font-size:16pt;margin-bottom:12px">metin</p>',
      '/output/inline.udf',
    );
    const zip = await JSZip.loadAsync(await file.bytes());
    const xml = await zip.file('content.xml')!.async('string');
    expect(xml).toContain('size="16"');
    expect(xml).toContain('SpaceBelow="9"');
  });

  it('emits a dedicated blank-line paragraph for class="blank-line"', async () => {
    const file = await converter.convert(
      '<p>Bir</p><p class="blank-line"></p><p>İki</p>',
      '/output/blank-line.udf',
    );
    const zip = await JSZip.loadAsync(await file.bytes());
    const xml = await zip.file('content.xml')!.async('string');
    const cdata = xml.match(/<content><!\[CDATA\[([\s\S]*?)\]\]><\/content>/)![1];
    expect(cdata).toBe('Bir\n\nİki\n');
    const elements = xml.match(/<elements[^>]*>([\s\S]*)<\/elements>/)![1];
    const paragraphs = [...elements.matchAll(/<paragraph[^>]*>([\s\S]*?)<\/paragraph>/g)];
    expect(paragraphs).toHaveLength(3);
    expect(paragraphs[1][1]).toContain('startOffset="4" length="1"');
  });

  it('emits a blank-line paragraph for an empty <p> (editor Enter boşluğu)', async () => {
    const file = await converter.convert(
      '<p>Bir</p><p></p><p></p><p>İki</p>',
      '/output/empty-p.udf',
    );
    const zip = await JSZip.loadAsync(await file.bytes());
    const xml = await zip.file('content.xml')!.async('string');
    const cdata = xml.match(/<content><!\[CDATA\[([\s\S]*?)\]\]><\/content>/)![1];
    expect(cdata).toBe('Bir\n\n\nİki\n');
    const elements = xml.match(/<elements[^>]*>([\s\S]*)<\/elements>/)![1];
    const paragraphs = [...elements.matchAll(/<paragraph[^>]*>([\s\S]*?)<\/paragraph>/g)];
    expect(paragraphs).toHaveLength(4);
    expect(paragraphs[1][1]).toContain('startOffset="4" length="1"');
    expect(paragraphs[2][1]).toContain('startOffset="5" length="1"');
  });

  it('emits a blank-line paragraph for <p>&nbsp;</p> (UYAP içe aktarma biçimi)', async () => {
    const file = await converter.convert('<p>Bir</p><p>&nbsp;</p><p>İki</p>', '/output/nbsp-p.udf');
    const zip = await JSZip.loadAsync(await file.bytes());
    const xml = await zip.file('content.xml')!.async('string');
    const cdata = xml.match(/<content><!\[CDATA\[([\s\S]*?)\]\]><\/content>/)![1];
    expect(cdata).toBe('Bir\n\nİki\n');
    const elements = xml.match(/<elements[^>]*>([\s\S]*)<\/elements>/)![1];
    const paragraphs = [...elements.matchAll(/<paragraph[^>]*>([\s\S]*?)<\/paragraph>/g)];
    expect(paragraphs).toHaveLength(3);
    expect(paragraphs[1][1]).toContain('startOffset="4" length="1"');
  });

  it('lets a class rule override a tag rule (CSS specificity)', async () => {
    const file = await converter.convert(
      '<style>p { margin: 0; } .block { margin-bottom: 12pt; }</style><p class="block">metin</p>',
      '/output/cascade.udf',
    );
    const zip = await JSZip.loadAsync(await file.bytes());
    const xml = await zip.file('content.xml')!.async('string');
    expect(xml).toContain('SpaceBelow="12"');
  });

  it('unwraps @media blocks so their rules still apply', async () => {
    const file = await converter.convert(
      '<style>@media print { p { font-size: 15pt; } }</style><p>metin</p>',
      '/output/media.udf',
    );
    const zip = await JSZip.loadAsync(await file.bytes());
    const xml = await zip.file('content.xml')!.async('string');
    expect(xml).toContain('size="15"');
  });

  it('emits <page-break> for page-break-before: always (class and inline)', async () => {
    const classFile = await converter.convert(
      '<style>.page-break { page-break-before: always; }</style><p>bir</p><div class="page-break"></div><p>iki</p>',
      '/output/break-class.udf',
    );
    const classZip = await JSZip.loadAsync(await classFile.bytes());
    expect(await classZip.file('content.xml')!.async('string')).toContain('<page-break');

    const inlineFile = await converter.convert(
      '<p>bir</p><div style="page-break-before: always"></div><p>iki</p>',
      '/output/break-inline.udf',
    );
    const inlineZip = await JSZip.loadAsync(await inlineFile.bytes());
    expect(await inlineZip.file('content.xml')!.async('string')).toContain('<page-break');
  });

  it('should respect margin options', async () => {
    const html = '<p>Test</p>';
    const file = await converter.convert(html, '/output/margins.udf', {
      margins: { top: 50, bottom: 50, left: 60, right: 60 },
    });

    expect(file.exists).toBe(true);
    expect(file.size).toBeGreaterThan(0);
  });

  it('should produce valid ZIP file starting with PK signature', async () => {
    const html = '<p>Test</p>';
    const file = await converter.convert(html, '/output/valid.udf');
    const bytes = await file.bytes();

    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
  });

  it('should handle HTML with header and footer', async () => {
    const html = `
      <header><p>Ust Bilgi</p></header>
      <p>Icerik</p>
      <footer><p>Alt Bilgi</p></footer>
    `;
    const file = await converter.convert(html, '/output/header-footer.udf');

    expect(file.exists).toBe(true);
    expect(file.size).toBeGreaterThan(0);
  });

  it('should handle nested lists', async () => {
    const html = `
      <ul>
        <li>Madde 1</li>
        <li>Madde 2</li>
      </ul>
    `;
    const file = await converter.convert(html, '/output/list.udf');

    expect(file.exists).toBe(true);
    expect(file.size).toBeGreaterThan(0);
  });

  it('parses 3-digit hex colors (#fff is white, not red)', async () => {
    const file = await converter.convert(
      '<style>.wrap { background-color: #fff; color: #666; }</style><div class="wrap"><p>metin</p></div>',
      '/output/hex3.udf',
    );
    const zip = await JSZip.loadAsync(await file.bytes());
    const xml = await zip.file('content.xml')!.async('string');
    expect(xml).toContain('background="-1"');
    expect(xml).not.toContain('-61696');
    expect(xml).toContain('foreground="-10066330"');
  });

  it('parses 6-digit hex colors', async () => {
    const file = await converter.convert('<p style="color:#2c3e50">metin</p>', '/output/hex6.udf');
    const zip = await JSZip.loadAsync(await file.bytes());
    const xml = await zip.file('content.xml')!.async('string');
    expect(xml).toContain('foreground="-13877680"');
  });

  it('emits <tab/> and TabSet for tab characters with tab-stops', async () => {
    const file = await converter.convert(
      '<p style="tab-stops: 105pt">Büro Adı&#9;: Ankara</p>',
      '/output/tab.udf',
    );
    const zip = await JSZip.loadAsync(await file.bytes());
    const xml = await zip.file('content.xml')!.async('string');
    expect(xml).toContain('TabSet="105.0:0:0"');
    expect(xml).toContain('<tab startOffset="8" length="1"/>');
    expect(xml).not.toMatch(/<content[^>]*startOffset="8" length="1"/);
  });

  it('maps multiple tab-stops to an ascending TabSet list', async () => {
    const file = await converter.convert(
      '<p style="tab-stops: 105pt 36pt">&#9;metin</p>',
      '/output/tab-multi.udf',
    );
    const zip = await JSZip.loadAsync(await file.bytes());
    const xml = await zip.file('content.xml')!.async('string');
    expect(xml).toContain('TabSet="36.0:0:0,105.0:0:0"');
  });

  it('keeps paragraph offsets in DOM order when wrappers contain text', async () => {
    const file = await converter.convert(
      `<div class="header">
         <div class="info-label">Büro:</div>
         <div class="info-value">Ankara</div>
       </div>
       <h1>Başlık</h1>
       <div class="content"><div>Gövde metni</div></div>`,
      '/output/order.udf',
    );
    const zip = await JSZip.loadAsync(await file.bytes());
    const xml = await zip.file('content.xml')!.async('string');
    const elements = xml.match(/<elements[^>]*>([\s\S]*)<\/elements>/)![1];
    const offsets = [...elements.matchAll(/<paragraph[^>]*>[\s\S]*?startOffset="(\d+)"/g)].map(
      (match) => parseInt(match[1]),
    );
    expect(offsets.length).toBeGreaterThan(1);
    expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
    expect(offsets[0]).toBe(0);
  });
});

// docs/UDF_EDITOR.md §21, AK1: editör maddeyi `<li><p>…</p></li>` olarak tutar.
describe('liste yazma (editör biçimi)', () => {
  const converter = new UDFConverter(new InMemoryFileSystem());

  async function xmlOf(html: string): Promise<string> {
    const file = await converter.convert(html, '/output/liste.udf');
    return (await JSZip.loadAsync(await file.bytes())).file('content.xml')!.async('string');
  }

  /** Gövde paragrafları: öznitelikler + gösterdiği yazı. */
  function paragraphsOf(xml: string): Array<{ text: string; attrs: Record<string, string> }> {
    const content = xml.match(/<content><!\[CDATA\[([\s\S]*?)\]\]><\/content>/)![1];
    return [...xml.matchAll(/<paragraph([^>]*)>([\s\S]*?)<\/paragraph>/g)].map((match) => ({
      attrs: Object.fromEntries(
        [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((item) => [item[1], item[2]]),
      ),
      text: [...match[2].matchAll(/startOffset="(\d+)" length="(\d+)"/g)]
        .map((item) => content.slice(Number(item[1]), Number(item[1]) + Number(item[2])))
        .join('')
        .replace(/\n$/, ''),
    }));
  }

  it('maddeli listenin işareti, düzeyi ve girintisi yazılır', async () => {
    const items = paragraphsOf(
      await xmlOf(
        '<p>Giriş</p><ul data-bullet-type="BULLET_TYPE_SQUARE"><li><p>Bir</p></li><li><p>İki</p></li></ul>',
      ),
    );

    expect(items.map((item) => item.text)).toEqual(['Giriş', 'Bir', 'İki']);
    expect(items[0].attrs.Bulleted).toBeUndefined();
    for (const { attrs } of items.slice(1)) {
      expect(attrs).toMatchObject({
        Bulleted: 'true',
        BulletType: 'BULLET_TYPE_RECTANGLE',
        ListLevel: '1',
      });
      expect(Number(attrs.LeftIndent)).toBe(25);
    }
    expect(items[1].attrs.ListId).toBe(items[2].attrs.ListId);
  });

  it('türü seçilmemiş listeler de UYAP işaretiyle yazılır', async () => {
    const [bullet, numbered] = paragraphsOf(
      await xmlOf('<ul><li><p>Madde</p></li></ul><ol><li><p>Numara</p></li></ol>'),
    );

    expect(bullet.attrs.Bulleted).toBe('true');
    expect(bullet.attrs.BulletType).toMatch(/^BULLET_TYPE_/);
    expect(numbered.attrs).toMatchObject({
      Numbered: 'true',
      NumberType: 'NUMBER_TYPE_NUMBER_DOT',
    });
    expect(numbered.attrs.ListId).not.toBe(bullet.attrs.ListId);
  });

  it('numaralı listenin türü ve başlangıç numarası yazılır', async () => {
    const items = paragraphsOf(
      await xmlOf(
        '<ol data-number-type="NUMBER_TYPE_LATIN_SMALL_PARANTHESE" start="5"><li><p>Beş</p></li><li><p>Altı</p></li></ol>',
      ),
    );

    expect(items[0].attrs).toMatchObject({
      Numbered: 'true',
      NumberType: 'NUMBER_TYPE_CHAR_SMALL_PARANTHESE',
      NumberSetted: '4',
    });
    expect(items[1].attrs.ListId).toBe(items[0].attrs.ListId);
  });

  it('iç içe liste kendi türü ve düzeyiyle yazılır, girinti düzeyle artar', async () => {
    const items = paragraphsOf(
      await xmlOf(
        '<ol data-number-type="NUMBER_TYPE_NUMBER_DOT"><li><p>Üst</p>' +
          '<ul data-bullet-type="BULLET_TYPE_ARROW"><li><p>Alt</p></li></ul></li><li><p>Sonraki</p></li></ol>',
      ),
    );

    expect(items.map((item) => item.text)).toEqual(['Üst', 'Alt', 'Sonraki']);
    expect(items.map((item) => item.attrs.ListLevel)).toEqual(['1', '2', '1']);
    expect(items.map((item) => Number(item.attrs.LeftIndent))).toEqual([25, 50, 25]);
    expect(items[1].attrs).toMatchObject({ Bulleted: 'true', BulletType: 'BULLET_TYPE_ARROW' });
    expect(items[1].attrs.Numbered).toBeUndefined();
    expect(items[2].attrs.ListId).toBe(items[0].attrs.ListId);
  });

  // UYAP 5.4.20'de denendi: tanımadığı türde işareti hiç göstermiyor.
  it.each([
    ['ul', 'bullet', 'BULLET_TYPE_CIRCLE', 'BULLET_TYPE_ELLIPSE'],
    ['ul', 'bullet', 'BULLET_TYPE_SQUARE_HOLLOW', 'BULLET_TYPE_RECTANGLE_D'],
    ['ul', 'bullet', 'BULLET_TYPE_TRIANGLE_RIGHT', 'BULLET_TYPE_TRIANGLE'],
    ['ol', 'number', 'NUMBER_TYPE_NUMBER_DASH', 'NUMBER_TYPE_NUMBER_TRE'],
    ['ol', 'number', 'NUMBER_TYPE_LATIN_BIG_DOT', 'NUMBER_TYPE_CHAR_BIG_DOT'],
  ])('%s: eski %s adı UYAP adıyla yazılır (%s)', async (tag, kind, old, uyap) => {
    const xml = await xmlOf(`<${tag} data-${kind}-type="${old}"><li><p>a</p></li></${tag}>`);

    expect(xml).toContain(`Type="${uyap}"`);
    expect(xml).not.toContain(old);
  });

  it('maddenin kendi hizası ve yazı biçimi kalır', async () => {
    const xml = await xmlOf(
      '<ul><li><p style="text-align:justify">Düz <span style="font-weight:bold">kalın</span></p></li></ul>',
    );
    const [item] = paragraphsOf(xml);

    expect(item.text).toBe('Düz kalın');
    expect(item.attrs).toMatchObject({ Bulleted: 'true', Alignment: '3' });
    expect(xml).toContain('bold="true"');
  });
});

// docs/UDF_EDITOR.md §21, AK6: UYAP boş `<page-break/>`i yok sayar.
describe('sayfa kesmesi yazma', () => {
  it('kesme, içinde satır sonu taşıyan bir paragrafla yazılır', async () => {
    const file = await new UDFConverter(new InMemoryFileSystem()).convert(
      '<p>bir</p><div data-page-break="true" style="page-break-before: always;"></div><p>iki</p>',
      '/output/kesme.udf',
    );
    const xml = await (
      await JSZip.loadAsync(await file.bytes())
    )
      .file('content.xml')!
      .async('string');
    const inner = xml.match(
      /<page-break>\s*<paragraph[^>]*>\s*<content([^>]*)\/>\s*<\/paragraph>\s*<\/page-break>/,
    );

    expect(inner).not.toBeNull();
    const start = Number(inner![1].match(/startOffset="(\d+)"/)![1]);
    expect(inner![1]).toContain('length="1"');
    const content = xml.match(/<content><!\[CDATA\[([\s\S]*?)\]\]><\/content>/)![1];
    expect(content[start]).toBe('\n');
    expect(content.indexOf('bir')).toBeLessThan(start);
    expect(content.indexOf('iki')).toBeGreaterThan(start);
  });
});

// docs/UDF_EDITOR.md §21, AK4 ve AK7: gerçek belgelerin UYAP denemesinde çıktı.
describe('boşluk ve sekme parçaları', () => {
  async function textOf(html: string): Promise<{ text: string; paragraphs: number }> {
    const file = await new UDFConverter(new InMemoryFileSystem()).convert(html, '/output/b.udf');
    const xml = await (
      await JSZip.loadAsync(await file.bytes())
    )
      .file('content.xml')!
      .async('string');
    return {
      text: xml.match(/<content><!\[CDATA\[([\s\S]*?)\]\]><\/content>/)![1],
      paragraphs: (xml.match(/<paragraph[ >]/g) ?? []).length,
    };
  }

  it('iki biçimin arasındaki ve satırın ucundaki boşluk kalır', async () => {
    const { text } = await textOf(
      '<p><em>Ada</em><strong> </strong><em>Nezdinde</em><span>  </span></p>',
    );
    expect(text).toContain('Ada Nezdinde  \n');
  });

  it('yalnız sekme taşıyan satır önceki paragrafa eklenmez', async () => {
    const { text, paragraphs } = await textOf('<p>bir</p><p>\t\t</p><p>iki</p>');
    expect(text).toContain('bir\n\t\t\niki');
    expect(paragraphs).toBe(3);
  });

  it('sekme, satır sonu ve boş satır yazının puntosunu taşır; satır UYAP’ta yükselmez', async () => {
    const file = await new UDFConverter(new InMemoryFileSystem()).convert(
      '<p><span style="font-size:11pt">Ad\t: Ayşe</span></p><p style="font-size:11pt">&nbsp;</p>',
      '/output/p.udf',
    );
    const xml = await (
      await JSZip.loadAsync(await file.bytes())
    )
      .file('content.xml')!
      .async('string');
    const body = xml.slice(xml.indexOf('<elements'), xml.indexOf('</elements>'));
    expect(body).toMatch(/<tab [^>]*size="11"/);
    expect(body).not.toMatch(/size="12"/);

    const html = renderUdfHtml(await parseUdf(await file.bytes()));
    expect(html).toMatch(/<p style="[^"]*font-size:11pt">&nbsp;<\/p>/);
  });

  it('boş üst bilgi de yazılır; UYAP gövdeyi onun altından başlatır', async () => {
    const file = await new UDFConverter(new InMemoryFileSystem()).convert(
      '<header><p></p></header><p>gövde</p>',
      '/output/b.udf',
    );
    const xml = await (
      await JSZip.loadAsync(await file.bytes())
    )
      .file('content.xml')!
      .async('string');
    expect(xml).toMatch(/<header>\s*<paragraph[\s\S]*<\/header>/);
  });
});
