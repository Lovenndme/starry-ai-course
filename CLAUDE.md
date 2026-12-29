# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 这是什么

面向青少年的 AI 课程「Starry 星启」：网站代码、课程资料、样片和绘本。由 2026-12-22 的周成果归档包（主干 `main@4a2e1de` 的快照）整理而来，不是上线发布包。唯一持续开发的代码在 `starry-frontend/`，其余目录是定稿件，内容和入口见 `README.md`。

容易弄错的边界：

- 第 1–3 课有互动 PPT 和动手创作，第 4、5 课只有讲授稿。`Starry-01至09-完整组合版.html` 里的「01–09」是页面编号，不是课次。
- `02_课程资料/第1课_灵感启航/设计定稿对照/` 只是设计对照，正式实现在第 1 课课件里。
- `03_样片与绘本/` 是人工制作的，`02_课程资料/第3课_造梦片场/交互原型/` 不接后端，都不能当作自动生图、自动动画已经打通的证据。
- 仓库是公开的。`04_归档记录/` 和 `02_课程资料/第1课_灵感启航/内部审阅包/` 是内部材料，只留在本机，由 `.gitignore` 挡着，不要传上去。
- `04_归档记录/文件清单-SHA256.md` 记的是整理前 548 个文件的旧路径和哈希，只作历史记录，以后改文件不用再对它。新旧位置见同目录的 `新旧位置对照.md`。

## 常用命令

在 `starry-frontend/` 下执行。仓库不带 `node_modules`，先跑 `npm ci`。

```bash
npm run dev             # Vite 开发服务
npm run typecheck       # tsc --noEmit，只覆盖 src/
npm run build           # 先重建 legacy-01-06.html，再 vite build
npm run bundle:single   # build 后打包离线单文件到 docs/pipeline/preview/
npm run build:legacy    # 只重建 04–06 课堂页

node --test tests/*.test.mjs                    # 全部测试（没有 npm test 脚本）
node --test tests/picturebook-core.test.mjs     # 单个文件
node --test --test-name-pattern="deriveStudioStage" tests/picturebook-studio-flow.test.mjs  # 单个用例

node scripts/deepseek-test-server.mjs           # 本机 AI 代理，127.0.0.1:4180
node ../.claude/skills/starry-loop/scripts/loop.mjs      # 用真 AI 把第 2 课 → 第 3 课的闭环走一遍；后面写 key 只查 Key 通不通，写一句故事就照那个故事走
node ../.claude/skills/starry-loop/scripts/exam.mjs      # 用真 AI 写八本没见过的书拍出来，看纸偶、布景、字幕对不对；写 again <文件夹> 不问 AI，比改规则前后的画面

bash scripts/lesson3-art/make.sh <空文件夹>      # 重做第 3 课的角色素材包，要有 Python 3、numpy、Pillow
bash scripts/lesson3-art/cutter/make.sh <空文件夹>  # 重做第 3 课自动剪刀的素材包，要能上网，要有 Python 3.10 以上
node scripts/lesson3-art/films.mjs <案例视频文件夹>  # 从资源包的 1080p 原片压出第 3 课的八部片子，要有 ffmpeg
```

- 动到第 2、3 课的衔接、片场、小蓝的后台和提示词、纸偶、布景、字幕、自动剪，或者换了 Key，先用技能 `starry-loop`（`.claude/skills/starry-loop/`）：里面有联调脚本和踩坑记录，改完也用它验一遍，新踩的坑补进去。
- 没有配置 lint。
- 测试直接 import `.ts` 源文件，靠 Node 自带的类型剥离运行（Node 24 上验证通过）。所以被测试引用的模块，相对导入要写全扩展名（`./types.ts`），导入 JSON 要带 `with { type: 'json' }`。
- `picturebook-mcp` 里有 1 个用例在没装本机生图服务时会跳过，属于正常情况。

只看离线预览：双击或用静态服务器打开 `01_离线预览/`，首页是 `Starry-01至09-完整组合版.html`。

## 前端架构

### 两套页面拼在一起

`src/App.tsx` 是按 hash 分发的总路由，没有用路由库：

- `#1` 身份、`#2` 航线、`#3` 第 1 课详情、`#lesson2` / `#lesson2-studio` 第 2 课、`#lesson3` / `#lesson3-studio` 第 3 课（`?draft=` 带着第 2 课的书开拍，`?film=` 打开存过的片子）、`#create`、`#achievements`、`#profile`：React 页面。
- `#4` / `#5` / `#6` 第 1 课课堂：一个常驻的 iframe（离开时只隐藏、不卸载），加载 `public/legacy-01-06.html`。

**`public/legacy-01-06.html` 是生成物，不要手改**，下次 build 会被覆盖。它由 `scripts/build-legacy-01-06.cjs` 读取只读原稿 `设计原稿/前端示例新/源文件/`，再经 `scripts/classroom-redesign-patch.cjs` 按字符串锚点打补丁生成。改第 1 课课堂要改这两个脚本；不改原稿。

### 页面之间靠 postMessage 通信

- React ↔ 课堂 iframe：消息名为 `starry:*`，如 `set-hash`、`hydrate-theme`、`agent-request` / `agent-response`、`lesson1-saved`。React 侧在 `App.tsx`，iframe 侧在 `classroom-redesign-patch.cjs`，改一个消息两边都要改。
- 课件 ↔ 宿主：消息名为 `starry-ppt-complete`、`starry-ppt-pause`、`starry-lesson2-context`。第 1 课课件嵌在课堂 iframe 里，第 2、3 课课件嵌在 `PicturebookStudioPage.tsx`、`AnimationStudioPage.tsx` 里。

### 互动课件

`public/courseware/lessonN-ppt.html` 是不经 Vite 编译的静态页，共用 `shared/deck-engine.{js,css}`。引擎必须保持普通 `<script>` + IIFE，不能用 ES module，否则 `file://` 双击打不开。改引擎会同时影响三课。`shared/starry-{stage,sound,puppets}.js` 是第 3 课的放映引擎，课件、片场和学生带走的网页用的是同一份。交互规则的依据是 `02_课程资料/第N课_*/第N课_交互式PPT逻辑与状态机规格.md`。

### AI 生成

- **第 1 课个人空间**：`src/lib/inspiration/`。适配器可插拔，`App.tsx` 先探测本机代理，不可用就退回静态 mock。提示词留痕的数据契约见 `02_课程资料/第1课_灵感启航/agent-prompt-trace-contract.md`。
- **第 2 课绘本**：`src/lib/picturebook/`。`studioFlow.ts` 是纯状态机，`agent.ts` 调代理，`storage.ts` 用 IndexedDB 存全文、localStorage 存目录，`renderer.ts` 输出可离线打开的单文件 HTML。
- **第 3 课动画**：`src/lib/animation/`。AI 只写剧本（JSON），画面由放映引擎照剧本当场演，不生成视频。剧本规则在 `film-{vocabulary,director,script,revise}.mjs`，浏览器和代理共用，只从 `film-script.mjs` 导入；连不上 AI 时由 `film-director.mjs` 按固定规则排。学生有插画的书一进片场就自动把角色剪下来：`cutter.ts` 开后台线程（`cutter.worker.ts`），`nets.ts` 算两个小网络，`spotter.ts` 找角色，`casting.ts` 认人，`mending.ts` 补剪漏的，`backdrop.ts` 补洞、接宽背景，全在浏览器里算。没有插画的书由纸偶来演：剪成什么样、每一页谁在、在哪儿、什么时辰，是小蓝写书时从三张单子里挑的（`deepseek-picturebook-utils.mjs` 的 `PUPPET_SHAPES`、`SCENE_PLACES`、`SCENE_TIMES`；角色上 `being` 是它照实写的「本来是什么」，`puppet` 是剪法，`alike` 是单子上没有他时它挑的那个最像的词），`books.ts` 的 `seenOn` 带进片场，没交代的由 `starry-puppets.js` 从字里猜；第 3 课按「第几个」认角色，所以角色表只往后面添，不插队、不换位置；一段里两页不在一处，演到一半换景（`film-script.mjs` 的 `halvesOf`、`turnOf`、`turnOver`）。剪纸台的画圈剪、点着剪在 `scissors.ts`、`snips.ts`。「改一改」「换个演法」「重新生成」的规则在 `takes.ts`；学生说一句改一段，AI 交回来以后由 `film-revise.mjs` 的 `keepPromise` 再对一遍，他点到的一定演。片场里的「改绘本」回第 2 课改书，改完再拍只有变了的段是新的，规则在 `rebook.ts`。流程、数据格式和取舍见 `02_课程资料/第3课_造梦片场/第3课_动手创作与动画剧本规格.md`。
- **代理**：`scripts/deepseek-test-server.mjs`，从环境变量或 `.env.local` 读 `DEEPSEEK_*`。环境变量优先，只有一个例外：环境里只有 Key、没有网址，就用 `.env.local` 里成套的那一份（电脑上给别的程序设的 Key，配不上这里的网址）。提示词在启动时读进来，改了 `scripts/` 或 `film-*.mjs` 要重启。连接中途断了会自动再试一次。API Key 只留在服务端。前端去哪找它由 `src/lib/agentAddress.ts` 决定：在自己电脑上（开发、双击离线版）固定是 `127.0.0.1:4180`，改 `PORT` 后前端连不上；网页放到服务器上，就找和网页同一个地址下的 `/api/`，要由服务器转给代理。
- 健康检查是 `/api/{agent,picturebook,animation}/health`，对应三节课。里面的 `configured` 只检查有没有 API Key；没填 `DEEPSEEK_BASE_URL` 时它仍显示 `true`，但生成会失败。
- **生图**：默认关闭，要设 `PICTUREBOOK_IMAGE_MCP_ENABLED=1`，并且依赖写死的 macOS 路径（`/opt/homebrew/bin/node` 等），在 Windows 上用不了。

`*.origin.mjs` 是提示词和模板隔离的原始逻辑。`src/lib/inspiration/` 下的两个从原页面抽出，正文要求与原页逐字一致，不要顺手改写；需要扩展时在外层模块里做。

### 离线单文件

`scripts/bundle-single-html.cjs` 把构建产物、课堂页和 16 套灵感模板内联进一个 HTML，通过 `window.__STARRY_*__` 全局变量传给页面；`courseware/` 和 `picturebook/` 仍是旁边的目录，要一起分发。新增静态资源时，要同时确认 `npm run dev` 和离线单文件都能加载。前端源码里不能同时出现 `<!--` 和 `<script`，否则打包后整页白屏，要写成 `<!-{2}`（`tests/film-export.test.mjs` 守着）。

打包结果写到 `starry-frontend/docs/pipeline/preview/`，不会自动更新 `01_离线预览/`。需要时在仓库根目录跑 `node .claude/skills/starry-loop/scripts/preview.mjs`：打包、双击打开检查、列出不一样的文件，加 `--sync` 才抄过去。

### 数据来源

- 课程名称和顺序：`src/domain/courses.ts`（第 3 课造梦片场、第 4 课逻辑工坊，已对调过）。
- 16 套灵感模板：`src/data/inspiration/catalog.json`，React 页面、课堂补丁和打包脚本都读它。
- 第 3 课：三本样书的分段、默认剧本和字幕在 `src/data/animation/sample-films.json`，八部案例片子和招数在 `films.json`。`public/courseware/lesson3/` 下的 `pack-*.js`、`cutter-pack.js`、`films/`、`icons/`、`walk.*` 是 `scripts/lesson3-art/` 生成的，不要手改；`cutter-pack.LICENSE.txt` 要跟着素材包一起分发。
- 8 本样书的字节数和 SHA-256 写在 `tests/picturebook-samples.test.mjs` 里，替换样书要同步更新。

## 工作树

为做某个功能新开的工作树，改动合并并推送到远程后，当轮就删掉工作树和它的任务分支，不用再问。

- 删之前核对两件事：`git -C <工作树> status --short` 没有输出；`git branch --merged origin/<目标分支>` 里有这个任务分支，合并和推送一起查到。压缩合并或 cherry-pick 的查不到，用 `git cherry origin/<目标分支> <任务分支>` 或比对 diff 确认内容都进去了。
- 用 `git worktree remove <路径>` 和 `git branch -d <分支>`，不加 `--force`，不直接删文件夹。确认过内容已合入、只是提交号变了的，才用 `-D`。
- 只删自己这次开的。核对不通过、还要返工，或者别的会话在用，就留着，并告诉用户留了哪个、为什么。
- 还没合并、还没推送的不删；合并和推送照旧先问用户。

## 内容约束

- 学生看得到的文案和报错只用儿童能懂的中文，不出现技术词、英文异常、内部路径或思考过程。
- 改课程概念或比喻要先经用户确认，并对照 `02_课程资料/五课理论课件_使用说明.md` 的「不能改错的地方」和「跨课呼应」两节，改一处要看另一处。
- 讲授稿里的时长、版本说明和讲法原则只给制作方看，不上屏。

## 样片工程

- `03_样片与绘本/小龙宝宝的花丛午睡/制作工程/film/`：Node + `@napi-rs/canvas`，`npm ci` 后用 `npm run build` 生成网页版 `out/movie.html`，用 `npm run video` 生成视频。部分素材预处理脚本（`ingest.cjs`、`prep.cjs`）读写 `../pages/`，归档里没有这个目录。
- `03_样片与绘本/小狐狸与发光蝴蝶/制作脚本/v2/`：脚本读写 `../../新版/`，这里对应的目录叫 `成片/`，直接运行会找不到路径。
