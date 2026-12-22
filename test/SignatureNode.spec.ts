import { generateKeyPairSync } from 'node:crypto';
import * as pkijs from 'pkijs';
import {
  createFileSigner,
  Pkcs11UnavailableError,
} from '../src/signature-node';
import { attachUdfSignature } from '../src';
import { signUdf, SignatureError, verifyUdfSignature } from '../src/signature';
import { fixtureBytes, makeUdf } from './helpers/signature-fixtures';

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/**
 * docs/E_IMZA.md — `js-udf-tools/signature-node` (Node/Electron imzalayanları):
 * dosya anahtarı (ECDSA/RSA) ve PKCS#11 hataları.
 */
describe('createFileSigner (signature-node)', () => {
  it('ECDSA P-384 anahtarıyla imzalar; verifyUdfSignature valid', async () => {
    const signer = createFileSigner({
      certificate: fixtureBytes('signer.der'),
      privateKey: fixtureBytes('signer-key.p8'),
    });
    const signSgn = await signUdf(fixtureBytes('content.xml'), signer);
    const udf = await attachUdfSignature(await makeUdf({ signSgn: null }), signSgn);
    const result = await verifyUdfSignature(udf);
    expect(result.hasSignature).toBe(true);
    expect(result.valid).toBe(true);
    expect(result.signers[0].commonName).toBe('TEST İMZALAYAN');
  });

  it('RSA anahtarıyla imzalar; verifyUdfSignature valid', async () => {
    const signer = createFileSigner({
      certificate: fixtureBytes('rsa-signer.der'),
      privateKey: fixtureBytes('rsa-signer-key.p8'),
    });
    const signSgn = await signUdf(fixtureBytes('content.xml'), signer);
    const udf = await attachUdfSignature(await makeUdf({ signSgn: null }), signSgn);
    const result = await verifyUdfSignature(udf);
    expect(result.valid).toBe(true);
    expect(result.signers[0].commonName).toBe('TEST RSA İMZALAYAN');
  });

  it('boş/bozuk girdi ve desteklenmeyen anahtar türünde SignatureError fırlatır', () => {
    expect(() =>
      createFileSigner({ certificate: new Uint8Array(), privateKey: fixtureBytes('signer-key.p8') }),
    ).toThrow(SignatureError);
    expect(() =>
      createFileSigner({ certificate: fixtureBytes('signer.der'), privateKey: new Uint8Array() }),
    ).toThrow(SignatureError);
    expect(() =>
      createFileSigner({ certificate: new Uint8Array([1, 2, 3]), privateKey: fixtureBytes('signer-key.p8') }),
    ).toThrow(/sertifikası okunamadı/);
    expect(() =>
      createFileSigner({ certificate: fixtureBytes('signer.der'), privateKey: new Uint8Array([1, 2, 3]) }),
    ).toThrow(/Özel anahtar okunamadı/);
    expect(() =>
      createFileSigner({
        certificate: fixtureBytes('signer.der'),
        privateKey: fixtureBytes('signer-key.p8'),
        hashAlgorithm: 'MD5' as never,
      }),
    ).toThrow(/özet algoritması/);
    const ed = generateKeyPairSync('ed25519');
    const edKey = new Uint8Array(ed.privateKey.export({ format: 'der', type: 'pkcs8' }) as Buffer);
    expect(() =>
      createFileSigner({ certificate: fixtureBytes('signer.der'), privateKey: edKey }),
    ).toThrow(/anahtar türü/);
  });
});

describe('PKCS#11 fabrikaları (pkcs11js yok)', () => {
  it('pkcs11js kurulu değilken Pkcs11UnavailableError fırlatır', async () => {
    // pkcs11js ortamda kurulu olsa bile yokmuş gibi davranmasını sağla:
    jest.doMock(
      'pkcs11js',
      () => {
        throw new Error('Cannot find module pkcs11js');
      },
      { virtual: true },
    );
    jest.resetModules();
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fresh = require('../src/signature-node') as typeof import('../src/signature-node');
      await expect(
        fresh.createPkcs11Signer({ modulePath: '/yok/pkcs11.so', pin: '1234' }),
      ).rejects.toBeInstanceOf(fresh.Pkcs11UnavailableError);
      await expect(
        fresh.listPkcs11Certificates({ modulePath: '/yok/pkcs11.so' }),
      ).rejects.toThrow(/pkcs11js/);
    } finally {
      jest.dontMock('pkcs11js');
      jest.resetModules();
    }
  });

  it('Pkcs11UnavailableError, SignatureError alt sınıfıdır', () => {
    expect(new Pkcs11UnavailableError()).toBeInstanceOf(SignatureError);
    expect(new Pkcs11UnavailableError().name).toBe('Pkcs11UnavailableError');
  });
});

describe('ECDSA ham/DER ayrımı (signUdf)', () => {
  it('ilk baytı 0x30 olan ham r‖s imzayı DER sanmaz, dönüştürür', async () => {
    const raw = new Uint8Array(96);
    raw[0] = 0x30; // ham imzanın ilk baytı 0x30 olsa bile geçerli DER değil
    const signSgn = await signUdf(fixtureBytes('content.xml'), {
      certificate: fixtureBytes('signer.der'),
      sign: async () => raw,
    });
    const contentInfo = pkijs.ContentInfo.fromBER(toArrayBuffer(signSgn));
    const signedData = new pkijs.SignedData({ schema: contentInfo.content });
    const signature = signedData.signerInfos[0].signature.valueBlock.valueHexView;
    expect(signature.length).toBeLessThan(96);
    expect(signature[0]).toBe(0x30);
  });
});
