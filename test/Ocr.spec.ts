import { recognizeText } from '../src/ocr';

/**
 * OCR sarmalayıcısı sözleşmesi.
 *
 * - Enjekte motor kullanılır, metin kırpılır, iş bitince worker kapatılır.
 * - `lang` (varsayılan `tur`), `workerPath`/`langPath`/`logger` motora geçer.
 * - Motor yoksa `OcrUnavailableError` (sessiz çökme yok).
 */
interface Capture {
  langs?: string;
  options?: Record<string, unknown>;
  recognized?: unknown;
  terminated?: boolean;
}

function stubTesseract(capture: Capture, text = '  metin  ') {
  return {
    async createWorker(langs: string, _oem: unknown, options?: Record<string, unknown>) {
      capture.langs = langs;
      capture.options = options;
      return {
        async recognize(image: unknown) {
          capture.recognized = image;
          return { data: { text } };
        },
        async terminate() {
          capture.terminated = true;
        },
      };
    },
  };
}

describe('recognizeText', () => {
  it('enjekte motorla metni döndürür ve worker’ı kapatır', async () => {
    const capture: Capture = {};
    const text = await recognizeText('data:image/png;base64,AA', {
      tesseract: stubTesseract(capture, '  Ad-Soyad  '),
    });

    expect(text).toBe('Ad-Soyad');
    expect(capture.langs).toBe('tur');
    expect(capture.terminated).toBe(true);
    expect(capture.recognized).toBe('data:image/png;base64,AA');
  });

  it('dil ve self-host yollarını motora geçirir', async () => {
    const capture: Capture = {};
    const logger = (): void => undefined;

    await recognizeText('img', {
      tesseract: stubTesseract(capture),
      lang: 'tur+eng',
      workerPath: '/assets/worker.min.js',
      langPath: '/tessdata',
      logger,
    });

    expect(capture.langs).toBe('tur+eng');
    expect(capture.options).toMatchObject({
      workerPath: '/assets/worker.min.js',
      langPath: '/tessdata',
      logger,
    });
  });

  it('CRLF’i normalize eder', async () => {
    const capture: Capture = {};
    const text = await recognizeText('img', {
      tesseract: stubTesseract(capture, 'satir1\r\nsatir2'),
    });
    expect(text).toBe('satir1\nsatir2');
  });
});
