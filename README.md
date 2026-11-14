# Quil

一个本地优先的 Markdown 桌面编辑器。基于仓库里的 PRD v1.1 独立实现，不依赖 Typora 的代码、资源或逆向结果。当前版本为 **0.3.0 开发预览版**，不是 PRD 全量验收通过的正式版。

## 下载体验

三平台安装包发布在 [GitHub Releases](https://github.com/JeremyCHEN2001/Quil-editor/releases/latest)（开发预览版，未签名/未公证）。macOS 与 Windows 首次打开会被系统拦截，放行步骤见 [安装指引](docs/INSTALL.md)。推送 `v*` 标签会由 `.github/workflows/release.yml` 自动构建 macOS arm64/x64、Windows、Linux 安装包并创建 prerelease。

## 运行

需要 Node.js 22.12+ 和 npm。已在本机 macOS Apple Silicon 验证。

```sh
npm ci
npm run desktop
```

本机应用包：`release/mac-arm64/Quil.app`（开发测试包，未经开发者签名和公证）。也可以运行 `npm run dev` 在浏览器里调试；浏览器使用上传/下载文件，原生打开/保存仅在桌面端提供。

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

- 专注、分屏、源码三种视角；`Cmd/Ctrl + Shift + P` 循环切换。
- 专注模式的段落即时渲染：点击排版块显示该块源码进行编辑，离开后恢复排版；标题、列表、表格、引用、代码、公式、Mermaid。
- 三模式始终使用同一个 CodeMirror 实例、文档、选区和撤销栈；新建/打开其他文件才重建文档状态。
- 源码高亮、行号、自动换行、查找替换、预览文本搜索高亮、大纲跳转、对焦和打字机模式、只读锁定。
- 20%–80% 分栏拖拽、键盘调节、双击重置、源码行号到渲染块的双向同步滚动；窄窗口改为上下分屏。
- 应用级配置、350ms 节流的本地草稿恢复（桌面端使用带校验与双备份的磁盘日志，正常关闭等待落盘）。自动保存的是恢复草稿；写回原始文件需 `Cmd/Ctrl + S`。
- 原生打开/保存/另存为、原子文件写入、磁盘外部修改冲突提示、新文档文件路径隔离。
- 表格可视化编辑：点击专注模式中的表格，编辑单元格、增删行列、设置列对齐；一次应用对应一次撤销。工具栏可新建表格。
- 图片属性面板：修改路径、替代文字、宽度，选择本地图片、查看原始尺寸、删除图片。设置宽度时使用 Markdown 支持的 HTML `img` 标签。
- 本地相对路径图片，包括工作文件夹内的 `../assets`、中文和含空格的路径。HTML 导出将相对图片内嵌，不依赖原文件夹。
- 图片粘贴/拖入（PNG、JPEG、GIF、WebP，单图不超过 5MB）：已保存的桌面文档写入同级 `assets/`；未保存文档与浏览器版使用 data URL。另支持 HTTPS 图片和本地 SVG 显示。
- 文件夹工作区：按需展开子目录、打开 Markdown / TXT / JSON、刷新、切回窗口自动刷新；重启恢复工作目录与文档资源路径。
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

## 第二版使用方式

1. 在侧栏点击「打开文件夹」，展开目录后点击 Markdown 文件。
2. 在专注模式点击表格或图片，打开对应编辑面板；工具栏的表格/图片按钮用于插入新对象。
3. 先保存文档，再粘贴、拖入或选择图片，Quil 会创建相对路径资源。
4. 切到分屏后，同步滚动按源码行定位渲染块，并在图片/图表加载后更新映射。

三平台自动验证配置在 `.github/workflows/validate.yml`：分别构建 macOS、Windows、Linux，运行浏览器和原生文件测试并上传未签名应用目录。已在 GitHub Actions 的 macOS 26.7.2 arm64、Windows Server 2025 和 Ubuntu 26.04.1 三个平台完成测试、原生文件操作和打包验证，详见 [运行记录](https://github.com/JeremyCHEN2001/Quil-editor/actions/runs/43211295513)。

## 当前边界

完整验收记录见 [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md)。第二版已补齐上述表格/图片面板、本地资源与文件夹树，并替换第一版比例滚动方案。混合文档测试中的双向同步和模式往返偏差约一行（macOS 字体取整下多次模式往返容许 1.25 行）；不将该结果扩展为任意 HTML、异步图表内部或所有设备上的像素级保证。

当前仍是开发预览版：三平台 CI 已通过；真实系统输入法、签名、公证和旧系统兼容性仍未验收。表格面板针对 Markdown 管道表格，不支持合并单元格；相对资源读取限于已打开文件夹（单独打开文件时限于同级目录）。另存到其他文件夹时应同时迁移 `assets` 或调整路径。浏览器版恢复草稿受本地存储容量限制；桌面版已使用磁盘日志，仍应及时保存文件。

## 加固与发布

0.3 增加磁盘恢复日志、未变化预览块复用、文本点击定位、Chromium 组合输入测试和导出视觉矩阵。详见 [验收记录](docs/ACCEPTANCE.md)。

`npm run dist` 生成本地安装交付物；`npm run release` 强制检查签名与公证配置，不会自动发布。缺少证书时不能宣称正式发布，流程与真实 IME/三平台验收清单见 [RELEASE.md](docs/RELEASE.md)。GitHub Releases 上的 prerelease 是未签名预览体验包，不属于正式发布。应用图标由 `logo.svg` 生成：`npm run icons` 重新产出 `build/icon.icns`、`build/icon.ico`、`build/icon.png` 与 favicon。


## TXT / JSON 编辑

工具栏「文档格式」可选择 Markdown、TXT 或 JSON；切换格式保留文字，并以新文件保存。打开文件时按扩展名识别。

- TXT：舒适的中文系统字体、17px 字号、宽松行距与居中阅读宽度，保留行号、查找替换、撤销和自动换行；不会解释 Markdown 标记。
- JSON：语法高亮、括号匹配、折叠、两空格缩进。打开有效 JSON 或粘贴后全文有效时自动格式化，也可点击「格式化 JSON」。错误 JSON 保留原文，状态栏提示语法问题。
- 自动格式化仅调整空白，保留大整数、指数写法、重复字段和字符串转义；打开时不会自动覆盖磁盘文件，保存后才写回。粘贴格式化支持撤销。

本轮本机验证包含 26 项浏览器测试、文件系统测试及原生 TXT/JSON 打开保存；上方三平台记录属于先前版本，新功能的其他平台验收仍待运行。


预览发布工作流会先检查版本标签、运行浏览器与原生测试，再生成三平台安装包、SHA-256 校验文件及 **Release 草稿**；维护者检查后手动发布。私有仓库的 Release 需要访问权限，小范围体验也可直接分享安装包与校验文件。正式签名发布仍使用单独的签名检查流程。

Logo 的矢量轮廓依据 `logo.png` 重绘，保留倾斜 Q、粗细笔画和笔刷尾部；渐变代替原图纸张纹理，外边距透明。所有平台图标与应用内标识统一从 `logo.svg` 生成。
