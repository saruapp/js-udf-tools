import { UDFConverter } from '../../core/UDFConverter';
import { BrowserFile, BrowserFileSystem } from './BrowserFileSystem';

export interface BrowserConvertOptions {
  margins?: { top: number; bottom: number; left: number; right: number };
  pageSize?: 'A4';
}

/**
 * HTML → UDF baytları (tarayıcı/in-memory).
 *
 * Dosya sistemi soyutlaması üzerinden çalışır; çıktı disk yerine bellekte
 * tutulur ve `Uint8Array` olarak döner.
 */
export async function convertHtmlToUdfBytes(
  html: string,
  options?: BrowserConvertOptions,
): Promise<Uint8Array> {
  const fs = new BrowserFileSystem();
  const converter = new UDFConverter(fs);
  const file = await converter.convert(html, 'document.udf', options);
  return file.bytes();
}

/**
 * HTML → indirilebilir UDF `Blob`'u.
 *
 * ```typescript
 * const blob = await convertHtmlToUdfBlob('<p>Merhaba</p>');
 * ```
 */
export async function convertHtmlToUdfBlob(
  html: string,
  options?: BrowserConvertOptions,
): Promise<Blob> {
  const bytes = await convertHtmlToUdfBytes(html, options);
  return new Blob([bytes], { type: 'application/udf' });
}

export { BrowserFile, BrowserFileSystem };
