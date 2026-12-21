import JSZip from 'jszip';
import { renderHtmlToDocx } from '../src/formats/docx';
import { editorA4Css } from '../src/formats/editor-html';
import { wrapA4Html } from '../src/utils/wrap-a4';
import { DEFAULT_A4_MARGINS } from '../src/formats/margins';

/**
 * HTML → DOCX biçim paritesi.
 *
 * `@turbodocx/html-to-docx` `<style>` sınıflarını ve inline
 * `font-style:italic` / `font-weight:700` değerlerini OOXML'e taşımıyordu.
 * `prepareHtmlForDocx` ön-işlemi sınıfları satır içine açar, italik/altı
 * çizili/üstü çiziliyi semantik etiketlere, kalını `bold` değerine çevirir.
 * Tab durakları (`data-tab-stops` / `tab-stops`) korunur.
 */
const documentXml = async (bytes: Uint8Array): Promise<string> => {
  const zip = await JSZip.loadAsync(bytes);
  const file = zip.file('word/document.xml');
  expect(file).not.toBeNull();
  return file!.async('string');
};

const runWithText = (xml: string, text: string): string => {
  const runs = xml.match(/<w:r>[\s\S]*?<\/w:r>/g) ?? [];
  return runs.find((run) => run.includes(`>${text}<`)) ?? '';
};

describe('renderHtmlToDocx — stil paritesi', () => {
  it('satır içi font-weight:700 / font-style:italic / underline → w:b, w:i, w:u', async () => {
    const xml = await documentXml(
      await renderHtmlToDocx(
        '<p><span style="font-weight:700;font-style:italic;text-decoration:underline">Kalın İtalik</span> düz</p>',
      ),
    );
    const run = runWithText(xml, 'Kalın İtalik');
    expect(run).toContain('<w:b/>');
    expect(run).toContain('<w:i/>');
    expect(run).toMatch(/<w:u [^>]*w:val="single"/);
  });

  it('semantik etiketler (strong/em/u/s) korunur', async () => {
    const xml = await documentXml(
      await renderHtmlToDocx(
        '<p><strong>K</strong><em>İ</em><u>A</u><s>Ç</s></p>',
      ),
    );
    expect(runWithText(xml, 'K')).toContain('<w:b/>');
    expect(runWithText(xml, 'İ')).toContain('<w:i/>');
    expect(runWithText(xml, 'A')).toMatch(/<w:u /);
    expect(runWithText(xml, 'Ç')).toContain('<w:strike');
  });

  it('editör/şablon CSS sınıfları (title, center-bold, bold-italic, underline) uygulanır', async () => {
    const html = wrapA4Html(
      '<p class="title">BASLIK</p>' +
        '<p class="info" data-tab-stops="165pt">Ad<span class="udf-tab">\t</span>: ' +
        '<span class="bold-italic">deger</span> <span class="underline">alti</span></p>' +
        '<p class="right-bold">Sag</p>',
      { css: editorA4Css(DEFAULT_A4_MARGINS) },
    );
    const xml = await documentXml(await renderHtmlToDocx(html));

    expect(runWithText(xml, 'BASLIK')).toContain('<w:b/>');
    expect(xml).toContain('<w:jc w:val="center"/>');
    const both = runWithText(xml, 'deger');
    expect(both).toContain('<w:b/>');
    expect(both).toContain('<w:i/>');
    expect(runWithText(xml, 'alti')).toMatch(/<w:u /);
    expect(runWithText(xml, 'Sag')).toContain('<w:b/>');
    expect(xml).toContain('<w:jc w:val="right"/>');
    // tab-stops + data-tab-stops sentinel akışı korunur (165pt → 3300 twip)
    expect(xml).toContain('<w:tab w:val="left" w:pos="3300"/>');
    expect(xml).not.toContain('UDFDOCXTABS');
  });

  it('base CSS font ailesi bozulmaz (tırnak kaçışı yok)', async () => {
    const html = wrapA4Html('<p>Metin</p>', { css: editorA4Css(DEFAULT_A4_MARGINS) });
    const xml = await documentXml(await renderHtmlToDocx(html));
    expect(xml).toMatch(/<w:rFonts w:ascii="Times New Roman"/);
    expect(xml).not.toContain('&amp;quot');
  });

  it('`tab-stops` stili ve `data-tab-stops` birlikte çalışır', async () => {
    const xml = await documentXml(
      await renderHtmlToDocx(
        '<style>.item{margin-bottom:3pt;text-indent:1.25cm}</style>' +
          '<p class="item" style="tab-stops: 36pt 105pt">A\tB\tC</p>',
      ),
    );
    expect(xml).toContain('<w:tab w:val="left" w:pos="720"/>');
    expect(xml).toContain('<w:tab w:val="left" w:pos="2100"/>');
    expect(xml).not.toContain('UDFDOCXTABS');
  });
});
