/**
 * 灵感模板隔离运行壳的 TypeScript 封装。
 *
 * 原页（isolation.origin.mjs）负责在模板 HTML 中注入 CSP meta 与内存版
 * localStorage / sessionStorage shim，并剥离外链 http(s) 样式。本模块只做
 * 纯逻辑封装，不触碰 DOM、样式或页面组件。
 */
import {
  CSP_META as ORIGIN_CSP_META,
  STORAGE_SHIM_SOURCE as ORIGIN_STORAGE_SHIM_SOURCE,
  isolateTemplateHtml as isolateOriginTemplateHtml,
} from './isolation.origin.mjs';

/** 原页 CSP meta 字符串（与原页逐字一致）。 */
export const CSP_META: string = ORIGIN_CSP_META;

/** 内存版 localStorage / sessionStorage 内联脚本（与原页逐字一致）。 */
export const STORAGE_SHIM_SOURCE: string = ORIGIN_STORAGE_SHIM_SOURCE;

/**
 * 给模板 HTML 注入 CSP + storage shim，并剥离外链 http(s) 样式标签。
 * 纯函数：不修改传入字符串；非字符串或空串返回空串。
 */
export function isolateTemplateHtml(rawHtml: string): string {
  if (typeof rawHtml !== 'string' || rawHtml === '') return '';
  return isolateOriginTemplateHtml(rawHtml);
}

/** 可注入的 WebGL 探测画布最小接口（便于无 DOM 环境测试）。 */
export interface WebGL2ProbeCanvas {
  getContext(contextId: string): unknown;
}

/** 返回一个画布探测对象；返回空值表示环境无法创建画布。 */
export type WebGL2CanvasFactory = () => WebGL2ProbeCanvas | null | undefined;

/** checkWebGL2Support 可接受的探测依赖。 */
export type WebGL2Probe =
  | WebGL2CanvasFactory
  | { createCanvas?: WebGL2CanvasFactory }
  | null
  | undefined;

interface WebGLLoseContext {
  loseContext?: () => void;
}

interface WebGL2ContextLike {
  getExtension?: (name: string) => WebGLLoseContext | null;
}

function defaultCanvasFactory(): WebGL2CanvasFactory | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }
  return () => {
    const canvas = document.createElement('canvas');
    if (!canvas || typeof canvas.getContext !== 'function') return null;
    return {
      getContext: (contextId: string) => canvas.getContext(contextId as 'webgl2'),
    };
  };
}

/**
 * 纯函数版 WebGL2 支持检测。
 *
 * - 传入探测函数 `() => ({ getContext })` 或 `{ createCanvas }` 时只使用注入依赖，
 *   不读取参数外的任何状态，相同输入得到相同结果。
 * - 省略参数时，仅在存在 DOM 的环境里用 `document.createElement('canvas')` 探测；
 *   无 DOM（如 Node 单测）返回 false。
 * - 传入 null 表示明确禁用探测，返回 false。
 * - 任何异常（创建画布、getContext 抛错等）都安全降级为 false。
 * - 探测成功后会调用 WEBGL_lose_context 释放临时上下文（若可用）。
 */
export function checkWebGL2Support(probe?: WebGL2Probe): boolean {
  let createCanvas: WebGL2CanvasFactory | null = null;

  if (typeof probe === 'function') {
    createCanvas = probe;
  } else if (probe && typeof probe === 'object') {
    if (typeof probe.createCanvas === 'function') {
      createCanvas = probe.createCanvas;
    } else {
      return false;
    }
  } else if (probe === undefined) {
    createCanvas = defaultCanvasFactory();
  } else {
    return false;
  }

  if (!createCanvas) return false;

  let canvas: WebGL2ProbeCanvas | null | undefined;
  try {
    canvas = createCanvas();
  } catch {
    return false;
  }
  if (!canvas || typeof canvas.getContext !== 'function') return false;

  try {
    const gl = canvas.getContext('webgl2');
    if (!gl || (typeof gl !== 'object' && typeof gl !== 'function')) return false;
    const glLike = gl as WebGL2ContextLike;
    if (typeof glLike.getExtension === 'function') {
      const extension = glLike.getExtension('WEBGL_lose_context');
      if (extension && typeof extension.loseContext === 'function') {
        extension.loseContext();
      }
    }
    return true;
  } catch {
    return false;
  }
}

export default {
  CSP_META,
  STORAGE_SHIM_SOURCE,
  isolateTemplateHtml,
  checkWebGL2Support,
};
