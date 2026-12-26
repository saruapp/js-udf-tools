import * as pkijs from 'pkijs';
import { signUdf } from '../src/signature';
import { fixtureBytes } from './helpers/signature-fixtures';

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/**
 * UYAP Doğrulayıcı `SigningCertificateV2` içindeki `ESSCertIDv2.issuerSerial`
 * alanını zorunlu tutuyor ("Özellik issuer serial alanı içermiyor").
 */
describe('signUdf — signingCertificateV2 issuerSerial (RFC 5035)', () => {
  it('ESSCertIDv2 içinde issuerSerial (directoryName + serialNumber) üretir', async () => {
    const signSgn = await signUdf(fixtureBytes('content.xml'), {
      certificate: fixtureBytes('signer.der'),
      hashAlgorithm: 'SHA-384',
      sign: async () => new Uint8Array([1, 2, 3]),
    });

    const contentInfo = pkijs.ContentInfo.fromBER(toArrayBuffer(signSgn));
    const signedData = new pkijs.SignedData({ schema: contentInfo.content });
    const signerInfo = signedData.signerInfos[0];
    const attributes: any[] = signerInfo.signedAttrs?.attributes ?? [];
    const attr = attributes.find((item) => item.type === '1.2.840.113549.1.9.16.2.47');
    expect(attr).toBeTruthy();

    const root = attr.values?.[0] as any;
    const certsSequence = root?.valueBlock?.value?.[0];
    const essCertId = certsSequence?.valueBlock?.value?.[0];
    const kids: any[] = essCertId?.valueBlock?.value ?? [];
    // SHA-384: [AlgorithmIdentifier, certHash OCTET STRING, issuerSerial SEQUENCE]
    expect(kids).toHaveLength(3);
    expect(kids[0].constructor.name).toBe('Sequence');
    expect(kids[1].constructor.name).toBe('OctetString');

    const issuerSerial = kids[2];
    expect(issuerSerial.constructor.name).toBe('Sequence');
    const parts: any[] = issuerSerial.valueBlock.value;
    expect(parts).toHaveLength(2);

    // issuer: GeneralNames SEQUENCE { directoryName [4] EXPLICIT Name }
    const generalNames = parts[0];
    expect(generalNames.constructor.name).toBe('Sequence');
    expect(generalNames.valueBlock.value).toHaveLength(1);
    const directoryName = generalNames.valueBlock.value[0];
    expect(directoryName.idBlock.tagClass).toBe(3); // context-specific
    expect(directoryName.idBlock.tagNumber).toBe(4);
    expect(directoryName.valueBlock.value?.[0]?.constructor?.name).toBe('Sequence');

    // serialNumber: CertificateSerialNumber INTEGER
    const serialNumber = parts[1];
    expect(serialNumber.constructor.name).toBe('Integer');
    expect(serialNumber.valueBlock.valueHexView?.length ?? 0).toBeGreaterThan(0);
  });
});
