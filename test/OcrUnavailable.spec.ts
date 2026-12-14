/**
 * `tesseract.js` kurulu değilken `recognizeText` açık hata verir.
 *
 * Modül çözümlemesi bilerek patlatılır (isteğe bağlı peer bağımlılık yok
 * senaryosu); kütüphane bunu `OcrUnavailableError`'a çevirmelidir.
 */
jest.mock('tesseract.js', () => {
  throw new Error('module not found');
});

import { recognizeText } from '../src/ocr';
import { OcrUnavailableError } from '../src/formats/pdf-errors';

describe('recognizeText — motor yok', () => {
  it('OcrUnavailableError fırlatır', async () => {
    await expect(recognizeText('img')).rejects.toBeInstanceOf(
      OcrUnavailableError,
    );
  });

  it('hata mesajı yüklenmesi gereken paketi söyler', async () => {
    await expect(recognizeText('img')).rejects.toThrow(/tesseract\.js/);
  });
});
