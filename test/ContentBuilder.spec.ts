import { ContentBuilder } from '../src/builders/ContentBuilder';
import { HTMLParser } from '../src/parsers/HTMLParser';

describe('ContentBuilder', () => {
  let contentBuilder: ContentBuilder;
  let parser: HTMLParser;

  beforeEach(() => {
    contentBuilder = new ContentBuilder();
    parser = new HTMLParser();
  });

  it('should extract text from a paragraph', () => {
    const html = '<p>Merhaba Dünya</p>';
    const parsed = parser.parse(html);
    const result = contentBuilder.build(parsed.root, parsed.computedStyles);

    expect(result.fullText).toBe('Merhaba Dünya\n');
    expect(result.blockElements.length).toBe(1);
  });

  it('should handle multiple paragraphs', () => {
    const html = '<p>Birinci</p><p>Ikinci</p>';
    const parsed = parser.parse(html);
    const result = contentBuilder.build(parsed.root, parsed.computedStyles);

    expect(result.fullText).toBe('Birinci\nIkinci\n');
    expect(result.blockElements.length).toBe(2);
  });

  it('should register image placeholders', () => {
    const html = '<p><img src="data:image/png;base64,abc" alt="test" /></p>';
    const parsed = parser.parse(html);
    const result = contentBuilder.build(parsed.root, parsed.computedStyles);

    // Resim bloğu kapanış `\n`'iyle birlikte CDATA'da yer alır (UYAP yapısı).
    expect(result.fullText).toBe('\uFFFC\n');
    expect(result.imageOffsets.size).toBe(1);
  });

  it('should handle text with images mixed', () => {
    const html = '<p>Before <img src="data:image/png;base64,abc" alt="img" /> After</p>';
    const parsed = parser.parse(html);
    const result = contentBuilder.build(parsed.root, parsed.computedStyles);

    expect(result.fullText).toBe('Before \uFFFC After\n');
  });

  it('should handle headings', () => {
    const html = '<h1>Baslik</h1><p>Icerik</p>';
    const parsed = parser.parse(html);
    const result = contentBuilder.build(parsed.root, parsed.computedStyles);

    expect(result.blockElements.length).toBe(2);
    expect(result.fullText).toContain('Baslik');
    expect(result.fullText).toContain('Icerik');
  });

  it('içeriksiz <p> için boş satır paragrafı üretir (UYAP boş satır konvansiyonu)', () => {
    const html = '<p></p>';
    const parsed = parser.parse(html);
    const result = contentBuilder.build(parsed.root, parsed.computedStyles);

    expect(result.fullText).toBe('\n');
    expect(result.blockElements.length).toBe(1);
  });

  it('&nbsp; / yalnız boşluk içeren <p> da boş satırdır', () => {
    const html = '<p>&nbsp;</p><p> </p><p><span> </span></p><p>Metin</p>';
    const parsed = parser.parse(html);
    const result = contentBuilder.build(parsed.root, parsed.computedStyles);

    expect(result.fullText).toBe('\n\n\nMetin\n');
    expect(result.blockElements.length).toBe(4);
  });

  it('yalnız sekme içeren paragraf boş satır sayılmaz (sekme görünür içerik)', () => {
    const html = '<p>\t</p>';
    const parsed = parser.parse(html);
    const result = contentBuilder.build(parsed.root, parsed.computedStyles);

    expect(result.fullText).toBe('\t\n');
    expect(result.blockElements.length).toBe(1);
  });

  /**
   * `<br>` sözleşmesi: satır sonu HTML'deki biçimlendirme boşluğuna bağlı
   * olmadan CDATA'ya `\n` olarak yazılır; kaynak satır sonu çift sayılmaz.
   */
  describe('<br> satır sonu', () => {
    it('br etiketini paragraf içi satır sonuna çevirir (kaynak boşluksuz)', () => {
      const parsed = parser.parse('<p>Satır 1<br>Satır 2</p>');
      const result = contentBuilder.build(parsed.root, parsed.computedStyles);

      expect(result.fullText).toBe('Satır 1\nSatır 2\n');
    });

    it('ardışık br etiketlerini korur', () => {
      const parsed = parser.parse('<p>A<br/>B<br/>C</p>');
      const result = contentBuilder.build(parsed.root, parsed.computedStyles);

      expect(result.fullText).toBe('A\nB\nC\n');
    });

    it('br sonrası kaynak HTML biçimlendirme satır sonunu çift saymaz', () => {
      const parsed = parser.parse(
        '<p>Hukuki dayanak<br/>\n6698 sayılı Kanun<br/>\n6325 sayılı Kanun</p>',
      );
      const result = contentBuilder.build(parsed.root, parsed.computedStyles);

      expect(result.fullText).toBe('Hukuki dayanak\n6698 sayılı Kanun\n6325 sayılı Kanun\n');
    });

    it('paragraf sonundaki br için kapanış satır sonu ayrı kalır', () => {
      const parsed = parser.parse('<p>Satır 1<br/></p>');
      const result = contentBuilder.build(parsed.root, parsed.computedStyles);

      expect(result.fullText).toBe('Satır 1\n\n');
    });

    it('br içeren boş paragrafı görünür blok olarak kaydeder', () => {
      const parsed = parser.parse('<p><br/></p>');
      const result = contentBuilder.build(parsed.root, parsed.computedStyles);

      expect(result.blockElements.length).toBe(1);
      expect(result.fullText).toBe('\n\n');
    });
  });
});
