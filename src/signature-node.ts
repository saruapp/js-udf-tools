/**
 * `js-udf-tools/signature-node` — Node.js / Electron için imzalayan fabrikaları.
 *
 * Tarayıcı bu girişi kullanamaz (`node:crypto`, opsiyonel native `pkcs11js`);
 * tarayıcıda kart imzası `js-udf-tools/signature` yerel köprü istemcisiyle
 * yapılır. Her iki fabrika da `UdfSignerInput` döndürür:
 *
 * ```ts
 * const signer = createFileSigner({ certificate, privateKey });
 * const signedUdf = await signUdfDocument(udfBytes, signer);
 * ```
 */
import { createHash, createPrivateKey, sign as cryptoSign, X509Certificate } from 'node:crypto';
import { SignatureError, type UdfSignerInput } from './signature';

export type NodeHashAlgorithm = 'SHA-256' | 'SHA-384' | 'SHA-512';

/** PKCS#1 v1.5 DigestInfo önekleri (RFC 8017 §9.2; CKM_RSA_PKCS girdisi). */
const RSA_DIGEST_INFO_PREFIX: Record<NodeHashAlgorithm, Buffer> = {
  'SHA-256': Buffer.from('3031300d060960864801650304020105000420', 'hex'),
  'SHA-384': Buffer.from('3041300d060960864801650304020205000430', 'hex'),
  'SHA-512': Buffer.from('3051300d060960864801650304020305000440', 'hex'),
};

const HASH_NAMES: Record<NodeHashAlgorithm, string> = {
  'SHA-256': 'sha256',
  'SHA-384': 'sha384',
  'SHA-512': 'sha512',
};

/** İsteğe bağlı `pkcs11js` peer'ı kurulu değilken fırlatılır (pdfjs/ocr deseni). */
export class Pkcs11UnavailableError extends SignatureError {
  constructor(message = 'PKCS#11 akıllı kart erişimi için `pkcs11js` paketini kurun.') {
    super(message);
    this.name = 'Pkcs11UnavailableError';
  }
}

export interface FileSignerOptions {
  /** DER X.509 sertifika. */
  certificate: Uint8Array;
  /** DER özel anahtar (PKCS#8; `keyFormat` ile PKCS#1/SEC1). */
  privateKey: Uint8Array;
  keyFormat?: 'pkcs8' | 'pkcs1' | 'sec1';
  /** Şifreli anahtar için parola. */
  passphrase?: string;
  /** Özet algoritması; varsayılan `'SHA-384'`. */
  hashAlgorithm?: NodeHashAlgorithm;
}

/**
 * Dosya/bellek anahtarıyla imzalayan `UdfSignerInput` (backend, desktop,
 * backoffice). ECDSA imza DER biçiminde döner; RSA PKCS#1 v1.5.
 */
export function createFileSigner(options: FileSignerOptions): UdfSignerInput {
  if (!options?.certificate?.length) {
    throw new SignatureError('İmzalayan sertifikası boş');
  }
  if (!options?.privateKey?.length) {
    throw new SignatureError('Özel anahtar boş');
  }
  const hashAlgorithm = options.hashAlgorithm ?? 'SHA-384';
  const hashName = HASH_NAMES[hashAlgorithm];
  if (!hashName) {
    throw new SignatureError(`Desteklenmeyen özet algoritması: ${hashAlgorithm}`);
  }
  try {
    new X509Certificate(Buffer.from(options.certificate));
  } catch {
    throw new SignatureError('İmzalayan sertifikası okunamadı');
  }
  let key;
  try {
    key = createPrivateKey({
      key: Buffer.from(options.privateKey),
      format: 'der',
      type: options.keyFormat ?? 'pkcs8',
      ...(options.passphrase ? { passphrase: options.passphrase } : {}),
    });
  } catch {
    throw new SignatureError('Özel anahtar okunamadı');
  }
  if (key.asymmetricKeyType !== 'ec' && key.asymmetricKeyType !== 'rsa') {
    throw new SignatureError(
      `Desteklenmeyen anahtar türü: ${key.asymmetricKeyType ?? 'bilinmiyor'}`,
    );
  }
  const certificate = new Uint8Array(options.certificate);
  return {
    certificate,
    hashAlgorithm,
    sign: (data: Uint8Array): Promise<Uint8Array> => {
      try {
        return Promise.resolve(new Uint8Array(cryptoSign(hashName, data, key)));
      } catch {
        return Promise.reject(new SignatureError('Dosya anahtarıyla imzalama başarısız'));
      }
    },
  };
}

/* --------------------------------------------------------------------------
 * PKCS#11 (akıllı kart / AKİS / OpenSC / HSM)
 * -------------------------------------------------------------------------- */

export interface Pkcs11Options {
  /** PKCS#11 kütüphane yolu (ör. opensc-pkcs11.so / akis DLL). */
  modulePath: string;
  /** Yalnız etiketi bu metni içeren sertifikaları listele. */
  label?: string;
}

export interface Pkcs11CertificateInfo {
  /** Opak kimlik; `/sign` ve `createPkcs11Signer({ certificateId })` için. */
  id: string;
  subject?: string;
  serialNumber?: string;
  /** DER X.509 sertifika. */
  certificate: Uint8Array;
}

export interface Pkcs11SignerOptions extends Pkcs11Options {
  /**
   * Kart PIN'i. Fonksiyon verilirse her imza isteğinde çağrılır (Electron
   * köprüsünde PIN penceresi buradan açılır; PIN kütüphanede saklanmaz).
   */
  pin: string | (() => string | Promise<string>);
  /** Sertifika seçimi (verilmezse ilk sertifika). */
  certificateId?: string;
  /** Özet algoritması; varsayılan `'SHA-384'`. */
  hashAlgorithm?: NodeHashAlgorithm;
}

export interface Pkcs11Signer extends UdfSignerInput {
  /** PKCS#11 modül oturumunu kapatır (C_Finalize). */
  close(): void;
}

interface Pkcs11Entry {
  id: string;
  /** pkcs11js 2.x slot handle'ı Buffer olarak döner (1.x sayı); C_OpenSession'a aynen verilir. */
  slot: Buffer | number;
  keyId?: Buffer;
  subject?: string;
  serialNumber?: string;
  certificate: Uint8Array;
  keyType: 'ec' | 'rsa';
}

interface Pkcs11jsModule {
  PKCS11: new () => Pkcs11Handle;
  [constant: string]: unknown;
}

interface Pkcs11Handle {
  load(modulePath: string): void;
  C_Initialize(): void;
  C_Finalize(): void;
  C_GetSlotList(tokenPresent: boolean): Array<unknown>;
  C_OpenSession(slot: unknown, flags: number): unknown;
  C_CloseSession(session: unknown): void;
  C_Login(session: unknown, userType: number, pin: string): void;
  C_Logout(session: unknown): void;
  C_FindObjectsInit(session: unknown, template: unknown[]): void;
  C_FindObjects(session: unknown): unknown;
  C_FindObjectsFinal(session: unknown): void;
  C_GetAttributeValue(
    session: unknown,
    object: unknown,
    template: Array<{ type: number }>,
  ): Array<{ type: number; value?: Uint8Array }>;
  C_SignInit(session: unknown, mechanism: { mechanism: number }, key: unknown): void;
  C_Sign(session: unknown, data: Buffer, signature: Buffer): Uint8Array;
}

async function loadPkcs11js(): Promise<Pkcs11jsModule> {
  const specifier = 'pkcs11js';
  try {
    const loaded = (await import(specifier)) as { default?: Pkcs11jsModule };
    return (loaded.default ?? loaded) as Pkcs11jsModule;
  } catch {
    throw new Pkcs11UnavailableError();
  }
}

function openPkcs11(pkcs11js: Pkcs11jsModule, modulePath: string): Pkcs11Handle {
  if (!modulePath) throw new SignatureError('PKCS#11 modül yolu gerekli');
  const pkcs11 = new pkcs11js.PKCS11();
  try {
    pkcs11.load(modulePath);
    pkcs11.C_Initialize();
    return pkcs11;
  } catch {
    try {
      pkcs11.C_Finalize();
    } catch {
      /* açılmadı */
    }
    throw new SignatureError(`PKCS#11 modülü açılamadı: ${modulePath}`);
  }
}

function safeFinalize(pkcs11: Pkcs11Handle): void {
  try {
    pkcs11.C_Finalize();
  } catch {
    /* zaten kapalı */
  }
}

function subjectCn(subject: string | undefined): string | undefined {
  if (!subject) return undefined;
  const match = /(?:^|\n)\s*CN=(.+?)\s*$/m.exec(subject);
  return match?.[1]?.trim() || undefined;
}

function scanCertificates(
  pkcs11js: Pkcs11jsModule,
  pkcs11: Pkcs11Handle,
  options: Pkcs11Options,
): Pkcs11Entry[] {
  const constants = pkcs11js as unknown as Record<string, number>;
  const entries: Pkcs11Entry[] = [];
  const slots = pkcs11.C_GetSlotList(true);
  for (const slot of slots) {
    let session: unknown;
    try {
      session = pkcs11.C_OpenSession(slot, constants.CKF_SERIAL_SESSION);
      pkcs11.C_FindObjectsInit(session, [
        { type: constants.CKA_CLASS, value: constants.CKO_CERTIFICATE },
      ]);
      let certObject: unknown;
      let index = 0;
      while ((certObject = pkcs11.C_FindObjects(session))) {
        const attributes = pkcs11.C_GetAttributeValue(session, certObject, [
          { type: constants.CKA_VALUE },
          { type: constants.CKA_LABEL },
          { type: constants.CKA_ID },
        ]);
        const value = attributes.find((item) => item.type === constants.CKA_VALUE)?.value;
        if (value?.length) {
          const labelValue = attributes.find((item) => item.type === constants.CKA_LABEL)?.value;
          const idValue = attributes.find((item) => item.type === constants.CKA_ID)?.value;
          const label = labelValue ? Buffer.from(labelValue).toString('utf8') : '';
          if (!options.label || label.includes(options.label)) {
            const certificate = new Uint8Array(value);
            let subject: string | undefined;
            let serialNumber: string | undefined;
            let keyType: 'ec' | 'rsa' = 'rsa';
            try {
              const x509 = new X509Certificate(Buffer.from(certificate));
              subject = subjectCn(x509.subject) ?? (label || undefined);
              serialNumber = x509.serialNumber;
              const keyKind = x509.publicKey.asymmetricKeyType;
              if (keyKind === 'ec') keyType = 'ec';
              else if (keyKind !== 'rsa') continue;
            } catch {
              continue;
            }
            entries.push({
              id: `pkcs11-${symbolKey(slot)}-${index}`,
              slot: typeof slot === 'number' ? slot : Buffer.from(slot as Uint8Array),
              ...(idValue?.length ? { keyId: Buffer.from(idValue) } : {}),
              ...(subject ? { subject } : {}),
              ...(serialNumber ? { serialNumber } : {}),
              certificate,
              keyType,
            });
            index += 1;
          }
        }
      }
      pkcs11.C_FindObjectsFinal(session);
      pkcs11.C_CloseSession(session);
    } catch {
      if (session !== undefined) {
        try {
          pkcs11.C_CloseSession(session);
        } catch {
          /* oturum kapandı */
        }
      }
      /* bu slot kullanılamıyor (kart yok); diğer slotlara devam */
    }
  }
  return entries;
}

function symbolKey(value: unknown): string {
  if (Buffer.isBuffer(value)) return value.toString('hex');
  if (value instanceof Uint8Array) return Buffer.from(value).toString('hex');
  if (typeof value === 'number' || typeof value === 'string') return String(value);
  return 'slot';
}

/**
 * PKCS#11 modülündeki sertifikaları listeler (giriş gerektirmez; yalnız
 * takılı token'lar). Bulunan sertifikalara göre `createPkcs11Signer` seçim
 * yapar.
 */
export async function listPkcs11Certificates(
  options: Pkcs11Options,
): Promise<Pkcs11CertificateInfo[]> {
  const pkcs11js = await loadPkcs11js();
  const pkcs11 = openPkcs11(pkcs11js, options.modulePath);
  try {
    const entries = scanCertificates(pkcs11js, pkcs11, options);
    return entries.map(({ slot: _slot, keyId: _keyId, keyType: _keyType, ...info }) => info);
  } finally {
    safeFinalize(pkcs11);
  }
}

/**
 * PKCS#11 akıllı kart ile imzalayan `UdfSignerInput` üretir. Elektron/desktop
 * köprüsü ve backend bu fabrikayı kullanır; tarayıcı için köprü istemcisi
 * (`js-udf-tools/signature`) vardır.
 */
export async function createPkcs11Signer(options: Pkcs11SignerOptions): Promise<Pkcs11Signer> {
  const hashAlgorithm = options.hashAlgorithm ?? 'SHA-384';
  if (!HASH_NAMES[hashAlgorithm]) {
    throw new SignatureError(`Desteklenmeyen özet algoritması: ${hashAlgorithm}`);
  }
  const pkcs11js = await loadPkcs11js();
  const pkcs11 = openPkcs11(pkcs11js, options.modulePath);
  const constants = pkcs11js as unknown as Record<string, number>;
  let entries: Pkcs11Entry[];
  try {
    entries = scanCertificates(pkcs11js, pkcs11, options);
  } catch (error) {
    safeFinalize(pkcs11);
    throw error;
  }
  const selected = options.certificateId
    ? entries.find((entry) => entry.id === options.certificateId)
    : entries[0];
  if (!selected) {
    safeFinalize(pkcs11);
    throw new SignatureError('PKCS#11: kullanılabilir sertifika bulunamadı');
  }
  let closed = false;
  return {
    certificate: selected.certificate,
    hashAlgorithm,
    close: () => {
      if (closed) return;
      closed = true;
      safeFinalize(pkcs11);
    },
    sign: async (data: Uint8Array): Promise<Uint8Array> => {
      if (closed) throw new SignatureError('PKCS#11 oturumu kapatıldı');
      let pin: string;
      try {
        pin = typeof options.pin === 'function' ? await options.pin() : options.pin;
      } catch {
        throw new SignatureError('PKCS#11 PIN alınamadı');
      }
      if (!pin) throw new SignatureError('PKCS#11 PIN gerekli');
      let session: unknown;
      try {
        session = pkcs11.C_OpenSession(selected.slot, constants.CKF_SERIAL_SESSION);
        pkcs11.C_Login(session, constants.CKU_USER, pin);
        pkcs11.C_FindObjectsInit(session, [
          { type: constants.CKA_CLASS, value: constants.CKO_PRIVATE_KEY },
          ...(selected.keyId ? [{ type: constants.CKA_ID, value: selected.keyId }] : []),
        ]);
        let key: unknown;
        while ((key = pkcs11.C_FindObjects(session))) break;
        pkcs11.C_FindObjectsFinal(session);
        if (!key) throw new SignatureError('PKCS#11: özel anahtar bulunamadı');
        // Kartların çoğu (AKİS dahil) yalnız temel mekanizmaları sunar:
        // `CKM_SHA*_RSA_PKCS`/`CKM_SHA*_ECDSA` yoktur. Özeti burada hesaplayıp
        // RSA'ya PKCS#1 v1.5 DigestInfo, ECDSA'ya ham özet veririz.
        const digest = createHash(HASH_NAMES[hashAlgorithm]).update(data).digest();
        const mechanismName = selected.keyType === 'ec' ? 'CKM_ECDSA' : 'CKM_RSA_PKCS';
        const mechanism = constants[mechanismName];
        if (mechanism === undefined) {
          throw new SignatureError(`PKCS#11 imza mekanizması desteklenmiyor: ${mechanismName}`);
        }
        const signInput =
          selected.keyType === 'ec'
            ? digest
            : Buffer.concat([RSA_DIGEST_INFO_PREFIX[hashAlgorithm], digest]);
        pkcs11.C_SignInit(session, { mechanism }, key);
        // pkcs11js 2.x C_Sign üçüncü argüman olarak çıktı buffer'ı ister ve
        // imza uzunluğuna kırpılmış alt diziyi döner (ECDSA r‖s en çok 160 B,
        // RSA 2688 bit'e kadar 336 B; 1024 B güvenli üst sınır).
        const signatureBuffer = Buffer.alloc(1024);
        const signature = pkcs11.C_Sign(session, signInput, signatureBuffer);
        if (!signature?.length) throw new SignatureError('PKCS#11 boş imza döndü');
        return new Uint8Array(signature);
      } catch (error) {
        if (error instanceof SignatureError) throw error;
        throw new SignatureError(
          `PKCS#11 imzalama başarısız: ${
            error instanceof Error ? error.message : 'bilinmeyen hata'
          }`,
        );
      } finally {
        if (session !== undefined) {
          try {
            pkcs11.C_Logout(session);
          } catch {
            /* oturum yok */
          }
          try {
            pkcs11.C_CloseSession(session);
          } catch {
            /* oturum yok */
          }
        }
      }
    },
  };
}
