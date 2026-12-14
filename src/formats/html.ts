import { convertHtmlToUdfBytes } from '../adapters/browser';
import { parseUdf, renderUdfHtml } from '../parsers/UDFParser';
import { marginsToPt, type CmMargins } from './margins';

/**
 * UDF ↔ HTML kısayolları.
 *
 * Uygulamaların her birinde tekrar eden ince sarmalayıcılar (portal backend,
 * web portal, udf-editor) burada toplanmıştır. Girişler tarayıcı-güvenlidir
 * (Node `fs` yok).
 */

/** UDF baytları → akış HTML'i (PDF/DOCX/görüntüleyici girdisi). */
export async function udfToHtml(
  bytes: Uint8Array,
  options: { expandTabs?: boolean } = {},
): Promise<string> {
  const document = await parseUdf(bytes);
  return renderUdfHtml(document, {
    layout: 'flow',
    expandTabs: options.expandTabs ?? true,
  });
}

/** HTML → UDF baytları. Kenar boşlukları **cm** (varsayılan: UDF/UYAP değil, lib varsayılanı). */
export async function htmlToUdfBytes(
  html: string,
  options: { margins?: CmMargins } = {},
): Promise<Uint8Array> {
  return convertHtmlToUdfBytes(
    html,
    options.margins ? { margins: marginsToPt(options.margins) } : undefined,
  );
}
