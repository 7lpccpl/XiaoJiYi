# Alice

Alice 是一个本地优先、隐私友好、执行功能友好的个人 AI 助手。它把模糊意图转化为具体行动，通过低摩擦的计划、开始、监督、反馈与改进闭环，帮助用户真正行动。

> 当前状态：`v0.1` 基础开发版。

## v0.1 能力

- 在浏览器本地保存任务、日程、对话、偏好和执行记录。
- 通过 Alice 对话生成结构化日程草案，确认后才写入本地日历。
- 支持手动快速创建、开始、完成和推迟，不依赖模型也能工作。
- 在本地计算开始率、完成率、开始延迟和推迟次数。
- 支持极简、理性、温和和热情四种表达风格。
- 通过适配接口为同步、日历、通知和聊天渠道扩展预留边界。

## 快速开始

需要 Node.js 24、pnpm 11、Python 3.12、uv。

```bash
pnpm install
uv sync --directory services/api --group dev
pnpm dev
```

打开 `http://127.0.0.1:5173`。API 默认运行在 `http://127.0.0.1:8000`，默认模型提供者是无需外部服务的 Mock。

启用 Ollama：

```bash
set ALICE_MODEL_PROVIDER=ollama
set OLLAMA_MODEL=qwen3:4b
pnpm dev
```

复制 `.env.example` 的变量到本机环境即可调整地址。不要提交包含密钥的 `.env` 文件。

## 常用命令

```bash
pnpm dev
pnpm check
pnpm test
pnpm test:e2e
pnpm build
pnpm contracts:generate
```

端到端测试在 Windows 上默认使用系统自带的 Microsoft Edge；其他平台首次运行前执行：

```bash
pnpm --filter @alice/web exec playwright install chromium
```

## 数据与隐私

业务数据存储在浏览器 IndexedDB 中。FastAPI 服务无业务数据库，只接收完成当前回复所需的最小上下文。v0.1 不提供真实跨设备同步或后台 Web Push。

项目设计说明见 [docs/PRODUCT.md](docs/PRODUCT.md)，架构说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 许可证

Apache License 2.0。
