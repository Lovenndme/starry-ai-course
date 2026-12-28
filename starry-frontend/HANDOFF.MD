# 鹈鹕骑单车 SVG 动画

> 这是首页小蓝中间版生成的样例笔记，仅对应本目录的 `鹈鹕骑单车.html`。项目交接与最终验收见 `../04_归档记录/HANDOFF.MD`。后续不要把示例写入课程源码目录。

## 交付物

- `鹈鹕骑单车.html`：完全离线的单文件 SVG 2D 动画。
- 画面包含夕阳、云朵、海浪、道路、鹈鹕、单车、车轮辐条、链条、脚踏、前篮和前景植物。
- CSS keyframes 驱动骑行、轮子旋转、脚踏、翅膀、海浪、云朵与道路流动。
- 点击画面或按空格键可暂停 / 继续动画。

## 本次边界

- 按用户明确要求未执行浏览器测试、自动化测试或构建测试。
- 文件保持自包含，不依赖网络资源、框架或额外素材。

## 后续修改提示

- 修改单车位置时，保持两个车轮中心、车架、曲柄、腿部和阴影的相对关系。
- 修改车轮半径时，同时调整辐条终点、轮胎圆环、链条轮廓和脚踏旋转中心。
- 需要改变动画节奏时，优先同步 `.wheel-spin`、`.crank-spin`、`.leg-front`、`.leg-back` 的时长。

## 2026-12-28 · DeepSeek 401 令牌诊断与修复

- DeepSeek 失败的根因是启动网关继承了旧的通用 `DEEPSEEK_API_KEY`。上游 `/models` 和 `/responses` 均返回 401 `Invalid token`，与 ChatGPT 账号登录无关。
- 本机模式现在优先使用显式 `XIAOLAN_DEEPSEEK_API_KEY`，再使用 `STARRY_API_KEY` 和项目 `.env.local` 中配套的 DeepSeek 配置，避免旧通用环境变量覆盖网址与密钥。生产模式不读取项目 `.env.local`。
- `CodexClient` 和 `userError` 增加 provider 专属授权错误。DeepSeek 401 显示网关令牌无效，不再显示“小蓝的登录已失效”。
- 4181 重启后用真实 DeepSeek V4.1 Flash 1214 请求验证，返回 `DEEPSEEK_ISOLATION_OK`，状态为 completed，无登录失效提示。`npm run test:xiaolan` 75/75 通过，`npm run typecheck` 通过。
- 诊断过程中曾误把本机 `.env.local` 中的 DeepSeek 密钥打印到工具输出。该密钥应立即轮换，后续日志、文档和回复不得出现密钥值或可逆信息。外部令牌未来被撤销时仍需更新配置并重启网关。

## 2026-12-28 · 小蓝与桌面 Codex 的 CODEX_HOME 隔离

- 本机 ChatGPT 模式现在使用 `<XIAOLAN_DATA_DIR>/chatgpt/openai-codex-home`。启动时只把当前系统用户来源目录的 `auth.json` 原子同步到该目录，桌面 `~/.codex` 的会话索引、原生线程和历史不会再被小蓝写入。来源可用 `XIAOLAN_SOURCE_CODEX_HOME` 指定。
- 迁移脚本 `starry-frontend/scripts/migrate-xiaolan-codex-home.mjs` 在停网关后执行。此次已先做 SQLite 一致性备份 `C:/Users/lenovo/AppData/Local/.starry/xiaolan/backups/before-codex-home-isolation-20261228-003838.db`，再将 OpenAI 绑定聊天 `5930def4b1d29c0efadef99a805999410942a34f` 的 12 条正文补齐，清除 `native.openai`，并删除旧桌面线程 `01a2b845-8d2a-7011-a114-a1a42fc62733`。迁移正文快照保存在 `C:/Users/lenovo/AppData/Local/.starry/xiaolan/backups/openai-thread-migration-1798389538133.json`。
- DeepSeek 原有的 `chatgpt/codex-home` 保持独立，不参与 ChatGPT 会话迁移。现有 DeepSeek 网页聊天仍保留其绑定和正文。
- 新网关健康检查返回 200。真实 GPT 请求返回 `OPENAI_ISOLATION_OK`，真实 DeepSeek 请求返回 `DEEPSEEK_ISOLATION_OK`。独立目录已生成自己的 Codex 状态库，桌面默认 `C:/Users/lenovo/.codex/state_5.sqlite` 与小蓝新目录分开。
- 隔离解决的是新写入和旧共享线程的可见性。已删除的旧桌面线程不再出现在桌面活动历史，网页聊天保留可见正文。若要恢复旧桌面线程，只能从迁移前的备份或原生数据库恢复。

## 2026-12-28 · DeepSeek 工具失败熔断

- DeepSeek 在 Windows 上可能把大段文件补丁塞进单条 PowerShell `apply_patch` 命令。参数过长或补丁末行不完整时，模型会继续原样重发，形成“刚才有操作未成功，我接下来会运行命令并查看结果”的循环。
- 首页小蓝现在记录连续失败命令。相同命令允许一次修正，连续四条不同命令仍失败也会停止本轮，保留工作区草稿并提示用户检查失败原因。短问答不受该熔断影响。
- 真实验证中 `只回复 GUARD_OK，不要调用工具。` 使用 DeepSeek V4.1 Flash 1214 在约 1 秒内完成。长创作任务的慢点来自模型工具循环和超长命令，不是网关整体无响应。

## 2026-12-28 · Codex 工具调用过程回归

- 首页时间线按公开事件逐步刷新。运行中的批次显示 `正在执行 N 条命令`，下面显示当前动作摘要和四段从左到右的波浪动效。命令完成后批次变成 `已运行 N 条命令`，波浪自动移除，用户仍可逐层展开工作过程、具体 Shell 命令、输出和退出状态。
- 运行摘要只使用安全的动作分类。读取类命令显示 `读取工作区`，搜索类显示 `搜索文件`，写入类显示 `修改文件`，检查类显示 `运行检查`，完整命令仍保留在可展开详情中。
- `createCommandFailureGuard` 在服务端拦截重复失败。相同命令第二次失败或连续四条命令失败会抛出 `repeated_tool_failure`，保留当前草稿并向前端发送 `已停止重复重试` 和可见进度，避免无限套娃。
- 本轮新增代理级熔断测试。`npm run typecheck` 通过，`npm run test:xiaolan` 77/77 通过，`npm run build` 通过，`git diff --check` 通过。真实 Chrome 回归已观察到运行中摘要、波浪、完成态折叠、Shell 展开和 `WAVE_OK` 输出。

## 2026-12-28 · 运行摘要与真实失败熔断回归

- 运行中的动作摘要改为带进行时的短句，例如 `正在读取工作区`、`正在修改文件`、`正在运行检查` 和 `正在执行命令`。摘要文字增加从左向右的柔和扫光，五段波浪条按同一方向错峰起伏。减少动效时保留静态可读状态，强制颜色模式下不使用透明渐变文字。
- Chrome 真实验证使用 DeepSeek V4.1 Flash 1214。连续执行两次相同的 `cmd /c exit 1`，两次都在页面中显示为失败且退出码为 1，随后页面显示 `同一类命令连续失败，小蓝已停止重试`，没有第三次命令，失败详情仍可展开查看。
- 另一次真实延迟命令验证显示 `正在执行 1 条命令`、`正在执行命令` 和五段波浪，完成后波浪消失并返回 `WAVE_POLISH_OK`。本轮 `npm run build` 和 `git diff --check` 也通过，主包体积提示仍是项目既有提示。

## 2026-12-28 · 小蓝数据根目录迁移到用户目录

- 默认数据根目录已从 `%LOCALAPPDATA%\.starry\xiaolan` 改为 `%USERPROFILE%\.starry\xiaolan`，对应本机为 `C:\Users\lenovo\.starry\xiaolan`。代码仍支持显式 `XIAOLAN_DATA_DIR` 覆盖。
- 迁移前必须先停止 4181 网关，再复制 `chats.db`、`-wal`、`-shm`、媒体、工作区、运行日志和两套 Codex 状态库。此次新旧目录关键文件 SHA-256 一致，文件数量一致。
- 新目录下的 `chatgpt\chats.db`、`chatgpt\openai-codex-home`、`chatgpt\codex-home`、`chatgpt\media`、`chatgpt\work` 和 `chatgpt\runtime` 均已保留。旧 `C:\Users\lenovo\AppData\Local\.starry\xiaolan` 暂不删除，作为回滚副本。
- 重启后的 `/api/xiaolan/health` 返回 `ok=true`，工作区为新目录。`npm run test:xiaolan` 77/77 通过，`npm run typecheck` 通过。

## 2026-12-28 · 清理旧的小蓝数据目录

- 已确认新目录运行正常后删除旧目录 `C:\Users\lenovo\AppData\Local\.starry\xiaolan`。该路径当前不存在，`C:\Users\lenovo\.starry\xiaolan` 保持完整。
- 删除后 4181 网关健康检查仍返回 `ok=true`，工作区继续指向用户目录下的 `chatgpt\work`。后续回滚不能再依赖已删除的旧目录，需要使用独立备份。

## 2026-12-28 · 首页小蓝只显示本轮模型写出的进度

- 截图里的两句机械播报来自旧版 turn-progress.mjs。原鹈鹕任务的 17 条中途文字里，14 条由网关插入，只有 3 条逐字匹配原生模型消息。54 次命令请求里有 1 次在启动前被拒，页面实际记录了 53 次执行。旧数据仅在 snapshot 返回时过滤旧版固定句式，不要重写 SQLite 或原生会话。
- 只把公开 agentMessage 作为文字。GPT 有 commentary 和 final_answer，兼容网关可能没有 phase，要在下一次工具调用或回合结束时再归类。严禁把计数、错误、模型私有推理当作助手发言。曾试过另发摘要请求，重复提醒未写完且会把用户要求的次数当成实际结果，已移除。长任务通过同一轮工具回执提醒执行模型自行说明结果，提醒本身仅供模型使用。Max 长创作的第一条公开消息仍可能需要数分钟，页面显示实际等待时长。
- Windows PowerShell 转交补丁可能因命令行过长、UTF-8 或结束标记失败，退出码 0 也可能带明确补丁错误。检查实际诊断和目标路径，普通搜索无匹配不要直接视为致命错误。目录探测成功不能重置同目标失败计数。熔断必须发 turn/interrupt 并等待终态，断开 SSE 无法停止执行。实测两次相同失败后原生记录为 turn_aborted，后续命令未执行。
- 独立完全访问工作区的新 DeepSeek 线程可使用 write_output 按序创建作品，不覆盖旧文件。原线程仍以 Codex 保存的工具为准。写出部分 HTML 时不能只看模型自报完成，检查结束标记并保留未完成草稿。验证用隔离数据目录和独立 Chrome 会话，按实际监听端口找到进程，确认无活动任务或队列再重启首页网关。
- 复测中，提示 DeepSeek 在四段之后“单独发”进度可能导致提前结束，部分 HTML 被保留为草稿。改成在同一次响应中先说明具体变化并继续调用写入工具，五段复测写完 190 字节，中途文字与执行模型的公开消息逐字一致。不要额外起一个摘要模型，也不要把给模型的提醒渲染到网页。
- Windows 本地启动时 PATH 有时找不到 Codex。启动脚本在显式设置和 PATH 缺失时查找本机应用自带 CLI。回归时要验证一次实际模型调用，不能只看健康检查。2026-12-28 验收通过 90 项测试。DeepSeek Max 两次读同一缺失文件，中间查目录成功且第二次改变参数，三次工具调用后收到 turn_aborted，第四条标记命令未执行。
- 只读回放 27 轮有工具的对话，旧模板隐藏 21 条，保留 117 条工具记录。重启前后 54 个会话内容校验相同。对外只展示公开消息和已脱敏的操作状态，回复慢时保留真实等待计时。

## 2026-12-28 · 首页小蓝的灰色进度标题

- 桌面同题会话有 20 个公开短标题，截图上的 6 个都能逐一匹配。小蓝原会话的 50 个对应条目都没有公开摘要。用 GPT-6.3 Astra Max 和相同星图任务单独对照，省略摘要参数时有 0 个标题，自动摘要有 14 个。只看 turn_context.summary 或健康检查无法判定有没有真实标题，要检查实际摘要事件和页面。
- 在 GPT 的 turn/start 中指定 summary 为 auto。按 itemId 与 summaryIndex 接收 item/reasoning/summaryPartAdded 和 summaryTextDelta。第 0 段可能直接收到增量，同一个条目可能有多段。仅识别公开摘要首行完整的加粗短标题，过滤敏感信息。不要取原始 textDelta、item.content 或任意正文。当前 DeepSeek 兼容接口可能把长段文字放入摘要字段，保留真实状态即可。
- liveTitle 只保存在活动轮次。watch 重连仅恢复最新一条，收到工具、公开发言、结束或中断时及时清除。不要定时轮换文案，不要另起模型。展开最近命令仍可看明细与用时。标题无固定刷新周期，模型长时间不发新摘要时会保留上一条。
- 浏览器隔离实测，GPT 两个完成任务分别收到 45 和 10 个标题。刷新仍为同一轮，停止按钮触发原生 turn_aborted，结束后没有标题写入网页历史。DeepSeek Max 也完成了独立短请求。首页网关空闲重启前后的 55 个会话内容校验一致。
- 小蓝 95 项测试全部通过。项目全量 670 项通过，另有 1 项本机 PR10 检查按配置跳过。类型检查、构建、真实 CLI 加本机模拟上游验证通过。Windows 测试要按首页网关的方式定位 CLI，并对本机测试地址设置 NO_PROXY，避免系统代理把回环请求返回为 405。

## 2026-12-28 · DeepSeek 灰色标题真实回归

- 网关加载最终代码后，用真实 Chrome + DeepSeek V4.1 Flash 1214 发起只读任务。模型公开进度首行生成了 `核对进度标题链路`，页面把它显示为灰色动态标题，工具区同步显示 `已查看目录 1 次、已运行 2 条命令、2 次未成功`，没有使用固定的“已完成 x 项操作”模板。
- 失败命令没有无限套娃。模型根据两条路径不存在的实际结果停止猜测，最后公开说明缺少源码证据。完成态保留标题正文与失败详情，标题没有写入聊天历史。
- DOM 实测运行中的标题节点存在，`xl-command-sweep` 动画生效，页面横向宽度为 1280/1280，没有出现溢出。`npm run test:xiaolan` 98/98 通过，`npm run typecheck` 通过，`npm run build` 通过。构建仍有项目既有的大包体积提示。
- DeepSeek 不一定每个短请求都发出公开摘要。没有摘要时页面保持空标题，收到普通公开摘要时才按首句生成标题，这是模型事件驱动的结果，不回退到写死套话。

## 2026-12-28 · 权限按钮文案与图标收敛

- 首页小蓝输入框的当前权限按钮改为只显示“完全访问”，移除盾牌图标和下拉箭头，按钮仍保留点击切换权限模式的行为。
- 同步移除小屏下隐藏唯一权限文字的旧规则，避免删除图标后按钮在窄屏变成空白。
- `npm run typecheck`、`npm run test:xiaolan`（98/98）和 `npm run build` 已通过。构建仍有项目原有的大包体积提示。
