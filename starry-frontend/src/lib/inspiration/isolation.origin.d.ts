export const STORAGE_SHIM_SOURCE: string;
export const CSP_META: string;
export function decodePayload(encoded: string): string;
export function isolateTemplateHtml(html: string): string;

declare const _default: {
  STORAGE_SHIM_SOURCE: typeof STORAGE_SHIM_SOURCE;
  CSP_META: typeof CSP_META;
  decodePayload: typeof decodePayload;
  isolateTemplateHtml: typeof isolateTemplateHtml;
};

export default _default;
