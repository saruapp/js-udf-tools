import JSZip from 'jszip';
import { renderHtmlToDocx } from '../src/formats/docx';

/**
 * HTML → DOCX (gerçek `@turbodocx/html-to-docx`).
 *
 * Gerçek kütüphane çalıştırılır (mock yok): OOXML ZIP imzası, A4/marj twip
 * eşlemesi ve UDF `TabSet` duraklarının `w:tabs` olarak yazılması doğrulanır.
 */
const documentXml = async (bytes: Uint8Array): Promise<string> => {
  const zip = await JSZip.loadAsync(bytes);
  const file = zip.file('word/document.xml');
  expect(file).not.toBeNull();
  return file!.async('string');
};

describe('renderHtmlToDocx', () => {
  it('OOXML ZIP (PK) üretir, metni korur', async () => {
    const bytes = await renderHtmlToDocx('<p>Merhaba dünya</p>');
    expect(bytes.subarray(0, 2).toString()).toBe('PK');
    expect(await documentXml(bytes)).toContain('Merhaba dünya');
  });

  it('varsayılan marjlar 2.5/1.5 cm → twip (1417 / 850)', async () => {
    const xml = await documentXml(await renderHtmlToDocx('<p>x</p>'));
    expect(xml).toMatch(/<w:pgMar[^>]*w:top="1417"/);
    expect(xml).toMatch(/<w:pgMar[^>]*w:left="850"/);
  });

  it('özel cm marjı twip’e çevirir (2 cm → 1134)', async () => {
    const xml = await documentXml(
      await renderHtmlToDocx('<p>x</p>', {
        margins: { top: 2, right: 2, bottom: 2, left: 2 },
      }),
    );
    expect(xml).toMatch(/<w:pgMar[^>]*w:top="1134"/);
  });

  it('`data-tab-stops` durağını w:tabs olarak yazar (221 pt → 4420)', async () => {
    const xml = await documentXml(
      await renderHtmlToDocx(
        '<p data-tab-stops="221">Arabuluculuk Sonucu\t: ANLAŞAMAMA</p>',
      ),
    );
    expect(xml).toContain('<w:tab w:val="left" w:pos="4420"/>');
    expect(xml).not.toContain('UDFDOCXTABS');
  });

  it('editör `tab-stops` stilini de taşır (36/105 pt → 720/2100)', async () => {
    const xml = await documentXml(
      await renderHtmlToDocx('<p style="tab-stops: 36,105">A\tB\tC</p>'),
    );
    expect(xml).toContain('<w:tab w:val="left" w:pos="720"/>');
    expect(xml).toContain('<w:tab w:val="left" w:pos="2100"/>');
    expect(xml).not.toContain('UDFDOCXTABS');
  });

  it('CSS3 `break-after: page` → OOXML sayfa sonu', async () => {
    const xml = await documentXml(
      await renderHtmlToDocx(
        '<p style="break-after: page">Birinci</p><p>İkinci</p>',
      ),
    );
    expect(xml).toMatch(/<w:br[^>]*w:type="page"/);
  });

  it('CSS3 `break-before: page` de çevrilir', async () => {
    const xml = await documentXml(
      await renderHtmlToDocx(
        '<p>Birinci</p><p style="break-before: page">İkinci</p>',
      ),
    );
    expect(xml).toContain('<w:pageBreakBefore/>');
  });

  it('`title` seçeneğini belge meta’sına yazar', async () => {
    const bytes = await renderHtmlToDocx('<p>x</p>', { title: 'Tutanak' });
    const zip = await JSZip.loadAsync(bytes);
    const core = await zip.file('docProps/core.xml')!.async('string');
    expect(core).toContain('Tutanak');
  });
});
