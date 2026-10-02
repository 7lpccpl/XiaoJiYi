# 参与 Alice

感谢参与 Alice。提交代码前请先阅读产品理念和架构边界。

## 开发流程

1. 从 `main` 创建短生命周期分支。
2. 保持变更聚焦并补充测试。
3. 执行 `pnpm check && pnpm test && pnpm build`。
4. 如果 API 模型变化，执行 `pnpm contracts:generate` 并提交生成结果。
5. 在 `DEVLOG.md` 中简要记录阶段性工作，具体实现留在提交和文档中。

提交信息建议使用 Conventional Commits，例如 `feat: add local task workflow`。

