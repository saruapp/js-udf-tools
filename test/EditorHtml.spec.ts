import {
  editorA4Css,
  sanitizeEditorHtml,
  wrapEditorHtml,
} from '../src/formats/editor-html';
import { DOCUMENT_SPACING } from '../src/utils/wrap-a4';
import * as browserEntry from '../src/browser';
import * as rootEntry from '../src/index';

/**
 * Editör HTML boru hattı sözleşmesi (docs/Docs.md Rev 2026-12-15 (37)).
 *
 * - `sanitizeEditorHtml`: script/style/iframe/object/embed/link/meta, `on*`,
 *   uzak `src`/`href` (`#`), `javascript:` temizlenir; `data:` görselleri kalır.
 * - `wrapEditorHtml`: A4 + Times taban (kütüphane) + editör iş-belgesi CSS'i.
 * - Girişler: kök + `./browser` (client-only).
 */
describe('sanitizeEditorHtml', () => {
  it('betik, iframe ve olay işleyicilerini kaldırır', () => {
    const html =
      '<p onclick="alert(1)">Merhaba</p><script>alert(1)</script>' +
      '<iframe src="http://evil"></iframe>';
    const cleaned = sanitizeEditorHtml(html);
    expect(cleaned).toContain('Merhaba');
    expect(cleaned).not.toContain('script');
    expect(cleaned).not.toContain('iframe');
    expect(cleaned).not.toContain('onclick');
  });

  it('style bloğunu, link ve meta etiketlerini temizler', () => {
    const cleaned = sanitizeEditorHtml(
      '<style>body{color:red}</style><link rel="x" href="/a.css">' +
        '<meta http-equiv="refresh" content="0"><p>Metin</p>',
    );
    expect(cleaned).toBe('<p>Metin</p>');
  });

  it('object ve embed içeriğini kaldırır', () => {
    const cleaned = sanitizeEditorHtml(
      '<object data="x.swf"><p>gizli</p></object><embed src="y.swf"><p>Metin</p>',
    );
    expect(cleaned).toBe('<p>Metin</p>');
  });

  it('tek tırnaklı ve tırnaksız olay işleyicilerini kaldırır', () => {
    expect(sanitizeEditorHtml("<p onclick='alert(1)'>x</p>")).toBe('<p>x</p>');
    expect(sanitizeEditorHtml('<p onmouseover=alert(1)>x</p>')).toBe(
      '<p>x</p>',
    );
  });

  it('uzak kaynakları (#) ile değiştirir, data: görselleri korur', () => {
    const cleaned = sanitizeEditorHtml(
      '<img src="http://evil/x.png" /><img src="data:image/png;base64,AAA" />' +
        '<a href="javascript:alert(1)">x</a>',
    );
    expect(cleaned).toContain('src="#"');
    expect(cleaned).toContain('data:image/png;base64,AAA');
    expect(cleaned).not.toContain('javascript:');
  });

  it('http(s) ve mailto bağlantılarını korur, tehlikeli şemaları # yapar', () => {
    const cleaned = sanitizeEditorHtml(
      '<p><a href="https://saruapp.tech/x" target="_blank" rel="noopener">git</a> ' +
        '<a href="mailto:destek@saruapp.tech">mail</a> ' +
        '<a href="javascript:alert(1)">x</a> ' +
        '<a href="data:text/html,evil">y</a></p>',
    );
    expect(cleaned).toContain('href="https://saruapp.tech/x"');
    expect(cleaned).toContain('href="mailto:destek@saruapp.tech"');
    expect(cleaned).not.toContain('javascript:');
    expect(cleaned).not.toContain('data:text/html');
  });

  it('tek tırnaklı uzak kaynağı ve # bağlantısını doğru ele alır', () => {
    const cleaned = sanitizeEditorHtml(
      "<img src='http://evil/x.png'><a href='#bolum'>git</a>",
    );
    expect(cleaned).toContain('src="#"');
    // sanitize-html öznitelikleri çift tırnakla normalleştirir.
    expect(cleaned).toMatch(/href=["']#bolum["']/);
  });

  it('sonraki etiketleri yutmadan yalnız hedef etiketi kaldırır', () => {
    expect(sanitizeEditorHtml('<link rel="stylesheet"><p>Sonraki</p>')).toBe(
      '<p>Sonraki</p>',
    );
  });

  it('izinli liste saldırı girdilerini temizler (SPEC 9.65)', () => {
    const payloads = [
      '<img src=x onerror=a()>',
      '<img/src=x/onerror=a()>',
      '<svg onload=a()>',
      '<a href="javascript:a()">x</a>',
      '<base href=//kotu>',
      '<ScRiPt>alert(1)</ScRiPt><IMG SRC="x" ONERROR="a()">',
      '<iframe src="http://kotu"></iframe>',
      '<math><mtext>kotu</mtext></math>',
      '<form action="/x"><input name="a"></form>',
      '<p style="background:url(http://kotu/x)">x</p>',
      '<a href="vbscript:msgbox(1)">x</a>',
      '<img src="data:text/html;base64,AAA">',
    ];
    for (const payload of payloads) {
      const cleaned = sanitizeEditorHtml(payload);
      expect(cleaned).not.toMatch(/<script/i);
      expect(cleaned).not.toMatch(/\son[a-z]+\s*=/i);
      expect(cleaned).not.toContain('javascript:');
      expect(cleaned).not.toContain('vbscript:');
      expect(cleaned).not.toMatch(/<(svg|math|base|form|input|iframe)/i);
      expect(cleaned).not.toContain('kotu');
    }

    // data: görsel korunur, # bağlantısı korunur, uzak img src # olur.
    const data = sanitizeEditorHtml(
      '<p class="body" style="font-weight:bold">Metin</p>' +
        '<img src="data:image/png;base64,AAA" />' +
        '<a href="#bolum">git</a>',
    );
    expect(data).toContain('class="body"');
    expect(data).toContain('style="font-weight:bold"');
    expect(data).toContain('data:image/png;base64,AAA');
    expect(data).toContain('href="#bolum"');
    expect(sanitizeEditorHtml('<img src="x">')).toContain('src="#"');
  });

  it('editör sayfa ve tab sınıflarını korur', () => {
    const cleaned = sanitizeEditorHtml(
      '<section data-page="true" class="uyap-page" style="page-break-after: always;">' +
        '<p style="tab-stops:36pt 105pt" data-tab-stops="36pt 105pt">Ad:<span class="udf-tab">\t</span></p>' +
        '</section>',
    );
    expect(cleaned).toContain('data-page="true"');
    expect(cleaned).toContain('class="uyap-page"');
    expect(cleaned).toContain('page-break-after: always');
    expect(cleaned).toContain('tab-stops:36pt 105pt');
    expect(cleaned).toContain('class="udf-tab"');
  });

  it('footer üzerindeki data-page-number-spec niteliğini korur (SPEC §9.4)', () => {
    const cleaned = sanitizeEditorHtml(
      '<footer data-page-number-spec="BSP32_2088"><p>Alt bilgi</p></footer>',
    );
    expect(cleaned).toContain('data-page-number-spec="BSP32_2088"');
  });

  it('imza bloğu sınıf ve niteliklerini korur (SPEC §10.3)', () => {
    const cleaned = sanitizeEditorHtml(
      '<section class="udf-signature" data-udf-signature="1" data-qualified="true">' +
        '<div class="udf-signature-seal"></div>' +
        '<div class="udf-signature-body"><p class="udf-signature-title">E-İmzalıdır</p>' +
        '<p class="udf-signature-name">TEST İMZALAYAN</p></div></section>',
    );
    expect(cleaned).toContain('class="udf-signature"');
    expect(cleaned).toContain('data-udf-signature="1"');
    expect(cleaned).toContain('data-qualified="true"');
    expect(cleaned).toContain('class="udf-signature-seal"');
    expect(cleaned).toContain('class="udf-signature-name"');
    expect(cleaned).toContain('TEST İMZALAYAN');
  });
});

describe('editorA4Css', () => {
  it('iş-belgesi sınıflarını ve sayfa modelini taşır', () => {
    const css = editorA4Css({ top: 3, bottom: 1, left: 1.5, right: 2 });
    expect(css).toContain('min-height: calc(29.7cm - 4cm)');
    expect(css).toContain('.title { margin-bottom: 18pt;');
    expect(css).toContain('.kvkk { font-size: 9pt; text-align: justify; }');
    expect(css).not.toContain('@page');
  });

  it('satır içi sınıf ve yeni iş-belgesi kurallarını tanımlar', () => {
    const css = editorA4Css({ top: 2, bottom: 2, left: 2, right: 2 });
    for (const cls of [
      'bold',
      'italic',
      'bold-italic',
      'underline',
      'gap',
      'subheading',
      'signature-block',
      'center',
      'blank',
      'label',
    ]) {
      expect(css).toMatch(new RegExp(`\\.${cls}\\s*\\{`));
    }
    expect(css).toContain('.bold { font-weight: bold; }');
    expect(css).toContain('.italic { font-style: italic; }');
    expect(css).toContain('.bold-italic { font-weight: bold; font-style: italic; }');
    expect(css).toContain('.underline { text-decoration: underline; }');
    // Künye satırlarında sınıf bütün satırı kalın yapmaz; anahtar `<strong>` ile kalındır.
    expect(css).toContain('.info, .meta { margin-bottom: 0; }');
    expect(css).toContain(
      '.party { font-weight: bold; text-decoration: underline; margin-bottom: 0; }',
    );
    expect(css).not.toContain('.info, .party, .meta { font-weight: bold');
    expect(css).toContain('.subheading { font-weight: bold; text-decoration: underline; }');
    expect(css).toContain('.gap { margin-top: 8pt; }');
    expect(css).toContain(
      '.item { margin-bottom: 3pt; text-indent: 1.25cm; text-align: justify; }',
    );
    expect(css).toContain(
      '.body { margin-bottom: 3pt; text-indent: 1.25cm; text-align: justify; }',
    );
    expect(css).toContain('.kvkk-title { margin-top: 12pt;');
  });
});

describe('wrapEditorHtml', () => {
  it('A4 + Times New Roman tam dokümanı üretir (taban CSS kütüphaneden)', () => {
    const html = wrapEditorHtml('<p>Metin</p>');
    // Kabuk
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<html lang="tr">');
    expect(html).toContain('<meta charset="utf-8" />');
    expect(html).toContain('<body><p>Metin</p></body>');
    expect(html.endsWith('</html>')).toBe(true);
    // Taban CSS (a4BaseCss)
    expect(html).toContain('@page { size: A4; margin: 2.5cm 1.5cm 2.5cm 1.5cm; }');
    expect(html).toContain(
      'body { font-family: "Times New Roman", "Liberation Serif", Tinos, serif;',
    );
    expect(html).toContain('p { margin: 0 0 6pt; line-height: 1.5; }');
    expect(html).toContain('td, th { outline: 1px solid #000; outline-offset: -0.5px; border: 0; padding: 0 1pt 0 3pt;');
    // Editöre özel CSS korunur
    expect(html).toContain('min-height: calc(29.7cm - 5cm)');
    expect(html).toContain('.kvkk { font-size: 9pt; text-align: justify; }');
    expect(html).toContain('.blank-line { height: 12pt; margin: 0; }');
    // Taban CSS editör CSS'inden önce gelir (kütüphane + ek CSS sırası)
    expect(html.indexOf('p { margin: 0 0 6pt')).toBeLessThan(
      html.indexOf('section[data-page]'),
    );
  });

  it('verilen kenar boşluklarını @page kuralına yazar', () => {
    const wrapped = wrapEditorHtml('<p>x</p>', {
      top: 3,
      bottom: 1,
      left: 1.5,
      right: 2,
    });
    expect(wrapped).toContain('margin: 3cm 2cm 1cm 1.5cm;');
  });

  it('tam dokümanı yeniden sarmaz (öznitelikli <html> dahil)', () => {
    const full = '<html lang="tr"><body>x</body></html>';
    expect(wrapEditorHtml(full)).toBe(full);
  });

  it('html benzeri metni doküman saymaz', () => {
    expect(wrapEditorHtml('<htmlx>y')).toContain('<!doctype html>');
  });

  it('aralık seçeneklerini taban CSS’e taşır (varsayılan 1.5/6pt korunur)', () => {
    const single = wrapEditorHtml('<p>x</p>', undefined, DOCUMENT_SPACING);
    expect(single).toContain('p { margin: 0 0 6pt; line-height: 1; }');

    const custom = wrapEditorHtml('<p>x</p>', undefined, {
      lineHeight: 1.2,
      paragraphSpacingPt: 0,
    });
    expect(custom).toContain('p { margin: 0 0 0pt; line-height: 1.2; }');
  });
});

describe('girişler', () => {
  it('kök ve tarayıcı girişleri üç yardımcıyı da dışa verir', () => {
    for (const entry of [rootEntry, browserEntry]) {
      expect(typeof entry.sanitizeEditorHtml).toBe('function');
      expect(typeof entry.editorA4Css).toBe('function');
      expect(typeof entry.wrapEditorHtml).toBe('function');
    }
  });

  it('DOCUMENT_SPACING ve aralık seçenek tipi her iki girişte dışa açıktır', () => {
    for (const entry of [rootEntry, browserEntry]) {
      expect(entry.DOCUMENT_SPACING).toEqual({ lineHeight: 1, paragraphSpacingPt: 6 });
    }
  });
});

// docs/UDF_EDITOR.md §21, AK1, AK9: vurgu ve liste türü temizlikte kaybolmaz.
describe('vurgu ve liste türü', () => {
  it('mark etiketi ve rengi kalır, tehlikeli stil atılır', () => {
    const cleaned = sanitizeEditorHtml(
      '<p><mark data-color="#ffff00" style="background-color: #ffff00; position: fixed" onclick="x()">v</mark></p>',
    );
    expect(cleaned).toMatch(/<mark[^>]*style="[^"]*background-color:\s*#ffff00/);
    expect(cleaned).not.toContain('position');
    expect(cleaned).not.toContain('onclick');
  });

  it('listenin UYAP türü ve başlangıcı kalır', () => {
    const cleaned = sanitizeEditorHtml(
      '<ul data-bullet-type="BULLET_TYPE_ARROW" data-baska="1"><li><p>a</p></li></ul>' +
        '<ol data-number-type="NUMBER_TYPE_ROMAN_BIG_DOT" start="3"><li><p>b</p></li></ol>',
    );
    expect(cleaned).toContain('data-bullet-type="BULLET_TYPE_ARROW"');
    expect(cleaned).toContain('data-number-type="NUMBER_TYPE_ROMAN_BIG_DOT"');
    expect(cleaned).toContain('start="3"');
    expect(cleaned).not.toContain('data-baska');
  });

  it('editörün vurgusu dosyaya arka plan rengi olarak yazılır', async () => {
    const bytes = await browserEntry.htmlToUdfBytes(
      wrapEditorHtml(
        sanitizeEditorHtml(
          '<p>düz <mark data-color="#ffff00" style="background-color: #ffff00; color: inherit">vurgu</mark></p>',
        ),
        undefined,
        DOCUMENT_SPACING,
      ),
    );
    const { default: JSZip } = await import('jszip');
    const xml = await (await JSZip.loadAsync(bytes)).file('content.xml')!.async('string');
    const colors = [...xml.matchAll(/<content[^>]*background="([^"]*)"/g)];
    expect(colors.map((match) => Number(match[1]) | 0)).toEqual([-256]);
  });
});
