import { parseUdf, renderUdfHtml } from '../src';
import { fixtureBytes, makeUdf } from './helpers/signature-fixtures';

/**
 * SPEC §10.3 — `renderUdfHtml` imza bloğu (benzer SVG madalya + ad +
 * "E-İmzalıdır" + seri/zaman); `showSignature:false` ve imzasız belgede yok.
 */
describe('renderUdfHtml — imza bloğu (SPEC §10.3)', () => {
  it('imzalı belgede gövde sonuna udf-signature bloğu ekler', async () => {
    const doc = await parseUdf(await makeUdf());
    const html = renderUdfHtml(doc, { layout: 'flow' });

    expect(html).toContain('class="udf-signature"');
    expect(html).toContain('data-udf-signature="1"');
    expect(html).toContain('data-qualified="true"');
    expect(html).toContain('E-İmzalıdır');
    expect(html).toContain('TEST İMZALAYAN');
    expect(html).toContain('Seri No:');
    expect(html).toContain('Nitelikli elektronik sertifika');
    expect(html).toMatch(/<svg[\s>]/);
    // İmza bloğu footer'dan önce ve gövde elemanlarından sonra gelir.
    expect(html.indexOf('data-udf-signature')).toBeGreaterThan(
      html.indexOf('Bu belge sentetik test verisidir.'),
    );
  });

  it('showSignature:false bloğu gizler', async () => {
    const doc = await parseUdf(await makeUdf());
    const html = renderUdfHtml(doc, { layout: 'flow', showSignature: false });
    expect(html).not.toContain('data-udf-signature');
    expect(html).not.toContain('TEST İMZALAYAN');
  });

  it('imzasız belgede imza bloğu yoktur', async () => {
    const doc = await parseUdf(await makeUdf({ signSgn: null }));
    const html = renderUdfHtml(doc, { layout: 'flow' });
    expect(html).not.toContain('data-udf-signature');
  });

  it('paper düzeninde de bloğu ekler', async () => {
    const doc = await parseUdf(await makeUdf());
    const html = renderUdfHtml(doc, { layout: 'paper' });
    expect(html).toContain('class="udf-signature"');
    expect(html).toContain('TEST İMZALAYAN');
  });

  it('imzalayan adını HTML-escape eder', async () => {
    const doc = await parseUdf(await makeUdf());
    doc.signature!.signers[0].commonName = '<script>alert(1)</script>';
    const html = renderUdfHtml(doc, { layout: 'flow' });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('çoklu imzalayan adlarını aynı blokta alt alta yazar', async () => {
    const doc = await parseUdf(await makeUdf({ signSgn: fixtureBytes('multi.sgn') }));
    const html = renderUdfHtml(doc, { layout: 'flow' });
    expect(html).toContain('TEST İMZALAYAN');
    expect(html).toContain('TEST RSA İMZALAYAN');
    expect(html.match(/udf-signature-name/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('metadata boş olsa da imza varlığını gösterir', async () => {
    const doc = await parseUdf(await makeUdf({ signSgn: new Uint8Array([1, 2, 3]) }));
    const html = renderUdfHtml(doc, { layout: 'flow' });
    expect(html).toContain('class="udf-signature"');
    expect(html).toContain('E-İmzalıdır');
  });
});
