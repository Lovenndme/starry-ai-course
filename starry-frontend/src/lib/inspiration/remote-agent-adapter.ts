/**
 * 本地 / 远端真实 Agent 生成适配器（默认对接本机 4180 的 DeepSeek 测试代理，放到服务器上时对接同一个地址）。
 * - 未启动代理时探测静默返回 null，调用方无缝回退到静态 Mock 适配器，不影响单文件双击体验。
 * - 不在前端代码存储任何 API Key；所有鉴权由本地代理或后续 OAuth 后端完成。
 */
import type { AgentGenerationAdapter, AgentGenerationResult } from './agent-adapter';
import type { PromptTraceRecord } from './prompt-trace.mjs';
import { agentAddress } from '../agentAddress.ts';

export const DEFAULT_LOCAL_AGENT_ENDPOINT = agentAddress();
export const LOCAL_DEEPSEEK_ADAPTER_ID = 'deepseek-local-proxy';

export interface LocalAgentHealth {
  ok: boolean;
  configured: boolean;
  model?: string;
  adapterId?: string;
}

export interface RemoteAgentAdapterOptions {
  endpoint?: string;
  id?: string;
  label?: string;
  timeoutMs?: number;
}

const lastGeneratedHtmlByTrace = new Map<string, { html: string; version: number }>();

export function rememberGeneratedHtml(traceId: string, html: string, version: number): void {
  if (!traceId || !html) return;
  lastGeneratedHtmlByTrace.set(traceId, { html, version });
}

export function getRememberedGeneratedHtml(traceId: string): { html: string; version: number } | null {
  return lastGeneratedHtmlByTrace.get(traceId) ?? null;
}

export function clearRememberedGeneratedHtml(): void {
  lastGeneratedHtmlByTrace.clear();
}

export async function probeLocalAgentHealth(
  endpoint: string = DEFAULT_LOCAL_AGENT_ENDPOINT,
  timeoutMs: number = 1200,
): Promise<LocalAgentHealth | null> {
  const base = endpoint.replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}/api/agent/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<LocalAgentHealth>;
    if (!data || data.ok !== true) return null;
    return {
      ok: true,
      configured: Boolean(data.configured),
      model: typeof data.model === 'string' ? data.model : undefined,
      adapterId: typeof data.adapterId === 'string' ? data.adapterId : LOCAL_DEEPSEEK_ADAPTER_ID,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function postAgentJson<T>(
  url: string,
  payload: unknown,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    let data: Record<string, unknown> | null = null;
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      data = null;
    }
    if (!res.ok || !data || data.ok === false) {
      const msg =
        (data && typeof data.error === 'string' && data.error.trim()) ||
        '智能创作助手暂时有点忙，原来的作品和想法都保留好啦，再试一次吧！';
      throw new Error(msg);
    }
    return data as unknown as T;
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('这次作品画面比较丰富，等待超时了，请再点一次重试吧！');
    }
    if (err instanceof Error) throw err;
    throw new Error('连接创作助手遇到了一点小波动，请稍后再试一次吧！');
  } finally {
    window.clearTimeout(timer);
  }
}

export function createRemoteAgentAdapter(
  options: RemoteAgentAdapterOptions = {},
): AgentGenerationAdapter {
  const base = (options.endpoint || DEFAULT_LOCAL_AGENT_ENDPOINT).replace(/\/+$/, '');
  const id = options.id?.trim() || LOCAL_DEEPSEEK_ADAPTER_ID;
  const label = options.label?.trim() || 'DeepSeek 本地实测代理';
  const timeoutMs = typeof options.timeoutMs === 'number' && options.timeoutMs > 0 ? options.timeoutMs : 185000;

  return {
    id,
    label,
    kind: 'remote',

    async generateInitial(trace: PromptTraceRecord): Promise<AgentGenerationResult> {
      const result = await postAgentJson<AgentGenerationResult>(
        `${base}/api/agent/generate`,
        { trace },
        timeoutMs,
      );
      if (result.html) {
        rememberGeneratedHtml(trace.id, result.html, result.version || 1);
      }
      return result;
    },

    async refineWithAgent(
      trace: PromptTraceRecord,
      instruction: string,
    ): Promise<AgentGenerationResult> {
      const prev = getRememberedGeneratedHtml(trace.id);
      const prevVersion = prev?.version ?? 1;
      const result = await postAgentJson<AgentGenerationResult>(
        `${base}/api/agent/refine`,
        {
          trace,
          previousHtml: prev?.html ?? '',
          instruction,
          version: prevVersion,
        },
        timeoutMs,
      );
      if (result.html) {
        rememberGeneratedHtml(trace.id, result.html, result.version || prevVersion + 1);
      }
      return result;
    },
  };
}
