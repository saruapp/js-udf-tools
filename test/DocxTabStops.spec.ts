import JSZip from 'jszip';
import { applyTabStopMarkers, injectTabStopMarkers } from '../src/formats/docx-tab-stops';

/**
 * DOCX `w:tabs` tesisatı.
 *
 * Sözleşme:
 * - `injectTabStopMarkers`: `data-tab-stops` taşıyan her elemanın başına
 *   `display:none` sentinel ekler; idempotenttir.
 * - `applyTabStopMarkers`: sentineli `<w:p>`'ye `<w:pPr>` içinde `<w:tabs>`
 *   yazar (şema sırası: `w:spacing`'den önce), sentinel metnini siler.
 *   Sentinel yoksa DOCX aynen döner (zip yeniden yazılmaz).
 */
describe('injectTabStopMarkers', () => {
  it('data-tab-stops taşıyan elemana sentinel ekler', () => {
    const html = '<p style="margin:0" data-tab-stops="221">x</p>';
    const injected = injectTabStopMarkers(html);
    expect(injected).toContain('UDFDOCXTABS#221#');
    // Orijinal içerik ve attribute korunur.
    expect(injected).toContain('data-tab-stops="221"');
    expect(injected).toContain('>x</p>');
  });

  it('attribute taşımayan elemana dokunmaz', () => {
    const html = '<p>sade</p><p data-x="1">başka</p>';
    expect(injectTabStopMarkers(html)).toBe(html);
  });

  it('editör çıktısındaki `tab-stops` stilini de taşır', () => {
    // `udf-editor` `data-tab-stops`'u `style="tab-stops: …"`e çevirir.
    const html = '<p style="text-align: left; tab-stops: 36,105">x</p>';
    const injected = injectTabStopMarkers(html);
    expect(injected).toContain('UDFDOCXTABS#36,105#');
    expect(injected).toContain('style="text-align: left; tab-stops: 36,105"');
  });

  it('`tab-stops` taşımayan stile dokunmaz', () => {
    const html = '<p style="margin: 0">x</p>';
    expect(injectTabStopMarkers(html)).toBe(html);
  });

  it('stil ilk özellik ve büyük harf de olabilir; değer kırpılır', () => {
    const injected = injectTabStopMarkers(
      '<p style="TAB-STOPS:   36,105 ">x</p>',
    );
    expect(injected).toContain('UDFDOCXTABS#36,105#');
  });

  it('başlık ve diğer etiketleri de kapsar', () => {
    const injected = injectTabStopMarkers(
      '<h1 style="tab-stops: 36">başlık</h1><h6 style="tab-stops: 72">alt</h6>',
    );
    expect(injected).toContain('UDFDOCXTABS#36#');
    expect(injected).toContain('UDFDOCXTABS#72#');
  });

  it('önceki attribute’lar stili bölmez', () => {
    const injected = injectTabStopMarkers(
      '<p title="tab-stops: 9" style="font-size: 12pt; tab-stops: 36">x</p>',
    );
    expect(injected).toContain('UDFDOCXTABS#36#');
  });

  it('iki kaynak birlikteyse tek sentinel ekler', () => {
    const injected = injectTabStopMarkers(
      '<p data-tab-stops="221" style="tab-stops: 36">x</p>',
    );
    expect((injected.match(/UDFDOCXTABS#/g) ?? []).length).toBe(1);
    expect(injected).toContain('UDFDOCXTABS#221#');
  });

  it('idempotenttir', () => {
    const once = injectTabStopMarkers('<p data-tab-stops="36,105">x</p>');
    expect(injectTabStopMarkers(once)).toBe(once);
  });
});

describe('applyTabStopMarkers', () => {
  const zipOf = async (documentXml: string): Promise<Uint8Array> => {
    const zip = new JSZip();
    zip.file('word/document.xml', documentXml);
    return zip.generateAsync({ type: 'uint8array' });
  };

  const documentOf = async (bytes: Uint8Array): Promise<string> => {
    const zip = await JSZip.loadAsync(bytes);
    return zip.file('word/document.xml')!.async('string');
  };

  const paragraph = (body: string): string =>
    `<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>`;

  it('sentineli w:tabs’a çevirir ve metni temizler', async () => {
    const bytes = await zipOf(
      paragraph(
        '<w:p><w:pPr><w:spacing w:lineRule="auto"/></w:pPr>' +
          '<w:r><w:t>UDFDOCXTABS#221#</w:t></w:r>' +
          '<w:r><w:t>Ad</w:t><w:tab/><w:t>: Ali</w:t></w:r></w:p>',
      ),
    );

    const xml = await documentOf(await applyTabStopMarkers(bytes));

    // 221 pt = 4420 twip
    expect(xml).toContain('<w:tab w:val="left" w:pos="4420"/>');
    expect(xml).toContain('<w:tabs>');
    expect(xml).not.toContain('UDFDOCXTABS');
    // Şema sırası: w:tabs, w:spacing'den önce.
    expect(xml.indexOf('<w:tabs>')).toBeLessThan(xml.indexOf('<w:spacing'));
  });

  it('birden çok durağı ve dolguyu taşır', async () => {
    const bytes = await zipOf(
      paragraph(
        '<w:p><w:pPr><w:spacing/></w:pPr>' +
          '<w:r><w:t>UDFDOCXTABS#36:0:0,105:2:1#</w:t></w:r></w:p>',
      ),
    );

    const xml = await documentOf(await applyTabStopMarkers(bytes));
    expect(xml).toContain('<w:tab w:val="left" w:pos="720"/>');
    expect(xml).toContain('<w:tab w:val="center" w:pos="2100" w:leader="dot"/>');
  });

  it('pPr yoksa paragraf özelliğini kurar', async () => {
    const bytes = await zipOf(
      paragraph('<w:p><w:r><w:t>UDFDOCXTABS#105#</w:t></w:r></w:p>'),
    );

    const xml = await documentOf(await applyTabStopMarkers(bytes));
    expect(xml).toContain('<w:p><w:pPr><w:tabs>');
    expect(xml).toContain('<w:tab w:val="left" w:pos="2100"/>');
  });

  it('sentinel yoksa DOCX aynen döner', async () => {
    const bytes = await zipOf(
      paragraph('<w:p><w:pPr/><w:r><w:t>sade</w:t></w:r></w:p>'),
    );
    expect(await applyTabStopMarkers(bytes)).toBe(bytes);
  });

  it('word/document.xml yoksa girdiyi aynen döner', async () => {
    const zip = new JSZip();
    zip.file('word/styles.xml', '<x/>');
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    expect(await applyTabStopMarkers(bytes)).toBe(bytes);
  });
});

/**
 * `w:tabs` şema sırası.
 *
 * Word, `w:pPr` çocuklarını şemadaki sırayla bekler: `w:tabs` `w:spacing`/
 * `w:ind`/`w:jc`/`w:rPr`… önce, `w:pStyle`/`w:numPr`/`w:pBdr`… sonra.
 */
describe('applyTabStopMarkers — şema sırası', () => {
  const AFTER_TABS = [
    'suppressAutoHyphens',
    'kinsoku',
    'wordWrap',
    'overflowPunct',
    'topLinePunct',
    'autoSpaceDE',
    'autoSpaceDN',
    'bidi',
    'adjustRightInd',
    'snapToGrid',
    'spacing',
    'ind',
    'contextualSpacing',
    'mirrorIndents',
    'suppressOverlap',
    'jc',
    'textDirection',
    'textAlignment',
    'textboxTightWrap',
    'outlineLvl',
    'divId',
    'cnfStyle',
    'rPr',
    'sectPr',
    'pPrChange',
  ];

  const BEFORE_TABS = [
    'pStyle',
    'keepNext',
    'keepLines',
    'pageBreakBefore',
    'framePr',
    'widowControl',
    'numPr',
    'suppressLineNumbers',
    'pBdr',
    'shd',
  ];

  const ZipOut = async (bytes: Uint8Array): Promise<string> => {
    const zip = await JSZip.loadAsync(bytes);
    return zip.file('word/document.xml')!.async('string');
  };

  const patched = async (pPrInner: string): Promise<string> => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<?xml version="1.0"?><w:document><w:body><w:p><w:pPr>${pPrInner}</w:pPr>` +
        `<w:r><w:t>UDFDOCXTABS#221#</w:t></w:r></w:p></w:body></w:document>`,
    );
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const out = await JSZip.loadAsync(await applyTabStopMarkers(bytes));
    return out.file('word/document.xml')!.async('string');
  };

  it.each(AFTER_TABS)('w:tabs, w:%s öncesine yazılır', async (tag) => {
    const xml = await patched(`<w:${tag} w:val="x"/>`);
    expect(xml.indexOf('<w:tabs>')).toBeGreaterThan(-1);
    expect(xml.indexOf('<w:tabs>')).toBeLessThan(xml.indexOf(`<w:${tag}`));
  });

  it.each(BEFORE_TABS)('w:tabs, w:%s sonrasına yazılır', async (tag) => {
    const xml = await patched(`<w:${tag} w:val="x"/><w:spacing/>`);
    expect(xml.indexOf(`<w:${tag}`)).toBeLessThan(xml.indexOf('<w:tabs>'));
    // Sonraki (şemada `w:tabs`'tan sonra gelen) eleman yerinde kalır.
    expect(xml.indexOf('<w:tabs>')).toBeLessThan(xml.indexOf('<w:spacing'));
    // Mevcut çocuklar çoğaltılmaz.
    expect((xml.match(new RegExp(`<w:${tag}`, 'g')) ?? []).length).toBe(1);
  });

  it('öznitelikli paragrafta da çalışır', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<?xml version="1.0"?><w:document><w:body>` +
        `<w:p w:rsidR="00A1"><w:pPr><w:spacing/></w:pPr>` +
        `<w:r><w:t>UDFDOCXTABS#221#</w:t></w:r></w:p></w:body></w:document>`,
    );
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const out = await ZipOut(await applyTabStopMarkers(bytes));
    expect(out).toContain(
      '<w:tabs><w:tab w:val="left" w:pos="4420"/></w:tabs>',
    );
  });

  it('öznitelikli, pPr’siz paragrafta pPr kurar', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<?xml version="1.0"?><w:document><w:body>` +
        `<w:p w:rsidR="00A1"><w:r><w:t>UDFDOCXTABS#105#</w:t></w:r></w:p>` +
        `</w:body></w:document>`,
    );
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const out = await ZipOut(await applyTabStopMarkers(bytes));
    expect(out).toContain(
      '<w:p w:rsidR="00A1"><w:pPr><w:tabs><w:tab w:val="left" w:pos="2100"/></w:tabs></w:pPr>',
    );
  });

  it('data-tab-stops etiketi tek harfli olmayan elemana da uygulanır', () => {
    const injected = injectTabStopMarkers('<h4 data-tab-stops="36">x</h4>');
    expect(injected).toContain('UDFDOCXTABS#36#');
  });

  it('pPr zaten w:tabs taşıyorsa çift yazmaz', async () => {
    const xml = await patched(
      '<w:tabs><w:tab w:val="left" w:pos="100"/></w:tabs><w:spacing/>',
    );
    expect((xml.match(/<w:tabs>/g) ?? []).length).toBe(1);
    expect(xml).toContain('w:pos="100"');
  });

  it('pPr çocuğu yoksa w:tabs pPr içine yazılır', async () => {
    const xml = await patched('');
    expect(xml).toContain('<w:pPr><w:tabs>');
  });

  it('pPr içeriğini çoğaltmaz', async () => {
    const xml = await patched('<w:spacing w:line="276"/>');
    expect((xml.match(/<w:spacing/g) ?? []).length).toBe(1);
  });

  it('iki durağı tek w:tabs bloğunda yazar', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<?xml version="1.0"?><w:document><w:body><w:p><w:pPr/>` +
        `<w:r><w:t>UDFDOCXTABS#36,105#</w:t></w:r></w:p></w:body></w:document>`,
    );
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const out = await ZipOut(await applyTabStopMarkers(bytes));
    expect(out).toContain(
      '<w:tabs><w:tab w:val="left" w:pos="720"/><w:tab w:val="left" w:pos="2100"/></w:tabs>',
    );
  });

  it('sentineli taşıyan run’ı tamamen siler (boş run bırakmaz)', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<?xml version="1.0"?><w:document><w:body><w:p><w:pPr><w:spacing/></w:pPr>` +
        `<w:r><w:rPr/><w:t>UDFDOCXTABS#221#</w:t></w:r>` +
        `<w:r><w:t>Ad</w:t><w:tab/><w:t>: Ali</w:t></w:r></w:p></w:body></w:document>`,
    );
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const out = await ZipOut(await applyTabStopMarkers(bytes));
    expect((out.match(/<w:r>/g) ?? []).length).toBe(1);
    expect(out).not.toContain('Stryker was here!');
  });

  it('geçersiz durak (0) w:tabs yazmaz, sentinel’i yine temizler', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<?xml version="1.0"?><w:document><w:body><w:p><w:pPr><w:spacing/></w:pPr>` +
        `<w:r><w:t>UDFDOCXTABS#0#</w:t></w:r><w:r><w:t>x</w:t></w:r></w:p></w:body></w:document>`,
    );
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const out = await ZipOut(await applyTabStopMarkers(bytes));
    expect(out).not.toContain('<w:tabs>');
    expect(out).not.toContain('UDFDOCXTABS');
  });

  it('sentinelsiz komşu paragrafa dokunmaz', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<?xml version="1.0"?><w:document><w:body>` +
        `<w:p><w:pPr><w:spacing/></w:pPr><w:r><w:t>sade</w:t></w:r></w:p>` +
        `<w:p><w:pPr><w:spacing/></w:pPr><w:r><w:t>UDFDOCXTABS#105#</w:t></w:r></w:p>` +
        `</w:body></w:document>`,
    );
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const out = await ZipOut(await applyTabStopMarkers(bytes));
    expect((out.match(/<w:tabs>/g) ?? []).length).toBe(1);
    expect(out).toContain('w:pos="2100"');
  });
});
