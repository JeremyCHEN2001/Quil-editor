# 安装与体验指引

Quil 当前是**开发预览版**：安装包未购买开发者证书做签名和公证，因此 macOS 与 Windows 首次打开会被系统拦截。这是系统对未签名应用的正常防护，按下面步骤放行即可。应用源码公开可审计，文档与草稿全部只保存在你自己的电脑上，不联网上传任何内容。

## 下载

最新版本：<https://github.com/JeremyCHEN2001/Quil-editor/releases/latest>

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

备选方法（终端一条命令，移除下载隔离标记）：

```sh
xattr -cr /Applications/Quil.app
```

仅对你信任来源的应用使用此命令。macOS 14 及更早版本也可以右键（Control+点击）Quil →「打开」→「打开」。

如果提示「已损坏，无法打开」，同样是隔离标记导致，用上面任一方法处理即可，不是文件真的损坏。

## Windows 安装

1. 双击 `.exe`。若出现「Windows 已保护你的电脑」（SmartScreen），点「**更多信息**」→「**仍要运行**」。
2. 按安装向导选择安装目录，完成安装；桌面和开始菜单会创建 Quil 快捷方式。
3. 卸载：设置 → 应用 → 安装的应用 → Quil → 卸载。

## Linux 安装

```sh
chmod +x Quil-*-linux-x64.AppImage
./Quil-*-linux-x64.AppImage
```

AppImage 依赖 FUSE。Ubuntu 22.04+ 若报 FUSE 错误，先 `sudo apt install libfuse2`；或改用免 FUSE 方式运行：`./Quil-*-linux-x64.AppImage --appimage-extract-and-run`。

## 数据位置

- 文档保存在你自己选择的位置；写回原文件用 `Cmd/Ctrl + S`。
- 自动恢复草稿在应用数据目录：macOS `~/Library/Application Support/Quil`，Windows `%APPDATA%/Quil`，Linux `~/.config/Quil`。

## 反馈

问题与建议请提 Issue：<https://github.com/JeremyCHEN2001/Quil-editor/issues>