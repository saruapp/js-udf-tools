/**
 * Tarayıcı derlemesi (`@turbodocx/html-to-docx` browser) Blob döndürür;
 * `renderHtmlToDocx` bunu baytlara çevirmelidir (SPEC §13.4 portal lokal DOCX).
 */
jest.mock('@turbodocx/html-to-docx', () => ({
  __esModule: true,
  default: async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const JSZip = require('jszip') as typeof import('jszip');
    const zip = new JSZip();
    zip.file('word/document.xml', '<w:document></w:document>');
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    return new Blob([bytes]);
  },
}));

import { renderHtmlToDocx } from '../src/formats/docx';

describe('renderHtmlToDocx — Blob çıktısı', () => {
  it('browser motorunun Blob çıktısını baytlara çevirir', async () => {
    const bytes = await renderHtmlToDocx('<p>Merhaba</p>');
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes.length).toBeGreaterThan(20);
  });
});
