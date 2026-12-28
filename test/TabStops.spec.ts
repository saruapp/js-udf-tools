import {
  expandUdfTabStops,
  parseTabStops,
  parseTabStopList,
  UDF_TAB_STOP_SCRIPT,
  injectTabStopScript,
} from '../src/parsers/tab-stops';
import { parseUdf, renderUdfHtml } from '../src/parsers/UDFParser';

describe('parseTabStops', () => {
  it('UDF TabSet biçimini pt listesine çevirir', () => {
    expect(parseTabStops('36.0:0:0,105.0:0:0')).toEqual([36, 105]);
  });

  it('sıralar, geçersizleri atar', () => {
    expect(parseTabStops('105:0:0, x, 36:0:0, -5:0:0')).toEqual([36, 105]);
    expect(parseTabStops(null)).toEqual([]);
  });
});

describe('tab-durak betiği', () => {
  it('betik hedef durakları px’e çevirir ve .udf-tab genişliği yazar', () => {
    expect(UDF_TAB_STOP_SCRIPT).toContain('data-tab-stops');
    expect(UDF_TAB_STOP_SCRIPT).toContain('.udf-tab');
    expect(UDF_TAB_STOP_SCRIPT).toContain('96 / 72');
  });

  it('HTML’e bir kez gömülür', () => {
    const html = '<html><body><p>x</p></body></html>';
    const once = injectTabStopScript(html);
    expect(once).toContain('data-udf-tab-stop-script');
    expect(injectTabStopScript(once)).toBe(once);
  });
});

/* eslint-disable @typescript-eslint/require-await -- in-memory fs */
describe('yazıcı — editördeki udf-tab span’i', () => {
  it('span.udf-tab içindeki \t, UDF `<tab/>` elemanına dönüşür', async () => {
    const { UDFConverter } = await import('../src/core/UDFConverter');
    const { BrowserFileSystem } = await import('../src/adapters/browser');
    const converter = new UDFConverter(new BrowserFileSystem());
    const html =
      '<p style="tab-stops:36pt 105pt">Ad:<span class="udf-tab">	</span>Ali Veli<span class="udf-tab">	</span>2026/1015</p>';
    const bytes = await converter.convert(html, 'belge.udf').then((file) => file.bytes());
    const doc = await parseUdf(bytes);
    const paragraph = doc.elements.find((element) => element.type === 'paragraph');
    expect(paragraph && 'contents' in paragraph).toBe(true);
    if (!paragraph || !('contents' in paragraph)) return;
    expect(paragraph.tabStops).toBe('36.0:0:0,105.0:0:0');
    expect(paragraph.contents.filter((item) => item.isTab)).toHaveLength(2);
  });
});

describe('renderer — TabSet taşınması', () => {
  it('TabSet varsa data-tab-stops basar, yoksa basmaz', async () => {
    // Basit bir UDF'i doğrudan XML ile kurmak yerine, yazıcı üzerinden round-trip
    // yerine parser modelini kullan: HTML render çıktısını JSON ile sınayalım.
    const xml = `<?xml version="1.0"?>
<template format_id="1.8"><content><![CDATA[Ad: Ali	Veli
Sade metin
]]></content>
<properties><pageFormat mediaSizeName="1" leftMargin="42.525" rightMargin="42.525" topMargin="42.525" bottomMargin="42.525" paperOrientation="1" headerFOffset="20" footerFOffset="20" /></properties>
<elements>
<paragraph Alignment="0" TabSet="36.0:0:0,105.0:0:0"><content startOffset="0" length="8" /><tab startOffset="1" length="1" /><content startOffset="9" length="4" /></paragraph>
<paragraph Alignment="0"><content startOffset="14" length="10" /></paragraph>
</elements>
<style name="hvl-default" family="Times New Roman" size="12" /></template>`;
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    zip.file('content.xml', xml);
    const bytes = await zip.generateAsync({ type: 'uint8array' });

    const doc = await parseUdf(bytes);
    const html = renderUdfHtml(doc, { layout: 'flow' });

    expect(html).toContain('data-tab-stops="36,105"');
    // TabSet olmayan paragraf attribute taşımaz.
    const without = html.split('</p>').find((part) => part.includes('Sade'));
    expect(without ?? '').not.toContain('data-tab-stops');
  });

  it('expandTabs=true betiği gömer, false gömmaz', async () => {
    const bridge = await import('../src/parsers/tab-stops');
    const xml = `<?xml version="1.0"?>
<template format_id="1.8"><content><![CDATA[a	b
]]></content>
<properties><pageFormat mediaSizeName="1" leftMargin="42.525" rightMargin="42.525" topMargin="42.525" bottomMargin="42.525" paperOrientation="1" headerFOffset="20" footerFOffset="20" /></properties>
<elements><paragraph Alignment="0" TabSet="105.0:0:0"><content startOffset="0" length="1" /><tab startOffset="1" length="1" /><content startOffset="2" length="1" /></paragraph></elements>
<style name="hvl-default" family="Times New Roman" size="12" /></template>`;
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    zip.file('content.xml', xml);
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const doc = await parseUdf(bytes);

    const plain = renderUdfHtml(doc, { layout: 'flow' });
    expect(plain).not.toContain('data-udf-tab-stop-script');
    const expanded = renderUdfHtml(doc, { layout: 'flow', expandTabs: true });
    expect(expanded).toContain('data-udf-tab-stop-script');
    expect(expanded).toContain(bridge.UDF_TAB_STOP_SCRIPT.slice(0, 40));
  });
});

describe('tab durağı biçim toleransı', () => {
  it('virgül, boşluk ve pt sonekini kabul eder', () => {
    expect(parseTabStopList('36,105')).toEqual([36, 105]);
    expect(parseTabStopList('70.87pt 212.6pt')).toEqual([70.87, 212.6]);
    expect(parseTabStopList('36.0:0:0, 105.0:0:0')).toEqual([36, 105]);
    expect(parseTabStopList('')).toEqual([]);
  });

  it('parseTabStops aynı toleransı kullanır (TabSet)', () => {
    expect(parseTabStops('36.0:0:0,105.0:0:0')).toEqual([36, 105]);
    expect(parseTabStops('70.87pt 212.6pt')).toEqual([70.87, 212.6]);
  });
});

/**
 * SPEC UDF_EDITOR.md §12 — editör A4 sayfayı `transform: scale()` ile küçültür.
 * `getBoundingClientRect` küçültülmüş, `offsetWidth` ve yazılan genişlik ise
 * küçültülmemiş pikseldir; sahte DOM bu farkı taklit eder.
 */
describe('expandUdfTabStops — küçültülmüş sayfa', () => {
  const PT = 96 / 72;
  const PARAGRAPH_LEFT = 40;
  const PARAGRAPH_WIDTH = 600;

  interface FakeTab {
    style: Record<string, string>;
    getBoundingClientRect(): { left: number };
  }

  /** Etiketi `labelWidth` px olan, tek sekmeli paragraf. */
  function measure(
    labelWidth: number,
    scale: number,
    { stops = '165pt', indent = 0, offsetWidth = PARAGRAPH_WIDTH } = {},
  ): FakeTab {
    const tab: FakeTab = {
      style: {},
      getBoundingClientRect: () => ({
        left: PARAGRAPH_LEFT + (indent + labelWidth) * scale,
      }),
    };
    const paragraph = {
      offsetWidth,
      style: { getPropertyValue: () => '' },
      getAttribute: () => stops,
      getBoundingClientRect: () => ({
        // `margin-left` girintisi border kutusunu (ve sekmeyi) sağa kaydırır;
        // kapsayıcının metin alanı `PARAGRAPH_LEFT`'ta sabit kalır.
        left: PARAGRAPH_LEFT + indent * scale,
        width: offsetWidth * scale,
      }),
      querySelectorAll: () => [tab],
      ownerDocument: {
        createTreeWalker: () => ({ nextNode: () => null }),
        defaultView: {
          getComputedStyle: () => ({
            paddingLeft: '0px',
            marginLeft: `${indent}px`,
          }),
        },
      },
    };
    expandUdfTabStops({ querySelectorAll: () => [paragraph] });
    return tab;
  }

  it.each([1, 0.92, 0.45])('ölçek %s iken iki nokta aynı durakta', (scale) => {
    for (const label of [30, 90, 180]) {
      const width = Number.parseFloat(measure(label, scale).style.width);
      expect(label + width).toBeCloseTo(165 * PT, 3);
    }
  });

  it('margin-left girintili paragrafta durak metin alanından ölçülür', () => {
    // Girinti (48px) paragrafı sağa kaydırır; durak 165pt yine metin alanının
    // (PARAGRAPH_LEFT) solundan hesaplanır: 48 + 90 + width = 165pt.
    const width = Number.parseFloat(measure(90, 0.45, { indent: 48 }).style.width);
    expect(48 + 90 + width).toBeCloseTo(165 * PT, 3);
  });

  it('sonraki durak, küçültülmemiş yazı genişliğine göre seçilir', () => {
    // 100 px yazı 36pt (48 px) durağını geçmiştir; %45 ölçekte 45 px görünür.
    const width = Number.parseFloat(measure(100, 0.45, { stops: '36,165' }).style.width);
    expect(100 + width).toBeCloseTo(165 * PT, 3);
  });

  it('TabSet yokken varsayılan 72pt (1 inç) ızgarasına oturtur', () => {
    // 30 px etiket → ilk durak 72pt (96 px); genişlik 66 px.
    const first = Number.parseFloat(measure(30, 1, { stops: '' }).style.width);
    expect(30 + first).toBeCloseTo(72 * PT, 3);
    // 100 px etiket 72pt (96 px) durağını geçmiştir → 144pt (192 px).
    const next = Number.parseFloat(measure(100, 0.45, { stops: '' }).style.width);
    expect(100 + next).toBeCloseTo(144 * PT, 3);
    // Girintili paragrafta ızgara girintiden başlar (UYAP): 48 + 96 = 144 px.
    const indented = Number.parseFloat(measure(90, 0.45, { stops: '', indent: 48 }).style.width);
    expect(90 + indented).toBeCloseTo(72 * PT, 3);
  });

  it('görünmeyen (genişliği 0) paragrafta geçersiz genişlik yazılmaz', () => {
    const width = Number.parseFloat(measure(0, 1, { offsetWidth: 0 }).style.width);
    expect(width).toBeCloseTo(165 * PT, 3);
  });
});

/** Sayfa ölçüsü betikten sonra belli olunca iki noktalar yeniden hizalanır (SPEC §9.74, AK12). */
describe('tab-durak betiği — yeniden hizalama', () => {
  /** `Etiket<sekme>: değer` satırı; sekme, etiket kadar içeriden başlar. */
  function page(labels: number[]) {
    let ready = false;
    const listeners: Record<string, Array<() => void>> = {};
    const listen = (type: string, run: () => void) => {
      (listeners[type] ??= []).push(run);
    };
    const window = {
      addEventListener: listen,
      getComputedStyle: () => ({ paddingLeft: '0' }),
    };
    const document: Record<string, unknown> = {
      readyState: 'loading',
      defaultView: window,
      addEventListener: listen,
      createTreeWalker: () => ({ nextNode: () => null }),
    };
    const tabs = labels.map((label) => ({
      style: {} as Record<string, string>,
      getBoundingClientRect: () => ({ left: ready ? label : 0 }),
    }));
    document.querySelectorAll = () =>
      tabs.map((tab) => ({
        ownerDocument: document,
        offsetWidth: ready ? 600 : 0,
        getAttribute: () => '165',
        getBoundingClientRect: () => ({ left: 0, width: ready ? 600 : 0 }),
        querySelectorAll: () => [tab],
      }));
    new Function('document', 'window', 'addEventListener', UDF_TAB_STOP_SCRIPT)(
      document,
      window,
      listen,
    );
    const fire = (type: string) => (listeners[type] ?? []).forEach((run) => run());
    fire('DOMContentLoaded');
    /** İki noktaların sayfadaki yeri (px). */
    const colons = () => tabs.map((tab, i) => labels[i] + Number.parseFloat(tab.style.width));
    return { fire, colons, layout: () => (ready = true) };
  }

  it.each(['load', 'resize'])('%s sonrası bütün iki noktalar 165 pt durağındadır', (event) => {
    const view = page([60, 150]);
    view.layout();
    view.fire(event);
    expect(view.colons()).toEqual([220, 220]);
  });

  it('ölçü baştan belliyse tekrar hesaplamak sonucu bozmaz', () => {
    const view = page([60, 150]);
    view.layout();
    view.fire('DOMContentLoaded');
    const first = view.colons();
    view.fire('load');
    view.fire('resize');
    expect(view.colons()).toEqual(first);
  });
});

// docs/UDF_EDITOR.md §21, AK3: UYAP durakları konum, hiza ve dolgusuyla geri yazılır.
describe('UYAP sekme duraklarını geri yazma', () => {
  const xmlWith = (tabSet: string) => `<?xml version="1.0"?>
<template format_id="1.8"><content><![CDATA[TC Kimlik No	: 1
]]></content>
<properties><pageFormat mediaSizeName="1" leftMargin="42.525" rightMargin="42.525" topMargin="42.525" bottomMargin="42.525" paperOrientation="1" /></properties>
<elements><paragraph Alignment="0" TabSet="${tabSet}"><content startOffset="0" length="12" /><tab startOffset="12" length="1" /><content startOffset="13" length="4" /></paragraph></elements>
<styles><style name="hvl-default" family="Times New Roman" size="12" /></styles></template>`;

  async function rewritten(tabSet: string): Promise<number[][]> {
    const JSZip = (await import('jszip')).default;
    const { convertHtmlToUdfBytes } = await import('../src/adapters/browser');
    const { sanitizeEditorHtml } = await import('../src/formats/editor-html');
    const zip = new JSZip();
    zip.file('content.xml', xmlWith(tabSet));
    const doc = await parseUdf(await zip.generateAsync({ type: 'uint8array' }));
    const bytes = await convertHtmlToUdfBytes(sanitizeEditorHtml(renderUdfHtml(doc)));
    const xml = await (await JSZip.loadAsync(bytes)).file('content.xml')!.async('string');
    return (xml.match(/TabSet="([^"]*)"/)?.[1] ?? '')
      .split(',')
      .filter(Boolean)
      .map((stop) => stop.split(':').map(Number));
  }

  it.each([
    ['tek sağa hizalı durak', '69.0:2:0', [[69, 2, 0]]],
    [
      'karışık hizalı duraklar',
      '18.0:0:0,69.0:2:0,136.0:0:0',
      [
        [18, 0, 0],
        [69, 2, 0],
        [136, 0, 0],
      ],
    ],
    ['dolgulu, kesirli durak', '170.07874:1:2', [[170.07874, 1, 2]]],
  ])('%s aynı kalır', async (_name, tabSet, expected) => {
    const stops = await rewritten(tabSet);
    expect(stops.map((stop) => stop.slice(1))).toEqual(expected.map((stop) => stop.slice(1)));
    stops.forEach((stop, index) => expect(stop[0]).toBeCloseTo(expected[index][0], 1));
  });
});
