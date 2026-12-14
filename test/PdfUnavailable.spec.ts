/**
 * `pdfjs-dist` kurulu değilken `pdfToUdf` açık hata verir.
 *
 * Modül çözümlemesi bilerek patlatılır (isteğe bağlı peer bağımlılık yok
 * senaryosu); kütüphane bunu `PdfUnavailableError`'a çevirmelidir.
 */
jest.mock('pdfjs-dist', () => {
  throw new Error('module not found');
});

import { pdfToUdf } from '../src/pdf';
import { PdfUnavailableError } from '../src/formats/pdf-errors';

describe('pdfToUdf — motor yok', () => {
  it('PdfUnavailableError fırlatır', async () => {
    await expect(pdfToUdf(new Uint8Array([1, 2, 3]))).rejects.toBeInstanceOf(
      PdfUnavailableError,
    );
  });

  it('hata mesajı yüklenmesi gereken paketi söyler', async () => {
    await expect(pdfToUdf(new Uint8Array([1, 2, 3]))).rejects.toThrow(
      /pdfjs-dist/,
    );
  });
});
