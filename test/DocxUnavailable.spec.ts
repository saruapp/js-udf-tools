/**
 * İsteğe bağlı peer bağımlılık yokken `renderHtmlToDocx` açık hata verir.
 *
 * `@turbodocx/html-to-docx` kurulu olmayan bir tüketiciyi simüle etmek için
 * modül çözümlemesi bilerek patlatılır; kütüphane bunu
 * `DocxUnavailableError`'a çevirmelidir (sessiz çökme yok).
 */
jest.mock('@turbodocx/html-to-docx', () => {
  throw new Error('module not found');
});

import { DocxUnavailableError, renderHtmlToDocx } from '../src/formats/docx';

describe('renderHtmlToDocx — motor yok', () => {
  it('DocxUnavailableError fırlatır', async () => {
    await expect(renderHtmlToDocx('<p>x</p>')).rejects.toBeInstanceOf(
      DocxUnavailableError,
    );
  });

  it('hata mesajı yüklenmesi gereken paketi söyler', async () => {
    await expect(renderHtmlToDocx('<p>x</p>')).rejects.toThrow(
      /@turbodocx\/html-to-docx/,
    );
  });
});
