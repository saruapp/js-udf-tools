import { webcrypto } from 'node:crypto';
import {
  createLocalBridgeSigner,
  detachCmsSignature,
  listLocalBridgeCertificates,
  signUdfWithLocalBridge,
  verifyUdfSignature,
  SignatureError,
  signUdf,
} from '../src/signature';
import { parseUdfSignature } from '../src/formats/udf-signature';
import { attachUdfSignature } from '../src';
import { fixtureBytes, makeUdf } from './helpers/signature-fixtures';

/**
 * SPEC §10.5 / E_IMZA — AKİS benzeri yerel imza köprüsü istemcisi ve
 * `detachCmsSignature`. Köprü sahte fetch ile taklit edilir; kriptografik imza
 * sentetik ECDSA P-384 anahtarıyla WebCrypto'da üretilir.
 */
const subtle = webcrypto.subtle;

function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

function fromBase64(value: string): Uint8Array {
  return new Uint8Array(Buffer.from(value, 'base64'));
}

async function ecdsaKey() {
  return subtle.importKey(
    'pkcs8',
    fixtureBytes('signer-key.p8'),
    { name: 'ECDSA', namedCurve: 'P-384' },
    false,
    ['sign'],
  );
}

interface BridgeCall {
  url: string;
  method: string;
  body?: string;
}

type SignKey = Awaited<ReturnType<typeof ecdsaKey>>;

function fakeBridge(
  key: SignKey,
  overrides: Partial<{ failSign: number; certs: unknown[]; badJson: boolean }> = {},
): { fetchImpl: typeof fetch; calls: BridgeCall[] } {
  const calls: BridgeCall[] = [];
  const cert = fixtureBytes('signer.der');
  const certs = overrides.certs ?? [
    { id: 'cert-1', subject: 'TEST İMZALAYAN', serialNumber: '1F8C', certificate: base64(cert) },
  ];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? init.body : undefined;
    calls.push({ url, method, ...(body !== undefined ? { body } : {}) });
    if (url.endsWith('/certificates')) {
      if (overrides.badJson) return new Response('bozuk', { status: 200 });
      return new Response(JSON.stringify({ certificates: certs }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('/sign')) {
      if (overrides.failSign) {
        return new Response(JSON.stringify({ error: 'PIN iptal edildi' }), {
          status: overrides.failSign,
        });
      }
      const payload = JSON.parse(body ?? '{}') as { data: string; hashAlgorithm: string };
      const signature = await subtle.sign(
        { name: 'ECDSA', hash: payload.hashAlgorithm },
        key,
        fromBase64(payload.data),
      );
      return new Response(JSON.stringify({ signature: base64(new Uint8Array(signature)) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

describe('AKİS benzeri yerel imza köprüsü istemcisi', () => {
  it('sertifikaları listeler ve DER baytlarını çözer', async () => {
    const key = await ecdsaKey();
    const { fetchImpl, calls } = fakeBridge(key);
    const certificates = await listLocalBridgeCertificates({
      bridgeUrl: 'http://127.0.0.1:18725/',
      fetch: fetchImpl,
    });
    expect(certificates).toHaveLength(1);
    expect(certificates[0]).toMatchObject({
      id: 'cert-1',
      subject: 'TEST İMZALAYAN',
      serialNumber: '1F8C',
    });
    expect(Buffer.from(certificates[0].certificate).equals(Buffer.from(fixtureBytes('signer.der')))).toBe(
      true,
    );
    expect(calls[0].url).toBe('http://127.0.0.1:18725/certificates');
  });

  it('createLocalBridgeSigner + signUdfDocument yerel köprüyle geçerli imza üretir', async () => {
    const key = await ecdsaKey();
    const { fetchImpl, calls } = fakeBridge(key);
    const signer = await createLocalBridgeSigner({
      bridgeUrl: 'http://127.0.0.1:18725',
      certificateId: 'cert-1',
      fetch: fetchImpl,
    });
    const signSgn = await signUdf(fixtureBytes('content.xml'), signer);
    const udf = await attachUdfSignature(await makeUdf({ signSgn: null }), signSgn);
    const result = await verifyUdfSignature(udf);
    expect(result.valid).toBe(true);
    expect(result.signers[0].commonName).toBe('TEST İMZALAYAN');
    const signCall = calls.find((call) => call.url.endsWith('/sign'))!;
    const body = JSON.parse(signCall.body!) as {
      certificateId: string;
      hashAlgorithm: string;
      data: string;
    };
    expect(body.certificateId).toBe('cert-1');
    expect(body.hashAlgorithm).toBe('SHA-384');
    expect(body.data.length).toBeGreaterThan(0);
  });

  it('signUdfWithLocalBridge uçtan uca imza yapıştırılabilir sign.sgn döner', async () => {
    const key = await ecdsaKey();
    const { fetchImpl } = fakeBridge(key);
    const signSgn = await signUdfWithLocalBridge(fixtureBytes('content.xml'), {
      fetch: fetchImpl,
    });
    const udf = await attachUdfSignature(await makeUdf({ signSgn: null }), signSgn);
    expect((await verifyUdfSignature(udf)).valid).toBe(true);
  });

  it('köprü kapalıysa Türkçe SignatureError fırlatır', async () => {
    const fetchImpl = (() => Promise.reject(new Error('ECONNREFUSED'))) as unknown as typeof fetch;
    await expect(listLocalBridgeCertificates({ fetch: fetchImpl })).rejects.toThrow(
      /Yerel imza köprüsüne ulaşılamadı/,
    );
    await expect(
      createLocalBridgeSigner({ fetch: fetchImpl }),
    ).rejects.toBeInstanceOf(SignatureError);
  });

  it('sertifika yoksa veya bilinmeyen id verilirse hata fırlatır', async () => {
    const key = await ecdsaKey();
    const empty = fakeBridge(key, { certs: [] });
    await expect(
      createLocalBridgeSigner({ fetch: empty.fetchImpl }),
    ).rejects.toThrow(/sertifika bulunamadı/);

    const one = fakeBridge(key);
    const signerPromise = createLocalBridgeSigner({
      certificateId: 'yok',
      fetch: one.fetchImpl,
    });
    await expect(signerPromise).rejects.toThrow(/sertifika bulunamadı/);
  });

  it('köprü imzalamayı reddederse hata mesajını taşır', async () => {
    const key = await ecdsaKey();
    const { fetchImpl } = fakeBridge(key, { failSign: 403 });
    const signer = await createLocalBridgeSigner({ fetch: fetchImpl });
    await expect(signUdf(fixtureBytes('content.xml'), signer)).rejects.toThrow(
      /PIN iptal edildi/,
    );
  });

  it('köprü geçersiz JSON döndürürse anlaşılır hata verir', async () => {
    const key = await ecdsaKey();
    const { fetchImpl } = fakeBridge(key, { badJson: true });
    await expect(listLocalBridgeCertificates({ fetch: fetchImpl })).rejects.toThrow(
      /geçersiz yanıt/,
    );
  });
});

describe('detachCmsSignature (ekli CMS → detached)', () => {
  it('ekli CMS’ten eContent’i çıkarır; imza yine doğrulanır', async () => {
    const attached = fixtureBytes('attached.sgn');
    const detached = detachCmsSignature(attached);
    expect(detached.length).toBeLessThan(attached.length);
    expect(Buffer.from(detached).equals(Buffer.from(attached))).toBe(false);

    const udf = await makeUdf({ signSgn: detached });
    const result = await verifyUdfSignature(udf);
    expect(result.hasSignature).toBe(true);
    expect(result.valid).toBe(true);
    expect(result.signers[0].commonName).toBe('TEST İMZALAYAN');
    expect(parseUdfSignature(detached).signers[0].commonName).toBe('TEST İMZALAYAN');
  });

  it('zaten detached veya tanınmayan baytlarda aynen döner', () => {
    const detached = fixtureBytes('signed.sgn');
    expect(Buffer.from(detachCmsSignature(detached)).equals(Buffer.from(detached))).toBe(true);
    const random = new Uint8Array([1, 2, 3, 4]);
    expect(Array.from(detachCmsSignature(random))).toEqual([1, 2, 3, 4]);
  });
});
