import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';

const FIXTURE_DIR = join(__dirname, '..', 'fixtures', 'signature');

/** Sentetik test fixture'ı (kişisel veri içermez; SPEC §10 testleri). */
export function fixtureBytes(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(FIXTURE_DIR, name)));
}

export async function makeUdf(
  options: { content?: Uint8Array; signSgn?: Uint8Array | null } = {},
): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file('content.xml', options.content ?? fixtureBytes('content.xml'));
  if (options.signSgn !== null) {
    zip.file('sign.sgn', options.signSgn ?? fixtureBytes('signed.sgn'));
  }
  return zip.generateAsync({ type: 'uint8array' });
}

export async function zipEntries(udf: Uint8Array): Promise<Record<string, Uint8Array>> {
  const zip = await JSZip.loadAsync(udf);
  const entries: Record<string, Uint8Array> = {};
  for (const name of Object.keys(zip.files)) {
    const file = zip.files[name];
    if (file.dir) continue;
    entries[name] = await file.async('uint8array');
  }
  return entries;
}

export async function contentXmlOf(udf: Uint8Array): Promise<Uint8Array> {
  return (await zipEntries(udf))['content.xml'];
}
