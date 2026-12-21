import { attachUdfSignature, parseUdf, removeUdfSignature } from '../src';
import {
  contentXmlOf,
  fixtureBytes,
  makeUdf,
  zipEntries,
} from './helpers/signature-fixtures';

/**
 * SPEC §10.2 — UDF e-imza modeli, `sign.sgn` metadata ve ZIP round-trip.
 *
 * Fixture'lar sentetiktir (`TEST İMZALAYAN`, TEST ROOT CA); gerçek UYAP
 * dosyalarındaki profil (detached CMS SignedData, CAdES-BES, QCStatements)
 * openssl ile üretilmiştir.
 */
describe('UDF imza modeli + round-trip (SPEC §10.2)', () => {
  it('sign.sgn metadata’sını çıkarır: CN/title/O, seri, geçerlilik, algoritmalar, qualified', async () => {
    const parsed = await parseUdf(await makeUdf());
    expect(parsed.signature).toBeDefined();
    expect(Array.from(parsed.signature!.bytes)).toEqual(
      Array.from(fixtureBytes('signed.sgn')),
    );
    expect(parsed.signature!.signers).toHaveLength(1);
    const signer = parsed.signature!.signers[0];
    expect(signer).toMatchObject({
      commonName: 'TEST İMZALAYAN',
      title: 'AVUKAT',
      organization: 'TEST KURUM',
      serialNumber: '1F8C8B7A436F8EC0671EFC84E4D858E3828B2BC5',
      issuer: 'TEST ROOT CA',
      qualified: true,
      digestAlgorithm: 'sha384',
    });
    expect(signer.signatureAlgorithm).toMatch(/ecdsa-with-SHA/);
    expect(signer.signingTime).toMatch(/^2026-12-21T22:00:44/);
    expect(signer.notBefore).toMatch(/^2026-12-21T21:47:40/);
    expect(signer.notAfter).toMatch(/^2031-12-20T21:47:40/);
  });

  it('çoklu imzalayanı (multi signerInfo) çıkarır', async () => {
    const parsed = await parseUdf(await makeUdf({ signSgn: fixtureBytes('multi.sgn') }));
    expect(parsed.signature?.signers.map((s) => s.commonName)).toEqual([
      'TEST İMZALAYAN',
      'TEST RSA İMZALAYAN',
    ]);
  });

  it('imzasız UDF’de signature tanımsızdır', async () => {
    const parsed = await parseUdf(await makeUdf({ signSgn: null }));
    expect(parsed.signature).toBeUndefined();
  });

  it('bozuk sign.sgn fail-soft: belge parse olur, baytlar korunur, signers boştur', async () => {
    const broken = new Uint8Array([1, 2, 3, 4, 5]);
    const parsed = await parseUdf(await makeUdf({ signSgn: broken }));
    expect(parsed.signature).toBeDefined();
    expect(Array.from(parsed.signature!.bytes)).toEqual(Array.from(broken));
    expect(parsed.signature!.signers).toEqual([]);
    expect(parsed.elements.length).toBeGreaterThan(0);
  });

  it('attachUdfSignature content.xml’i bayt bayt korur, sign.sgn’ı sona ekler', async () => {
    const base = await makeUdf({ signSgn: null });
    const attached = await attachUdfSignature(base, fixtureBytes('signed.sgn'));
    const entries = await zipEntries(attached);
    expect(Object.keys(entries)).toEqual(['content.xml', 'sign.sgn']);
    expect(Buffer.from(entries['content.xml']).equals(Buffer.from(await contentXmlOf(base)))).toBe(
      true,
    );
    expect(Array.from(entries['sign.sgn'])).toEqual(Array.from(fixtureBytes('signed.sgn')));

    const parsed = await parseUdf(attached);
    expect(parsed.signature?.signers[0].commonName).toBe('TEST İMZALAYAN');
  });

  it('attachUdfSignature mevcut imzayı yenisiyle değiştirir', async () => {
    const base = await makeUdf({ signSgn: fixtureBytes('expired.sgn') });
    const replaced = await attachUdfSignature(base, fixtureBytes('signed.sgn'));
    const entries = await zipEntries(replaced);
    expect(Array.from(entries['sign.sgn'])).toEqual(Array.from(fixtureBytes('signed.sgn')));
    expect(Object.keys(entries)).toEqual(['content.xml', 'sign.sgn']);
  });

  it('removeUdfSignature imzayı kaldırır; content.xml değişmez; imzasızda idempotenttir', async () => {
    const signed = await makeUdf();
    const removed = await removeUdfSignature(signed);
    const entries = await zipEntries(removed);
    expect(Object.keys(entries)).toEqual(['content.xml']);
    expect(Buffer.from(entries['content.xml']).equals(Buffer.from(fixtureBytes('content.xml')))).toBe(
      true,
    );
    expect((await parseUdf(removed)).signature).toBeUndefined();

    const unsigned = await makeUdf({ signSgn: null });
    const again = await removeUdfSignature(unsigned);
    expect(Object.keys(await zipEntries(again))).toEqual(['content.xml']);
  });

  it('geçersiz UDF girdisinde attach/remove Türkçe hata fırlatır', async () => {
    await expect(
      attachUdfSignature(new Uint8Array([1, 2, 3]), fixtureBytes('signed.sgn')),
    ).rejects.toThrow(/content\.xml|UDF içeriği okunamadı/);
    await expect(removeUdfSignature(new Uint8Array([1, 2, 3]))).rejects.toThrow(
      /content\.xml|UDF içeriği okunamadı/,
    );
  });
});
