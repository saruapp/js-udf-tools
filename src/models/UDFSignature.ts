/**
 * SPEC §10.2 — UDF e-imza / mobil imza modeli.
 *
 * İmzalı bir `.udf` ZIP'inde `content.xml`'in yanında `sign.sgn` bulunur:
 * `content.xml`'in ham baytları üzerinde hesaplanmış **detached** PKCS#7/CMS
 * SignedData (CAdES-BES; UYAP örneklerinde `sha256` özet, `signingTime` +
 * `signingCertificateV2` imzalı nitelikleri, `ecdsa-with-SHA384` imza).
 *
 * `bytes` her zaman ham `sign.sgn` baytlarını taşır (round-trip için aynen
 * korunur). `signers` metadata'sı çekirdekte mini DER yürüyücüyle çıkarılır;
 * DER beklenmedik biçimdeyse fail-soft olarak boş dizi döner.
 */
export interface UdfSignerSummary {
  /** Sertifika subject `CN` (olduğu gibi; ör. `AHMET GÜRCAN ORHAN`). */
  commonName?: string;
  /** Sertifika subject `title` (ör. `AVUKAT`). */
  title?: string;
  /** Sertifika subject `O` (kurum). */
  organization?: string;
  /** Sertifika seri numarası (büyük harf hex). */
  serialNumber?: string;
  /** Sertifika issuer `CN`. */
  issuer?: string;
  /** Sertifika `notBefore` (ISO 8601). */
  notBefore?: string;
  /** Sertifika `notAfter` (ISO 8601). */
  notAfter?: string;
  /** `signedAttrs` içindeki `signingTime` (ISO 8601). */
  signingTime?: string;
  /** Özet algoritması adı: `sha256` | `sha384` | `sha512` | OID. */
  digestAlgorithm?: string;
  /**
   * İmza algoritması adı: `ecdsa-with-SHA256` | `ecdsa-with-SHA384` |
   * `ecdsa-with-SHA512` | `sha256WithRSAEncryption` | … | OID.
   */
  signatureAlgorithm?: string;
  /**
   * Nitelikli elektronik sertifika beyanı: ETSI QCStatements
   * (`0.4.0.1862.1.1` QcCompliance / `0.4.0.1862.1.6` QcType) veya nitelikli
   * sertifika poliçesi (ör. `2.16.792.3.0.3.1.1.1`) tespit edildiyse `true`.
   */
  qualified?: boolean;
}

/** UDF içindeki `sign.sgn` imzası (SPEC §10.2). */
export interface UDFSignature {
  /** Ham `sign.sgn` baytları (DER CMS SignedData; round-trip'te aynen korunur). */
  bytes: Uint8Array;
  /** Çözülen imzalayan özetleri; DER çözülemezse boş dizi. */
  signers: UdfSignerSummary[];
}
