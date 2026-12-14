import {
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
    const bytes = await converter.convert(html, 'belge.udf').then((file) =>
      file.bytes(),
    );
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
