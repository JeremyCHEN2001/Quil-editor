# 第三方许可证

Quil 自有源码采用 [MIT 许可证](LICENSE)。依赖的第三方软件仍遵循各自的授权条款，锁定版本见 [package-lock.json](package-lock.json)。

构建时将收集已安装运行时依赖的许可证与声明，生成 `dist/THIRD_PARTY_NOTICES.txt`，并随桌面应用分发。Electron 运行时的许可证由 Electron 打包流程提供。

Mermaid 的传递依赖 `elkjs` 按 EPL-2.0 或 GPL-3.0-or-later 双重授权。本项目使用 EPL-2.0 选项。对应的 `elkjs` 源码可在 [上游仓库](https://github.com/kieler/elkjs) 或 [npm 软件包](https://www.npmjs.com/package/elkjs) 获取，具体版本见锁文件。其许可证随构建产物附带。
