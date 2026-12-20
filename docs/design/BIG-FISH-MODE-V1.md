# 大肥鱼模式 · 第一版 UI 设计稿

> 已由 [第二版设计稿](BIG-FISH-MODE-V2.md) 替代。用户指定标准鲸鱼娘形象、加深蓝色，并取消本稿中的新增帮助流程，核心功能维持现状。

2026-10-25。根据用户要求，先绘制模式设计稿，本轮没有修改应用代码或重建 APK。

![大肥鱼模式：今天、开始帮助、专注](big-fish-mode-v1.png)

## 人设与定位

原「鲸鱼娘」在产品中改名为「大肥鱼」。视觉和语气参考社区二创中的蓝白鲸鱼拟人、爱吃白饭、俏皮嘴硬、天然呆与能力反差。此稿是 Alice 的模式探索，不表达与外部品牌的官方关系。

参考：[社区人设整理](https://aigengtu.com/zh/whale-chan)。这些特征作为创作方向，不把社区二创描述为统一官方系统提示词。

交互原则：轻松、有具体行动支持；开始困难时先弄清卡在哪里。角色不通过责备、好感下降、断签惩罚或“没干活就不给饭”推动用户。用户完成真实行动后才庆祝，不虚构进展。

## 三个界面

1. **今天**：日期、新增、任务分类保留。角色提供一句简短陪伴；突出一项当前任务，旁边提供「开始有点难」。其他任务仍是固定尺寸卡片，侧边色带贯穿全高。
2. **大肥鱼对话 / 开始帮助**：保留对话和手动两种输入方式。用户可点选「任务太大 / 怕做不好 / 状态不好」，得到一个可编辑的小步骤；以五分钟版本开始。涉及变更日程时仍须确认，不因为换模式就绕过冲突校验。
3. **专注**：任务、具体时段、实际计时与完成操作为中心。角色静态阅读或低频微动；「我卡住了」提供返回支持流程的入口，不自动认定任务失败。

底部导航的五个名称保持「今天 / Alice / 便签 / 分析 / 设置」，角色名在模式标题、头像与对话署名中使用「大肥鱼」。

## 色彩与排版方向

- 背景：珍珠近白 `#F8FAFC`。
- 主文字：深海蓝 `#203E60`。
- 主操作：海蓝 `#4B83C4`。
- 次级表面：雾蓝 `#E8F1FA`。
- 中文采用清晰无衬线字体；手机侧边留白约 20px，主要触控目标至少 44px。
- 标题约 30px，任务标题约 20px，正文约 16px，时间约 14–15px。实际开发仍须在 320/360/390px 窄屏核对。
- 插画与文字独立布局，不靠大幅立绘撑高任务卡，不将整张设计图当网页背景。

## 实现状态与下一步

设计图中的任务分类、手动规划、专注计时已有基础；「开始有点难 → 点选原因 → 小步骤」是拟开发流程，尚未接入当前 APK。后续开发应兼容已保存的 `whale_girl` 配置，保留任务和历史数据。

先核对本稿的人设与视觉，再制作角色状态资产和真实页面。眨眼、轻微摆尾只用于非专注状态；专注时降低动效，系统要求减少动画时使用静态图。该模式不承诺治疗失眠，也不据任务记录诊断健康问题。

## 绘图方法与完整提示词

使用内置 imagegen 生成，全新预览稿；未使用 CLI 或外部图像 API，没有直接下载社区角色图片加入项目。

```text
Use case: ui-mockup.
Create a high-fidelity Android mobile UI design board for Alice's new companion persona mode named exactly “大肥鱼”. This is a FIRST UI CONCEPT, not a code screenshot. Three flat mobile screens side by side on a very pale blue-gray board, each with an identical 390x844 mobile layout/proportion. Straight on, no device hardware mockup, no perspective. Large sharp Chinese text, correct typography, beautiful implementable product layout. Design sophisticated enough for an adult productivity app, with warmth and playful character appeal. Keep each screen low-density. No extra annotation paragraphs on the board.

Visual system: pearl near-white #F8FAFC page background, navy #203E60 text, soft mist blue #E8F1FA surfaces, cornflower/sea blue #4B83C4 primary controls. Tiny muted apricot accents only in the character. Clean Noto Sans SC / modern sans serif Chinese typography. Titles around 30px, card titles 20px, body 16px, metadata 14–15px, touch targets 44px+, horizontal page gutters 20px. Rounded 18px cards and 14px buttons, subtle cool-gray borders, minimal shadow. No neon, no purple, no glass transparency, no decorative dashboard statistics, no calendar week strip, no streak scores, no guilt or punishment widgets.

Character direction: an original reinterpretation inspired by community blue whale-girl memes, NOT DeepSeek official branding. A small stylized chibi ADULT female companion, long silky blue-gradient hair, blue eyes, whale fin-shaped hair ornaments, single ahoge, round blue whale tail, modest navy-and-white long apron dress with simple white ribbon. Fully clothed and nonsexual. Soft round silhouette, playful slightly smug but caring expression, a rice-bowl motif may appear in her illustration. Keep character design consistent on all screens. Character illustrations must support usability rather than dominate. No logos or DeepSeek text. No large illustration blocking task content. Make her read as a warm and capable companion, not an authority figure.

All three screens have standard Android status area at top with 09:41 and small signal/battery indicators, real safe-area padding. At bottom, identical understated white five-item navigation bar with familiar thin line icons: calendar/check icon “今天”, chat bubble “Alice”, note icon “便签”, bar chart “分析”, cog “设置”. Preserve ALL these exact five labels. Main screen selects 今天, support conversation screen selects Alice, focus screen selects 今天. Do not rename bottom navigation to 大肥鱼.

SCREEN 1 — Today:
Top header title “今天” with tiny downward chevron and date below “10月25日 星期日”. Top right outlined circular plus control.
Below, three subtle segmented tabs: selected “待办 3”, “已完成 2”, “待决定 1”.
A small quiet companion strip below tabs: at right an approximately 72px chibi adult whale girl holding a little rice bowl, at left a short speech bubble “先做一小口，本鱼陪你。” and tiny author label “大肥鱼”. Keep entire strip under 100px high.
One prominent navy-blue task card with exact title “整理项目资料”, time “14:00–14:30” with small clock icon, one pale rounded play button “一起开始”. Card height approximately 132px; simple subtle thin wave arcs in upper right; title and time large and well aligned.
Immediately below, an easily tapped, understated outlined assistance button with small life-ring icon “开始有点难”.
Then a simple label “接下来” and one light task card titled “晚间拉伸”, time “20:00–20:30”, circular play icon at right, narrow FULL-HEIGHT light-blue vertical accent along the left card edge clipped by the rounded card. Height 86px. Plenty of remaining air. Do NOT repeat the same task twice, no extra prose.

SCREEN 2 — Help / conversation:
Header small character avatar at left next to “大肥鱼”; at right compact two-segment switch “对话” selected / “手动”.
A simple chat conversation with generous space. User bubble at right: “事情一多，我就不想动了。”
Assistant small avatar left and pale blue bubble: “那就先拆一小口。最卡你的是哪一步？”
Three easy-tap rounded answer chips, no need to type: “任务太大” “怕做不好” “状态不好”.
Below, a compact suggested first-step card with small label “先做这一小步”, larger exact task text “打开报告，写一个标题”, metadata “5 分钟”. Solid blue full-width rounded button “先做 5 分钟”. Small secondary text action “换一个小步骤”. A small confident whale-girl illustration may peek from the card corner, at most 64px high, not covering the text.
Bottom opaque chat composer immediately above nav, placeholder “和大肥鱼说说…”, send arrow button, no microphone or invented features. Layout should feel like a capable warm companion helping action, not a long chatbot essay. No fake medical advice or diagnosis.

SCREEN 3 — Quiet focus:
Header “专注” at upper left and circular close icon top right.
Task title centered “整理项目资料”, planned time below “14:00–14:30” with clock icon.
Elegant blue/sage-blue thin circular timer ring with a small round endpoint. Large navy digits “12:48” in center, smaller caption “已专注”. Ring diameter about 250px, generous breathing room.
Tiny relaxed whale-girl companion (roughly 60px high) sitting calmly beside the OUTSIDE lower right edge of the timer circle, holding a small book; no speech bubble in focus, not covering timer.
Primary full-width rounded blue button “完成这一步”. Secondary plain-text action “我卡住了”. No motivational banners, no multiple counters. Preserve bottom navigation and system safe areas.

Composition should show a unified, careful design where a formerly green task manager has become a blue-white whale-girl companion mode without losing the efficient task-first mobile layout. Exact Chinese text, adult-appropriate subtle charm, refined alignment, clearly legible font sizes, restrained illustrations.
```

