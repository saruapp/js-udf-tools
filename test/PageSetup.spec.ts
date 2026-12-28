import { create } from 'xmlbuilder2';
import JSZip from 'jszip';
import {
  createPageNumber,
  htmlToUdfBytes,
  pageNumberCss,
  pageNumberView,
  pageSetupHtml,
  parseUdf,
  renderUdfDecorations,
  renderUdfHtml,
  sanitizeEditorHtml,
  takePageSetup,
  wrapEditorHtml,
} from '../src/browser';

// §23: arka plan resmi, yatay sayfa, sayfa numarası, üst bilginin yeri.

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SRC = `data:image/png;base64,${PNG}`;
const MARGINS = { top: 2, right: 1, bottom: 3, left: 1.5 };

/** UYAP'ın kendi dosyasındaki öznitelikler. */
const NUMBER = {
  'pageNumber-spec': 'BSP32_2116',
  'pageNumber-seperator': '/',
  'pageNumber-fontBold': 'false',
  'pageNumber-fontItalic': 'false',
  'pageNumber-fontFace': 'Arial Black',
  'pageNumber-fontSize': '9',
  'pageNumber-color': '-16777216',
  'pageNumber-foreStr': 'Dosya',
  'pageNumber-pageStartNumStr': '1',
};

function attributes(values: Record<string, string>): string {
  return Object.entries(values)
    .map(([name, value]) => ` ${name}="${value}"`)
    .join('');
}

async function udf(options: {
  properties?: string;
  header?: string;
  footer?: string;
}): Promise<Uint8Array> {
  const page =
    options.properties ??
    '<pageFormat mediaSizeName="1" leftMargin="42.525" rightMargin="42.525" topMargin="42.525" bottomMargin="42.525" paperOrientation="1" />';
  const xml =
    '<?xml version="1.0" encoding="UTF-8" ?><template format_id="1.8"><content><![CDATA[A\nB\nC\n]]></content>' +
    `<properties>${page}</properties><elements resolver="hvl-default">` +
    (options.header ?? '') +
    '<paragraph><content startOffset="2" length="2" /></paragraph>' +
    (options.footer ?? '') +
    '</elements><styles><style name="hvl-default" family="Times New Roman" size="12" /></styles></template>';
  const zip = new JSZip();
  zip.file('content.xml', xml);
  return zip.generateAsync({ type: 'uint8array' });
}

async function xmlOf(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('content.xml')!.async('string');
  create(xml); // bozuk XML burada düşer
  return xml;
}

const body = (html: string) => /<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1].trim();

describe('sayfa numarası (§23)', () => {
  it.each([
    ['BSP32_40', 'center', '2'],
    ['BSP32_2088', 'center', '2/3'],
    ['BSP32_2116', 'right', '2/3'],
    ['BSP32_2068', 'left', '2/3'],
  ])('%s belirtecini okur', (spec, align, text) => {
    expect(pageNumberView({ 'pageNumber-spec': spec }, 2, 3)).toMatchObject({ align, text });
  });

  it('ön yazıyı, ayracı ve başlangıç numarasını uygular; toplam değişmez', () => {
    const view = pageNumberView(
      {
        'pageNumber-spec': 'BSP32_2116',
        'pageNumber-foreStr': 'Sayfa ',
        'pageNumber-seperator': '-',
        'pageNumber-pageStartNumStr': '5',
      },
      1,
      3,
    );
    expect(view?.text).toBe('Sayfa 5-3');
  });

  it('4096 biti ilk sayfada numarayı gizler', () => {
    const number = { 'pageNumber-spec': 'BSP32_6216' };
    expect(pageNumberView(number, 1, 3)).toBeNull();
    expect(pageNumberView(number, 2, 3)?.text).toBe('2/3');
  });

  it('UYAP ile aynı yere yazar: üstte yazının tepesi, altta taban çizgisi sabit', () => {
    const view = pageNumberView(
      { ...NUMBER, 'pageNumber-foreStr': '', 'pageNumber-fontSize': '11' },
      1,
      3,
    )!;
    // Ölçülen taban çizgileri: üstte 9 pt aşağıda, altta 4 pt yukarıda.
    expect(pageNumberCss('header', view)).toContain('top:5.19pt');
    expect(pageNumberCss('footer', view)).toContain('bottom:7.81pt');
  });

  it('bütün öznitelikler UDF → HTML → UDF turunda kalır', async () => {
    const source = await udf({
      header: `<header${attributes(NUMBER)}><paragraph><content startOffset="0" length="2" /></paragraph></header>`,
      footer: `<footer${attributes({ ...NUMBER, 'pageNumber-spec': 'BSP32_2120', 'color-boundary': '-1' })}><paragraph><content startOffset="4" length="2" /></paragraph></footer>`,
    });
    const html = body(renderUdfHtml(await parseUdf(source), { layout: 'flow' }));
    const xml = await xmlOf(
      await htmlToUdfBytes(wrapEditorHtml(sanitizeEditorHtml(html), MARGINS)),
    );
    const header = /<header[^>]*>/.exec(xml)![0];
    const footer = /<footer[^>]*>/.exec(xml)![0];
    for (const [name, value] of Object.entries(NUMBER)) {
      expect(header).toContain(`${name}="${value}"`);
    }
    expect(footer).toContain('pageNumber-spec="BSP32_2120"');
    expect(footer).toContain('color-boundary="-1"');
    expect(xml).not.toContain('Dosya1');
  });

  it('kâğıt görünümünde ve PDF şablonunda numara yazılır', async () => {
    const doc = await parseUdf(
      await udf({
        header: `<header${attributes(NUMBER)}><paragraph><content startOffset="0" length="2" /></paragraph></header>`,
      }),
    );
    expect(renderUdfHtml(doc, { layout: 'paper' })).toContain('>Dosya1/1</div>');
    expect(renderUdfDecorations(doc).headerHtml).toContain(
      '>Dosya<span class="pageNumber"></span>/<span class="totalPages"></span></div>',
    );
  });

  it('sayfalara ayrılmış çıktıda (PDF) her sayfa kendi numarasını taşır', () => {
    const value = JSON.stringify(createPageNumber('footer', 'center')).replace(/"/g, '&quot;');
    const page = `<section data-page="true"><p>x</p><footer data-page-number="${value}"><p>Alt</p></footer></section>`;
    const html = wrapEditorHtml(sanitizeEditorHtml(page + page), MARGINS);
    expect(html).toContain('>1/2</div></footer>');
    expect(html).toContain('>2/2</div></footer>');
  });
});

describe('arka plan resmi (§23)', () => {
  const background = { src: SRC, margins: { top: 10, right: 60, bottom: 100, left: 20 } };

  it('işaret HTML’e yazılır, okunur ve belgeden çıkar', () => {
    const marker = pageSetupHtml({ landscape: false, background });
    expect(takePageSetup(`${marker}<p>x</p>`)).toEqual({
      html: '<p>x</p>',
      setup: { landscape: false, background },
    });
    expect(pageSetupHtml({ landscape: false, background: null })).toBe('');
  });

  it('UYAP alan adlarıyla yazılır, geri okunur', async () => {
    const html = `${pageSetupHtml({ landscape: false, background })}<p>Yazı</p>`;
    const bytes = await htmlToUdfBytes(wrapEditorHtml(sanitizeEditorHtml(html), MARGINS));
    const xml = await xmlOf(bytes);
    expect(xml).toContain(
      `<bgImage bgImageSource="" bgImageData="${PNG}" bgImageBottomMargin="100" bgImageUpMargin="10" bgImageRigtMargin="60" bgImageLeftMargin="20"/>`,
    );
    // Arka plan belgenin içine resim olarak girmez.
    expect(xml).not.toContain('<image');
    const again = body(renderUdfHtml(await parseUdf(bytes), { layout: 'flow' }));
    expect(takePageSetup(again).setup).toEqual({ landscape: false, background });
  });

  it('kâğıt görünümünde her sayfanın arkasında çizilir', async () => {
    const html = `${pageSetupHtml({ landscape: false, background })}<p>Yazı</p>`;
    const doc = await parseUdf(await htmlToUdfBytes(html, { margins: MARGINS }));
    expect(renderUdfHtml(doc, { layout: 'paper' })).toMatch(
      /<div class="udf-page"><img class="udf-page-background"[^>]*top:10pt;left:20pt;width:calc\(100% - 80pt\)/,
    );
  });

  it('uzak adresli resim yazılmaz', async () => {
    const html =
      '<div data-page-setup="portrait"><img src="https://ornek.example/a.png"></div><p>x</p>';
    expect(takePageSetup(html).setup.background).toBeNull();
    expect(await xmlOf(await htmlToUdfBytes(html))).not.toContain('bgImage');
  });
});

describe('yatay sayfa (§23)', () => {
  const landscape = pageSetupHtml({ landscape: true, background: null });

  it('UYAP’ın 0 değeri yatay okunur; kenar boşlukları kâğıtla döner', async () => {
    const doc = await parseUdf(
      await udf({
        properties:
          '<pageFormat mediaSizeName="1" leftMargin="100" rightMargin="60" topMargin="50" bottomMargin="90" paperOrientation="0" />',
      }),
    );
    expect(doc.properties.pageFormat).toMatchObject({
      paperOrientation: 'landscape',
      topMargin: 100,
      rightMargin: 50,
      bottomMargin: 60,
      leftMargin: 90,
    });
    const html = renderUdfHtml(doc, { layout: 'flow' });
    expect(html).toContain('@page{size:A4 landscape;margin:100pt 50pt 60pt 90pt;}');
    expect(takePageSetup(html).setup.landscape).toBe(true);
  });

  it('0 olarak yazılır ve aynı kenar boşluklarıyla geri okunur', async () => {
    const html = wrapEditorHtml(sanitizeEditorHtml(`${landscape}<p>x</p>`), MARGINS);
    expect(html).toContain('size: A4 landscape');
    const bytes = await htmlToUdfBytes(html, { margins: MARGINS });
    expect(await xmlOf(bytes)).toContain('paperOrientation="0"');
    const format = (await parseUdf(bytes)).properties.pageFormat;
    const cm = (pt: number) => Math.round((pt * 254) / 72) / 100;
    expect(
      [format.topMargin, format.rightMargin, format.bottomMargin, format.leftMargin].map(cm),
    ).toEqual([2, 1, 3, 1.5]);
  });

  it('tablo yatay sayfanın enine yayılır', async () => {
    const table = '<table><tr><td>a</td><td>b</td></tr></table>';
    const spans = async (html: string) => {
      const xml = await xmlOf(await htmlToUdfBytes(html, { margins: MARGINS }));
      return /columnSpans="(\d+),(\d+)"/.exec(xml)!.slice(1).map(Number);
    };
    const [portrait] = await spans(table);
    const [wide] = await spans(landscape + table);
    expect(wide / portrait).toBeCloseTo((29.7 - 2.5) / (21 - 2.5), 1);
  });
});

describe('üst ve alt bilginin yeri (§23)', () => {
  it('ortada kalan üst bilgi belgenin başına, alt bilgi sonuna yazılır', async () => {
    const html = '<p>bir</p><footer><p>alt</p></footer><header><p>üst</p></header><p>iki</p>';
    const doc = await parseUdf(await htmlToUdfBytes(html));
    expect(doc.elements.map((element) => element.type)).toEqual([
      'header',
      'paragraph',
      'paragraph',
      'footer',
    ]);
  });
});
