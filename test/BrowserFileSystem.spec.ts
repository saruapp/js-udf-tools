import JSZip from 'jszip';
import {
  BrowserFileSystem,
  convertHtmlToUdfBlob,
  convertHtmlToUdfBytes,
} from '../src/browser';
import { parseUdf } from '../src/browser';

describe('BrowserFileSystem', () => {
  it('bellekte yazar, okur ve base64 döner', async () => {
    const fs = new BrowserFileSystem();
    const file = fs.getFile('belge.udf');

    await file.write(new Uint8Array([1, 2, 3]));

    expect(file.exists).toBe(true);
    expect(file.size).toBe(3);
    expect(await file.bytes()).toEqual(new Uint8Array([1, 2, 3]));
    expect(await file.toBase64()).toBe('AQID');
    expect(fs.list()).toEqual(['/belge.udf']);
  });

  it('metin içeriğini UTF-8 olarak saklar', async () => {
    const fs = new BrowserFileSystem();
    const file = fs.getFile('metin.txt');
    await file.write('Merhaba');
    expect(new TextDecoder().decode(await file.bytes())).toBe('Merhaba');
  });

  it('olmayan dosyayı okumayı reddeder', async () => {
    const fs = new BrowserFileSystem();
    await expect(fs.getFile('yok.udf').bytes()).rejects.toThrow('bulunamadı');
  });

  it('yolları normalize eder', () => {
    const fs = new BrowserFileSystem();
    expect(fs.join('/a/', '/b', 'c.udf')).toBe('/a/b/c.udf');
  });
});

describe('HTML → UDF (tarayıcı)', () => {
  it('content.xml taşıyan UDF ZIP üretir', async () => {
    const bytes = await convertHtmlToUdfBytes('<p>Merhaba dünya</p>');
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file('content.xml')!.async('string');
    expect(xml).toContain('Merhaba dünya');
    expect(xml).toContain('<pageFormat');
  });

  it('özel kenar boşluklarını UDF pageFormat’a yazar', async () => {
    const bytes = await convertHtmlToUdfBytes('<p>x</p>', {
      margins: { top: 85.05, bottom: 85.05, left: 42.525, right: 42.525 },
    });
    const doc = await parseUdf(bytes);
    expect(doc.properties.pageFormat.topMargin).toBeCloseTo(85.05, 2);
    expect(doc.properties.pageFormat.leftMargin).toBeCloseTo(42.525, 2);
  });

  it('Blob olarak application/udf döner', async () => {
    const blob = await convertHtmlToUdfBlob('<p>x</p>');
    expect(blob.type).toBe('application/udf');
    expect(blob.size).toBeGreaterThan(0);
  });
});
