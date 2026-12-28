import JSZip from 'jszip';
import { convertHtmlToUdfBytes } from '../src/adapters/browser';
import { parseUdf, renderUdfHtml } from '../src/parsers/UDFParser';
import { qrModules } from '../src/utils/qr-code';
import {
  cleanVerification,
  documentPropertiesXml,
  parseDocumentProperties,
  verificationSvg,
} from '../src/utils/verification';

/** docs/UDF_EDITOR.md §25 — UYAP'tan indirilen belgenin erişim satırı ve karekodu. */
const PROPERTIES = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!DOCTYPE properties SYSTEM "http://java.sun.com/dtd/properties.dtd">
<properties>
<entry key="uyapdogrulamakodu">Ab12Cd3</entry>
<entry key="uyapsicil">ab00000</entry>
</properties>`;
const WEB_ID = 'AAAAAAA - BBBBBBB - CCCCCCC - DDDDDD=';

async function downloaded(): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    'content.xml',
    `<?xml version="1.0"?><template format_id="1.8"><content><![CDATA[Yazı\n]]></content>
<properties><pageFormat mediaSizeName="1" leftMargin="70.875" rightMargin="70.875" topMargin="70.875" bottomMargin="70.875" paperOrientation="1" /></properties>
<elements><paragraph><content startOffset="0" length="5" /></paragraph></elements>
<styles><style name="hvl-default" family="Times New Roman" size="12" /></styles><webID id="${WEB_ID}" /></template>`,
  );
  zip.file('documentproperties.xml', PROPERTIES);
  return zip.generateAsync({ type: 'uint8array' });
}

describe('doğrulama bilgisi', () => {
  it('okunur, bozuk değer atılır', () => {
    expect(parseDocumentProperties(PROPERTIES)).toEqual({ code: 'Ab12Cd3', registry: 'ab00000' });
    expect(cleanVerification({ code: 'a"><script>', webId: WEB_ID })).toEqual({ webId: WEB_ID });
    expect(cleanVerification({})).toBeUndefined();
  });

  it('UYAP’ın dosyasıyla aynı biçimde yazılır', () => {
    const xml = documentPropertiesXml({ code: 'Ab12Cd3', registry: 'ab00000' })!;
    expect(parseDocumentProperties(xml)).toEqual({ code: 'Ab12Cd3', registry: 'ab00000' });
    expect(documentPropertiesXml({ webId: WEB_ID })).toBeNull();
  });

  it('belge açılıp kaydedilince kaybolmaz', async () => {
    const html = renderUdfHtml(await parseUdf(await downloaded()));
    const zip = await JSZip.loadAsync(await convertHtmlToUdfBytes(html));
    expect(await zip.file('content.xml')!.async('string')).toContain(`<webID id="${WEB_ID}"`);
    expect(
      parseDocumentProperties(await zip.file('documentproperties.xml')!.async('string')),
    ).toEqual({ code: 'Ab12Cd3', registry: 'ab00000' });
  });

  it('bilgisi olmayan belgeye bir şey eklenmez', async () => {
    const zip = await JSZip.loadAsync(await convertHtmlToUdfBytes('<p>Yazı</p>'));
    expect(zip.file('documentproperties.xml')).toBeNull();
    expect(await zip.file('content.xml')!.async('string')).not.toContain('webID');
  });

  it('sicil filigranı yalnız istenince (ekranda) çizilir', () => {
    expect(verificationSvg({ registry: 'ab00000' })).not.toContain('ab00000');
    expect(verificationSvg({ registry: 'ab00000' }, { watermark: true })).toContain('ab00000');
  });
});

describe('karekod', () => {
  it('29 karedir, üç köşesinde konum işareti vardır', () => {
    const modules = qrModules('https://evrakdogrula.uyap.gov.tr/Ab12Cd3')!;
    expect(modules).toHaveLength(29);
    for (const [x, y] of [
      [0, 0],
      [22, 0],
      [0, 22],
    ]) {
      const ring = modules.slice(y, y + 7).map((row) => row.slice(x, x + 7));
      expect(ring[0].every(Boolean) && ring[6].every(Boolean)).toBe(true);
      expect(ring[1].slice(1, 6).some(Boolean)).toBe(false);
      expect(ring[3].slice(2, 5).every(Boolean)).toBe(true);
    }
  });
});
