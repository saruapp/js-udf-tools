import JSZip from 'jszip';
import { a4BaseCss, DOCUMENT_SPACING, wrapA4Html } from '../src/utils/wrap-a4';
import { htmlToUdfBytes } from '../src/formats/html';

/**
 * A4 sarma sözleşmesi.
 *
 * - Taban CSS: `@page` (verilen cm marjlar), Times/Liberation zinciri,
 *   paragraf aralığı, tablo/kenarlık, `img`.
 * - Ek CSS tabandan **sonra** gelir (iş belgesi sınıfları).
 * - Girdi zaten tam belge (`<html`) ise dokunulmaz.
 */
describe('a4BaseCss', () => {
  it('A4 @page ve cm marjları yazar', () => {
    const css = a4BaseCss({ top: 2, right: 1, bottom: 3, left: 1.5 });
    expect(css).toContain(
      '@page { size: A4; margin: 2cm 1cm 3cm 1.5cm; }',
    );
  });

  it('Times → Liberation Serif → Tinos → serif zincirini taşır', () => {
    expect(a4BaseCss()).toContain('"Times New Roman", "Liberation Serif", Tinos, serif');
  });

  it('paragraf, tablo ve görsel taban kuralları vardır', () => {
    const css = a4BaseCss();
    expect(css).toContain('p { margin: 0 0 6pt; line-height: 1.5; }');
    expect(css).toContain('table { border-collapse: collapse; table-layout: fixed; width: 100%;');
    expect(css).toContain('td, th { outline: 1px solid #000; outline-offset: -0.5px; border: 0; padding: 0 1pt 0 3pt;');
    expect(css).toContain('img { max-width: 100%; }');
  });

  it('varsayılan marjlar 2.5/1.5/2.5/1.5 cm', () => {
    expect(a4BaseCss()).toContain('margin: 2.5cm 1.5cm 2.5cm 1.5cm;');
  });

  it('aralık seçenekleri p kuralına yazılır (varsayılanlar değişmez)', () => {
    expect(
      a4BaseCss(undefined, { lineHeight: 1, paragraphSpacingPt: 0 }),
    ).toContain('p { margin: 0 0 0pt; line-height: 1; }');
    expect(a4BaseCss()).toContain('p { margin: 0 0 6pt; line-height: 1.5; }');
  });

  it('DOCUMENT_SPACING tek satır (1.0) + 6pt paragraf boşluğudur', () => {
    expect(DOCUMENT_SPACING).toEqual({ lineHeight: 1, paragraphSpacingPt: 6 });
    expect(a4BaseCss(undefined, DOCUMENT_SPACING)).toContain(
      'p { margin: 0 0 6pt; line-height: 1; }',
    );
  });
});

describe('wrapA4Html', () => {
  it('gövdeyi A4 belgesine sarar (dil varsayılan tr)', () => {
    const html = wrapA4Html('<p>Merhaba</p>');
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('<html lang="tr">');
    expect(html).toContain('<meta charset="utf-8" />');
    expect(html).toContain('<body><p>Merhaba</p></body>');
    expect(html).toContain('@page { size: A4;');
  });

  it('ek CSS tabandan sonra eklenir', () => {
    const html = wrapA4Html('<p>x</p>', { css: '.title { font-weight: bold; }' });
    expect(html.indexOf('p { margin: 0 0 6pt')).toBeLessThan(
      html.indexOf('.title { font-weight: bold; }'),
    );
  });

  it('boş/whitespace ek CSS ekstra satır üretmez', () => {
    const html = wrapA4Html('<p>x</p>', { css: '   ' });
    expect(html).not.toMatch(/\n\s*\n<\/style>/);
  });

  it('özel marj ve dil kullanılır', () => {
    const html = wrapA4Html('<p>x</p>', {
      margins: { top: 2, right: 1, bottom: 2, left: 1 },
      lang: 'en',
    });
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('margin: 2cm 1cm 2cm 1cm;');
  });

  it('tam belge verilirse dokunmaz', () => {
    const full = '<html><body><p>x</p></body></html>';
    expect(wrapA4Html(full)).toBe(full);
  });

  it('aralık seçeneklerini taban CSS’e geçirir', () => {
    const html = wrapA4Html('<p>x</p>', { lineHeight: 1, paragraphSpacingPt: 6 });
    expect(html).toContain('p { margin: 0 0 6pt; line-height: 1; }');
  });
});

describe('aralık seçenekleri — htmlToUdfBytes', () => {
  const xmlOf = async (html: string): Promise<string> => {
    const bytes = await htmlToUdfBytes(html);
    const zip = await JSZip.loadAsync(bytes);
    return zip.file('content.xml')!.async('string');
  };

  it('varsayılan çağrı 1.5 satır aralığını ve 6pt boşluğu korur', async () => {
    const xml = await xmlOf(wrapA4Html('<p>Varsayılan</p>'));
    // 1.5 çarpanı UDF'te ek aralık 0.5 olarak yazılır (önceki davranış).
    expect(xml).toContain('LineSpacing="0.5"');
    expect(xml).toContain('SpaceBelow="6"');
  });

  it('lineHeight: 1 → LineSpacing niteliği hiç yazılmaz', async () => {
    const xml = await xmlOf(wrapA4Html('<p>Tek satır</p>', { lineHeight: 1 }));
    expect(xml).toContain('Tek satır');
    expect(xml).not.toMatch(/LineSpacing=/);
  });

  it('lineHeight: 1.15 → LineSpacing="0.15" ek aralık yazar', async () => {
    const xml = await xmlOf(wrapA4Html('<p>Aralıklı</p>', { lineHeight: 1.15 }));
    expect(xml).toContain('LineSpacing="0.15"');
  });

  it('paragraphSpacingPt: 0 → SpaceBelow yazılmaz', async () => {
    const xml = await xmlOf(
      wrapA4Html('<p>Sıfır boşluk</p>', { lineHeight: 1, paragraphSpacingPt: 0 }),
    );
    expect(xml).not.toMatch(/Space(After|Below)=/);
  });
});
