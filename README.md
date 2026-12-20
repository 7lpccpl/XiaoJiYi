# 小记忆 · XiaoJiYi

小记忆 — 拥有长期记忆、生活记录与智能规划能力的个人 AI 助理。当前记忆功能以对话摘要为主。

小记忆是一个本地优先、隐私友好、执行功能友好的个人 AI 助手。它把模糊意图转化为具体行动，通过低摩擦的计划、开始、监督、反馈与改进闭环，帮助用户真正行动。

> 当前代码版本：`0.2.0` 本地开发。账号与全量数据同步正在本机验证，尚未部署到私有服务器；此前的人格等功能仍保留。

账号和同步的范围、安全边界及本地验证见 [0.2.0 开发说明](docs/ACCOUNT-SYNC-0.2.md)。

## v0.1 能力

- 在浏览器本地保存任务、日程、对话、偏好和执行记录。
- 通过 Alice 对话生成结构化日程草案，确认后才写入本地日历。
- 支持手动快速创建、开始、完成和推迟，不依赖模型也能工作。
- 在本地计算开始率、完成率、开始延迟和推迟次数。
- 支持极简、理性、温和和热情四种表达风格。
- 通过适配接口为同步、日历、通知和聊天渠道扩展预留边界。

## v0.2 当前切片

- 支持每日重复任务，完成后自动生成下一次时间块。
- 应用打开期间按本地偏好提供提前提醒，并标记错过事项。
- 支持从“今天”重新安排错过的任务。
- 提供每日简报、只看下一步的专注模式和完成鼓励。
- 分析页以执行结论和依据为核心，可用所选模型针对最近任务记录继续对话；原始记录折叠查看，不自动修改日程。
- 设置页可以配置 小记忆 API 地址并查看无状态模型服务能力。

## v0.3 当前切片

- 对不明确意图进行追问，不在信息不足时生成写入草案。
- 对过大任务给出可解释的分步建议。
- 识别过去时间、时间冲突和不合理时段。
- 使用近期真实执行时长作为估计参考。
- 用固定评测样例验证日期、时区、时长和冲突处理。

## v0.4 当前切片

- 长任务返回可编辑的拆分操作草案，而不只是文本建议。
- 支持修改、删除、合并和添加步骤，并可选择全部安排或只安排第一步。
- 确认时以本地事务创建父任务和连续子步骤，重复确认、过期草案和冲突均受保护。
- 增加 Alice 与鲸鱼娘两种人格角色；人格角色只改变身份和措辞，不改变事实、统计和操作草案。
- 设置页支持角色切换，Debug 页面可以查看每个角色的提示词。
- 设置页支持选择 Mock、Ollama 或 OpenAI 兼容中转站，并配置模型名称。

## 快速开始

需要 Node.js 24、pnpm 11、Python 3.12、uv。

```bash
pnpm install
uv sync --directory services/api --group dev
pnpm dev
```

打开 `http://127.0.0.1:5173`。API 默认运行在 `http://127.0.0.1:8000`，默认模型提供者是无需外部服务的 Mock。

### Windows 桌面快捷入口

在项目目录运行一次 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Install-XiaoJiyiDesktopShortcut.ps1`，桌面会出现带小记忆图标的快捷方式。双击后，它会在后台启动项目内 Python API 和 Web 开发服务，并用默认浏览器打开 `http://127.0.0.1:5173/today`。再次双击会复用已运行的服务。快捷方式依赖当前项目路径；移动项目后重新运行安装脚本即可。

启动日志位于 `.cache/launcher/`。启动器会比较运行中 API 与本地 Python 源码的版本指纹：若是此启动器管理的旧 小记忆 API，会先停止旧进程再启动新版；若 8000 端口属于其他程序，会显示原因且不会结束该程序。网页始终使用 5173，以保留该地址下的本地浏览器数据。关闭浏览器标签页不会自动停止后台服务。

启用 Ollama：

```bash
set ALICE_MODEL_PROVIDER=ollama
set OLLAMA_MODEL=qwen3:4b
pnpm dev
```

复制 `.env.example` 的变量到本机环境即可调整地址。不要提交包含密钥的 `.env` 文件。

使用 OpenAI 兼容中转站：桌面网页先启动本地 小记忆 API，在“设置 → API 接口”中保持 小记忆 API 地址为 `http://127.0.0.1:8000`；安卓 APK 直接通过 HTTPS 连接中转站，无需电脑，也不依赖局域网同步。选择“OpenAI 兼容中转站”，填写服务商提供的 HTTPS API 根地址和 API 密钥，点击检索、选好模型后“验证并保存中转站”；成功时会明确显示模型已响应与配置已保存。DeepSeek 官方地址可填 `https://api.deepseek.com`；多数中转站地址通常以 `/v1` 结尾。若桌面端之前误将中转站地址填入 小记忆 API 地址，请点击“恢复本地 小记忆 API 地址”。Alice 调用兼容的 `GET /models` 与 `POST /chat/completions` 接口，不支持仅提供其他协议的服务。密钥默认保存在当前设备的浏览器存储中，重新打开后可继续使用；可在设置中改为仅本次会话，且不会进入 IndexedDB、备份或 Debug 日志。共享设备不宜长期保存密钥。发送给中转站的内容包含当前消息及完成回复所需的最小上下文，请自行确认服务商的隐私条款与费用。详见 [Android 配置说明](docs/ANDROID.md)。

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
v1 需求基线见 [docs/V1-REQUIREMENTS.md](docs/V1-REQUIREMENTS.md)。
2 核 2 GB Ubuntu 服务器部署见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。
Android 安装包构建见 [docs/ANDROID.md](docs/ANDROID.md)。

## 许可证

Apache License 2.0。
