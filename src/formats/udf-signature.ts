import JSZip from 'jszip';
import type { UDFSignature, UdfSignerSummary } from '../models/UDFSignature';

/* --------------------------------------------------------------------------
 * Mini DER okuyucu (bağımlılıksız) — yalnız CMS SignedData + X.509 metadata.
 * -------------------------------------------------------------------------- */

interface DerNode {
  tag: number;
  contentStart: number;
  contentEnd: number;
  end: number;
}

function readDerNode(bytes: Uint8Array, offset: number): DerNode {
  if (offset >= bytes.length) throw new Error('DER: beklenmeyen son');
  const tag = bytes[offset++];
  if (offset >= bytes.length) throw new Error('DER: uzunluk yok');
  let length = bytes[offset++];
  if (length & 0x80) {
    const count = length & 0x7f;
    if (count === 0 || count > 4) throw new Error('DER: geçersiz uzunluk');
    if (offset + count > bytes.length) throw new Error('DER: uzunluk taşması');
    length = 0;
    for (let i = 0; i < count; i += 1) length = (length << 8) | bytes[offset++];
  }
  const contentStart = offset;
  const contentEnd = contentStart + length;
  if (contentEnd > bytes.length) throw new Error('DER: içerik taşması');
  return { tag, contentStart, contentEnd, end: contentEnd };
}

function derChildren(bytes: Uint8Array, node: DerNode): DerNode[] {
  const children: DerNode[] = [];
  let offset = node.contentStart;
  while (offset < node.contentEnd) {
    const child = readDerNode(bytes, offset);
    if (child.end > node.contentEnd) throw new Error('DER: çocuk taşması');
    children.push(child);
    offset = child.end;
  }
  return children;
}

function expectNode(node: DerNode | undefined, tag: number): DerNode {
  if (!node || node.tag !== tag) throw new Error('DER: beklenmeyen etiket');
  return node;
}

function nodeBytes(bytes: Uint8Array, node: DerNode): Uint8Array {
  return bytes.subarray(node.contentStart, node.contentEnd);
}

function nodeHex(bytes: Uint8Array, node: DerNode): string {
  let hex = '';
  for (let i = node.contentStart; i < node.contentEnd; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0').toUpperCase();
  }
  return hex;
}

function decodeOid(bytes: Uint8Array, node: DerNode): string {
  const data = nodeBytes(bytes, node);
  if (data.length === 0) return '';
  const parts: number[] = [];
  let value = 0;
  let first = true;
  for (const byte of data) {
    value = value * 128 + (byte & 0x7f);
    if ((byte & 0x80) === 0) {
      if (first) {
        const base = value < 40 ? 0 : value < 80 ? 1 : 2;
        const second = base === 2 ? value - 80 : value - base * 40;
        parts.push(base, second);
        first = false;
      } else {
        parts.push(value);
      }
      value = 0;
    }
  }
  return parts.join('.');
}

function decodeOidNode(bytes: Uint8Array, node: DerNode | undefined): string | undefined {
  if (!node || node.tag !== 0x06) return undefined;
  try {
    return decodeOid(bytes, node);
  } catch {
    return undefined;
  }
}

function decodeString(bytes: Uint8Array, node: DerNode): string {
  const data = nodeBytes(bytes, node);
  if (node.tag === 0x1e) {
    let out = '';
    for (let i = 0; i + 1 < data.length; i += 2) {
      out += String.fromCharCode((data[i] << 8) | data[i + 1]);
    }
    return out;
  }
  if (node.tag === 0x1c) {
    let out = '';
    for (let i = 0; i + 3 < data.length; i += 4) {
      const cp = ((data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | data[i + 3]) >>> 0;
      out += String.fromCodePoint(cp);
    }
    return out;
  }
  if (node.tag === 0x14) {
    let out = '';
    for (const byte of data) out += String.fromCharCode(byte);
    return out;
  }
  return new TextDecoder('utf-8').decode(data);
}

function decodeTime(bytes: Uint8Array, node: DerNode): string | undefined {
  if (node.tag !== 0x17 && node.tag !== 0x18) return undefined;
  const text = new TextDecoder('ascii').decode(nodeBytes(bytes, node)).trim();
  const match =
    node.tag === 0x17
      ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(text)
      : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(text);
  if (!match) return undefined;
  let year = Number(match[1]);
  if (node.tag === 0x17) year += year < 50 ? 2000 : 1900;
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second)).toISOString();
}

interface NameParts {
  cn?: string;
  o?: string;
  title?: string;
  derHex: string;
}

function parseName(bytes: Uint8Array, node: DerNode): NameParts {
  const parts: NameParts = { derHex: nodeHex(bytes, node) };
  for (const rdn of derChildren(bytes, node)) {
    for (const atv of derChildren(bytes, rdn)) {
      const fields = derChildren(bytes, atv);
      if (fields.length < 2) continue;
      const oid = decodeOidNode(bytes, fields[0]);
      const value = decodeString(bytes, fields[1]);
      if (oid === '2.5.4.3') parts.cn = value;
      else if (oid === '2.5.4.10') parts.o = value;
      else if (oid === '2.5.4.12') parts.title = value;
    }
  }
  return parts;
}

const OID_SIGNED_DATA = '1.2.840.113549.1.7.2';
const OID_DATA = '1.2.840.113549.1.7.1';
const OID_SIGNING_TIME = '1.2.840.113549.1.9.5';
const OID_QC_STATEMENTS = '1.3.6.1.5.5.7.1.3';
const OID_CERTIFICATE_POLICIES = '2.5.29.32';
const OID_QC_COMPLIANCE = '0.4.0.1862.1.1';
const OID_QC_TYPE = '0.4.0.1862.1.6';
const QUALIFIED_POLICY_PREFIX = '2.16.792.3.0.3.1';

const DIGEST_ALGORITHMS: Record<string, string> = {
  '1.3.14.3.2.26': 'sha1',
  '2.16.840.1.101.3.4.2.1': 'sha256',
  '2.16.840.1.101.3.4.2.2': 'sha384',
  '2.16.840.1.101.3.4.2.3': 'sha512',
  '2.16.840.1.101.3.4.2.4': 'sha224',
};

const SIGNATURE_ALGORITHMS: Record<string, string> = {
  '1.2.840.10045.4.3.2': 'ecdsa-with-SHA256',
  '1.2.840.10045.4.3.3': 'ecdsa-with-SHA384',
  '1.2.840.10045.4.3.4': 'ecdsa-with-SHA512',
  '1.2.840.113549.1.1.5': 'sha1WithRSAEncryption',
  '1.2.840.113549.1.1.11': 'sha256WithRSAEncryption',
  '1.2.840.113549.1.1.12': 'sha384WithRSAEncryption',
  '1.2.840.113549.1.1.13': 'sha512WithRSAEncryption',
  '1.2.840.113549.1.1.1': 'rsaEncryption',
};

function collectOids(node: DerNode, bytes: Uint8Array, out: string[]): void {
  if (node.tag === 0x06) {
    try {
      out.push(decodeOid(bytes, node));
    } catch {
      /* bozuk OID yoksay */
    }
    return;
  }
  if ((node.tag & 0x20) === 0) return;
  for (const child of derChildren(bytes, node)) collectOids(child, bytes, out);
}

interface ParsedCertificate {
  summary: Omit<UdfSignerSummary, 'signingTime' | 'digestAlgorithm' | 'signatureAlgorithm'>;
  serialHex: string;
  issuerHex: string;
}

function parseCertificate(bytes: Uint8Array, certNode: DerNode): ParsedCertificate {
  const certFields = derChildren(bytes, certNode);
  const tbs = expectNode(certFields[0], 0x30);
  const fields = derChildren(bytes, tbs);
  let cursor = 0;
  if (fields[cursor]?.tag === 0xa0) cursor += 1; // version [0]
  const serialNode = expectNode(fields[cursor++], 0x02);
  cursor += 1; // signature
  const issuerNode = expectNode(fields[cursor++], 0x30);
  const validityNode = expectNode(fields[cursor++], 0x30);
  const subjectNode = expectNode(fields[cursor++], 0x30);

  let serialHex = nodeHex(bytes, serialNode);
  while (serialHex.startsWith('00') && serialHex.length > 2) serialHex = serialHex.slice(2);

  const issuer = parseName(bytes, issuerNode);
  const subject = parseName(bytes, subjectNode);
  const validity = derChildren(bytes, validityNode);
  const notBefore = decodeTime(bytes, expectNode(validity[0], validity[0]?.tag ?? 0x17));
  const notAfter = decodeTime(bytes, expectNode(validity[1], validity[1]?.tag ?? 0x17));

  let qualified = false;
  for (const field of fields) {
    if (field.tag !== 0xa3) continue; // extensions [3] EXPLICIT
    const extensionsSeq = derChildren(bytes, field)[0];
    if (!extensionsSeq) continue;
    for (const ext of derChildren(bytes, extensionsSeq)) {
      const extFields = derChildren(bytes, ext);
      const oid = decodeOidNode(bytes, extFields[0]);
      const valueNode = extFields[extFields.length - 1];
      if (!oid || !valueNode || valueNode.tag !== 0x04) continue;
      const valueBytes = nodeBytes(bytes, valueNode);
      if (oid === OID_QC_STATEMENTS) {
        try {
          const parsed = readDerNode(valueBytes, 0);
          const oids: string[] = [];
          collectOids(parsed, valueBytes, oids);
          if (oids.includes(OID_QC_COMPLIANCE) || oids.includes(OID_QC_TYPE)) qualified = true;
        } catch {
          /* bozuk QCStatements yoksay */
        }
      } else if (oid === OID_CERTIFICATE_POLICIES) {
        try {
          const parsed = readDerNode(valueBytes, 0);
          const oids: string[] = [];
          collectOids(parsed, valueBytes, oids);
          if (oids.some((item) => item.startsWith(QUALIFIED_POLICY_PREFIX))) qualified = true;
          const text = new TextDecoder('utf-8').decode(valueBytes).toLocaleLowerCase('tr-TR');
          if (text.includes('nitelikli elektronik sertifika')) qualified = true;
        } catch {
          /* bozuk politika yoksay */
        }
      }
    }
  }

  return {
    serialHex,
    issuerHex: issuer.derHex,
    summary: {
      ...(subject.cn ? { commonName: subject.cn } : {}),
      ...(subject.title ? { title: subject.title } : {}),
      ...(subject.o ? { organization: subject.o } : {}),
      serialNumber: serialHex,
      ...(issuer.cn ? { issuer: issuer.cn } : {}),
      ...(notBefore ? { notBefore } : {}),
      ...(notAfter ? { notAfter } : {}),
      qualified,
    },
  };
}

interface ParsedSignerInfo {
  digestAlgorithm?: string;
  signatureAlgorithm?: string;
  signingTime?: string;
  serialHex?: string;
  issuerHex?: string;
}

function parseAlgorithmOid(bytes: Uint8Array, node: DerNode | undefined): string | undefined {
  if (!node || node.tag !== 0x30) return undefined;
  return decodeOidNode(bytes, derChildren(bytes, node)[0]);
}

function parseSignerInfo(bytes: Uint8Array, node: DerNode): ParsedSignerInfo {
  const fields = derChildren(bytes, node);
  const sid = fields[1];
  let serialHex: string | undefined;
  let issuerHex: string | undefined;
  if (sid?.tag === 0x30) {
    const sidFields = derChildren(bytes, sid);
    const issuerNode = sidFields[0];
    const serialNode = sidFields[1];
    if (issuerNode && serialNode && serialNode.tag === 0x02) {
      issuerHex = nodeHex(bytes, issuerNode);
      serialHex = nodeHex(bytes, serialNode);
      while (serialHex.startsWith('00') && serialHex.length > 2) serialHex = serialHex.slice(2);
    }
  }
  const digestOid = parseAlgorithmOid(bytes, fields[2]);
  let signedAttrs: DerNode | undefined;
  let sigAlgNode: DerNode | undefined;
  for (let i = 3; i < fields.length; i += 1) {
    if (fields[i].tag === 0xa0) signedAttrs = fields[i];
    else if (fields[i].tag === 0x30) sigAlgNode = fields[i];
  }
  const signatureOid = parseAlgorithmOid(bytes, sigAlgNode);
  let signingTime: string | undefined;
  if (signedAttrs) {
    for (const attr of derChildren(bytes, signedAttrs)) {
      const attrFields = derChildren(bytes, attr);
      const oid = decodeOidNode(bytes, attrFields[0]);
      if (oid !== OID_SIGNING_TIME) continue;
      const setNode = attrFields[1];
      if (!setNode) continue;
      const valueNode = derChildren(bytes, setNode)[0];
      if (valueNode) signingTime = decodeTime(bytes, valueNode);
    }
  }
  return {
    digestAlgorithm: digestOid ? (DIGEST_ALGORITHMS[digestOid] ?? digestOid) : undefined,
    signatureAlgorithm: signatureOid
      ? (SIGNATURE_ALGORITHMS[signatureOid] ?? signatureOid)
      : undefined,
    signingTime,
    serialHex,
    issuerHex,
  };
}

function parseSigners(signSgnBytes: Uint8Array): UdfSignerSummary[] {
  const root = readDerNode(signSgnBytes, 0);
  expectNode(root, 0x30);
  const contentInfo = derChildren(signSgnBytes, root);
  const contentType = decodeOidNode(signSgnBytes, contentInfo[0]);
  if (contentType !== OID_SIGNED_DATA) return [];
  const explicit = expectNode(contentInfo[1], 0xa0);
  const signedData = expectNode(derChildren(signSgnBytes, explicit)[0], 0x30);
  const sdFields = derChildren(signSgnBytes, signedData);
  const encap = sdFields[2];
  if (encap) {
    const encapFields = derChildren(signSgnBytes, encap);
    const eContentType = decodeOidNode(signSgnBytes, encapFields[0]);
    if (eContentType && eContentType !== OID_DATA) return [];
  }

  let certsNode: DerNode | undefined;
  let signerInfosNode: DerNode | undefined;
  for (const field of sdFields.slice(3)) {
    if (field.tag === 0xa0) certsNode = field;
    else if (field.tag === 0x31) signerInfosNode = field;
  }

  const certificates: ParsedCertificate[] = [];
  if (certsNode) {
    for (const certNode of derChildren(signSgnBytes, certsNode)) {
      if (certNode.tag !== 0x30) continue;
      try {
        certificates.push(parseCertificate(signSgnBytes, certNode));
      } catch {
        /* bozuk sertifika diğerlerini engellemez */
      }
    }
  }

  const signerInfos = signerInfosNode ? derChildren(signSgnBytes, signerInfosNode) : [];
  if (signerInfos.length === 0) return [];

  return signerInfos.map((signerNode) => {
    const info = parseSignerInfo(signSgnBytes, signerNode);
    const matched =
      certificates.find(
        (cert) =>
          info.serialHex !== undefined &&
          cert.serialHex === info.serialHex &&
          (info.issuerHex === undefined || cert.issuerHex === info.issuerHex),
      ) ?? certificates[0];
    return {
      ...(matched?.summary ?? {}),
      ...(info.signingTime ? { signingTime: info.signingTime } : {}),
      ...(info.digestAlgorithm ? { digestAlgorithm: info.digestAlgorithm } : {}),
      ...(info.signatureAlgorithm ? { signatureAlgorithm: info.signatureAlgorithm } : {}),
    };
  });
}

/* --------------------------------------------------------------------------
 * Genel API
 * -------------------------------------------------------------------------- */

/**
 * SPEC §10.2 — `sign.sgn` metadata + ZIP imza işlemleri (çekirdek, sıfır
 * bağımlılık).
 *
 * **Metadata (`parseUdfSignature`).** CMS `SignedData` içindeki `signerInfos`
 * (özet/imza algoritması OID'leri, `signingTime`) ve sertifikalardan
 * (SignerIdentifier seri/issuer eşleşmesi; eşleşmezse ilk sertifika) X.509
 * subject `CN/title/O`, seri, issuer, geçerlilik aralığı ve `qualified` bayrağı
 * (ETSI QCStatements `0.4.0.1862.1.1` / `0.4.0.1862.1.6` veya nitelikli poliçe
 * beyanı) çıkarılır. Çoklu signerInfo desteklenir. DER beklenmedik biçimdeyse
 * **fail-soft**: `{ bytes, signers: [] }` döner; asla fırlatmaz.
 *
 * **Atama (`attachUdfSignature`).** Var olan bir UDF ZIP'inin `content.xml`
 * baytlarını **bayt bayt korur**; `sign.sgn`'ı verilen baytlarla değiştirir/
 * ekler. ZIP'te sıra `content.xml` → `sign.sgn`'dır (ikisi de Deflate); varsa
 * diğer girdiler korunur. Geçersiz ZIP veya `content.xml` yoksa mevcut
 * `parseUdf` diliyle Türkçe hata fırlatır. Yeni UDF üreten dönüştürücüler
 * (`htmlToUdfBytes`, `UDFConverter`) imza üretmez; `sign.sgn` yalnız bu fonksiyon
 * veya `signUdfDocument` ile girer.
 *
 * **Kaldırma (`removeUdfSignature`).** `sign.sgn`'ı çıkarır; `content.xml`
 * değişmez. İmzasız UDF'de idempotenttir (baytlar aynen döner).
 *
 * Not: `content.xml` değişirse eski imza geçersizleşir; bu modül eski imzayı
 * otomatik taşımaz.
 */
export function parseUdfSignature(signSgnBytes: Uint8Array): UDFSignature {
  const bytes = new Uint8Array(signSgnBytes);
  try {
    return { bytes, signers: parseSigners(signSgnBytes) };
  } catch {
    return { bytes, signers: [] };
  }
}

async function loadUdfZip(udfBytes: Uint8Array): Promise<JSZip> {
  try {
    return await JSZip.loadAsync(udfBytes);
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'bilinmeyen hata';
    throw new Error(`UDF içeriği okunamadı: ${detail}`);
  }
}

async function rewriteUdf(
  udfBytes: Uint8Array,
  transform: (entries: Record<string, Uint8Array>) => void,
): Promise<Uint8Array> {
  const zip = await loadUdfZip(udfBytes);
  const contentFile = zip.file('content.xml');
  if (!contentFile) throw new Error('UDF içeriği okunamadı: content.xml bulunamadı');
  const entries: Record<string, Uint8Array> = {};
  for (const name of Object.keys(zip.files)) {
    const file = zip.files[name];
    if (file.dir) continue;
    entries[name] = await file.async('uint8array');
  }
  transform(entries);
  const orderedNames = [
    ...(entries['content.xml'] ? ['content.xml'] : []),
    ...(entries['sign.sgn'] ? ['sign.sgn'] : []),
    ...Object.keys(entries).filter((name) => name !== 'content.xml' && name !== 'sign.sgn'),
  ];
  const builder = new JSZip();
  for (const name of orderedNames) {
    builder.file(name, entries[name], { compression: 'DEFLATE' });
  }
  return builder.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export async function attachUdfSignature(
  udfBytes: Uint8Array,
  signSgnBytes: Uint8Array,
): Promise<Uint8Array> {
  const signBytes = new Uint8Array(signSgnBytes);
  return rewriteUdf(udfBytes, (entries) => {
    entries['sign.sgn'] = signBytes;
  });
}

export async function removeUdfSignature(udfBytes: Uint8Array): Promise<Uint8Array> {
  return rewriteUdf(udfBytes, (entries) => {
    delete entries['sign.sgn'];
  });
}

/** İç kullanım: ZIP'ten `sign.sgn` baytlarını okur (yoksa `undefined`). */
export async function readUdfSignatureBytes(zip: JSZip): Promise<Uint8Array | undefined> {
  const signFile = zip.file('sign.sgn');
  if (!signFile) return undefined;
  return new Uint8Array(await signFile.async('uint8array'));
}
