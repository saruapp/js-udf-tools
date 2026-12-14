import { IFile, IFileSystem } from '../../interfaces/IFileSystem';

/** Basit yol birleştirme: fazla/eksik eğik çizgileri normalize eder. */
function joinPath(...parts: string[]): string {
  const joined = parts
    .filter((part) => Boolean(part))
    .join('/')
    .replace(/\/+/g, '/');
  return joined.startsWith('/') ? joined : `/${joined}`;
}

function encode(content: Uint8Array | string): Uint8Array {
  if (typeof content === 'string') return new TextEncoder().encode(content);
  return new Uint8Array(content);
}

function toBase64(bytes: Uint8Array): string {
  // Tarayıcı: btoa binary string ister. Node 18+ da global btoa sağlar.
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

class BrowserFile implements IFile {
  constructor(
    private readonly path: string,
    private readonly store: Map<string, Uint8Array>,
  ) {}

  get uri(): string {
    return this.path;
  }

  get name(): string {
    return this.path.split('/').pop() ?? this.path;
  }

  get exists(): boolean {
    return this.store.has(this.path);
  }

  get size(): number {
    return this.store.get(this.path)?.byteLength ?? 0;
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async write(content: Uint8Array | string): Promise<void> {
    this.store.set(this.path, encode(content));
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async bytes(): Promise<Uint8Array> {
    const found = this.store.get(this.path);
    if (!found) throw new Error(`Dosya bulunamadı: ${this.path}`);
    return new Uint8Array(found);
  }

  async toBase64(): Promise<string> {
    return toBase64(await this.bytes());
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async info(): Promise<{
    uri?: string;
    size?: number;
    exists?: boolean;
    modificationTime?: number;
  }> {
    return {
      uri: this.path,
      size: this.size,
      exists: this.exists,
      modificationTime: Date.now(),
    };
  }

  /** İndirme/yükleme için baytları `Blob` olarak döner. */
  toBlob(mimeType = 'application/octet-stream'): Blob {
    return new Blob([this.store.get(this.path) ?? new Uint8Array()], {
      type: mimeType,
    });
  }
}

/**
 * Tarayıcı (in-memory) dosya sistemi.
 *
 * `UDFConverter` dosyayı `IFileSystem` üzerinden yazar; tarayıcıda disk
 * olmadığı için burada **bellekte** tutulur. `NodeFileSystem`/`RNFileSystem`
 * ile aynı portu uygular, bu yüzden dönüştürücüde değişiklik gerekmez.
 *
 * @example
 * ```typescript
 * const fs = new BrowserFileSystem();
 * const converter = new UDFConverter(fs);
 * const file = await converter.convert(html, 'cikti.udf');
 * const blob = (file as BrowserFile).toBlob('application/udf');
 * ```
 */
export class BrowserFileSystem implements IFileSystem {
  private readonly store = new Map<string, Uint8Array>();

  getFile(path: string): IFile {
    return new BrowserFile(joinPath(path), this.store);
  }

  getDocumentDirectory(): string {
    return '/documents';
  }

  getCacheDirectory(): string {
    return '/cache';
  }

  join(...paths: string[]): string {
    return joinPath(...paths);
  }

  /** Bellekte tutulan tüm dosya yolları (test/teşhis için). */
  list(): string[] {
    return [...this.store.keys()];
  }
}

export { BrowserFile };
