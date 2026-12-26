import JSZip from 'jszip';
import { attachUdfSignature } from './formats/udf-signature';
import type { UdfSignerSummary } from './models/UDFSignature';

/**
 * `js-udf-tools/signature` — SPEC §10.4–§10.5: UDF e-imza doğrulama ve
 * CAdES-BES imza üretimi (isteğe bağlı peer: `pkijs` + `asn1js`).
 *
 * Bağımlılık kuralı: kök/`./browser` girişleri `pkijs`/`asn1js` içermez; bu
 * giriş motoru dinamik yükler. Kurulu değilse `SignatureUnavailableError`
 * (Türkçe mesaj, paket adı). Doğrulama/üretim WebCrypto kullanır; tarayıcı ve
 * Node'da çalışır.
 */

/** İmza işlemi hatası (geçersiz girdi, sertifika, desteklenmeyen algoritma). */
export class SignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SignatureError';
  }
}

/** İsteğe bağlı peer (`pkijs`/`asn1js`) kurulu değilken fırlatılır. */
export class SignatureUnavailableError extends SignatureError {
  constructor(message = 'UDF imza işlemleri için pkijs ve asn1js paketlerini kurun.') {
    super(message);
    this.name = 'SignatureUnavailableError';
  }
}

/** İmzalama girdisi (SPEC §10.5). */
export interface UdfSignerInput {
  /** Yaprak sertifika (DER X.509). */
  certificate: Uint8Array;
  /** Ek zincir sertifikaları (opsiyonel; CMS'e eklenir). */
  certificates?: Uint8Array[];
  /**
   * İmzalanacak DER baytlarını imzalar (signedAttrs SET'i). Donanım/uzak/yerel
   * sağlayıcıya delege edilir; kütüphane anahtarı saklamaz.
   */
  sign: (data: Uint8Array) => Promise<Uint8Array>;
  /** Özet algoritması; varsayılan `'SHA-384'`. */
  hashAlgorithm?: 'SHA-256' | 'SHA-384' | 'SHA-512';
  /** İmza zamanı; varsayılan şimdi (UTC). */
  signingTime?: Date;
}

/** Tek imzalayan doğrulama sonucu. */
export interface UdfSignerVerification {
  commonName?: string;
  /** İçerik özeti + CMS imzası + sertifika eşleşmesi + zaman koşulu geçerli. */
  valid: boolean;
  /** `trustedCertificates` verildi ve sertifika zinciri doğrulandı. */
  trusted: boolean;
  qualified?: boolean;
  signingTime?: string;
  /**
   * Neden kodları: `content-mismatch`, `invalid-signature`,
   * `certificate-mismatch`, `certificate-time-invalid`, `signing-time-missing`,
   * `unsupported-digest`, `unsupported-signature`, `signer-certificate-missing`.
   */
  reasons: string[];
}

/** Belge düzeyi doğrulama sonucu. */
export interface UdfSignatureVerification {
  hasSignature: boolean;
  /** Tüm imzalayanlar geçerli (imza yoksa `false`). */
  valid: boolean;
  /** Tüm imzalayanlar güvenilir (`trustedCertificates` yoksa `false`). */
  trusted: boolean;
  signers: UdfSignerVerification[];
  /** Belge düzeyi kodlar: `signature-missing`, `cms-unreadable`. */
  reasons: string[];
}

type PkijsModule = typeof import('pkijs');
type Asn1jsModule = typeof import('asn1js');

interface DigestSubtle {
  digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer>;
}

interface LoadedCrypto {
  pkijs: PkijsModule;
  asn1js: Asn1jsModule;
  subtle: DigestSubtle;
}

async function loadCrypto(): Promise<LoadedCrypto> {
  try {
    const [pkijs, asn1js] = await Promise.all([import('pkijs'), import('asn1js')]);
    const subtle = globalThis.crypto?.subtle as unknown as DigestSubtle | undefined;
    if (!subtle) throw new Error('WebCrypto bulunamadı');
    return { pkijs, asn1js, subtle };
  } catch {
    throw new SignatureUnavailableError();
  }
}

/* --------------------------------------------------------------------------
 * Yardımcılar
 * -------------------------------------------------------------------------- */

const OID_SIGNED_DATA = '1.2.840.113549.1.7.2';
const OID_DATA = '1.2.840.113549.1.7.1';
const OID_CONTENT_TYPE = '1.2.840.113549.1.9.3';
const OID_MESSAGE_DIGEST = '1.2.840.113549.1.9.4';
const OID_SIGNING_TIME = '1.2.840.113549.1.9.5';
const OID_SIGNING_CERT_V2 = '1.2.840.113549.1.9.16.2.47';
const OID_SHA256 = '2.16.840.1.101.3.4.2.1';
const OID_SHA384 = '2.16.840.1.101.3.4.2.2';
const OID_SHA512 = '2.16.840.1.101.3.4.2.3';
const OID_EC_PUBLIC_KEY = '1.2.840.10045.2.1';
const OID_RSA_ENCRYPTION = '1.2.840.113549.1.1.1';

/** RSA imzalarda `signatureAlgorithm` generic `rsaEncryption` olabilir (openssl). */
const OID_RSA_GENERIC_SIGNATURE = '1.2.840.113549.1.1.1';

type WebHash = 'SHA-256' | 'SHA-384' | 'SHA-512';

const DIGESTS: Record<string, { web: WebHash; name: string }> = {
  [OID_SHA256]: { web: 'SHA-256', name: 'sha256' },
  [OID_SHA384]: { web: 'SHA-384', name: 'sha384' },
  [OID_SHA512]: { web: 'SHA-512', name: 'sha512' },
};

const SIGNATURE_ALGS: Record<string, { kind: 'ecdsa' | 'rsa'; web: WebHash }> = {
  '1.2.840.10045.4.3.2': { kind: 'ecdsa', web: 'SHA-256' },
  '1.2.840.10045.4.3.3': { kind: 'ecdsa', web: 'SHA-384' },
  '1.2.840.10045.4.3.4': { kind: 'ecdsa', web: 'SHA-512' },
  '1.2.840.113549.1.1.11': { kind: 'rsa', web: 'SHA-256' },
  '1.2.840.113549.1.1.12': { kind: 'rsa', web: 'SHA-384' },
  '1.2.840.113549.1.1.13': { kind: 'rsa', web: 'SHA-512' },
};

const HASH_SPECS: Record<
  'SHA-256' | 'SHA-384' | 'SHA-512',
  { digestOid: string; ecdsaOid: string; rsaOid: string }
> = {
  'SHA-256': {
    digestOid: OID_SHA256,
    ecdsaOid: '1.2.840.10045.4.3.2',
    rsaOid: '1.2.840.113549.1.1.11',
  },
  'SHA-384': {
    digestOid: OID_SHA384,
    ecdsaOid: '1.2.840.10045.4.3.3',
    rsaOid: '1.2.840.113549.1.1.12',
  },
  'SHA-512': {
    digestOid: OID_SHA512,
    ecdsaOid: '1.2.840.10045.4.3.4',
    rsaOid: '1.2.840.113549.1.1.13',
  },
};

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function toUint8(value: ArrayBuffer | Uint8Array): Uint8Array {
  return value instanceof Uint8Array ? value : new Uint8Array(value);
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

function octetBytes(node: any): Uint8Array {
  const view = node?.valueBlock?.valueHexView ?? node?.valueBlock?.valueHex;
  if (!view) return new Uint8Array();
  return toUint8(view);
}

function serialHex(integerNode: any): string {
  const view = integerNode?.valueBlock?.valueHexView ?? integerNode?.valueBlock?.valueHex;
  let hex = view ? bytesToHex(toUint8(view)) : '';
  while (hex.startsWith('00') && hex.length > 2) hex = hex.slice(2);
  return hex;
}

async function digest(subtle: DigestSubtle, web: WebHash, bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await subtle.digest(web, bytes));
}

async function readUdfParts(
  udfBytes: Uint8Array,
): Promise<{ contentBytes: Uint8Array; signSgnBytes?: Uint8Array }> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(udfBytes);
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'bilinmeyen hata';
    throw new Error(`UDF içeriği okunamadı: ${detail}`);
  }
  const contentFile = zip.file('content.xml');
  if (!contentFile) {
    throw new Error('UDF içeriği okunamadı: content.xml bulunamadı');
  }
  const contentBytes = new Uint8Array(await contentFile.async('uint8array'));
  const signFile = zip.file('sign.sgn');
  const signSgnBytes = signFile ? new Uint8Array(await signFile.async('uint8array')) : undefined;
  return { contentBytes, signSgnBytes };
}

/* --------------------------------------------------------------------------
 * Sertifika metadata + doğrulama
 * -------------------------------------------------------------------------- */

function nameAttr(name: any, oid: string): string | undefined {
  for (const tv of name?.typesAndValues ?? []) {
    if (tv?.type === oid) {
      const value = tv.value?.valueBlock?.value;
      if (typeof value === 'string' && value.length > 0) return value;
    }
  }
  return undefined;
}

function certificateQualified(cert: any): boolean {
  for (const ext of cert?.extensions ?? []) {
    if (ext.extnID === '1.3.6.1.5.5.7.1.3') {
      for (const stmt of ext.parsedValue?.values ?? []) {
        if (stmt?.id === '0.4.0.1862.1.1' || stmt?.id === '0.4.0.1862.1.6') {
          return true;
        }
      }
    } else if (ext.extnID === '2.5.29.32') {
      for (const policy of ext.parsedValue?.certificatePolicies ?? []) {
        if (
          typeof policy?.policyIdentifier === 'string' &&
          policy.policyIdentifier.startsWith('2.16.792.3.0.3.1')
        ) {
          return true;
        }
      }
    }
  }
  try {
    const der = new TextDecoder('utf-8')
      .decode(new Uint8Array(cert.toSchema().toBER(false)))
      .toLocaleLowerCase('tr-TR');
    if (der.includes('nitelikli elektronik sertifika')) return true;
  } catch {
    /* metadata araması başarısızsa yoksay */
  }
  return false;
}

function certMetadata(cert: any): UdfSignerSummary {
  const serial = serialHex(cert.serialNumber);
  const cn = nameAttr(cert.subject, '2.5.4.3');
  const o = nameAttr(cert.subject, '2.5.4.10');
  const title = nameAttr(cert.subject, '2.5.4.12');
  const issuer = nameAttr(cert.issuer, '2.5.4.3');
  return {
    ...(cn ? { commonName: cn } : {}),
    ...(title ? { title } : {}),
    ...(o ? { organization: o } : {}),
    ...(serial ? { serialNumber: serial } : {}),
    ...(issuer ? { issuer } : {}),
    ...(cert.notBefore?.value instanceof Date
      ? { notBefore: cert.notBefore.value.toISOString() }
      : {}),
    ...(cert.notAfter?.value instanceof Date
      ? { notAfter: cert.notAfter.value.toISOString() }
      : {}),
    qualified: certificateQualified(cert),
  };
}

function sidMatchesCert(sid: any, cert: any): boolean {
  if (!sid || typeof sid !== 'object') return false;
  if (sid.issuer && sid.serialNumber) {
    try {
      const sidIssuer = bytesToHex(toUint8(sid.issuer.toSchema().toBER(false)));
      const certIssuer = bytesToHex(toUint8(cert.issuer.toSchema().toBER(false)));
      return (
        sidIssuer === certIssuer && serialHex(sid.serialNumber) === serialHex(cert.serialNumber)
      );
    } catch {
      return false;
    }
  }
  const skiBytes = octetBytes(sid);
  if (skiBytes.length > 0) {
    for (const ext of cert.extensions ?? []) {
      if (ext.extnID === '2.5.29.14' && ext.parsedValue) {
        if (bytesEqual(octetBytes(ext.parsedValue), skiBytes)) return true;
      }
    }
  }
  return false;
}

type PkijsSignerLike = {
  signedAttrs?: { attributes?: Array<{ type?: string; values?: unknown[] }> };
};

function signingTimeOf(signerInfo: PkijsSignerLike): Date | undefined {
  const attributes = signerInfo?.signedAttrs?.attributes ?? [];
  const attr = attributes.find((item) => item.type === OID_SIGNING_TIME);
  const value = attr?.values?.[0] as
    { toDate?: () => Date; valueBlock?: { value?: string } } | undefined;
  if (!value) return undefined;
  try {
    const date =
      typeof value.toDate === 'function' ? value.toDate() : new Date(value.valueBlock?.value ?? '');
    return Number.isNaN(date.getTime()) ? undefined : date;
  } catch {
    return undefined;
  }
}

function attributeValues(signerInfo: PkijsSignerLike, oid: string): unknown[] {
  const attributes = signerInfo?.signedAttrs?.attributes ?? [];
  const values: unknown[] = [];
  for (const item of attributes) {
    if (item.type !== oid) continue;
    for (const value of item.values ?? []) values.push(value);
  }
  return values;
}

async function checkSigningCertificateV2(
  signerInfo: any,
  certDer: Uint8Array,
  subtle: DigestSubtle,
  reasons: string[],
): Promise<void> {
  const values = attributeValues(signerInfo, OID_SIGNING_CERT_V2);
  if (values.length === 0) return;
  const root = values[0] as any;
  const certsSeq = root?.valueBlock?.value?.[0];
  const essCertId = certsSeq?.valueBlock?.value?.[0];
  const kids: any[] = essCertId?.valueBlock?.value ?? [];
  if (kids.length === 0) return;
  let hashOid = OID_SHA256;
  let certHashNode: any = kids[0];
  if (kids[0]?.constructor?.name === 'Sequence') {
    hashOid = kids[0]?.valueBlock?.value?.[0]?.valueBlock?.toString?.() ?? OID_SHA256;
    certHashNode = kids[1];
  }
  const spec = DIGESTS[hashOid];
  if (!spec) {
    reasons.push('unsupported-digest');
    return;
  }
  const expected = octetBytes(certHashNode);
  const actual = await digest(subtle, spec.web, certDer);
  if (!bytesEqual(expected, actual)) reasons.push('certificate-mismatch');
}

async function verifyChain(
  pkijs: PkijsModule,
  certs: any[],
  trustedCerts: any[],
  checkDate: Date,
): Promise<boolean> {
  try {
    const engine = new pkijs.CertificateChainValidationEngine({
      certs,
      trustedCerts,
      checkDate,
    });
    const result = await engine.verify({ passedWhenNotRevValues: true });
    return result.result === true;
  } catch {
    return false;
  }
}

/**
 * SPEC §10.4 — İmzalı UDF'yi doğrular (client-only).
 *
 * - `sign.sgn` yoksa `{ hasSignature: false, valid: false, reasons: ['signature-missing'] }`
 *   (fırlatmaz). `sign.sgn` DER/CMS olarak çözülemezse `hasSignature: true`,
 *   `valid: false`, `reasons: ['cms-unreadable']`.
 * - Her imzalayan için: `messageDigest` `content.xml`'in **ham baytları**
 *   üzerinden `sha256/384/512` ile yeniden hesaplanır (`content-mismatch`);
 *   CMS imzası WebCrypto ile doğrulanır (`invalid-signature`; ECDSA/RSA +
 *   SHA-256/384/512); `signingCertificateV2` özeti signer sertifikasıyla
 *   eşleşir (`certificate-mismatch`); `signingTime` sertifika geçerlilik
 *   aralığında olmalıdır (`certificate-time-invalid`; yoksa
 *   `signing-time-missing`); desteklenmeyen algoritma
 *   `unsupported-digest`/`unsupported-signature`.
 * - `valid` = tüm signer'ların `reasons`'ı boş ve geçerli olması.
 * - `trustedCertificates` verildiyse sertifika zinciri `atTime ?? signingTime`
 *   anında doğrulanır (`trusted: true`); verilmemişse `trusted: false` (root'suz
 *   mod). Zaman damgası (RFC 3161) ve iptal (OCSP/CRL) doğrulanmaz.
 * - UDF olmayan/bozuk ZIP girdisinde mevcut Türkçe `Error` fırlar; peer yoksa
 *   `SignatureUnavailableError`.
 */
export async function verifyUdfSignature(
  udfBytes: Uint8Array,
  options: { trustedCertificates?: Uint8Array[]; atTime?: Date } = {},
): Promise<UdfSignatureVerification> {
  const { pkijs, subtle } = await loadCrypto();
  const { contentBytes, signSgnBytes } = await readUdfParts(udfBytes);
  if (!signSgnBytes) {
    return {
      hasSignature: false,
      valid: false,
      trusted: false,
      signers: [],
      reasons: ['signature-missing'],
    };
  }

  let signedData: any;
  let certificates: any[] = [];
  try {
    const contentInfo = pkijs.ContentInfo.fromBER(toArrayBuffer(signSgnBytes));
    if (contentInfo.contentType !== OID_SIGNED_DATA) {
      throw new Error('CMS SignedData değil');
    }
    signedData = new pkijs.SignedData({ schema: contentInfo.content });
    certificates = (signedData.certificates ?? []).filter(
      (item: any) => item instanceof pkijs.Certificate,
    );
    if (!signedData.signerInfos?.length) throw new Error('signerInfo yok');
  } catch {
    return {
      hasSignature: true,
      valid: false,
      trusted: false,
      signers: [],
      reasons: ['cms-unreadable'],
    };
  }

  const hasTrusted = (options.trustedCertificates?.length ?? 0) > 0;
  const trustedCerts: any[] = [];
  if (hasTrusted) {
    try {
      for (const bytes of options.trustedCertificates ?? []) {
        trustedCerts.push(pkijs.Certificate.fromBER(toArrayBuffer(new Uint8Array(bytes))));
      }
    } catch {
      throw new SignatureError('Güvenilir sertifika okunamadı');
    }
  }

  const signers: UdfSignerVerification[] = [];
  for (let index = 0; index < signedData.signerInfos.length; index += 1) {
    const signerInfo = signedData.signerInfos[index];
    const reasons: string[] = [];
    const cert =
      certificates.find((item) => sidMatchesCert(signerInfo.sid, item)) ?? certificates[0];
    if (!cert) {
      signers.push({
        valid: false,
        trusted: false,
        reasons: ['signer-certificate-missing'],
      });
      continue;
    }

    const metadata = certMetadata(cert);
    const digestOid: string = signerInfo.digestAlgorithm?.algorithmId ?? OID_SHA384;
    const signatureOid: string = signerInfo.signatureAlgorithm?.algorithmId ?? '';
    const digestSpec = DIGESTS[digestOid];
    const signatureSpec =
      SIGNATURE_ALGS[signatureOid] ??
      (signatureOid === OID_RSA_GENERIC_SIGNATURE && digestSpec
        ? ({ kind: 'rsa', web: digestSpec.web } as const)
        : undefined);
    if (!digestSpec) reasons.push('unsupported-digest');
    if (!signatureSpec) reasons.push('unsupported-signature');

    const signingDate = signingTimeOf(signerInfo);
    const signingTime = signingDate?.toISOString();
    if (signingDate) {
      const notBefore = cert.notBefore?.value as Date | undefined;
      const notAfter = cert.notAfter?.value as Date | undefined;
      if (
        (notBefore instanceof Date && signingDate < notBefore) ||
        (notAfter instanceof Date && signingDate > notAfter)
      ) {
        reasons.push('certificate-time-invalid');
      }
    } else {
      reasons.push('signing-time-missing');
    }

    let contentMismatch = false;
    if (digestSpec) {
      const messageDigestValue = attributeValues(signerInfo, OID_MESSAGE_DIGEST)[0];
      if (signerInfo.signedAttrs) {
        if (!messageDigestValue) {
          contentMismatch = true;
        } else {
          const actual = await digest(subtle, digestSpec.web, contentBytes);
          if (!bytesEqual(octetBytes(messageDigestValue), actual)) {
            contentMismatch = true;
          }
        }
      }
      if (contentMismatch) reasons.push('content-mismatch');
    }

    const certDer = toUint8(cert.toSchema().toBER(false));
    await checkSigningCertificateV2(signerInfo, certDer, subtle, reasons);

    if (!contentMismatch && digestSpec && signatureSpec) {
      let signatureOk = false;
      try {
        signatureOk = await signedData.verify({
          signer: index,
          data: toArrayBuffer(contentBytes),
          checkChain: false,
        });
      } catch {
        signatureOk = false;
      }
      if (!signatureOk) reasons.push('invalid-signature');
    }

    let trusted = false;
    if (hasTrusted) {
      const checkDate = options.atTime ?? signingDate ?? new Date();
      // pkijs zincir motoru `certs` dizisinin SON elemanını uç sertifika alır;
      // signer'ın sertifikası sonda kalacak şekilde kendi zincirini ver.
      const chain = [...certificates.filter((item) => item !== cert), cert];
      trusted = await verifyChain(pkijs, chain, trustedCerts, checkDate);
    }

    const uniqueReasons = Array.from(new Set(reasons));
    signers.push({
      ...(metadata.commonName ? { commonName: metadata.commonName } : {}),
      ...(metadata.qualified !== undefined ? { qualified: metadata.qualified } : {}),
      ...(signingTime ? { signingTime } : {}),
      valid: uniqueReasons.length === 0,
      trusted,
      reasons: uniqueReasons,
    });
  }

  const valid = signers.length > 0 && signers.every((signer) => signer.valid);
  const trusted = hasTrusted && signers.length > 0 && signers.every((signer) => signer.trusted);
  return {
    hasSignature: true,
    valid,
    trusted,
    signers,
    reasons: [],
  };
}

/* --------------------------------------------------------------------------
 * CAdES-BES imza üretimi (DER)
 * -------------------------------------------------------------------------- */

function derLength(length: number): Uint8Array {
  if (length < 0x80) return new Uint8Array([length]);
  const bytes: number[] = [];
  let remaining = length;
  while (remaining > 0) {
    bytes.unshift(remaining & 0xff);
    remaining >>= 8;
  }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function derTag(tag: number, content: Uint8Array): Uint8Array {
  return concatBytes([new Uint8Array([tag]), derLength(content.length), content]);
}

function derSequence(parts: Uint8Array[]): Uint8Array {
  return derTag(0x30, concatBytes(parts));
}

function compareDer(a: Uint8Array, b: Uint8Array): number {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

function derSetSorted(parts: Uint8Array[]): Uint8Array {
  return derTag(0x31, concatBytes([...parts].sort(compareDer)));
}

function derInteger(value: number): Uint8Array {
  const bytes: number[] = [];
  let remaining = value;
  if (remaining === 0) bytes.push(0);
  while (remaining > 0) {
    bytes.unshift(remaining & 0xff);
    remaining >>= 8;
  }
  if (bytes[0] & 0x80) bytes.unshift(0);
  return derTag(0x02, new Uint8Array(bytes));
}

function derPositiveInteger(bytes: Uint8Array): Uint8Array {
  let offset = 0;
  while (offset < bytes.length - 1 && bytes[offset] === 0) offset += 1;
  let value = bytes.subarray(offset);
  if (value[0] & 0x80) {
    value = concatBytes([new Uint8Array([0]), value]);
  }
  return derTag(0x02, value);
}

function derOctetString(bytes: Uint8Array): Uint8Array {
  return derTag(0x04, bytes);
}

function derOid(oid: string): Uint8Array {
  const arcs = oid.split('.').map((part) => Number(part));
  const bytes: number[] = [arcs[0] * 40 + arcs[1]];
  for (const arc of arcs.slice(2)) {
    if (arc === 0) {
      bytes.push(0);
      continue;
    }
    const encoded: number[] = [];
    let value = arc;
    while (value > 0) {
      encoded.unshift(value & 0x7f);
      value = Math.floor(value / 128);
    }
    for (let i = 0; i < encoded.length - 1; i += 1) encoded[i] |= 0x80;
    bytes.push(...encoded);
  }
  return derTag(0x06, new Uint8Array(bytes));
}

function derTime(date: Date): Uint8Array {
  const pad = (value: number, length = 2) => String(value).padStart(length, '0');
  const year = date.getUTCFullYear();
  const rest =
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    'Z';
  if (year >= 1950 && year <= 2049) {
    return derTag(0x17, new TextEncoder().encode(pad(year % 100) + rest));
  }
  return derTag(0x18, new TextEncoder().encode(pad(year, 4) + rest));
}

function ecdsaRawToDer(raw: Uint8Array): Uint8Array {
  const half = raw.length / 2;
  return derSequence([
    derPositiveInteger(raw.subarray(0, half)),
    derPositiveInteger(raw.subarray(half)),
  ]);
}

/** callback'in DER ECDSA-Sig-Value (SEQUENCE{INTEGER,INTEGER}) döndürüp döndürmediği. */
function isDerEcdsaSignature(bytes: Uint8Array): boolean {
  try {
    const node = readDerRange(bytes, 0);
    if (node.tag !== 0x30 || node.end !== bytes.length) return false;
    const children = readDerRanges(bytes, node);
    return children.length === 2 && children.every((child) => child.tag === 0x02);
  } catch {
    return false;
  }
}

/**
 * SPEC §10.5 — `content.xml` ham baytları için detached CAdES-BES `sign.sgn`
 * (DER CMS SignedData) üretir.
 *
 * Signed attrs: `contentType(data)`, `messageDigest(hash(contentBytes))`,
 * `signingTime(UTC)`, `signingCertificateV2(hash(certificate))` — sertifika
 * özeti de `hashAlgorithm` ile hesaplanır (varsayılan SHA-384; SHA-256/512
 * desteklenir). İmza
 * algoritması: ECDSA anahtarda `ecdsa-with-SHA<384>` (hashAlgorithm'a göre
 * 256/384/512), RSA anahtarda `sha<384>WithRSAEncryption`. `signer.sign(data)`
 * signedAttrs DER SET'ini alır ve imza baytlarını döner (ECDSA'da RFC 5754
 * r||s). `certificate`/`contentBytes` boşsa veya anahtar türü desteklenmiyorsa
 * `SignatureError`; peer yoksa `SignatureUnavailableError`.
 */
/**
 * Yeni `SignerInfo` + sertifika + özet algoritması üretir (imza CMS'in
 * dışında paketlenmeden). `signUdf` tek imzalı, `signUdfDocument` eş-imza
 * (mevcut imzalara ekleme) için kullanır.
 */
async function buildSignerData(
  contentBytes: Uint8Array,
  signer: UdfSignerInput,
): Promise<{
  signerInfo: Uint8Array;
  certificates: Uint8Array[];
  digestAlgorithm: Uint8Array;
}> {
  const { pkijs, subtle } = await loadCrypto();
  if (!contentBytes?.length) throw new SignatureError('İmzalanacak içerik boş');
  if (!signer?.certificate?.length) {
    throw new SignatureError('İmzalayan sertifikası boş');
  }
  const hashAlgorithm = signer.hashAlgorithm ?? 'SHA-384';
  const hashSpec = HASH_SPECS[hashAlgorithm];
  if (!hashSpec) {
    throw new SignatureError(`Desteklenmeyen özet algoritması: ${hashAlgorithm}`);
  }

  let cert: any;
  try {
    cert = pkijs.Certificate.fromBER(toArrayBuffer(signer.certificate));
  } catch {
    throw new SignatureError('İmzalayan sertifikası okunamadı');
  }
  const keyOid = cert.subjectPublicKeyInfo?.algorithm?.algorithmId;
  let signatureAlgOid: string;
  let signatureAlgDer: Uint8Array;
  if (keyOid === OID_EC_PUBLIC_KEY) {
    signatureAlgOid = hashSpec.ecdsaOid;
    signatureAlgDer = derSequence([derOid(signatureAlgOid)]);
  } else if (keyOid === OID_RSA_ENCRYPTION) {
    signatureAlgOid = hashSpec.rsaOid;
    signatureAlgDer = derSequence([derOid(signatureAlgOid), new Uint8Array([0x05, 0x00])]);
  } else {
    throw new SignatureError(`Desteklenmeyen sertifika anahtar türü: ${keyOid ?? 'bilinmiyor'}`);
  }

  const contentDigest = await digest(subtle, hashAlgorithm, contentBytes);
  const certDigest = await digest(subtle, hashAlgorithm, signer.certificate);
  const signingTime = signer.signingTime ?? new Date();
  const issuerNameDer = toUint8(cert.issuer.toSchema().toBER(false));
  const serialDer = toUint8(cert.serialNumber.toBER(false));
  // ESSCertIDv2.issuerSerial (RFC 5035): UYAP doğrulayıcısı bu alanı zorunlu
  // sayıyor ("Özellik issuer serial alanı içermiyor").
  const issuerSerialDer = derSequence([derSequence([derTag(0xa4, issuerNameDer)]), serialDer]);

  const attributes: Uint8Array[] = [
    derSequence([derOid(OID_CONTENT_TYPE), derSetSorted([derOid(OID_DATA)])]),
    derSequence([derOid(OID_MESSAGE_DIGEST), derSetSorted([derOctetString(contentDigest)])]),
    derSequence([derOid(OID_SIGNING_TIME), derSetSorted([derTime(signingTime)])]),
    derSequence([
      derOid(OID_SIGNING_CERT_V2),
      derSetSorted([
        derSequence([
          derSequence([
            derSequence([
              ...(hashSpec.digestOid !== OID_SHA256
                ? [derSequence([derOid(hashSpec.digestOid)])]
                : []),
              derOctetString(certDigest),
              issuerSerialDer,
            ]),
          ]),
        ]),
      ]),
    ]),
  ];
  const signedAttrsContent = concatBytes([...attributes].sort(compareDer));
  const toSign = derTag(0x31, signedAttrsContent);

  let signatureBytes: Uint8Array;
  try {
    signatureBytes = new Uint8Array(await signer.sign(toSign));
  } catch (error) {
    throw new SignatureError(
      `İmza sağlayıcısı hata verdi: ${error instanceof Error ? error.message : 'bilinmeyen hata'}`,
    );
  }
  if (signatureBytes.length === 0) {
    throw new SignatureError('İmza sağlayıcısı boş imza döndü');
  }
  if (keyOid === OID_EC_PUBLIC_KEY && !isDerEcdsaSignature(signatureBytes)) {
    if (signatureBytes.length % 2 === 0 && signatureBytes.length >= 64) {
      signatureBytes = ecdsaRawToDer(signatureBytes);
    }
  }

  const digestAlgDer = derSequence([derOid(hashSpec.digestOid)]);
  const signerInfo = derSequence([
    derInteger(1),
    derSequence([issuerNameDer, serialDer]),
    digestAlgDer,
    derTag(0xa0, signedAttrsContent),
    signatureAlgDer,
    derOctetString(signatureBytes),
  ]);

  const certificates = [
    new Uint8Array(signer.certificate),
    ...(signer.certificates ?? []).map((bytes) => new Uint8Array(bytes)),
  ];
  return { signerInfo, certificates, digestAlgorithm: digestAlgDer };
}

/**
 * SPEC §10.5 — tek imzalı detached CAdES-BES `sign.sgn` (DER CMS SignedData)
 * üretir. Birden fazla imza gerekiyorsa `signUdfDocument` kullanın.
 */
export async function signUdf(
  contentBytes: Uint8Array,
  signer: UdfSignerInput,
): Promise<Uint8Array> {
  const built = await buildSignerData(contentBytes, signer);
  const signedData = derSequence([
    derInteger(1),
    derSetSorted([built.digestAlgorithm]),
    derSequence([derOid(OID_DATA)]),
    derTag(0xa0, concatBytes([...built.certificates].sort(compareDer))),
    derSetSorted([built.signerInfo]),
  ]);
  const contentInfo = derSequence([derOid(OID_SIGNED_DATA), derTag(0xa0, signedData)]);
  return contentInfo;
}

function dedupeDer(items: Uint8Array[]): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (const item of items) {
    if (!out.some((existing) => bytesEqual(existing, item))) out.push(item);
  }
  return out;
}

/**
 * Mevcut `sign.sgn` CMS SignedData'yı bozmadan yeni `SignerInfo` + sertifika
 * ekler. Eski `signerInfos`/sertifikalar bayt bayt korunur (imzaları
 * geçerli kalır); digestAlgorithms/signerInfos/certificates DER SET sırasına
 * göre yeniden sıralanır.
 */
async function appendSignatureToCms(
  existingBytes: Uint8Array,
  contentBytes: Uint8Array,
  signer: UdfSignerInput,
): Promise<Uint8Array> {
  const invalid = new SignatureError('Mevcut imza okunamadı; yeni imza eklenemedi');
  let root: DerRange;
  try {
    root = readDerRange(existingBytes, 0);
    if (root.tag !== 0x30 || root.end !== existingBytes.length) throw new Error('root');
  } catch {
    throw invalid;
  }
  let fields: DerRange[];
  let ci: DerRange[];
  let sdNode: DerRange | undefined;
  try {
    ci = readDerRanges(existingBytes, root);
    if (
      ci.length < 2 ||
      ci[1].tag !== 0xa0 ||
      !bytesEqual(rawRange(existingBytes, ci[0]), derOid(OID_SIGNED_DATA))
    ) {
      throw invalid;
    }
    sdNode = readDerRanges(existingBytes, ci[1])[0];
    if (!sdNode || sdNode.tag !== 0x30) throw invalid;
    fields = readDerRanges(existingBytes, sdNode);
    if (fields.length < 4 || fields[0].tag !== 0x02 || fields[1].tag !== 0x31) {
      throw invalid;
    }
    const encap = readDerRanges(existingBytes, fields[2]);
    if (
      fields[2].tag !== 0x30 ||
      !encap[0] ||
      !bytesEqual(rawRange(existingBytes, encap[0]), derOid(OID_DATA))
    ) {
      throw invalid;
    }
  } catch (error) {
    if (error instanceof SignatureError) throw error;
    throw invalid;
  }

  let certsNode: DerRange | undefined;
  let crlsNode: DerRange | undefined;
  let signerInfosNode: DerRange | undefined;
  for (let i = 3; i < fields.length; i += 1) {
    const tag = fields[i].tag;
    if (tag === 0xa0) certsNode = fields[i];
    else if (tag === 0xa1) crlsNode = fields[i];
    else if (tag === 0x31) signerInfosNode = fields[i];
  }
  if (!signerInfosNode) throw invalid;

  const existingDigestAlgs = readDerRanges(existingBytes, fields[1]).map((node) =>
    rawRange(existingBytes, node),
  );
  const existingSignerInfos = readDerRanges(existingBytes, signerInfosNode).map((node) =>
    rawRange(existingBytes, node),
  );
  const existingCerts = certsNode
    ? readDerRanges(existingBytes, certsNode).map((node) => rawRange(existingBytes, node))
    : [];

  const built = await buildSignerData(contentBytes, signer);
  const digestAlgorithms = dedupeDer([...existingDigestAlgs, built.digestAlgorithm]);
  const certificates = dedupeDer([...existingCerts, ...built.certificates]);
  const signerInfos = [...existingSignerInfos, built.signerInfo];

  const signedDataParts: Uint8Array[] = [
    rawRange(existingBytes, fields[0]),
    derSetSorted(digestAlgorithms),
    rawRange(existingBytes, fields[2]),
  ];
  if (certificates.length > 0) {
    signedDataParts.push(derTag(0xa0, concatBytes([...certificates].sort(compareDer))));
  }
  if (crlsNode) signedDataParts.push(rawRange(existingBytes, crlsNode));
  signedDataParts.push(derSetSorted(signerInfos));

  const signedData = derSequence(signedDataParts);
  return derSequence([rawRange(existingBytes, ci[0]), derTag(0xa0, signedData)]);
}

/**
 * SPEC §10.5 — UDF'nin `content.xml` baytlarını değiştirmeden imzalar ve
 * `sign.sgn`'a yapıştırır. Belgede geçerli bir `sign.sgn` zaten varsa eski
 * imzalar **korunur**, yeni imza ek imza (eş-imza) olarak eklenir; yoksa tek
 * imzalı `sign.sgn` üretilir. Dönen UDF `verifyUdfSignature` ile `valid: true`
 * verir.
 */
export async function signUdfDocument(
  udfBytes: Uint8Array,
  signer: UdfSignerInput,
): Promise<Uint8Array> {
  const { contentBytes, signSgnBytes } = await readUdfParts(udfBytes);
  const signSgn =
    signSgnBytes && signSgnBytes.length > 0
      ? await appendSignatureToCms(signSgnBytes, contentBytes, signer)
      : await signUdf(contentBytes, signer);
  return attachUdfSignature(udfBytes, signSgn);
}

/* --------------------------------------------------------------------------
 * CMS yardımcıları: attached → detached
 * -------------------------------------------------------------------------- */

interface DerRange {
  start: number;
  end: number;
  contentStart: number;
  contentEnd: number;
  tag: number;
}

function readDerRange(bytes: Uint8Array, offset: number): DerRange {
  if (offset >= bytes.length) throw new Error('DER son');
  const start = offset;
  const tag = bytes[offset++];
  if (offset >= bytes.length) throw new Error('DER uzunluk');
  let length = bytes[offset++];
  if (length & 0x80) {
    const count = length & 0x7f;
    if (count === 0 || count > 4 || offset + count > bytes.length) {
      throw new Error('DER uzunluk');
    }
    length = 0;
    for (let i = 0; i < count; i += 1) length = (length << 8) | bytes[offset++];
  }
  const contentStart = offset;
  const contentEnd = contentStart + length;
  if (contentEnd > bytes.length) throw new Error('DER taşma');
  return { start, end: contentEnd, contentStart, contentEnd, tag };
}

function readDerRanges(bytes: Uint8Array, parent: DerRange): DerRange[] {
  const children: DerRange[] = [];
  let offset = parent.contentStart;
  while (offset < parent.contentEnd) {
    const child = readDerRange(bytes, offset);
    if (child.end > parent.contentEnd) throw new Error('DER çocuk taşma');
    children.push(child);
    offset = child.end;
  }
  return children;
}

function rawRange(bytes: Uint8Array, node: DerRange): Uint8Array {
  return bytes.subarray(node.start, node.end);
}

/**
 * Ekli (attached) CMS SignedData'dan `eContent`'i çıkarır (detached kopya).
 * Zaten detached ise veya DER tanınmıyorsa baytları aynen döner; imzalı
 * nitelikler ve imza değeri bayt bayt korunur (imza geçerliliği bozulmaz).
 * MSS operatörlerinin döndürdüğü ekli PKCS#7 yanıtlarını UYAP profilindeki
 * detached `sign.sgn`'a uyarlamak için kullanılır.
 */
export function detachCmsSignature(signSgnBytes: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(signSgnBytes);
  try {
    const root = readDerRange(bytes, 0);
    if (root.tag !== 0x30) return bytes;
    const contentInfo = readDerRanges(bytes, root);
    if (contentInfo.length < 2 || contentInfo[1].tag !== 0xa0) return bytes;
    const explicit = readDerRanges(bytes, contentInfo[1]);
    if (!explicit[0] || explicit[0].tag !== 0x30) return bytes;
    const signedData = explicit[0];
    const sd = readDerRanges(bytes, signedData);
    if (sd.length < 4 || sd[2].tag !== 0x30) return bytes;
    const encapKids = readDerRanges(bytes, sd[2]);
    if (encapKids.length < 2 || encapKids[1].tag !== 0xa0) return bytes;
    const newEncap = derTag(0x30, rawRange(bytes, encapKids[0]));
    const newSignedData = derTag(
      0x30,
      concatBytes([
        ...sd.slice(0, 2).map((node) => rawRange(bytes, node)),
        newEncap,
        ...sd.slice(3).map((node) => rawRange(bytes, node)),
      ]),
    );
    return derTag(
      0x30,
      concatBytes([rawRange(bytes, contentInfo[0]), derTag(0xa0, newSignedData)]),
    );
  } catch {
    return bytes;
  }
}

/* --------------------------------------------------------------------------
 * AKİS benzeri yerel e-imza köprüsü istemcisi (browser-safe)
 * -------------------------------------------------------------------------- */

/**
 * Yerel imza köprüsü varsayılan adresi (`tools/eimza-bridge.mjs` bu portu dinler).
 * Köprü kullanıcının bilgisayarında çalışır; kart/PIN köprüde kalır, özel
 * anahtar bu kütüphaneye hiç gelmez.
 */
export const DEFAULT_LOCAL_BRIDGE_URL = 'http://127.0.0.1:18725';

type LocalBridgeHash = 'SHA-256' | 'SHA-384' | 'SHA-512';

export interface LocalBridgeOptions {
  /** Köprü taban URL'i (varsayılan `http://127.0.0.1:18725`). */
  bridgeUrl?: string;
  /** Test/DI için fetch enjeksiyonu. */
  fetch?: typeof fetch;
}

export interface LocalBridgeCertificate {
  id: string;
  subject?: string;
  serialNumber?: string;
  /** DER X.509 sertifika. */
  certificate: Uint8Array;
}

export interface LocalBridgeSignerOptions extends LocalBridgeOptions {
  /** Seçilecek sertifika kimliği (verilmezse ilk sertifika). */
  certificateId?: string;
  /** CMS özet algoritması; köprü imzayı bu hash ile üretir (varsayılan SHA-384). */
  hashAlgorithm?: LocalBridgeHash;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function bridgeFetch(options: LocalBridgeOptions): typeof fetch {
  const impl = options.fetch ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!impl) throw new SignatureError('Yerel imza köprüsü için fetch kullanılamıyor');
  return impl;
}

function bridgeBaseUrl(options: LocalBridgeOptions): string {
  return (options.bridgeUrl ?? DEFAULT_LOCAL_BRIDGE_URL).replace(/\/+$/, '');
}

async function bridgeRequest(
  options: LocalBridgeOptions,
  path: string,
  init: RequestInit,
): Promise<Response> {
  const impl = bridgeFetch(options);
  try {
    return await impl(`${bridgeBaseUrl(options)}${path}`, init);
  } catch {
    throw new SignatureError(
      `Yerel imza köprüsüne ulaşılamadı (${bridgeBaseUrl(options)}). AKİS benzeri köprü uygulamasının açık olduğundan emin olun.`,
    );
  }
}

/**
 * Yerel köprüdeki sertifikaları listeler (`GET /certificates`). Köprü kapalıysa
 * veya yanıt geçersizse Türkçe `SignatureError` fırlatır.
 */
export async function listLocalBridgeCertificates(
  options: LocalBridgeOptions = {},
): Promise<LocalBridgeCertificate[]> {
  const response = await bridgeRequest(options, '/certificates', {
    method: 'GET',
  });
  if (!response.ok) {
    throw new SignatureError(
      `Yerel imza köprüsü sertifika listesini veremedi (${response.status}).`,
    );
  }
  let payload: { certificates?: unknown };
  try {
    payload = (await response.json()) as { certificates?: unknown };
  } catch {
    throw new SignatureError('Yerel imza köprüsü geçersiz yanıt döndü.');
  }
  const raw = Array.isArray(payload?.certificates) ? payload.certificates : [];
  const certificates: LocalBridgeCertificate[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const id = typeof record.id === 'string' ? record.id : '';
    const base64 = typeof record.certificate === 'string' ? record.certificate : '';
    if (!id || !base64) continue;
    try {
      const certificate = base64ToBytes(base64);
      if (!certificate.length) continue;
      certificates.push({
        id,
        ...(typeof record.subject === 'string' ? { subject: record.subject } : {}),
        ...(typeof record.serialNumber === 'string' ? { serialNumber: record.serialNumber } : {}),
        certificate,
      });
    } catch {
      /* bozuk sertifika girdisini atla */
    }
  }
  return certificates;
}

/**
 * Yerel köprüden bir sertifika seçip `signUdf`/`signUdfDocument` için
 * `UdfSignerInput` üretir. `sign(data)` çağrısı köprüye `POST /sign` atar;
 * kart/PIN işlemi köprü tarafında yapılır.
 */
export async function createLocalBridgeSigner(
  options: LocalBridgeSignerOptions = {},
): Promise<UdfSignerInput> {
  const hashAlgorithm = options.hashAlgorithm ?? 'SHA-384';
  const certificates = await listLocalBridgeCertificates(options);
  if (certificates.length === 0) {
    throw new SignatureError('Yerel imza köprüsünde kullanılabilir sertifika bulunamadı.');
  }
  const selected = options.certificateId
    ? certificates.find((item) => item.id === options.certificateId)
    : certificates[0];
  if (!selected) {
    throw new SignatureError(
      `Yerel imza köprüsünde sertifika bulunamadı: ${options.certificateId}`,
    );
  }
  return {
    certificate: selected.certificate,
    hashAlgorithm,
    sign: async (data: Uint8Array): Promise<Uint8Array> => {
      const response = await bridgeRequest(options, '/sign', {
        method: 'POST',
        // text/plain: CORS preflight tetiklemez (köprü localhost'ta).
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({
          certificateId: selected.id,
          hashAlgorithm,
          data: bytesToBase64(data),
        }),
      });
      let payload: { signature?: unknown; error?: unknown } = {};
      try {
        payload = (await response.json()) as typeof payload;
      } catch {
        /* aşağıda hata */
      }
      if (!response.ok) {
        const message =
          typeof payload.error === 'string' && payload.error
            ? payload.error
            : `Yerel imza köprüsü imzalamayı reddetti (${response.status}).`;
        throw new SignatureError(message);
      }
      if (typeof payload.signature !== 'string' || !payload.signature) {
        throw new SignatureError('Yerel imza köprüsü imza döndürmedi.');
      }
      try {
        const signature = base64ToBytes(payload.signature);
        if (!signature.length) throw new Error('boş imza');
        return signature;
      } catch {
        throw new SignatureError('Yerel imza köprüsü geçersiz imza döndürdü.');
      }
    },
  };
}

/** `content.xml` baytları için yerel köprüyle imza üretir (client-only). */
export async function signUdfWithLocalBridge(
  contentBytes: Uint8Array,
  options: LocalBridgeSignerOptions = {},
): Promise<Uint8Array> {
  const signer = await createLocalBridgeSigner(options);
  return signUdf(contentBytes, signer);
}
