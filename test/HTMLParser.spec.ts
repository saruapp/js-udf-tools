import { HTMLParser } from '../src/parsers/HTMLParser';

describe('HTMLParser', () => {
  let parser: HTMLParser;

  beforeEach(() => {
    parser = new HTMLParser();
  });

  it('should parse simple HTML', () => {
    const result = parser.parse('<p>Merhaba</p>');
    expect(result.root).toBeDefined();
    expect(result.computedStyles.size).toBeGreaterThan(0);
  });

  it('should extract style rules from <style> blocks', () => {
    const html = `
      <style>
        .bold { font-weight: bold; }
      </style>
      <p class="bold">Test</p>
    `;
    const result = parser.parse(html);
    expect(result.styles.has('.bold')).toBe(true);
    expect(result.styles.get('.bold')!['font-weight']).toBe('bold');
  });

  it('should compute inherited styles', () => {
    const html = `
      <style>
        .parent { color: #FF0000; }
      </style>
      <div class="parent">
        <p>Child text</p>
      </div>
    `;
    const result = parser.parse(html);

    const pElement = result.root.querySelector('p');
    expect(pElement).toBeDefined();
    const computed = result.computedStyles.get(pElement!);
    expect(computed).toBeDefined();
    expect(computed!['color']).toBe('#FF0000');
  });

  it('should parse multiple style rules', () => {
    const html = `
      <style>
        h1 { font-size: 24pt; font-weight: bold; }
        .center { text-align: center; }
      </style>
      <h1 class="center">Baslik</h1>
    `;
    const result = parser.parse(html);

    expect(result.styles.has('h1')).toBe(true);
    expect(result.styles.get('h1')!['font-size']).toBe('24pt');
    expect(result.styles.has('.center')).toBe(true);
  });

  it('should handle inline styles', () => {
    const html = '<p style="font-weight: bold; color: blue;">Metin</p>';
    const result = parser.parse(html);

    const pElement = result.root.querySelector('p');
    expect(pElement).toBeDefined();
  });

  it('semantik satır içi etiketlere varsayılan biçim verir (strong/b/em/i/u/s)', () => {
    const html =
      '<p><strong>K</strong><b>B</b><em>E</em><i>I</i><u>U</u><s>S</s><del>D</del></p>';
    const result = parser.parse(html);
    const styleOf = (tag: string) => {
      const element = result.root.querySelector(tag);
      expect(element).toBeDefined();
      return result.computedStyles.get(element!) ?? {};
    };

    expect(styleOf('strong')['font-weight']).toBe('bold');
    expect(styleOf('b')['font-weight']).toBe('bold');
    expect(styleOf('em')['font-style']).toBe('italic');
    expect(styleOf('i')['font-style']).toBe('italic');
    expect(styleOf('u')['text-decoration']).toBe('underline');
    expect(styleOf('s')['text-decoration']).toBe('line-through');
    expect(styleOf('del')['text-decoration']).toBe('line-through');
  });

  it('CSS kuralları ve satır içi stil etiket varsayılanını ezer', () => {
    const html = `
      <style>
        strong { font-weight: normal; }
      </style>
      <p><strong>CSS düz</strong><em style="font-style: normal">Satır içi düz</em></p>
    `;
    const result = parser.parse(html);
    const strong = result.root.querySelector('strong');
    const em = result.root.querySelector('em');

    expect(result.computedStyles.get(strong!)?.['font-weight']).toBe('normal');
    expect(result.computedStyles.get(em!)?.['font-style']).toBe('normal');
  });

  it('çoklu sınıfta her sınıfın kuralı ayrı uygulanır (party gap)', () => {
    const html = `
      <style>
        .party { font-weight: bold; text-decoration: underline; }
        .gap { margin-top: 8pt; }
      </style>
      <p class="party gap">Başvurucu</p>
    `;
    const result = parser.parse(html);
    const p = result.root.querySelector('p');
    const styles = result.computedStyles.get(p!);

    expect(styles?.['font-weight']).toBe('bold');
    expect(styles?.['text-decoration']).toBe('underline');
    expect(styles?.['margin-top']).toBe('8pt');
  });
});
