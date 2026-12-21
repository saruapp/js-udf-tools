/**
 * `pkijs`/`asn1js` kurulu değilken `/signature` işlemleri açık hata verir
 * (SPEC §10.4): modül çözümlemesi bilerek patlatılır; kütüphane bunu
 * `SignatureUnavailableError`'a çevirmelidir.
 */
jest.mock('pkijs', () => {
  throw new Error('module not found');
});
jest.mock('asn1js', () => {
  throw new Error('module not found');
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  SignatureUnavailableError,
  signUdf,
  verifyUdfSignature,
} from '../src/signature';

const signedUdf = new Uint8Array(
  readFileSync(join(__dirname, 'fixtures', 'signature', 'signed-sample.udf')),
);

describe('/signature — isteğe bağlı peer yok (SPEC §10.4)', () => {
  it('verifyUdfSignature SignatureUnavailableError fırlatır', async () => {
    await expect(verifyUdfSignature(signedUdf)).rejects.toBeInstanceOf(
      SignatureUnavailableError,
    );
  });

  it('hata mesajı kurulması gereken paketleri söyler', async () => {
    await expect(verifyUdfSignature(signedUdf)).rejects.toThrow(/pkijs/);
    await expect(verifyUdfSignature(signedUdf)).rejects.toThrow(/asn1js/);
  });

  it('signUdf da SignatureUnavailableError fırlatır', async () => {
    await expect(
      signUdf(new Uint8Array([1]), {
        certificate: new Uint8Array([1]),
        sign: async () => new Uint8Array([1]),
      }),
    ).rejects.toBeInstanceOf(SignatureUnavailableError);
  });
});
