// shared/udf-converter/models/UDFDocument.ts
import { UDFElement } from './UDFElements';
import { UDFProperties } from './UDFProperties';
import { UDFStyle } from './UDFStyles';
import type { UdfVerification } from '../utils/verification';
import type { UDFSignature } from './UDFSignature';

export interface UDFDocument {
  template: {
    format_id: string;
    webID?: string;
    institutionID?: string;
    isTemplate?: boolean;
    description?: string;
  };
  content: string; // CDATA içindeki ham metin
  properties: UDFProperties;
  elements: UDFElement[];
  styles: UDFStyle[];
  /** UYAP'ın doğrulama satırı, karekodu ve sicil filigranı. */
  verification?: UdfVerification;
  data?: Record<string, any>; // opsiyonel
  /**
   * SPEC §10.2 — ZIP'te `sign.sgn` varsa imza modeli (ham baytlar + metadata).
   * Yoksa `undefined`; bozuk `sign.sgn`'da fail-soft (`bytes` korunur,
   * `signers: []`).
   */
  signature?: UDFSignature;
}
