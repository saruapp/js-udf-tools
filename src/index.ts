/**
 * @packageDocumentation
 * Converts HTML documents into UYAP UDF (Ulusal Yargı Ağı Projesi Doküman
 * Formatı) files. The converter parses HTML with inline CSS, serializes text
 * into a CDATA pool with offset references, and produces a ZIP archive
 * containing `content.xml` compatible with the UYAP UDF editor.
 *
 * @example
 * ```typescript
 * import { UDFConverter } from 'js-udf-tools';
 * import { NodeFileSystem } from 'js-udf-tools';
 *
 * const converter = new UDFConverter(new NodeFileSystem());
 * const html = '<p style="text-align:center">Merhaba dünya</p>';
 * const file = await converter.convert(html, "output.udf");
 * ```
 */

export { UDFConverter } from './core/UDFConverter';
export {
  parseUdf,
  renderUdfDecorations,
  renderUdfHtml,
  type ParsedUdfDocument,
  type UdfDecorations,
} from './parsers/UDFParser';
export {
  parseTabStops,
  parseTabStopList,
  parseTabStopsFull,
  tabSetToWordTabStops,
  TWIPS_PER_PT,
  type UdfTabStop,
  type WordTabStop,
  UDF_TAB_STOP_SCRIPT,
  injectTabStopScript,
  expandUdfTabStops,
} from './parsers/tab-stops';
export { IFile, IFileSystem } from './interfaces/IFileSystem';
export { NodeFileSystem } from './adapters/node/NodeFileSystem';
export { applyTabStopMarkers, injectTabStopMarkers } from './formats/docx-tab-stops';
export { htmlToUdfBytes, udfToHtml } from './formats/html';
export type { UDFSignature, UdfSignerSummary } from './models/UDFSignature';
export { attachUdfSignature, removeUdfSignature } from './formats/udf-signature';
export { sanitizeEditorHtml, editorA4Css, wrapEditorHtml } from './formats/editor-html';
export { isEmbeddableImageSource } from './utils/image-source';
export {
  CM_TO_PT,
  PT_TO_TWIP,
  DEFAULT_A4_MARGINS,
  cmToPt,
  cmToTwip,
  marginsToPt,
  marginsToTwip,
  udfMarginsCm,
  type CmMargins,
} from './formats/margins';
export {
  a4BaseCss,
  wrapA4Html,
  DOCUMENT_SPACING,
  type DocumentSpacingOptions,
  type WrapA4Options,
} from './utils/wrap-a4';
