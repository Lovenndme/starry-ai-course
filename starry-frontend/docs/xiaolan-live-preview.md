# 首页小蓝：边做边看

小蓝把网页、SVG 或图片写进 `outputs/`，约两秒后回复里就出现这件作品的卡片。它每改一次，缩略图和打开着的预览都跟着更新。以前要等整轮结束，一轮最长 45 分钟。

## 做成什么样

- 卡片写着「正在做」，右边转圈，缩略图是活的。做完后还是这张卡片，转圈的位置换成下载按钮，不多出一张，也不跳动。
- 换新画面时，旧的留在上面，新的在背后画好再淡入，不闪白。同一件作品最多三秒换一次。
- 点开就是预览。更新时保持滚动位置，不抢输入框的光标。
- 网页写到 `</html>`、SVG 写到 `</svg>` 才显示画面，在那之前卡片只有图标，点不开。
- 正式文件和最后看到的一样时，预览不重新载入，正在玩的小游戏不会断。
- 停止或失败时，卡片变成「未完成草稿」，规则和以前一样。

## 数据怎么走

1. 一轮开始时记下 `outputs/` 里原有的文件。执行期间只要有窗口开着，网关每 0.8 秒看一次这个文件夹。
2. 文件连续两次看都没变，才读进内存，留一份副本。
3. 清单有变化，就把整份清单作为 `live` 事件发给窗口。刷新、重开和断线重连时，清单随 `snapshot` 一起带来。
4. 窗口按编号取副本：`/api/xiaolan/live/<对话>/<副本编号>`。
5. 一轮结束，照原来的规则收集和保存。正式文件沿用制作时的文件名，窗口按名字认出是同一件，卡片因此原地换成正式的。

副本只在这一轮的内存里，不进历史，不占版本号，不写数据库。网关部分在 [live.mjs](../scripts/xiaolan/live.mjs)，换画面的部分在 [XiaolanTransitions.tsx](../src/components/XiaolanTransitions.tsx) 的 `useSwap` 和 [XiaolanLivePage.tsx](../src/components/XiaolanLivePage.tsx)。

## 隔离和上限

- 只看这段对话的 `outputs/` 第一层，和正式交付用同一段检查代码：跳过链接、目录联接、硬链接、工作笔记和不认识的扩展名，每次最多看 256 项。共用一个工作目录时也只看 `outputs/`。
- 网址里只有编号，没有路径。网关先核对对话属于这个浏览器，再到这段对话的副本里找，找不到就回 404。
- 网页的运行规则不变：同一套 CSP，`sandbox="allow-scripts"`，不同源，不用 `srcDoc`。
- 一轮最多 12 件，单个 8 MiB，合计 24 MiB。超出的没有缩略图或不提前出现，做完照常交付。

## 出意外时

- **没有窗口在看**：不扫描，不读文件。窗口回来后约两秒补上。
- **文件被占用、删除、改名或换成链接**：这一次跳过，下次再看。看文件夹时出的任何错都不影响这一轮。
- **断线**：旧画面留着，接上后换成最新的清单。
- **停止**：当场不再看，已经写好的文件按原来的规则附为草稿。

## 别人怎么做

以下在 2026-12-29 读了代码、文档和 Issue，没有装起来运行。四个项目都是 MIT，2026 年 12 月仍有提交。只借做法，没有搬代码，也没有加依赖。

- **[bolt.diy](https://github.com/stackblitz-labs/bolt.diy)**：文件边生成边写进浏览器里的容器，[隔 300 毫秒整页重载](https://github.com/stackblitz-labs/bolt.diy/blob/main/app/lib/stores/previews.ts)。有人报告过[生成时内存和磁盘占用极高](https://github.com/stackblitz-labs/bolt.diy/issues/1719)，已关闭。采纳先写后看和合并更新。不采纳容器、同源预览和整页重载，后者会闪，也会丢掉滚动位置。
- **[LibreChat](https://github.com/LibreChat-AI/LibreChat)**：作品写完整之前只给看代码，[写完才切到预览](https://github.com/LibreChat-AI/LibreChat/blob/main/client/src/hooks/Artifacts/useArtifacts.ts)，内容一样就不重载。它用的 Sandpack [会漏掉编译期间到达的改动](https://github.com/LibreChat-AI/LibreChat/blob/main/client/src/components/Artifacts/ArtifactPreview.tsx)，源码里专门补了一次。采纳写完整才运行、内容相同不重载。不采纳 Sandpack，它是一项新依赖。
- **[Ghost](https://github.com/TryGhost/Ghost)**：设置页用[两个 iframe 轮流显示](https://github.com/TryGhost/Ghost/blob/v6.0.0/apps/admin-x-settings/src/utils/IframeBuffering.tsx)，新的在后面载入，好了再换，并恢复滚动位置。采纳这个办法。它靠同源直接读滚动位置，我们改成页面自己报。链接是 6.0.0 版的，主干上的现址没找到。
- **[chokidar](https://github.com/paulmillr/chokidar)**：[文件大小两秒不变才算写完](https://github.com/paulmillr/chokidar#readme)。在 Windows 上，[删除监听中的文件夹](https://github.com/paulmillr/chokidar/issues/643)和[给带子文件夹的目录改名](https://github.com/paulmillr/chokidar/issues/1380)都报过错。采纳停笔才算写完。不采纳监听和这个依赖，只看一个文件夹，定时看就够。

## 已知局限

- 文档、表格、压缩包等其他文件，以及直接写在对话根目录的文件，仍等做完才出现。
- 改名的作品，新旧两张卡片会一起出现约四秒。
- 只记整页的滚动位置，不记页面内部的滚动框。内容真的变了，小游戏会重新开始。
- 读一份副本会占住文件约一毫秒（60 KB 实测中位数 0.5、最大 1.8）。Windows 上如果小蓝恰好在这时用改名的方式覆盖它，那次写入会失败。每个版本只读一次，而且停笔后才读，碰上的机会很小。

## 不做什么

- 不逐字显示还没写完的代码。
- 制作中的样子不能下载，也不能放回输入框。
- 不改正式交付、草稿、版本和下载的规则。
