import {
  CM_TO_PT,
  PT_TO_TWIP,
  cmToPt,
  cmToTwip,
  marginsToPt,
  marginsToTwip,
  udfMarginsCm,
  DEFAULT_A4_MARGINS,
} from '../src/formats/margins';
import { htmlToUdfBytes, udfToHtml } from '../src/formats/html';

/**
 * Ölçü birimleri ve UDF↔HTML kısayolları.
 *
 * Sözleşme:
 * - Kütüphane girişlerinde kenar boşlukları **cm**; pt/twip dönüşümü içeride.
 * - `udfMarginsCm` UDF `pageFormat` (pt) → cm, 2 ondalık.
 * - `udfToHtml` varsayılan `expandTabs: true`; kapatılabilir.
 */
describe('margins', () => {
  it('sabitler: 1 cm = 72/2.54 pt, 1 pt = 20 twip', () => {
    expect(CM_TO_PT).toBeCloseTo(28.3465, 3);
    expect(PT_TO_TWIP).toBe(20);
    expect(DEFAULT_A4_MARGINS).toEqual({
      top: 2.5,
      right: 1.5,
      bottom: 2.5,
      left: 1.5,
    });
  });

  it('cm → pt / twip', () => {
    expect(cmToPt(1)).toBeCloseTo(28.3465, 3);
    expect(cmToTwip(1)).toBe(567);
    expect(cmToTwip(2.5)).toBe(1417);
    expect(marginsToTwip({ top: 2.5, right: 1.5, bottom: 2.5, left: 1.5 })).toEqual({
      top: 1417,
      right: 850,
      bottom: 1417,
      left: 850,
    });
    expect(marginsToPt({ top: 1, right: 1, bottom: 1, left: 1 }).top).toBeCloseTo(
      28.3465,
      3,
    );
  });

  it('UDF pageFormat (pt) → cm, 2 ondalık', () => {
    expect(
      udfMarginsCm({
        topMargin: 70.86,
        rightMargin: 28.34,
        bottomMargin: 14.17,
        leftMargin: 42.52,
      }),
    ).toEqual({ top: 2.5, right: 1, bottom: 0.5, left: 1.5 });
  });
});

describe('UDF ↔ HTML kısayolları', () => {
  it('htmlToUdfBytes cm marjı UDF pageFormat’a pt olarak yazar', async () => {
    const bytes = await htmlToUdfBytes('<p>Merhaba</p>', {
      margins: { top: 2, right: 1.5, bottom: 2, left: 1.5 },
    });
    const html = await udfToHtml(bytes);
    expect(html).toContain('Merhaba');
    expect(html).toContain('56.6929');
  });

  it('udfToHtml varsayılan olarak sekme betiğini gömer, kapatılabilir', async () => {
    const bytes = await htmlToUdfBytes('<p>A\tB</p>');
    expect(await udfToHtml(bytes)).toContain('data-udf-tab-stop-script');
    expect(await udfToHtml(bytes, { expandTabs: false })).not.toContain(
      'data-udf-tab-stop-script',
    );
  });
});
