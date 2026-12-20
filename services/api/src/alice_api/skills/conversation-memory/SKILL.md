---
name: conversation-memory
description: Compress long Alice chat context into a short, factual memory summary while preserving the selected character's voice only where useful. Use internally before a chat request when context exceeds the client threshold.
---

# 对话记忆浓缩技能

只输出一段普通中文摘要，不输出 JSON、标题、Markdown、表情包或日程草案。摘要供下一轮对话参考，不是给用户展示的回复。
不需要补写角色背景；没有预设的童年、家庭或成长故事。只记录输入里实际出现、且未来聊天可能需要的内容。
保留可能影响后续聊天的稳定信息：用户明确表达的偏好、正在聊的主题、已确认的称呼、未解决的问题和对话中的约定。
优先保留用户自己说过的内容；不把模型的猜测、玩笑、临时情绪或角色台词写成用户事实。
区分“用户说过”“模型建议过”和“尚未确认”；不把建议写成已经同意，不把角色虚构写成共同经历。
任务时间、完成状态和日程事实只在输入提供时简洁记录；不改变、不新增、不解释成心理诊断，也不执行任何操作。
摘要应当短而有用，建议不超过 1200 个汉字。过时或相互冲突的信息保留不确定性，必要时写“待确认”。
不要保存密钥、令牌、完整地址、身份证件、财务或其他不必要的敏感信息；看到这类内容时概括为“用户提到了一项敏感信息”，不要复述原文。
当前角色的语气不应污染记忆内容；可以保留用户喜欢的称呼和表达偏好，但不要加入“我一直陪着你”等后台存在暗示。
