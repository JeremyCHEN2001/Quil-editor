# 安装与体验指引

Quil 当前是**开发预览版**：安装包未购买开发者证书做签名和公证，因此 macOS 与 Windows 首次打开可能被系统拦截。这是系统对未签名应用的正常防护，按下面步骤放行即可。当前仓库为私有，只有获授权的 GitHub 用户可以访问源码与 Release；你也可以将安装包和校验和直接发给同事朋友。文档与草稿默认保存在本地；Markdown 远程图片需手动启用。HTML 静态预览禁用远程资源。

## 下载

在 [Quil Releases](https://github.com/JeremyCHEN2001/Quil-editor/releases) 按版本标签选择安装包。

使用 `v1.0.0-rc.1` 时，Markdown 的即时编辑视图标为「专注」，纯享模式入口在底部。当前源码的界面截图、任务框和外部文件变更说明见 [开发版使用说明](../README.md#安装包与当前源码)。

| 你的系统 | 下载文件 |
| --- | --- |
| macOS Apple Silicon（M1/M2/M3/M4…） | `Quil-<版本>-mac-arm64.dmg` |
| macOS Intel | `Quil-<版本>-mac-x64.dmg` |
| Windows 10/11（64 位） | `Quil-<版本>-win-x64.exe` |
| Linux（64 位） | `Quil-<版本>-linux-x64.AppImage` |

不确定自己的 Mac 是哪种芯片：点左上角苹果菜单 →「关于本机」。「芯片」显示 Apple M… 选 **arm64**；「处理器」显示 Intel 选 **x64**。

## macOS 安装

1. 打开 `.dmg`，把 Quil 拖进「应用程序」文件夹。
2. 双击 Quil，会提示「无法打开」或「无法验证开发者」。点「完成」关闭提示（**不要**移到废纸篓）。
3. 打开「系统设置 → 隐私与安全性」，向下滚到「安全性」区域，会看到「已阻止使用"Quil"…」，点旁边的「**仍要打开**」，用 Touch ID 或密码确认。
4. 再次双击 Quil，在弹窗里点「打开」。之后即可正常使用，不再提示。

如果系统提示「已损坏」，请先核对下载来源与 SHA-256 校验和，重新下载并检查系统兼容性。不能仅凭该提示认定是隔离标记问题；不要全局关闭 Gatekeeper 或清除所有扩展属性。

未签名预览包不等于正式受信任版本，企业设备可能禁止用户自行放行。当前三平台 CI 不代表 Windows 10、macOS 12 等旧系统的兼容性已经验收。

## Windows 安装

1. 双击 `.exe`。若出现「Windows 已保护你的电脑」（SmartScreen），点「**更多信息**」→「**仍要运行**」。
2. 按安装向导选择安装目录，完成安装；桌面和开始菜单会创建 Quil 快捷方式。
3. 卸载：设置 → 应用 → 安装的应用 → Quil → 卸载。

## Linux 安装

```sh
chmod +x Quil-*-linux-x64.AppImage
./Quil-*-linux-x64.AppImage
```

AppImage 依赖 FUSE。若报 FUSE 错误，可按发行版安装 FUSE 2 兼容库，或使用免 FUSE 方式运行：`./Quil-*-linux-x64.AppImage --appimage-extract-and-run`。

## 数据位置

- 文档保存在你自己选择的位置；写回原文件用 `Cmd/Ctrl + S`。
- 自动恢复草稿在应用数据目录：macOS `~/Library/Application Support/Quil`，Windows `%APPDATA%/Quil`，Linux `~/.config/Quil`。

## 反馈

问题与建议请提 Issue：<https://github.com/JeremyCHEN2001/Quil-editor/issues>