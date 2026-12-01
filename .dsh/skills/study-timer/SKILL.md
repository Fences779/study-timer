---
name: study-timer
description: 修改、排查或发布「学习计时」这个手机计时 PWA 时使用。项目就是当前工作区根目录（study-timer），线上地址 https://fences779.github.io/study-timer/。当用户说"改学习计时""给计时器加个功能""界面不对/手机上错位""推送更新""这个记录算错了"等指向这个学习计时应用的话时加载。
---

# 学习计时（study-timer）

一个只做一件事的手机学习计时 PWA：开始 → 结束 → 当日累计 → 自动归档。无账号、无后端，数据全在浏览器 localStorage。

## 项目位置与形态

- 目录：`<workspace>/study-timer`（git 仓库，`main` 跟踪 `origin` = Fences779/study-timer）
- 纯静态：`index.html` / `styles.css` / `core.js`（纯逻辑）/ `app.js`（界面与存储）/ `sw.js` / `manifest.webmanifest`
- **没有构建步骤、没有 npm 依赖、没有框架**。改完文件即生效，直接刷新页面看结果。
- 本地跑：`python serve.py --no-browser`（端口从 4173 起找空闲），或双击 `启动.cmd`
- 测试：`node tests/core.test.js`（Node 18+，逻辑层）、`node tests/browser-check.js`（需 Chrome 开 9222 端口，生成 `shots/` 截图）、`node tests/ios-check.js`（安装引导）
- 发布：提交并推送 `main`，GitHub Pages 自动重建，1～2 分钟后线上生效

## 不可破坏的约定

1. **存储键不能改**：`study-timer.v1`、`.draft.v1`、`.trash.v1`、`.audit.v1`。改了等于用户数据全部丢失。要迁移就写兼容读取，别重命名。
2. **导出格式 `version: 1`** 保持向后兼容：`{ version, exportedAt, sessions, running, recentSubjects }`。导入必须能读旧备份，也要能合并不覆盖。
3. **时间只用 `Date.now()` 与真实时间**，绝不用 `setInterval` 累加计时——锁屏、切后台、刷新都会打断累加。所有显示时长都由时间戳相减得出。
4. **`sw.js` 里的 `CACHE_NAME` 每次改前端资源必须 +1**（现在是 `study-timer-v10`）。不改的话用户手机上会一直看到旧版本，这是最容易漏的一步。
5. **不使用任何外部资源**：不引 CDN、不引字体、不发请求。离线可用是核心特性，加了外部依赖就破了。
6. 跨零点要拆成两天的记录（`core.js` 已有逻辑），任何改时长的代码都要走它，别自己算。

## 改代码时的分工

- 凡是"时间怎么算、怎么拆、怎么汇总、怎么导出"→ 改 `core.js`，并在 `tests/core.test.js` 里补一条断言。它是 UMD 写法，浏览器挂 `window.StudyCore`，Node 里 `require`。
- 凡是"长什么样、点了之后怎样"→ 改 `app.js` + `styles.css`。`app.js` 是一个大 IIFE，顶部有 `dom` 对象集中缓存选择器，新增元素要同时加进 `index.html` 和 `dom`。
- 弹层（编辑、修正、补记、安装）都有"焦点还原"逻辑（`*ReturnFocus` 变量），新增弹层要照做。

## 设计约定

- 文案全中文，口吻克制、不用感叹号，不写"打卡""坚持""加油"这类激励语。
- 深色为主、浅色跟随系统；圆角卡片、低饱和绿 `#8fbfa3` 作强调色。
- 手机优先，最小验证宽度 320px；点击目标不小于 44px。
- 学科固定六项：数学、英语、语文、物理、化学、生物，第六个之后才展开"其他学科"。
- 记录卡片在没填学习内容时不留空白行。

## 一次对话一个功能的工作流

1. 先读 `README.md` 的「功能」清单和 `git log --oneline -5`，确认这个功能是不是已经做过了。
2. 明确改动落在 `core.js` 还是 `app.js`，说清楚再动手。
3. 改完先跑 `node tests/core.test.js`，通过再考虑界面。
4. 改了界面就跑 `node tests/browser-check.js`，看 `shots/` 里的截图确认没破版；顺手对比旧截图。
5. `sw.js` 的 `CACHE_NAME` 加一。
6. 提交信息用英文短句、祈使句，风格对齐现有提交（如 `Add manual backfill records`）。
7. 推送前问一句"要现在推上线吗"，不要擅自 push。

## 容易踩的坑

- iPhone 上主屏幕 App 和 Safari 的 localStorage 是隔离的，测试时别拿 Safari 的数据判断 App 里的状态。
- 长按「今日累计」才出学科圆环，这个入口在自动化测试里不显眼，改首页布局时容易压到它。
- 计时中刷新要能恢复（靠 `running` 字段 + 草稿），改状态结构时记得测这一条。
- 删除有撤销和 7 天「最近删除」，别只测删掉不测恢复。
