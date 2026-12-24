# 参与 Quil 开发

欢迎通过 [Issues](https://github.com/JeremyCHEN2001/Quil-editor/issues) 提交问题、交互建议和功能需求。

## 本地开发

推荐使用 Node.js 24 LTS 和 npm，环境要求见 [README](README.md#运行)。Fork 仓库后，克隆到本地并运行：

```sh
npm ci
npm run desktop
```

使用 `npm run dev` 可在浏览器中调试界面。

## 提交改动

1. 修改前先查看已有 Issue，复杂功能建议先讨论设计和范围。
2. 从最新 `main` 创建分支，将改动集中在一个明确的问题上。
3. 提交前运行 `npm run build`、`npm run test:unit` 和 `npm test`。涉及桌面文件操作时，同时运行 `npm run test:desktop`。可参阅 [验收记录](docs/ACCEPTANCE.md)。
4. 创建 Pull Request，描述变更、测试结果及可能受影响的平台。UI 改动可附上截图。

报告问题时请注明 Quil 版本、操作系统、复现步骤、预期结果和实际结果。提供可公开的最小示例文件，避免上传个人文档、凭据或工作数据。

贡献将按项目的 [MIT 许可证](LICENSE) 发布。第三方素材和代码需注明来源并保留相应许可。
