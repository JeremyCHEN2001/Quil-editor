# 发布与验收门槛

## 本地测试交付

`npm run dist` 生成当前平台的交付物，macOS 为 DMG 和 ZIP，Windows 为 NSIS，Linux 为 AppImage。缺少证书的本地产物仅为测试包，不得标注为正式签名、公证通过。

## 预览体验通道（未签名）

推送 `v0.x.y` 或 `vX.Y.Z-rc.N` 标签触发 `.github/workflows/release.yml`：macOS（arm64/x64 的 DMG+ZIP）、Windows（NSIS）、Linux（AppImage）自动构建并创建 GitHub prerelease，附 [安装指引](INSTALL.md)。该通道产物明确标注「开发预览版、未签名未公证」，仅用于小范围体验，不替代下方正式发布门槛。

从 1.0 起，未签名渠道只接受候选标签。正式版按下节签名、公证和真机验收后发布。

各平台通过测试后直接把安装包上传到 Release 草稿。所有平台上传完成后，工作流校验附件并生成 SHA-256 校验文件。检查成功后可发布草稿。如果打包失败，可在 Actions 的 Release 工作流输入已有标签重新构建，保留原标签指向的源码。

## 正式签名、公证

`npm run release` 是发布前置检查入口，不会上传或自动发布。macOS 要求安全注入 `CSC_LINK`、`CSC_KEY_PASSWORD`、`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID`；Windows 要求 `CSC_LINK`、`CSC_KEY_PASSWORD`。缺失时立即失败。证书及密码不得提交到代码库。macOS 开启 hardened runtime、强制签名及 notarization。签名后的应用仍需在干净机器执行 Gatekeeper/安装测试。

当前环境代码签名身份为 0，正式发布门槛测试按预期拒绝执行；没有完成签名或 Apple 公证。

## 三平台矩阵

`.github/workflows/validate.yml` 已在私有仓库 JeremyCHEN2001/Quil-editor 中实际运行。修复测试启动环境的 ELECTRON_RUN_AS_NODE 后，macOS、Windows、Ubuntu 全部通过。对应提交为 e00d578，运行记录：[43211295513](https://github.com/JeremyCHEN2001/Quil-editor/actions/runs/43211295513)。产物为保留可执行权限的应用目录压缩包，保留期 7 天；不是已签名的正式安装器。


正式发布需分别记录操作系统版本、安装/卸载、文件打开保存、恢复日志、图片路径、IME 和导出结果；尤其 Windows 10 与 macOS 12 最低版本需要单独机器验证。

## 真实系统输入法人工矩阵

自动化覆盖 Chromium `Input.imeSetComposition` + 提交，不模拟候选词选择，也不能替代以下人工测试：

1. macOS 拼音、Windows 微软拼音、Linux IBus/Fcitx 分别输入多音字、长句、候选词翻页。
2. 组词过程中点击三模式控件、按模式快捷键、点击大纲、切换文件。
3. 验证提交不重复、不丢字；Esc 取消不残留；撤销/重做保留正确组词边界。
4. 测试日文转换、韩文组合与 Emoji；记录使用的输入法版本。

无真实操作记录时保持“待实测”，不能因浏览器合成测试通过而勾选完成。
