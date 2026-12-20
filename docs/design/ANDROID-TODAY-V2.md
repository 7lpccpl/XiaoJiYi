# 安卓今天页 · 第二版设计

2026-10-24。先使用内置 imagegen 绘制效果图，再实现页面；没有调用外部图像 API 或 CLI。

## 效果图与实际页面

- [高保真效果图](android-today-v2-concept.png)：绘图时确定的布局方向。
- [今天页微调后截图](android-today-v3-preview.png)：390 × 844，隔离测试中的示例任务。
- [专注页微调后截图](android-focus-v3-preview.png)：390 × 844，示例计时 12:48。
- [初版今天页](android-today-v2-preview.png)与[初版专注页](android-focus-v2-preview.png)保留用于对比。

效果图中的底部导航仅用于表达位置；实现保留 Alice 原有图标和文字。系统状态栏由 Android 管理，网页截图不模拟系统信号、电量和时间。

## 界面约定

- 顶部只保留可切换日期的标题、日期说明与新增按钮。新增进入 Alice 的手动安排，不在今天页直接输入。
- 待办、已完成、待决定通过三个分类切换，一屏只展示当前分类。分类支持触控和键盘左右键。
- 待办内部先显示进行中，再显示接下来的计划。进行中卡固定 132px，高亮墨绿；普通任务卡固定 88px，完成卡固定 76px。
- 普通卡标题单行省略，进行中标题最多两行，点击名称打开详情。每张卡片只有一个主要动作，其他操作放在详情面板。
- 专注页展示任务、原定时段、实际已专注时长、完成和返回操作。圆环参考预计时长显示经过的比例，到点不会自动完成任务。返回后继续不会清零已有执行记录中的计时。
- 已完成只展示名称、时段、完成标记；错过任务在待决定中展示原日期和时段，不混入待办。
- 今天汇总所有仍需决定的错过任务；其他日期只显示对应日期的错过任务。切换日期返回待办分类。

## 对照设计稿的视觉微调

- 从设计图的留白区域取样，像素接近 `#F8F8F5`；安卓页面底色统一到这个近白色，减少原先 `#F5F5EF` 的黄灰感。普通卡片为 `#FAFAF8`，以轻边框而非明显投影区分层级。
- 普通卡的绿色侧边从局部短线改为 7px 全高色带，由卡片圆角裁切，文字统一从左侧 24px 起排。
- 字号层级：日期 15px、分类 15px、组标题 16px、普通任务名称 19px、进行中名称 22px、时段 15px；深色卡装饰改为细圆弧。
- 专注任务名称为 28px，时段与辅助文字为 16px，计时数字根据屏宽在 42–54px 之间调整；圆环按屏宽和可用高度共同缩放，并补充进度端点。
- 中文优先采用 Noto Sans 系列、微软雅黑、苹方等无衬线字体；浏览器字体审计确认当前预览的任务标题实际使用 Noto Sans SC。
- 核对 320px 小屏，完成与返回操作保持可达，保留底部导航。桌面网页不使用这些安卓样式。

## 绘图提示词

以下为生成概念图时使用的提示词。图片用于设计参考，不作为应用中的页面背景。

```text
Use case: ui-mockup. Create a polished high-fidelity Android mobile task scheduling app UI design board, TWO flat mobile screens side by side, no device mockup, no perspective. App is Alice, Chinese UI, understated editorial/product design, beautifully balanced generous space and exceptionally legible modern sans serif Chinese fonts. Warm near-white #F7F8F4 background, forest green #214F40 accent, dark charcoal text, sage green small accents, subtle thin borders, rounded 20px cards, no gaudy gradients. Show standard Android status bar with 09:41 and signal/battery with proper top safe area. Each screen 390x844 proportions.

LEFT '今天' main screen: header upper left bold 今天 with small down chevron that opens date picker, date subtitle '10月24日 星期六'. Upper right small circular outlined plus button for add plan. Below header a minimal 3-way segmented selector '待办 3' selected in green pale pill, '已完成 2', '待决定 1'. Then small section label '进行中'. One 120px-height dark forest green current-task card, title '整理项目资料', start/end time '10:00 – 10:30' with small clock icon, small white/pale rounded button at bottom right with play icon '继续专注', subtle decorative thin concentric arcs on right, no extra motivational text. Below small label '接下来' with tiny count 2 at right. Two uniform height light task cards, title '完成阅读训练', time '14:00 – 14:30', and title '晚间拉伸', time '20:00 – 20:30'; small circular play action on right, subtle sage vertical accent or tiny outlined time marker on left. Cards are spacious and tidy, not too many buttons. Plenty of white space after task list. Bottom navigation white surface with very subtle top rule, five familiar line icons and exact labels '今天' 'Alice' '便签' '分析' '设置', first selected with pale green icon background. No floating giant text banners, no progress charts, no week calendar strip.

RIGHT focus screen: same Android top safe area, small header '专注' left, rounded ghost close button top right. Centered task title '整理项目资料', small planned time '10:00 – 10:30'. Thin elegant sage circular ring with center time '12:48' and small caption '已专注'. Below a single primary forest green rounded button with check icon '完成任务', secondary subtle text '返回任务'. Same bottom five navigation labels and icons as left to preserve established navigation.

Show real implementable UI not decorative concept art. All Chinese labels exact, crisp and readable, refined alignment and spacing, typography hierarchy clear. No slogans, no illustrations, no unnecessary text. Board background pale neutral gray, screens straight on and clean.
```

## 验证

- Web 类型和代码规范检查、38 项单元测试、5 项移动端流程、Web/PWA 构建通过。
- 核对 320、360、390px 窄屏；覆盖分类隔离、长短任务同高、日期切换、真实点选任务、继续专注不清零与完成任务。
- 本次没有同步 Android 资源或重建 APK，实际手机安装包待后续更新。
