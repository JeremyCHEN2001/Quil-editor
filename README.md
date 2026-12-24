# Quil

[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Desktop validation](https://github.com/JeremyCHEN2001/Quil-editor/actions/workflows/validate.yml/badge.svg)](https://github.com/JeremyCHEN2001/Quil-editor/actions/workflows/validate.yml)

支持 Markdown、TXT、JSON 和 HTML 的本地桌面编辑器。基于仓库里的 PRD v1.1 独立实现，不依赖 Typora 的代码、资源或逆向结果。当前源码版本为 **1.0.0-rc.2**，面向开发预览，不是 PRD 全量验收通过的正式版。

## 下载体验

三平台安装包发布在 [GitHub Releases](https://github.com/JeremyCHEN2001/Quil-editor/releases)（开发预览版，未签名/未公证）。macOS 与 Windows 首次打开会被系统拦截，放行步骤见 [安装指引](docs/INSTALL.md)。推送预览标签（如 `v1.0.0-rc.2`）会由 `.github/workflows/release.yml` 自动验证并构建 macOS arm64/x64、Windows、Linux 安装包，再创建预览发布草稿。

### 安装包与当前源码

下图和本文的操作步骤对应 `v1.0.0-rc.2`。如果仍在用 RC1，Markdown 的即时编辑视图标为「专注」，且没有任务框原位勾选和切回窗口时检查磁盘文件。

![开发版 Markdown 即时编辑：任务框、大纲和纯享模式入口](docs/images/quil-writing.png)

在桌面版切回 Quil 时，干净的文档会重新载入磁盘更新。已有本地修改时，点击「查看差异」逐处比较当前内容与磁盘版本；选择「另存为」可保留独立副本。原文件移动或删除时，编辑内容仍保留在窗口中。

![查看外部修改：当前编辑内容与磁盘版本](docs/images/quil-disk-diff.png)

## 运行

需要 Node.js 22.12+ 和 npm。已在本机 macOS Apple Silicon 验证。

```sh
npm ci
npm run desktop
```

本机应用包：`release/mac-arm64/Quil.app`（开发测试包，未经开发者签名和公证）。也可以运行 `npm run dev` 在浏览器里调试；网页版通过文件选择器打开文档，使用「下载副本」保留编码、BOM 和原有统一换行。在「恢复记录 → 找回草稿」可查看各文档的本地草稿。桌面版可将修改写回原始文件。

```sh
npm run build          # TypeScript 检查 + 生产构建
npm run test:unit       # 本地资源和路径边界测试
npm test               # Chrome 端到端测试，需要安装 Google Chrome
npm run test:desktop   # Electron 原生文件操作测试，使用隔离临时目录
npm run package        # 为当前平台生成应用目录
npm run format         # 格式化源码
```

Electron 首次运行会下载二进制。如官方下载超时，可临时设置 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/` 后重试；无需更改系统配置。

## 已实现

- Markdown 的即时编辑、分屏、源码三种视角；`Cmd/Ctrl + Shift + P` 循环切换。
- 即时编辑模式的段落即时渲染：点击排版块显示该块源码进行编辑，离开后恢复排版；标题、列表、表格、引用、代码、公式、Mermaid。
- 三模式始终使用同一个 CodeMirror 实例、文档、选区和撤销栈；新建/打开其他文件才重建文档状态。
- 源码高亮、行号、自动换行、查找替换、预览文本搜索高亮、大纲跳转、对焦和打字机模式、只读锁定。
- 20%–80% 分栏拖拽、键盘调节、双击重置、源码行号到渲染块的双向同步滚动；窄窗口改为上下分屏。
- 应用级配置、350ms 节流的本地草稿恢复（桌面端使用带校验与双备份的磁盘日志，正常关闭等待落盘）。自动保存的是恢复草稿；写回原始文件需 `Cmd/Ctrl + S`。
- 原生打开/保存/另存为、原子文件写入、磁盘外部修改冲突提示、新文档文件路径隔离。
- Markdown 任务列表支持原位勾选、键盘切换和撤销。只读锁定时禁止修改。
- 表格可视化编辑：点击即时编辑模式中的表格，编辑单元格、增删行列、设置列对齐；一次应用对应一次撤销。工具栏可新建表格。
- 图片属性面板：修改路径、替代文字、宽度，选择本地图片、查看原始尺寸、删除图片。设置宽度时使用 Markdown 支持的 HTML `img` 标签。
- 本地相对路径图片，包括工作文件夹内的 `../assets`、中文和含空格的路径。HTML 导出将相对图片内嵌，不依赖原文件夹。
- 图片粘贴/拖入（PNG、JPEG、GIF、WebP，单图不超过 5MB）：已保存的桌面文档写入同级 `assets/`；未保存文档与浏览器版使用 data URL。本地 SVG 可以直接显示。HTTPS 图片默认停用，可在「更多设置」为当前文档启用。
- 文件夹工作区：按需展开子目录、打开 Markdown / TXT / JSON / HTML、刷新、切回窗口自动刷新；重启恢复工作目录与文档资源路径。
- Markdown、HTML 导出和系统打印/PDF。HTML 导出将公式转换为 MathML，流程图转换为 SVG；渲染不执行文档脚本。

## 架构

`src/main.ts` 管理应用交互与单一 EditorView，`src/live-preview.ts` 用 StateField 和块级 Decoration 实现即时渲染。切换模式只重配置扩展，不经过 Markdown→富文本→Markdown 的序列化，因此保持源码原样和统一历史。

`src/markdown.ts` 集中 Markdown、公式、流程图渲染和清洗。Mermaid 按需加载并异步渲染。`markdownFormat` 是后续格式适配的起点，TXT / JSON 由 `src/formats.ts` 提供独立格式处理。

`electron/main.cjs` 负责文件权限、原生对话框、原子写入和外部冲突检测。渲染进程禁用 Node，启用 sandbox/contextIsolation，通过限定 IPC 通道访问已由用户选择的文档。

## 标题、右键格式与教学

- 点击左上角的「正文 / H1–H6」选择器，切换当前段落或选中多行的标题级别。选择正文会移除已有段落前缀。
- 编辑区右键菜单提供加粗、斜体、行内代码、链接、引用、有序列表、无序列表和任务列表；图标悬停显示名称，下方「格式」区域提供标题级别及清除常见行内格式。
- 点击「帮助 → 教学文档」阅读完整教程，可下载原始 Markdown。教学窗口不会覆盖当前文档。
- 教学源码位于 `src/tutorial.md`。

## 日常使用

1. 在侧栏点击「打开文件夹」，展开目录后点击 Markdown 文件。
2. 在即时编辑模式点击表格或图片，打开对应编辑面板；工具栏的表格/图片按钮用于插入新对象。
3. 先保存文档，再粘贴、拖入或选择图片，Quil 会创建相对路径资源。
4. 切到分屏后，同步滚动按源码行定位渲染块，并在图片/图表加载后更新映射。

三平台自动验证配置在 `.github/workflows/validate.yml`：分别构建 macOS、Windows、Linux，运行浏览器和原生文件测试并上传未签名应用目录。已在 GitHub Actions 的 macOS 26.7.2 arm64、Windows Server 2025 和 Ubuntu 26.04.1 三个平台完成测试、原生文件操作和打包验证，详见 [运行记录](https://github.com/JeremyCHEN2001/Quil-editor/actions/runs/43211295513)。

工具栏的「纯享模式」会一起收起顶部导航和左侧栏，保留当前编辑视图。点击「退出纯享模式」或按 Esc 可恢复原布局，也可用 Cmd/Ctrl+Shift+Enter 切换。在「更多设置」可单独收起顶部导航，收起后可用底部按钮展开导航或开关侧边栏。

## 当前边界

完整验收记录见 [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md)。第二版已补齐上述表格/图片面板、本地资源与文件夹树，并替换第一版比例滚动方案。混合文档测试中的双向同步和模式往返偏差约一行（macOS 字体取整下多次模式往返容许 1.25 行）；不将该结果扩展为任意 HTML、异步图表内部或所有设备上的像素级保证。

当前仍是开发预览版：三平台 CI 已通过；真实系统输入法、签名、公证和旧系统兼容性仍未验收。表格面板针对 Markdown 管道表格，不支持合并单元格；相对资源读取限于已打开文件夹（单独打开文件时限于同级目录）。跨目录另存为会尝试复制目标文件夹内可保留原相对路径的图片。遇到超出目标目录、同名冲突或缺失资源时，会先提示。浏览器版恢复草稿受本地存储容量限制；桌面版已使用磁盘日志，仍应及时保存文件。

## 加固与发布

0.3 增加磁盘恢复日志、未变化预览块复用、文本点击定位、Chromium 组合输入测试和导出视觉矩阵。详见 [验收记录](docs/ACCEPTANCE.md)。

`npm run dist` 生成本地安装交付物；`npm run release` 强制检查签名与公证配置，不会自动发布。缺少证书时不能宣称正式发布，流程与真实 IME/三平台验收清单见 [RELEASE.md](docs/RELEASE.md)。GitHub Releases 上的 prerelease 是未签名预览体验包，不属于正式发布。应用图标由 `logo.svg` 生成：`npm run icons` 重新产出 `build/icon.icns`、`build/icon.ico`、`build/icon.png` 与 favicon。


## TXT / JSON / HTML 编辑

工具栏「文档格式」可选择 Markdown、TXT、JSON 或 HTML；切换格式保留文字，并以新文件保存。打开文件时按扩展名识别。

- TXT：舒适的中文系统字体、17px 字号、宽松行距与居中阅读宽度，保留行号、查找替换、撤销和自动换行；不会解释 Markdown 标记。
- JSON：语法高亮、括号匹配、折叠、两空格缩进。打开有效 JSON 或粘贴后全文有效时自动格式化，也可点击「格式化 JSON」。错误 JSON 保留原文，可点击状态栏定位语法问题。自动排版会跳过超出大小或嵌套限制的内容。
- 自动格式化仅调整空白，保留大整数、指数写法、重复字段和字符串转义；打开时不会自动覆盖磁盘文件，保存后才写回。粘贴格式化支持撤销。

打开 `.html` 或 `.htm` 时，左侧高亮 HTML、内嵌 CSS 和 JavaScript 源码，右侧显示静态预览。选「预览」全宽显示静态预览，选「源码」全宽编辑源码，选「分屏」恢复左改右看。预览支持完整页面、HTML 片段、内嵌样式，以及桌面端工作区权限范围内的相对图片和本地 CSS。页面脚本、表单提交、导航和远程资源均停用。预览刷新会恢复滚动位置。可暂停自动刷新，超过 200 万字符的 HTML 自动转为手动刷新。保存与另存为写入编辑器里的原始 HTML 源码。

桌面版支持 UTF-8 和带 BOM 的 UTF-16，保存保留编码及常见换行方式。使用「文件 → 以 GB18030 打开」可读取 GB18030 文本，再通过「另存为」生成 UTF-8 副本。[本轮优化与验证](docs/REVIEW-v0.4.0.md#审查后优化验证)


预览发布工作流会先检查版本标签、运行浏览器与原生测试，再生成三平台安装包、SHA-256 校验文件及 **Release 草稿**；维护者检查后手动发布。可在 GitHub Releases 下载安装包与校验文件。正式签名发布仍使用单独的签名检查流程。

Logo 的矢量轮廓依据 `logo.png` 重绘，保留倾斜 Q、粗细笔画和笔刷尾部；渐变代替原图纸张纹理，外边距透明。所有平台图标与应用内标识统一从 `logo.svg` 生成。

## 工作区导航优化

新增快速打开（Cmd/Ctrl+P）、工作区全文搜索（Cmd/Ctrl+Shift+F）与命令面板（Cmd/Ctrl+K），支持键盘选择与关闭。文件切换沿用未保存内容确认；搜索使用磁盘内容，JSON 排版后重新定位匹配。大纲使用 Markdown 解析结果，支持下划线标题和准确的代码围栏识别。

搜索范围和限制见教学文档。后续优先补齐多文档会话与独立恢复、阅读主题与字体偏好、工作区索引；双向链接和插件系统需要单独设计数据模型与权限边界。

## 开源与贡献

Quil 采用 [MIT 许可证](LICENSE)，允许使用、修改和再分发，需保留版权及许可声明。第三方依赖的授权信息见 [第三方许可证](THIRD_PARTY_NOTICES.md)。

欢迎通过 [Issues](https://github.com/JeremyCHEN2001/Quil-editor/issues) 反馈问题与建议，或参照 [贡献指引](CONTRIBUTING.md) 提交 Pull Request。安全漏洞请按 [安全报告指引](SECURITY.md) 私密报告。
