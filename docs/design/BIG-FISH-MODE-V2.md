# 大肥鱼模式 · 第二版 UI 设计稿

2026-10-25。此稿依据用户提供的标准角色与修订要求，替代第一版的视觉和交互提案。仅修改设计产物，没有修改应用代码或 APK。

> 后续实现：本稿已于同日接入应用，使用用户新提供的七张原始 PNG；参见[实现与实际截图](BIG-FISH-IMPLEMENTATION.md)。上句记录的是绘稿时的状态，APK 尚未重建。

![第二版三屏设计稿](big-fish-mode-v2.png)

## 本轮确定事项

- 以[用户提供的鲸鱼娘图片](big-fish-character-reference.png)作为角色唯一形象基准，原图保留。
- 统一深靛蓝至浅蓝的渐变长发、大呆毛、白色褶边头饰、鲸鱼鳍耳、蓝色蝴蝶结、蓝瞳、深蓝白围裙裙装、细金边与大鲸尾。
- 主蓝色加深为海军蓝与深靛蓝：主操作约 `#293858`、主任务卡约 `#263450`、文字约 `#1C2740`，次级强调约 `#63799F`。保留 `#F8F9FC` 浅色背景，不切换为全屏深色主题。
- 去掉第一版「开始有点难」「我卡住了」、原因点选及五分钟帮助流程。核心功能先保持现状。
- 三屏只呈现现有今天任务分类、聊天/手动规划、草案确认、专注计时、完成与返回。底部五个导航入口名称不变。
- 模式展示名使用「大肥鱼」；当前应用里的名称和内部标识尚未改动，后续实现时需兼容现有配置。

## 三屏布局

1. **今天**：可点击日期标题与新增入口；三类任务标签；紧凑角色陪伴条；主任务及开始专注按钮；其他统一任务卡。
2. **聊天规划**：角色头像与「大肥鱼」标题；对话/手动切换；用户需求和简短回复；只含既有确认与暂不安排操作的日程草案。
3. **专注**：任务名称、时段、计时圆环；角色在圆环外侧安静阅读；完成任务与返回任务。插画不遮挡文字和操作。

实际开发中继续保持固定卡高、长标题截断后可查看详情、足够大的触控区域、系统状态栏与底部安全区。稿中角色表情和主题变化不意味着新增业务能力；不将整张效果图直接当界面使用。

## 绘制方式与输入

使用内置 imagegen 编辑模式，未使用 CLI：
- 第一张输入：用户提供的标准鲸鱼娘，作为身份与服装参考。
- 第二张输入：第一版 UI 稿，作为布局修改目标。
- 输出：[第二版图片](big-fish-mode-v2.png)。

## 完整提示词

```text
Use case: ui-mockup edit.
Create revised version 2 of the Alice 大肥鱼 mode UI design board.
INPUT IMAGE ROLES:
Image 1 is the USER'S CANONICAL CHARACTER REFERENCE, identity authority: use THIS exact whale-girl appearance across all UI illustrations and avatars.
Image 2 is the PREVIOUS UI BOARD, the edit target for layout and visual continuity.
Keep a polished three-screen Android UI board, straight-on flat screens, consistent 390x844 screen proportions and clean safe areas. Keep real readable Chinese sans-serif typography. No phone hardware, no perspective. Three pages are now TODAY, NORMAL PLANNING CHAT, FOCUS, not a new help feature.

CHARACTER IDENTITY MUST MATCH IMAGE 1:
Use the provided chibi whale girl faithfully: deep indigo/navy blue crown hair blending into light sky-blue curled hair ends; distinctive large swept ahoge; white ruffled maid headband; whale-fin ears with pale undersides; small sky-blue bow near one side of head; large blue/cyan eyes; same cheerful facial shape; navy-and-white ruffled maid outfit with fine champagne-gold piping and buttons, dark neck bow, white apron with small whale emblem; same large dark whale tail. Retain proportions and outfit rather than inventing a different generic blue-haired girl. Nonsexual, wholesome cute illustration. For today use the original happy waving pose as a small cutout. For chat use a cropped avatar from this character. For focus a quiet reading pose is allowed but identity, hair, headband, dress and tail must be consistent. Do not include the black background from the reference; composite character cleanly onto the UI surfaces.

PALETTE CORRECTION:
The previous board was too bright blue. Deepen ALL functional blue accents to desaturated dark navy/indigo, matching the user's character hair and clothing. Primary #293858; strong text #1C2740; active task card #263450; secondary accent muted slate blue #63799F. Soft secondary surfaces #EAF0F7, near-white background #F8F9FC. Keep the app LIGHT THEME, NOT a dark-mode screen. Avoid vivid sky blue buttons and blue gradients. A hairline champagne-gold detail may echo the reference costume, restrained. Fine cool-gray borders, gentle rounded corners, generous breathing room, very subtle shadows. Typography important: page headers about 30px, task titles 20px, body 16px, metadata 14–15px, target buttons 44px or larger. Fixed card sizes and full-height left accent rails.

FUNCTIONAL SCOPE:
Only existing Alice functions: today task grouping, date switching by tapping Today, add via plus, conversation/manual planning, pending schedule confirmation, focus elapsed timer, finish task, return to task list. Remove the previous help feature completely. There must be NO “开始有点难”, NO “我卡住了”, NO reason-selection chips, NO “先做 5 分钟”, NO “换一个小步骤”, NO five-minute assistance card. Do not add any new product capabilities or gamification. Keep navigation icons as the original app concepts and EXACT labels “今天” “Alice” “便签” “分析” “设置” on all three screens.

SCREEN 1 — TODAY:
Header “今天” with down chevron, subtitle “10月25日 星期日”, circular plus on upper right.
Tabs: selected dark navy pill “待办 3”, light outline “已完成 2”, “待决定 1”.
One compact quiet persona strip: text label “大肥鱼”, speech “本鱼就位，今天先做这一件。” at left; canonical happy waving character cutout at right, about 90px tall. Do not let illustration grow beyond the strip or cover task text.
Main dark navy task card height about 132px: title “整理项目资料”, clock icon and “14:00–14:30”, a pale pill play button “开始专注”. Extremely subtle fine arc ornament top right.
Below, label “接下来”, then two uniform light task cards height about 86px: “阅读训练” with time “16:00–16:30”; “晚间拉伸” with time “20:00–20:30”. Each card has a FULL-HEIGHT slate-blue accent stripe on left clipped by rounded corners and a circular play button at right. Titles and times large and aligned. Nothing between the main task and next-task list except the section label and deliberate whitespace. No help button.
Bottom nav 今天 selected.

SCREEN 2 — NORMAL PLANNING CHAT:
Header canonical character avatar with name “大肥鱼”; top right two-segment mode control selected dark navy “对话”, unselected “手动”.
User chat bubble: “明天下午两点，安排半小时阅读。”
Character avatar and assistant bubble: “草案放好啦，确认后再安排。”
A clean pending proposal card, not a help/step card. Small label “待确认”, large title “阅读训练”, date “10月26日 周一”, time “14:00–14:30”, duration small “30 分钟”. Show only two existing actions: filled navy “确认安排” and subtle outline “暂不安排”, consistent size and clear touch targets. Do not show fake confirmation as already executed. No extra fields, charts or chips.
Leave generous blank space below the short conversation. Opaque bottom composer placeholder “和大肥鱼说说…”, send arrow button. No microphone, no reason selection, no support mini-task. Bottom nav Alice selected.

SCREEN 3 — FOCUS:
Header “专注”, close icon top right.
Centered title “整理项目资料”, clock icon and time “14:00–14:30”.
Elegant thin slate/navy circular elapsed timer ring, pale gray-blue track, small endpoint. Large dark navy “12:48”, smaller “已专注”.
The same canonical character in a quiet small seated reading pose at the OUTSIDE lower-right of circle, no speech bubble, do not cover timer or dominate.
Primary dark navy rounded button “完成任务”. Below, secondary plain text “返回任务”. No “我卡住了”.
Bottom nav 今天 selected.
Preserve a clean calming task-first adult app aesthetic with the specific reference character and visibly deeper navy color system. Exact Chinese labels, no medical claims or new behavior flows.
```

