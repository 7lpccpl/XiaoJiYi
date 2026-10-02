# Alice v0.1 架构

## 边界

- Web/PWA 是唯一用户入口和业务数据拥有者。
- IndexedDB/Dexie 是业务数据唯一来源。
- FastAPI 只负责模型推理和结构化输出，不连接业务数据库。
- 所有模型写操作以 `ActionProposal` 返回，由前端确认后在本地事务中执行。

## 组件

```text
React/PWA
  ├─ Dexie 本地数据库
  ├─ Today / Alice / Analysis / Settings
  ├─ LocalCalendarProvider
  ├─ InAppNotificationProvider
  ├─ NoSyncProvider
  └─ WebChannelAdapter
          │ 最小上下文
          ▼
FastAPI
  ├─ MockModelProvider
  └─ OllamaModelProvider
```

## 数据流

用户消息先写入本地对话，再把必要上下文发送给 API。API 返回回复和草案；回复写入对话，草案进入等待确认状态。确认后本地领域服务创建任务与时间块。执行动作产生不可变记录，本地分析函数据此计算指标。

## v0.1 以外

账户、真实同步、后台 Web Push、外部聊天渠道、屏幕监控、多 Agent 和医疗功能不在本版本范围内。

