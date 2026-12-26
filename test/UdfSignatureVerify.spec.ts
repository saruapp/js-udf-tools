import { webcrypto } from 'node:crypto';
import { attachUdfSignature } from '../src';
import {
  SignatureError,
  signUdf,
  signUdfDocument,
  verifyUdfSignature,
  type UdfSignerInput,
} from '../src/signature';
import { contentXmlOf, fixtureBytes, makeUdf } from './helpers/signature-fixtures';

/**
 * SPEC §10.4–§10.5 — `/signature` doğrulama ve CAdES-BES imza üretimi.
 *
 * Sentetik fixture'lar openssl ile üretilmiştir: `signed.sgn` geçerli; aynı
 * içerik `expired.sgn` ile süresi geçmiş sertifikayla imzalanmıştır. Testler
 * bağımsız kriptografik doğrulama için Node WebCrypto kullanır.
 */
const subtle = webcrypto.subtle;

function tamperContent(): Uint8Array {
  const bytes = new Uint8Array(fixtureBytes('content.xml'));
  const needle = Buffer.from('TEST İMZA BELGESİ', 'utf8');
  const index = Buffer.from(bytes).indexOf(needle);
  expect(index).toBeGreaterThan(-1);
  bytes[index + 1] ^= 0x01;
  return bytes;
}

function tamperSignature(): Uint8Array {
  const bytes = new Uint8Array(fixtureBytes('signed.sgn'));
  bytes[bytes.length - 1] ^= 0x01;
  return bytes;
}

async function ecdsaSigner(): Promise<UdfSignerInput> {
  const key = await subtle.importKey(
    'pkcs8',
    fixtureBytes('signer-key.p8'),
    { name: 'ECDSA', namedCurve: 'P-384' },
    false,
    ['sign'],
  );
  return {
    certificate: fixtureBytes('signer.der'),
    sign: async (data) =>
      new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-384' }, key, data)),
  };
}

async function rsaSigner(): Promise<UdfSignerInput> {
  const key = await subtle.importKey(
    'pkcs8',
    fixtureBytes('rsa-signer-key.p8'),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-384' },
    false,
    ['sign'],
  );
  return {
    certificate: fixtureBytes('rsa-signer.der'),
    sign: async (data) =>
      new Uint8Array(await subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, key, data)),
  };
}

describe('verifyUdfSignature (SPEC §10.4)', () => {
  it('geçerli sentetik imzada valid:true, trusted:false ve imzalayan özeti döner', async () => {
    const result = await verifyUdfSignature(await makeUdf());
    expect(result.hasSignature).toBe(true);
    expect(result.valid).toBe(true);
    expect(result.trusted).toBe(false);
    expect(result.reasons).toEqual([]);
    expect(result.signers).toHaveLength(1);
    expect(result.signers[0]).toMatchObject({
      commonName: 'TEST İMZALAYAN',
      qualified: true,
      valid: true,
      trusted: false,
    });
    expect(result.signers[0].reasons).toEqual([]);
    expect(result.signers[0].signingTime).toMatch(/^2026-12-21T22:00:44/);
  });

  it('trustedCertificates kökü verilince zincir doğrulanır (trusted:true)', async () => {
    const result = await verifyUdfSignature(await makeUdf(), {
      trustedCertificates: [fixtureBytes('root.der')],
    });
    expect(result.valid).toBe(true);
    expect(result.trusted).toBe(true);
    expect(result.signers[0].trusted).toBe(true);
  });

  it('yanlış kökle trusted:false kalır (valid yine true)', async () => {
    const result = await verifyUdfSignature(await makeUdf(), {
      trustedCertificates: [fixtureBytes('rsa-signer.der')],
    });
    expect(result.valid).toBe(true);
    expect(result.trusted).toBe(false);
  });

  it('içerik değişince content-mismatch ile geçersiz olur', async () => {
    const result = await verifyUdfSignature(await makeUdf({ content: tamperContent() }));
    expect(result.hasSignature).toBe(true);
    expect(result.valid).toBe(false);
    expect(result.signers[0].valid).toBe(false);
    expect(result.signers[0].reasons).toContain('content-mismatch');
  });

  it('imza baytı bozulunca invalid-signature döner', async () => {
    const result = await verifyUdfSignature(await makeUdf({ signSgn: tamperSignature() }));
    expect(result.hasSignature).toBe(true);
    expect(result.valid).toBe(false);
    const allReasons = [...result.reasons, ...result.signers.flatMap((s) => s.reasons)];
    expect(allReasons).toContain('invalid-signature');
  });

  it('süresi geçmiş sertifikada certificate-time-invalid döner', async () => {
    const result = await verifyUdfSignature(
      await makeUdf({ signSgn: fixtureBytes('expired.sgn') }),
    );
    expect(result.hasSignature).toBe(true);
    expect(result.valid).toBe(false);
    expect(result.signers[0].valid).toBe(false);
    expect(result.signers[0].reasons).toContain('certificate-time-invalid');
  });

  it('çoklu imzalayanlı geçerli belgede tüm signer’lar valid+trusted olur', async () => {
    const result = await verifyUdfSignature(await makeUdf({ signSgn: fixtureBytes('multi.sgn') }), {
      trustedCertificates: [fixtureBytes('root.der')],
    });
    expect(result.hasSignature).toBe(true);
    expect(result.valid).toBe(true);
    expect(result.trusted).toBe(true);
    expect(result.signers).toHaveLength(2);
    expect(result.signers.map((signer) => signer.commonName)).toEqual([
      'TEST İMZALAYAN',
      'TEST RSA İMZALAYAN',
    ]);
    for (const signer of result.signers) {
      expect(signer).toMatchObject({ valid: true, trusted: true });
    }
  });

  it('çoklu imzalayanlı belgede trusted her signer’ın kendi zincirinden hesaplanır', async () => {
    // multi-mixed.sgn: signer 0 geçerli sertifika, signer 1 süresi geçmiş
    // sertifika; CMS sertifika listesinde geçerli olan önce gelir. Zincir
    // motoru uç sertifikayı listenin son elemanından seçtiği için eski kod
    // her iki signer için de süresi geçmiş sertifikayı ölçüyordu.
    const result = await verifyUdfSignature(
      await makeUdf({ signSgn: fixtureBytes('multi-mixed.sgn') }),
      { trustedCertificates: [fixtureBytes('root.der')] },
    );
    expect(result.signers.map((signer) => signer.commonName)).toEqual([
      'TEST SURESI GECMIS',
      'TEST İMZALAYAN',
    ]);
    expect(result.signers[0]).toMatchObject({ valid: false, trusted: false });
    expect(result.signers[0].reasons).toContain('certificate-time-invalid');
    expect(result.signers[1]).toMatchObject({ valid: true, trusted: true });
    expect(result.valid).toBe(false);
    expect(result.trusted).toBe(false);
  });

  it('imza yoksa signature-missing döner (fırlatmaz)', async () => {
    const result = await verifyUdfSignature(await makeUdf({ signSgn: null }));
    expect(result.hasSignature).toBe(false);
    expect(result.valid).toBe(false);
    expect(result.trusted).toBe(false);
    expect(result.signers).toEqual([]);
    expect(result.reasons).toContain('signature-missing');
  });

  it('bozuk CMS cms-unreadable döner', async () => {
    const result = await verifyUdfSignature(await makeUdf({ signSgn: new Uint8Array([1, 2, 3]) }));
    expect(result.hasSignature).toBe(true);
    expect(result.valid).toBe(false);
    expect(result.reasons).toContain('cms-unreadable');
  });

  it('signedAttrs’te signingTime yoksa signing-time-missing döner', async () => {
    const result = await verifyUdfSignature(await makeUdf({ signSgn: fixtureBytes('noattr.sgn') }));
    expect(result.hasSignature).toBe(true);
    expect(result.valid).toBe(false);
    expect(result.signers[0].reasons).toContain('signing-time-missing');
  });

  it('CMS’te imzalayan sertifikası yoksa signer-certificate-missing döner', async () => {
    const result = await verifyUdfSignature(
      await makeUdf({ signSgn: fixtureBytes('nocerts.sgn') }),
    );
    expect(result.hasSignature).toBe(true);
    expect(result.valid).toBe(false);
    expect(result.signers[0].reasons).toContain('signer-certificate-missing');
  });

  it('UDF olmayan girdide hata fırlatır', async () => {
    await expect(verifyUdfSignature(new Uint8Array([1, 2, 3]))).rejects.toThrow(
      /content\.xml|UDF içeriği okunamadı/,
    );
  });
});

describe('signUdf / signUdfDocument (SPEC §10.5)', () => {
  it('ECDSA P-384 ile üretilen sign.sgn verifyUdfSignature’dan valid:true alır', async () => {
    const content = fixtureBytes('content.xml');
    const signSgn = await signUdf(content, await ecdsaSigner());
    expect(signSgn[0]).toBe(0x30); // DER SEQUENCE
    const udf = await attachUdfSignature(await makeUdf({ signSgn: null }), signSgn);
    const result = await verifyUdfSignature(udf);
    expect(result.valid).toBe(true);
    expect(result.signers[0]).toMatchObject({
      commonName: 'TEST İMZALAYAN',
      valid: true,
      qualified: true,
    });
  });

  it('signUdfDocument content.xml’i korur, imzayı yapıştırır (ECDSA)', async () => {
    const base = await makeUdf({ signSgn: null });
    const signed = await signUdfDocument(base, await ecdsaSigner());
    expect(
      Buffer.from(await contentXmlOf(signed)).equals(Buffer.from(await contentXmlOf(base))),
    ).toBe(true);
    const result = await verifyUdfSignature(signed);
    expect(result.hasSignature).toBe(true);
    expect(result.valid).toBe(true);
    expect(result.signers[0].commonName).toBe('TEST İMZALAYAN');
  });

  it('RSA anahtarıyla signUdfDocument imzası doğrulanır', async () => {
    const signed = await signUdfDocument(await makeUdf({ signSgn: null }), await rsaSigner());
    const result = await verifyUdfSignature(signed);
    expect(result.valid).toBe(true);
    expect(result.signers[0]).toMatchObject({
      commonName: 'TEST RSA İMZALAYAN',
      valid: true,
      qualified: true,
    });
  });

  it('mevcut imzayı korur, yeni imzayı ek olarak ekler (eş-imza)', async () => {
    const base = await makeUdf({ signSgn: fixtureBytes('signed.sgn') });
    const signed = await signUdfDocument(base, await rsaSigner());
    expect(
      Buffer.from(await contentXmlOf(signed)).equals(Buffer.from(await contentXmlOf(base))),
    ).toBe(true);
    const result = await verifyUdfSignature(signed);
    expect(result.signers).toHaveLength(2);
    expect(result.signers.map((signer) => signer.commonName).sort()).toEqual(
      ['TEST İMZALAYAN', 'TEST RSA İMZALAYAN'].sort(),
    );
    expect(result.signers.every((signer) => signer.valid)).toBe(true);
    expect(result.valid).toBe(true);
  });

  it('çok imzalı belgeye üçüncü imzayı ekler', async () => {
    const base = await makeUdf({ signSgn: fixtureBytes('multi.sgn') });
    const signed = await signUdfDocument(base, await ecdsaSigner());
    const result = await verifyUdfSignature(signed);
    expect(result.signers).toHaveLength(3);
    expect(result.signers.every((signer) => signer.valid)).toBe(true);
    expect(result.valid).toBe(true);
  });

  it('eski geçersiz imzayı da korur; yeni imza eklenir', async () => {
    const resigned = await signUdfDocument(
      await makeUdf({ signSgn: fixtureBytes('expired.sgn') }),
      await ecdsaSigner(),
    );
    const result = await verifyUdfSignature(resigned);
    expect(result.signers).toHaveLength(2);
    expect(
      result.signers.some(
        (signer) => !signer.valid && signer.reasons.includes('certificate-time-invalid'),
      ),
    ).toBe(true);
    expect(result.signers.some((signer) => signer.valid)).toBe(true);
    expect(result.valid).toBe(false);
  });

  it('bozuk mevcut sign.sgn varsa imza eklemeyi reddeder', async () => {
    await expect(
      signUdfDocument(await makeUdf({ signSgn: new Uint8Array([1, 2, 3]) }), await ecdsaSigner()),
    ).rejects.toBeInstanceOf(SignatureError);
  });

  it('boş içerik/sertifika SignatureError fırlatır', async () => {
    const signer = await ecdsaSigner();
    await expect(signUdf(new Uint8Array(), signer)).rejects.toBeInstanceOf(SignatureError);
    await expect(
      signUdf(fixtureBytes('content.xml'), { ...signer, certificate: new Uint8Array() }),
    ).rejects.toBeInstanceOf(SignatureError);
  });
});
