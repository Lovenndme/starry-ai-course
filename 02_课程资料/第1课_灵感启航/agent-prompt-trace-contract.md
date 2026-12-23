# 灵感启航：提示词问答轨迹与 Agent 适配契约

基线：`3cbb590`。本契约覆盖「灵感启航」从 5 轮问答到提示词留痕、本地保存、初稿生成、自由微调直到档案落盘的纯逻辑层与前后端接口边界。实现不触碰页面组件、DOM、CSS 或任何已有交互入口。

## 前端：无新增页面控件

- **无新增页面控件、无新文案、无布局变化**。不新增按钮、输入框、表单、卡片、弹窗或提示条，不修改「灵感启航」现有页面结构、样式和交互流程；本层只提供纯逻辑函数、类型声明与可插拔适配器，由现有流程在既有节点调用。
- **提示词与留痕只作数据传递**。`PromptTraceRecord.prompt` 和适配器返回的 `html` 是交给生成/预览流程的数据，不在聊天区以原始代码流、CoT、英文思考过程、内部路径/行号、路由策略或系统异常栈的形式展示。学生可见状态只使用现有儿童化中文文案；本层不新增解释性上屏文字。
- **存储不可用时静默降级**。浏览器禁用本地存储、隐私模式或配额不足导致 `getItem`/`setItem` 抛错时，自动退化为仅本次页面会话有效的内存态，不向学生抛错、不阻塞创作；刷新后该次未持久化的记录不再恢复。存储正常时写入 `starry_prompt_traces_v1`，跨刷新可回读。损坏的旧数据按空列表处理，不崩溃。
- **与现有提示词生成保持一致**。轨迹中的 `prompt` 必须与 `buildPrompt(fields, reference)` 逐字一致：不选参考案例走自由原创；未选玩法不出现独立 `0` 行或玩法行；缺昵称沿用现有 `PromptInputError`（`NICKNAME_REQUIRED` 等），由现有流程按原方式提示。本层不新增或改写任何学生端校验文案。
- **零外部依赖、零 DOM 依赖**。逻辑模块不读取 `document`、`window`、`localStorage` 全局对象，不注入样式，不发起网络请求；存储对象由调用方注入（通常是现有前端持有的 `window.localStorage`）。
- **范围边界**：只新增纯逻辑模块、TypeScript 类型、契约文档与测试；不改页面、不接真实模型、不触碰后端与部署配置。

## 后端 / 接口契约

### 1. 核心记录：`PromptTraceRecord`

`schema` 固定为 `starry-prompt-trace/v1`。所有时间均为 ISO 8601 字符串（如 `2026-12-18T08:00:00.000Z`），由调用方或适配器注入时钟生成。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `schema` | `'starry-prompt-trace/v1'` | 轨迹结构版本 |
| `id` | `string` | 轨迹唯一 id；未传入时自动生成，非空 |
| `createdAt` | `string` | 创建时间；创建后不变 |
| `updatedAt` | `string` | 最近一次创建/追加微调的时间 |
| `templateId` | `string \| null` | 灵感模板 id；缺省取 `reference.id`，无参考案例则为 `null` |
| `reference` | `PromptTraceReference \| null` | 参考案例 `{ id, name, arch, ref }`；`id` 可为 `null` 或非空字符串；`null` 表示自由原创 |
| `fields` | `PromptTraceFields` | 标准化后的固定 14 字段（见下表），始终 14 个键齐全 |
| `qaSteps` | `PromptTraceStep[]` | 5 轮问答留痕快照（见第 3 节） |
| `promptVersion` | `string` | 提示词版本，当前为 `第一课个人AI空间Skill-V1.0` |
| `promptEngine` | `{ name, id, revision }` | 提示词引擎标识，当前为 `{ name: '星启-第一课个人AI空间Skill-V1.0', id: 'starry-creator-studio', revision: 'RC5' }` |
| `prompt` | `string` | 由 `buildPrompt(fields, reference)` 生成的完整提示词，逐字一致 |
| `refinements` | `PromptTraceRefinement[]` | 微调记录，按追加顺序排列；初始为空数组 `[]` |
| `adapterId` | `string \| null` | 创建/最近使用的生成适配器标识；创建时未指定为 `null` |

**不可变约定**：标准化、创建轨迹、追加微调、存储读写均不修改调用方入参，返回对象与入参之间不共享可变引用；追加微调返回新轨迹，原轨迹保持不变。

### 2. 标准化 14 字段：`fields`

键顺序与 `options.json` 的 `fields` 一致，合起来覆盖全部 14 个字段，不重不漏。`normalizePromptFields(input)` 对任意输入只做标准化、不校验必填、不抛错；创建轨迹时由 `buildPrompt` 负责校验。

| 字段 | 类型 | 必填 | 标准化规则 | 所属问答轮次 |
| --- | --- | --- | --- | --- |
| `nickname` | `string` | 是 | 去首尾空白并截断至 24 字符；缺失时 `buildPrompt` 抛 `NICKNAME_REQUIRED` | 第 1 轮 `me` |
| `grade` | `string` | 否 | 原样字符串化，缺省 `''` | 第 1 轮 `me` |
| `hobbies` | `string[]` | 否 | 数组逐项字符串化并过滤空串；非数组字符串转单元素数组；缺省 `[]` | 第 2 轮 `interests` |
| `hobbiesExtra` | `string` | 否 | 去首尾空白并截断至 160 字符 | 第 2 轮 `interests` |
| `dream` | `string` | 否 | 去首尾空白并截断至 300 字符 | 第 2 轮 `interests` |
| `pet` | `string` | 否 | 去首尾空白并截断至 120 字符 | 第 2 轮 `interests` |
| `world` | `string` | 否 | 去首尾空白并截断至 45 字符 | 第 3 轮 `world` |
| `idea` | `string` | 否 | 去首尾空白并截断至 900 字符 | 第 3 轮 `world` |
| `architecture` | `string` | 否 | 缺省/`null`/空串归一为 `'auto'`；非法枚举值由 `buildPrompt` 抛 `INVALID_ARCHITECTURE` | 第 4 轮 `visual` |
| `style` | `string` | 否 | 原样字符串化，缺省 `''` | 第 4 轮 `visual` |
| `colors` | `string[]` | 否 | 同 `hobbies` 的数组标准化 | 第 4 轮 `visual` |
| `colorsExtra` | `string` | 否 | 去首尾空白并截断至 160 字符（与 `prompt-builder` 的 `PROMPT_LIMITS.colorsExtra` 一致） | 第 4 轮 `visual` |
| `plays` | `string[]` | 否 | 仅保留非空字符串；未选、`null`、空串、空数组均归一为 `[]`，且提示词中不出现玩法行 | 第 5 轮 `play` |
| `extra` | `string` | 否 | 去首尾空白并截断至 500 字符 | 第 5 轮 `play` |

补充规则：

- 参考案例 `reference` 必须是同时含非空字符串 `name`、`arch`、`ref` 的对象，否则 `buildPrompt` 抛 `INVALID_REFERENCE`。
- 无参考案例时提示词含 `- 不选固定案例，根据我的想象进行自由原创。`，不含 `- 参考案例：` 行。
- 有参考案例时提示词含 `- 参考案例：${name}（${arch}）。参考它的体验方向：${ref}。`。

### 3. 5 轮问答：`qaSteps`

固定 5 轮，顺序不可变；每轮记录本轮字段的标准答案快照与填写状态。`answers` 中的数组是独立拷贝；`filledKeys` 为非空字符串/非空数组字段；`emptyKeys = fieldKeys - filledKeys`；`isComplete` 只检查本轮内 `required: true` 的字段是否已填（即第 1 轮要求 `nickname` 已填；第 2–5 轮无必填字段，恒为 `true`）。

| 轮次 | `id` | 标题 `title` | 覆盖字段 `fieldKeys` | 固定提问 `question` |
| --- | --- | --- | --- | --- |
| 1 | `me` | 认识你 | `nickname`, `grade` | 你好呀！先告诉我你的昵称和年级吧。 |
| 2 | `interests` | 兴趣与梦想 | `hobbies`, `hobbiesExtra`, `dream`, `pet` | 你平时喜欢做什么？有什么梦想，想带哪位好伙伴一起冒险？ |
| 3 | `world` | 想象世界 | `world`, `idea` | 你想创造一个怎样的世界？里面有什么地方、角色和故事？ |
| 4 | `visual` | 世界的样子 | `architecture`, `style`, `colors`, `colorsExtra` | 你希望这个世界是什么形式、什么画风、有哪些颜色？ |
| 5 | `play` | 玩法与修改 | `plays`, `extra` | 你想在里面体验什么玩法？还有什么其他创意或修改？ |

每个 `qaSteps` 条目结构：

```ts
interface PromptTraceStep {
  round: 1 | 2 | 3 | 4 | 5;
  id: 'me' | 'interests' | 'world' | 'visual' | 'play';
  title: string;
  question: string;
  fieldKeys: string[];
  answers: Partial<PromptTraceFields>;
  filledKeys: string[];
  emptyKeys: string[];
  isComplete: boolean;
}
```

### 4. 微调记录：`PromptTraceRefinement`

`appendRefinementToTrace(trace, refinement)` 校验 `instruction` 去首尾空白后非空（否则 `TypeError`），深拷贝追加以下条目并返回新轨迹；原轨迹与入参均不被修改。`updatedAt` 更新为本次 `createdAt`。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `string` | 微调记录唯一 id；未传入时自动生成 |
| `index` | `number` | 从 1 递增的追加序号（`refinements.length` 追加后） |
| `instruction` | `string` | 学生本轮修改要求（已去首尾空白） |
| `prompt` | `string` | 本次提交的基础提示词快照；缺省沿用 `trace.prompt` |
| `adapterId` | `string \| null` | 处理本次微调的适配器；取值优先级：`refinement.adapterId` → `result.adapterId` → `trace.adapterId` |
| `result` | `unknown \| null` | 适配器返回结果快照（深拷贝保存）；未提供为 `null` |
| `createdAt` | `string` | 追加时间；可用 `refinement.createdAt` 注入 |

### 5. 完整 JSON 示例

```json
{
  "schema": "starry-prompt-trace/v1",
  "id": "trace-example-001",
  "createdAt": "2026-12-18T08:00:00.000Z",
  "updatedAt": "2026-12-18T08:05:00.000Z",
  "templateId": "hand",
  "reference": {
    "id": "hand",
    "name": "手绘奇妙世界",
    "arch": "A01",
    "ref": "手绘手账布局、创作贴纸和个人作品展示"
  },
  "fields": {
    "nickname": "小星",
    "grade": "小学三年级",
    "hobbies": ["画画", "看星星"],
    "hobbiesExtra": "研究恐龙",
    "dream": "成为宇宙探险家",
    "pet": "一只叫布丁的橙色小兔子",
    "world": "糖果星球",
    "idea": "会飞的糖果城堡\n还有热气球",
    "architecture": "A02",
    "style": "水彩",
    "colors": ["蓝色", "金色"],
    "colorsExtra": "银色",
    "plays": ["自由探索", "趣味小游戏"],
    "extra": "加一段音乐会"
  },
  "qaSteps": [
    {
      "round": 1,
      "id": "me",
      "title": "认识你",
      "question": "你好呀！先告诉我你的昵称和年级吧。",
      "fieldKeys": ["nickname", "grade"],
      "answers": { "nickname": "小星", "grade": "小学三年级" },
      "filledKeys": ["nickname", "grade"],
      "emptyKeys": [],
      "isComplete": true
    },
    {
      "round": 2,
      "id": "interests",
      "title": "兴趣与梦想",
      "question": "你平时喜欢做什么？有什么梦想，想带哪位好伙伴一起冒险？",
      "fieldKeys": ["hobbies", "hobbiesExtra", "dream", "pet"],
      "answers": {
        "hobbies": ["画画", "看星星"],
        "hobbiesExtra": "研究恐龙",
        "dream": "成为宇宙探险家",
        "pet": "一只叫布丁的橙色小兔子"
      },
      "filledKeys": ["hobbies", "hobbiesExtra", "dream", "pet"],
      "emptyKeys": [],
      "isComplete": true
    },
    {
      "round": 3,
      "id": "world",
      "title": "想象世界",
      "question": "你想创造一个怎样的世界？里面有什么地方、角色和故事？",
      "fieldKeys": ["world", "idea"],
      "answers": {
        "world": "糖果星球",
        "idea": "会飞的糖果城堡\n还有热气球"
      },
      "filledKeys": ["world", "idea"],
      "emptyKeys": [],
      "isComplete": true
    },
    {
      "round": 4,
      "id": "visual",
      "title": "世界的样子",
      "question": "你希望这个世界是什么形式、什么画风、有哪些颜色？",
      "fieldKeys": ["architecture", "style", "colors", "colorsExtra"],
      "answers": {
        "architecture": "A02",
        "style": "水彩",
        "colors": ["蓝色", "金色"],
        "colorsExtra": "银色"
      },
      "filledKeys": ["architecture", "style", "colors", "colorsExtra"],
      "emptyKeys": [],
      "isComplete": true
    },
    {
      "round": 5,
      "id": "play",
      "title": "玩法与修改",
      "question": "你想在里面体验什么玩法？还有什么其他创意或修改？",
      "fieldKeys": ["plays", "extra"],
      "answers": {
        "plays": ["自由探索", "趣味小游戏"],
        "extra": "加一段音乐会"
      },
      "filledKeys": ["plays", "extra"],
      "emptyKeys": [],
      "isComplete": true
    }
  ],
  "promptVersion": "第一课个人AI空间Skill-V1.0",
  "promptEngine": {
    "name": "星启-第一课个人AI空间Skill-V1.0",
    "id": "starry-creator-studio",
    "revision": "RC5"
  },
  "prompt": "【与 buildPrompt(fields, reference) 逐字一致的完整提示词】",
  "refinements": [
    {
      "id": "refine-example-001",
      "index": 1,
      "instruction": "加一个会唱歌的小机器人",
      "prompt": "【本轮提交的基础提示词，缺省等于 trace.prompt】",
      "adapterId": "static-mock",
      "result": {
        "adapterId": "static-mock",
        "version": 2,
        "prompt": "【同 trace.prompt】",
        "instruction": "加一个会唱歌的小机器人",
        "title": "糖果星球",
        "html": "<!doctype html>…",
        "summary": "已按你的要求更新《糖果星球》为第 2 版，上一版仍然保留。",
        "createdAt": "2026-12-18T08:05:00.000Z",
        "meta": { "mock": true, "refinementCount": 0 }
      },
      "createdAt": "2026-12-18T08:05:00.000Z"
    }
  ],
  "adapterId": "static-mock"
}
```

### 6. 本地存储契约

- **存储键**：`starry_prompt_traces_v1`；值为 `PromptTraceRecord[]` 的 JSON 字符串。读取到空值、非数组、损坏 JSON 时视为 `[]`；数组内缺少非空字符串 `id` 的条目被忽略。
- **读取接口**：由调用方注入仅含 `getItem(key)` / `setItem(key, value)` 的 storage（浏览器 `window.localStorage` 结构兼容）。注入对象不具备两个方法、或构造时 `getItem` 抛错，直接以内存态初始化。
- **内存态与降级**：`mode` 为 `'persistent'` 或 `'memory'`，`isPersistent` 为布尔只读属性。`save` 时 `setItem` 抛错则自动转为内存态并保留当前会话记录，不向调用方抛错；此后不再尝试写入 storage。调用方不得假设 `isPersistent` 始终为 `true`。
- **写接口语义**：
  - `save(trace)`：按 `trace.id` upsert（同 id 覆盖并保持原位置，新 id 追加到末尾），返回保存内容的深拷贝；入参缺少非空字符串 `id` 时抛 `TypeError`。深层字段统一深拷贝，调用方修改返回值不影响已保存内容。
  - `get(id)`：返回深拷贝；未找到或 `id` 为空返回 `null`。
  - `list()`：返回全部记录深拷贝，按插入/保存顺序。
  - `remove(id)`：删除指定记录并返回是否删除成功的布尔值；`id` 不存在返回 `false`。
  - `clear()`：清空全部记录并返回被清空的条数。
- **跨刷新回读**：重新以同一 storage 创建 store 即可读回已存记录；存储格式只包含上一节完整 `PromptTraceRecord`，不含 auth token、内部异常或 CoT。

### 7. Agent 适配器接口

`agent-adapter.ts` 导出以下 TypeScript 契约（无运行时外部依赖）：

```ts
export interface AgentGenerationResult {
  readonly adapterId: string;
  readonly version: number;
  readonly prompt: string;
  readonly instruction: string | null;
  readonly title: string;
  readonly html: string;
  readonly summary: string;
  readonly createdAt: string;
  readonly meta?: Readonly<Record<string, unknown>>;
}

export interface AgentGenerationAdapter {
  readonly id: string;
  readonly label?: string;
  readonly kind?: 'mock' | 'remote' | (string & {});
  generateInitial(trace: PromptTraceRecord): Promise<AgentGenerationResult>;
  refineWithAgent(trace: PromptTraceRecord, instruction: string): Promise<AgentGenerationResult>;
}
```

结果字段语义：

- `adapterId`：实际处理本次生成的适配器 id，应与注册 id 一致。
- `version`：初稿为 `1`，每追加一次微调递增 `1`（`refinements.length + 2`）。
- `prompt`：本次生成使用的基础提示词快照，等于 `trace.prompt`。
- `instruction`：本轮回传的修改要求（已去首尾空白）；初稿为 `null`。
- `title` / `summary`：面向儿童可读的中文标题和状态说明；`summary` 不得含 CoT、代码流、内部路径或系统错误栈。
- `html`：该版本的完整单文件 HTML 产物；Mock 为静态占位页。
- `createdAt`：ISO 时间字符串。
- `meta`：可选只读扩展元信息，不参与渲染契约。

注册表导出的函数与常量：

- `DEFAULT_AGENT_ADAPTER_ID = 'static-mock'`。
- `createStaticMockAgentAdapter(options?)`：构造静态 Mock 适配器。`options` 支持 `{ id?: string; label?: string; now?: () => string }`，便于测试注入固定时钟；缺省 id 为 `static-mock`。
- `registerAgentAdapter(adapter, options?)`：校验 `id` 为非空字符串且同时实现 `generateInitial` 与 `refineWithAgent`，否则抛 `TypeError`。按 `id` 唯一注册；重复注册默认抛 `Error`，仅 `{ replace: true }` 时替换并返回适配器。
- `getAgentAdapter(id?)`：省略、`null` 或空白 id 返回已注册的默认静态 Mock 适配器；显式 id 返回对应适配器；未知 id 抛 `Error`，不静默回退到 Mock。
- 调用方应在每次请求时显式 `await` 两个异步方法，并仅使用返回结果；不要依赖适配器内部状态。

### 8. 静态 Mock 适配器行为（开发/离线样板）

`static-mock` 在模块加载时注册为默认适配器；`createStaticMockAgentAdapter` 可再创建独立实例。它不联网、不读写 DOM、不调用模型，相同轨迹 + 相同注入时钟得到相同结果，且不修改 `trace`。

- `generateInitial(trace)`：异步返回 `version: 1`、`instruction: null`、`prompt: trace.prompt`；标题取 `fields.world` 去空白，为空时取 `${nickname || '小小创作者'}的个人 AI 空间`；`summary` 为 `已为《标题》生成第 1 版初稿，可以继续告诉我想怎么改。`；`html` 为静态单文件占位页（包含标题、摘要、想象的世界、玩法列表），所有用户输入做 HTML 转义，不含 `<script>`；`meta: { mock: true }`。
- `refineWithAgent(trace, instruction)`：`instruction` 去空白后为空抛 `TypeError`；否则返回 `version: refinements.length + 2`、`instruction` 去空白值、`prompt: trace.prompt`、标题规则同上、`summary` 为 `已按你的要求更新《标题》为第 N 版，上一版仍然保留。`；`html` 在占位页中追加转义后的本次修改说明；`meta: { mock: true, refinementCount }`。
- 对无效 `trace`（非对象或 `prompt` 为空）的调用以 rejected Promise 抛 `TypeError`。
- 校验失败、网络失败或适配器内部错误时，调用方不应把错误结果追加进 `refinements`；保留上一版轨迹并在现有流程内以儿童可读中文提示重试，不展示原始异常栈。

### 9. 接入真实 API / OAuth Agent 的替换路径

当前交付只包含静态 Mock 适配器和调用方约定，真实模型/后端实现由搭档按本节契约完成，不在本次改动范围内。

1. **实现真实适配器**：在前端创建一个实现 `AgentGenerationAdapter` 的对象（例如 `id: 'starry-harness-oauth'`、`kind: 'remote'`），`generateInitial` / `refineWithAgent` 内调用真实后端接口并返回符合 `AgentGenerationResult` 的对象。适配器可用自己的 id 直接替换 `static-mock`，调用方代码无需修改。
2. **鉴权与敏感信息边界**：OAuth access token 由前端现有鉴权层或代理层持有，仅在发请求时放入 `Authorization: Bearer <token>` 等请求头，**不写入 `PromptTraceRecord`、`fields`、`refinements.result` 或 `starry_prompt_traces_v1`**。适配器可注入 token provider 或本地凭据管理，但契约不定义凭据字段；token 过期/未登录时适配器应 reject，由现有流程引导登录或重试，不把凭据或原始错误写进轨迹。后端不应要求或接收未标准化的原始敏感信息，仅接收完成创作所需的 `fields` / `reference` / `prompt` / `instruction` / `version`。
3. **注册与取用**：在应用启动/登录完成后调用 `registerAgentAdapter(realAdapter)`（若沿用 `static-mock` 这个 id 则传 `{ replace: true }`），之后用 `getAgentAdapter(realAdapter.id)` 取用；默认开发、离线样板和单测仍可使用 `getAgentAdapter()` 的静态 Mock。
4. **建议的后端接口形状**（具体路径、鉴权中间件和编排由后端实现方确定，前端只依赖适配器接口）：
   - 请求：`{ mode: 'initial' | 'refine', adapterId, prompt, fields, reference, refinements?, instruction?, version }`；`refine` 时 `instruction` 必填且非空。
   - 响应：与 `AgentGenerationResult` 对齐的 `{ adapterId, version, prompt, instruction, title, html, summary, createdAt, meta? }`，或由适配器把后端的等价响应映射成该结构。
   - 后端返回给前端的内容不得包含 CoT、模型内部思考过程、原始工具调用日志或系统异常栈；`summary` 与错误信息必须是可直接面向儿童的中文文案，`html` 为完整可离线打开的单文件产物。
5. **调用闭环与失败回退**：
   - 初稿：`createPromptTraceRecord(fields, { reference })` → `adapter.generateInitial(trace)` → 用 `{ prompt: result.prompt, adapterId: result.adapterId, result, createdAt: result.createdAt }` 调 `appendRefinementToTrace` 记录本轮产物（或由业务将初稿结果单独保存）→ `store.save(trace)`。
   - 微调：`adapter.refineWithAgent(trace, instruction)` → 成功后才 `appendRefinementToTrace(trace, { instruction, prompt: result.prompt, adapterId: result.adapterId, result, createdAt: result.createdAt })` → `store.save(nextTrace)`。
   - 失败/超时：适配器 reject 或校验失败时不得追加 `refinements`、不得覆盖旧版本；用户可重试，旧轨迹、旧产物和档案仍可读取。版本号以成功返回的 `result.version` 为准，后端/适配器负责保证同一轨迹的版本单调递增；同一轨迹同一时刻只允许一个进行中的生成请求，避免竞态覆盖。
6. **后端持久化可选扩展**：前端本地存储键固定为 `starry_prompt_traces_v1`；如后端需要跨设备同步创作档案，可另约接口按 `trace.id` 存取同一 `PromptTraceRecord` JSON，不回写前端存储键名，也不改变本契约的字段语义。

### 10. 契约验证

- 单测：`node --test starry-frontend/tests/prompt-trace.test.mjs`，覆盖 14 字段与 5 轮映射、`buildPrompt` 逐字对齐、自由原创、缺昵称校验、未选玩法干净输出、`refinements` 不可变追加、storage 抛错降级与回读、Mock 闭环和适配器注册替换。
- 类型检查：`cd starry-frontend && npm run typecheck`（`tsc --noEmit`）。
