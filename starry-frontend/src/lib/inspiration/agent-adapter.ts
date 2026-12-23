/**
 * 可插拔 Agent 生成适配器接口（纯逻辑层，不碰 DOM / CSS / 页面组件）。
 *
 * 默认提供静态 Mock 适配器 createStaticMockAgentAdapter，供静态样板与单测闭环；
 * 后续接入真实 API 或 OAuth Agent 时，实现 AgentGenerationAdapter 并通过
 * registerAgentAdapter 注册、getAgentAdapter 取用即可，调用方无需改动。
 */
import type { PromptTraceRecord } from './prompt-trace';

/** 默认静态 Mock 适配器 id。 */
export const DEFAULT_AGENT_ADAPTER_ID = 'static-mock';

/** 一次生成/微调的统一返回结果（Mock 与真实适配器共用）。 */
export interface AgentGenerationResult {
  /** 实际处理本次请求的适配器 id。 */
  readonly adapterId: string;
  /** 作品版本号：初稿为 1，每追加一次微调 +1。 */
  readonly version: number;
  /** 本次提交的基础提示词快照（与 PromptTraceRecord.prompt 一致）。 */
  readonly prompt: string;
  /** 本次微调要求；初稿为 null。 */
  readonly instruction: string | null;
  /** 面向儿童可读的作品标题。 */
  readonly title: string;
  /** 可离线打开的单文件 HTML 产物（Mock 为静态占位页面）。 */
  readonly html: string;
  /** 面向儿童可读的中文状态说明，不泄露 CoT / 代码流 / 内部路径。 */
  readonly summary: string;
  /** ISO 时间字符串。 */
  readonly createdAt: string;
  /** 适配器附加的只读元信息（可选）。 */
  readonly meta?: Readonly<Record<string, unknown>>;
}

/** 可插拔 Agent 生成适配器契约。 */
export interface AgentGenerationAdapter {
  /** 全局唯一适配器 id，如 'static-mock' 或 'starry-harness-oauth'。 */
  readonly id: string;
  /** 可选展示名（仅开发/配置侧使用，不上屏展示给学生）。 */
  readonly label?: string;
  /** 可选的适配器类别：mock / remote / 自定义。 */
  readonly kind?: 'mock' | 'remote' | (string & {});
  /** 根据完整问答轨迹生成第 1 版初稿。 */
  generateInitial(trace: PromptTraceRecord): Promise<AgentGenerationResult>;
  /** 在已有轨迹基础上按学生的一句中文要求做局部微调。 */
  refineWithAgent(trace: PromptTraceRecord, instruction: string): Promise<AgentGenerationResult>;
}

export interface StaticMockAgentAdapterOptions {
  /** 自定义适配器 id，默认 'static-mock'。 */
  id?: string;
  /** 自定义展示名，默认 '静态 Mock 适配器'。 */
  label?: string;
  /** 注入时钟（测试可固定时间），返回 ISO 时间字符串。 */
  now?: () => string;
}

export interface RegisterAgentAdapterOptions {
  /** 是否允许替换同 id 的已注册适配器，默认 false。 */
  replace?: boolean;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function assertTrace(trace: PromptTraceRecord): void {
  if (!trace || typeof trace !== 'object' || Array.isArray(trace)) {
    throw new TypeError('AgentGenerationAdapter 需要有效的 PromptTraceRecord。');
  }
  if (typeof trace.prompt !== 'string' || trace.prompt.trim() === '') {
    throw new TypeError('PromptTraceRecord.prompt 不能为空。');
  }
}

function resolveTraceTitle(trace: PromptTraceRecord): string {
  const fields = trace.fields && typeof trace.fields === 'object' ? trace.fields : undefined;
  const world = typeof fields?.world === 'string' ? fields.world.trim() : '';
  if (world) return world;
  const nickname = typeof fields?.nickname === 'string' ? fields.nickname.trim() : '';
  return `${nickname || '小小创作者'}的个人 AI 空间`;
}

function buildStaticMockHtml(params: {
  trace: PromptTraceRecord;
  version: number;
  instruction: string | null;
  title: string;
  summary: string;
}): string {
  const { trace, version, instruction, title, summary } = params;
  const fields = trace.fields && typeof trace.fields === 'object' ? trace.fields : undefined;
  const idea = typeof fields?.idea === 'string' && fields.idea.trim() !== '' ? fields.idea : '一个等待一起完成的奇妙世界';
  const plays =
    Array.isArray(fields?.plays) && fields.plays.length > 0 ? fields.plays.join('、') : '自由探索';
  const refinementBlock = instruction
    ? `<section data-role="refinement"><h2>本次修改</h2><p>${escapeHtml(instruction)}</p></section>`
    : '';
  return (
    '<!doctype html>\n' +
    '<html lang="zh-CN">\n' +
    '<head>\n' +
    '  <meta charset="utf-8">\n' +
    `  <title>${escapeHtml(title)}</title>\n` +
    '</head>\n' +
    `<body data-starry-mock="${escapeHtml(trace.id || '')
      .slice(0, 64)
      .replace(/[^a-zA-Z0-9_-]/g, '-')}">\n` +
    `  <main data-version="${version}">\n` +
    `    <h1>${escapeHtml(title)}</h1>\n` +
    `    <p data-role="summary">${escapeHtml(summary)}</p>\n` +
    `    <section data-role="idea"><h2>我想象的世界</h2><p>${escapeHtml(idea)}</p></section>\n` +
    `    <section data-role="plays"><h2>我想体验的玩法</h2><p>${escapeHtml(plays)}</p></section>\n` +
    (refinementBlock ? `    ${refinementBlock}\n` : '') +
    '  </main>\n' +
    '</body>\n' +
    '</html>'
  );
}

/**
 * 创建默认的静态 Mock 适配器：不联网、不读写 DOM，结果完全由轨迹内容决定。
 * 相同轨迹 + 相同注入时钟得到相同结果；不修改传入的 trace。
 */
export function createStaticMockAgentAdapter(
  options: StaticMockAgentAdapterOptions = {},
): AgentGenerationAdapter {
  const id =
    typeof options.id === 'string' && options.id.trim() !== ''
      ? options.id.trim()
      : DEFAULT_AGENT_ADAPTER_ID;
  const label =
    typeof options.label === 'string' && options.label.trim() !== ''
      ? options.label
      : '静态 Mock 适配器';
  const now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();

  const timestamp = (): string => {
    const value = now();
    return typeof value === 'string' && value.trim() !== '' ? value : new Date().toISOString();
  };

  return {
    id,
    label,
    kind: 'mock',

    async generateInitial(trace: PromptTraceRecord): Promise<AgentGenerationResult> {
      assertTrace(trace);
      const version = 1;
      const title = resolveTraceTitle(trace);
      const summary = `已为《${title}》生成第 ${version} 版初稿，可以继续告诉我想怎么改。`;
      return {
        adapterId: id,
        version,
        prompt: trace.prompt,
        instruction: null,
        title,
        html: buildStaticMockHtml({ trace, version, instruction: null, title, summary }),
        summary,
        createdAt: timestamp(),
        meta: { mock: true },
      };
    },

    async refineWithAgent(
      trace: PromptTraceRecord,
      instruction: string,
    ): Promise<AgentGenerationResult> {
      assertTrace(trace);
      if (typeof instruction !== 'string' || instruction.trim() === '') {
        throw new TypeError('refineWithAgent 需要非空的修改要求 instruction。');
      }
      const normalizedInstruction = instruction.trim();
      const refinementCount = Array.isArray(trace.refinements) ? trace.refinements.length : 0;
      const version = refinementCount + 2;
      const title = resolveTraceTitle(trace);
      const summary = `已按你的要求更新《${title}》为第 ${version} 版，上一版仍然保留。`;
      return {
        adapterId: id,
        version,
        prompt: trace.prompt,
        instruction: normalizedInstruction,
        title,
        html: buildStaticMockHtml({
          trace,
          version,
          instruction: normalizedInstruction,
          title,
          summary,
        }),
        summary,
        createdAt: timestamp(),
        meta: { mock: true, refinementCount },
      };
    },
  };
}

function validateAdapter(adapter: AgentGenerationAdapter): void {
  if (!adapter || typeof adapter !== 'object') {
    throw new TypeError('registerAgentAdapter 需要适配器对象。');
  }
  if (typeof adapter.id !== 'string' || adapter.id.trim() === '') {
    throw new TypeError('AgentGenerationAdapter.id 必须是非空字符串。');
  }
  if (
    typeof adapter.generateInitial !== 'function' ||
    typeof adapter.refineWithAgent !== 'function'
  ) {
    throw new TypeError('AgentGenerationAdapter 必须实现 generateInitial 与 refineWithAgent。');
  }
}

const registeredAdapters = new Map<string, AgentGenerationAdapter>();
const defaultAgentAdapter = createStaticMockAgentAdapter();
registeredAdapters.set(defaultAgentAdapter.id, defaultAgentAdapter);

/**
 * 注册适配器（按适配器 id 唯一）。默认拒绝覆盖同 id 适配器；
 * 如需热替换（例如把 static-mock 替换成真实适配器）传 { replace: true }。
 */
export function registerAgentAdapter(
  adapter: AgentGenerationAdapter,
  options: RegisterAgentAdapterOptions = {},
): AgentGenerationAdapter {
  validateAdapter(adapter);
  const key = adapter.id.trim();
  if (registeredAdapters.has(key) && options.replace !== true) {
    throw new Error(`适配器 ${key} 已注册；如需替换请传入 { replace: true }。`);
  }
  registeredAdapters.set(key, adapter);
  return adapter;
}

/**
 * 获取已注册适配器。省略 id（或传空）返回默认静态 Mock 适配器；
 * 未知 id 抛出明确错误，避免静默切到错误的生成后端。
 */
export function getAgentAdapter(id?: string | null): AgentGenerationAdapter {
  const key =
    typeof id === 'string' && id.trim() !== '' ? id.trim() : DEFAULT_AGENT_ADAPTER_ID;
  const adapter = registeredAdapters.get(key);
  if (!adapter) {
    throw new Error(`未注册的 Agent 适配器：${key}。`);
  }
  return adapter;
}
