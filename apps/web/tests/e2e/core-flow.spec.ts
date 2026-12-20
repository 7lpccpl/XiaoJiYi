import { expect, test } from '@playwright/test';
import { addTodayTask } from './helpers';

test.beforeEach(async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('/settings');
  await page.getByRole('button', { name: '清除本地数据' }).click();
  await expect(page.getByRole('status')).toHaveText('本地数据已清除。');
  await page.evaluate(() => {
    localStorage.removeItem('alice.today.focus.v1');
    localStorage.removeItem('alice.today.rest.v1');
  });
});

test('手动闭环在刷新后仍然保留', async ({ page }) => {
  await page.goto('/today');
  await addTodayTask(page, '完成 Alice 验收');
  await expect(page.getByRole('heading', { name: '完成 Alice 验收' })).toBeVisible();
  await page.getByRole('button', { name: '先做 5 分钟' }).click();
  await expect(page.getByRole('timer', { name: '专注计时' })).toBeVisible();
  await page.getByRole('button', { name: '完成' }).click();
  await expect(page.getByText('已完成', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('完成 Alice 验收')).toBeVisible();
  await page.getByRole('link', { name: '分析' }).click();
  await expect(page.getByRole('heading', { name: '有疑问，直接问 Alice' })).toBeVisible();
});

test('今天首屏突出下一步，应用内专注可退出并完成任务', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/today');
  await addTodayTask(page, '专注整理资料');
  const next = page.getByRole('region', { name: '下一步' });
  await expect(next.getByRole('heading', { name: '专注整理资料' })).toBeVisible();
  await expect(page.locator('.task-list').getByRole('heading', { name: '专注整理资料' })).toHaveCount(0);
  const box = await next.boundingBox();
  expect(box?.y).toBeLessThan(210);
  const startBox = await next.getByRole('button', { name: '先做 5 分钟' }).boundingBox();
  expect((startBox?.y ?? 1000) + (startBox?.height ?? 0)).toBeLessThan(760);
  await next.getByRole('button', { name: '进入专注' }).click();
  await expect(page.getByRole('region', { name: '当前专注任务' })).toBeVisible();
  await expect(page.getByRole('region', { name: '计划日期' })).toHaveCount(0);
  await page.getByRole('button', { name: '退出专注' }).click();
  await expect(page.getByRole('region', { name: '计划日期' })).toBeVisible();
  await next.getByRole('button', { name: '进入专注' }).click();
  await page.getByRole('button', { name: '先做 5 分钟' }).click();
  await expect(page.getByRole('timer', { name: '专注计时' })).toBeVisible();
  await page.getByRole('button', { name: '完成' }).click();
  await expect(page.getByRole('status').filter({ hasText: '专注整理资料' })).toBeVisible();
  await expect(page.getByRole('region', { name: '下一步' })).toBeVisible();
  await expect(page.getByRole('link', { name: '今天' }).first()).toBeVisible();
});

test('低精力版可开始，离开后回来能继续而不会自动完成', async ({ page }) => {
  await page.goto('/today');
  await addTodayTask(page, '整理一页资料');
  await page.getByLabel('开始时只做什么').fill('打开资料，标出第一段');
  await page.getByLabel('开始时只做什么').blur();
  await page.getByRole('button', { name: '今天状态不好？' }).click();
  await page.getByRole('button', { name: '低精力版，先做 5 分钟' }).click();
  await expect(page.getByText('今天只做低精力版本，做一点就够了。')).toBeVisible();
  await expect(page.getByText('第一步：打开资料，标出第一段')).toBeVisible();
  await expect(page.getByText(/先做 5 分钟 · 还剩/)).toBeVisible();
  await page.goto('/notes');
  await page.goto('/today');
  await expect(page.getByRole('button', { name: '继续 2 分钟' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '整理一页资料' })).toBeVisible();
  await expect(page.getByText('进行中')).toBeVisible();
  await page.getByRole('button', { name: '继续 2 分钟' }).click();
  await expect(page.getByText(/先做 2 分钟 · 还剩/)).toBeVisible();
  await expect(page.getByText('第一步：打开资料，标出第一段')).toBeVisible();
});

test('状态不好时可约定明确休息时间而不改动日程', async ({ page }) => {
  await page.goto('/today');
  await addTodayTask(page, '复习十分钟');
  await page.getByRole('button', { name: '今天状态不好？' }).click();
  const later = new Date(Date.now() + 45 * 60_000);
  const value = `${later.getFullYear()}-${String(later.getMonth() + 1).padStart(2, '0')}-${String(later.getDate()).padStart(2, '0')}T${String(later.getHours()).padStart(2, '0')}:${String(later.getMinutes()).padStart(2, '0')}`;
  await page.getByLabel('休息结束时间').fill(value);
  await page.getByRole('button', { name: '到时提醒我' }).click();
  await expect(page.getByText(/已决定休息到/)).toBeVisible();
  await expect(page.getByText('待开始')).toBeVisible();
  await page.reload();
  await expect(page.getByText(/已决定休息到/)).toBeVisible();
});

test('Alice 草案必须确认后才进入今天', async ({ page }) => {
  await page.goto('/alice');
  const now = new Date();
  const planned = new Date(now.getTime() + 60 * 60 * 1000);
  const dayLabel = planned.toDateString() === now.toDateString() ? '今天' : '明天';
  await page.getByRole('button', { name: '安排', exact: true }).click();
  await page
    .getByLabel('给 Alice 发消息')
    .fill(`${dayLabel}${planned.getHours()}点安排30分钟整理项目`);
  await page.getByRole('button', { name: '发送' }).click();

  const proposal = page.locator('.proposal-card');
  await expect(proposal).toContainText('等待你的确认');
  await expect(proposal).toContainText('整理项目');
  await proposal.getByRole('button', { name: '确认安排' }).click();
  await expect(page.getByText('已经保存到本地日程。')).toBeVisible();

  await page.getByRole('link', { name: '今天' }).first().click();
  await expect(page.getByRole('heading', { name: '整理项目' })).toBeVisible();
});

test('通用周期草案可编辑并生成后续每天的安排', async ({ page }) => {
  await page.route('**/api/v1/assistant/respond', async (route) => {
    const body = route.request().postDataJSON() as { calendar_context: { current_date: string } };
    const start = new Date(`${body.calendar_context.current_date}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() + 1);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      reply: '已经整理为可编辑的重复安排。', confidence: 0.9, explanation: '测试周期草案。',
      provider: 'mock', follow_up_questions: [], warnings: [], suggested_steps: [],
      proposals: [{ kind: 'recurrence', title: '每天健身', rationale: '请核对时间。', periods: [{
        name: '日常', start_date: start.toISOString().slice(0, 10), end_date: null,
        rules: [{ title: '健身', frequency: 'daily', interval: 1, weekdays: [], month_days: [],
          start_time: '20:00', duration_minutes: 30, time_source: 'suggested' }],
      }] }],
    }) });
  });
  await page.goto('/alice');
  await page.getByRole('button', { name: '安排', exact: true }).click();
  await page.getByLabel('给 Alice 发消息').fill('从明天开始每天晚上健身30分钟');
  await page.getByRole('button', { name: '发送' }).click();
  const card = page.locator('.recurrence-card');
  await expect(card).toContainText('可编辑的周期草案');
  await expect(card).toContainText('Alice 建议');
  await card.getByLabel('重复内容 1 时间').fill('19:30');
  await card.getByRole('button', { name: '确认安排' }).click();
  await expect(card).not.toBeVisible();
  await page.getByRole('link', { name: '今天' }).first().click();
  await page.getByRole('button', { name: '后一天' }).click();
  await expect(page.getByRole('heading', { name: '健身' })).toBeVisible();
  await expect(page.getByText('19:30')).toBeVisible();
});

test('缺少星期的周期草案可修正后确认', async ({ page }) => {
  await page.route('**/api/v1/assistant/respond', async (route) => {
    const body = route.request().postDataJSON() as { calendar_context: { current_date: string } };
    const start = new Date(`${body.calendar_context.current_date}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() + 1);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      reply: '请核对周期安排。', confidence: 0.9, explanation: '测试修正无效规则。',
      provider: 'mock', follow_up_questions: [], warnings: [], suggested_steps: [],
      proposals: [{ kind: 'recurrence', title: '每周复习', rationale: '待确认', periods: [{
        name: '复习期', start_date: start.toISOString().slice(0, 10), end_date: null,
        rules: [{ title: '复习', frequency: 'weekly', interval: 1, weekdays: [], month_days: [],
          start_time: '20:00', duration_minutes: 60, time_source: 'user' }],
      }] }],
    }) });
  });
  await page.goto('/alice');
  await page.getByRole('button', { name: '安排', exact: true }).click();
  await page.getByLabel('给 Alice 发消息').fill('每周复习');
  await page.getByRole('button', { name: '发送' }).click();
  const card = page.locator('.recurrence-card');
  await expect(card.getByRole('alert').first()).toContainText('日期段 1 · 重复内容 1：请至少选择一个星期');
  const cardBox = await card.boundingBox();
  expect(cardBox?.width).toBeGreaterThan(700);
  await expect(card.getByRole('button', { name: '确认安排' })).toBeDisabled();
  await expect(card.getByRole('button', { name: '修改安排' })).toBeEnabled();
  await card.getByRole('button', { name: '星期三' }).click();
  await expect(card.getByText(/未来 30 天预览 · [1-9]/)).toBeVisible();
  await expect(card.getByRole('button', { name: '确认安排' })).toBeEnabled();
});

test('可以切换日期查看后续计划', async ({ page }) => {
  await page.goto('/alice');
  await page.getByRole('button', { name: '安排', exact: true }).click();
  await page.getByLabel('给 Alice 发消息').fill('明天下午三点安排30分钟复习笔记');
  await page.getByRole('button', { name: '发送' }).click();
  await page.locator('.proposal-card').getByRole('button', { name: '确认安排' }).click();

  await page.getByRole('link', { name: '今天' }).first().click();
  await page.getByRole('button', { name: '后一天' }).click();
  await expect(page.getByRole('heading', { name: '复习笔记' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /的安排/ })).toBeVisible();
});

test('空状态可以让 Alice 自动推荐一个小任务', async ({ page }) => {
  await page.goto('/today');
  await page.locator('.empty-state.actionable').click();
  await expect(page).toHaveURL(/\/alice$/);
  await expect(page.getByText('请为我推荐一个25分钟、现在就能开始的小任务。')).toBeVisible();
});

test('Alice 输入栏保持不透底且发送按钮对齐', async ({ page }) => {
  for (const width of [1024, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/alice');
    const composer = page.locator('.composer');
    const input = composer.getByLabel('给 Alice 发消息');
    const send = composer.getByRole('button', { name: '发送' });
    await expect(input).not.toHaveAttribute('placeholder');
    const background = await composer.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(background).not.toBe('rgba(0, 0, 0, 0)');
    expect(background).not.toBe('transparent');
    const composerBox = await composer.boundingBox();
    const inputBox = await input.boundingBox();
    const sendBox = await send.boundingBox();
    expect(composerBox && inputBox && sendBox).toBeTruthy();
    expect(Math.abs((sendBox!.y + sendBox!.height / 2) - (composerBox!.y + composerBox!.height / 2))).toBeLessThan(1);
    expect(inputBox!.x + inputBox!.width).toBeLessThan(sendBox!.x);
    expect(sendBox!.x + sendBox!.width).toBeLessThanOrEqual(composerBox!.x + composerBox!.width);
  }
});

test('未命名便签退出时由 Alice 生成短标题', async ({ page }) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: '新建便签' }).click();
  await page.getByLabel('便签内容').fill('整理项目汇报需要的截图、数据和演示顺序。');
  await page.getByRole('button', { name: '返回便签' }).click();
  await expect(page.getByRole('button', { name: /整理项目汇报需要的截图/ })).toBeVisible();
});

test('便签命名失败不阻止退出', async ({ page }) => {
  await page.route('**/api/v1/notes/suggest-title', async (route) => {
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ detail: { message: '中转站密钥不可用。' } }),
    });
  });
  await page.goto('/notes');
  await page.getByRole('button', { name: '新建便签' }).click();
  await page.getByLabel('便签内容').fill('即使模型不可用也要保存的资料。');
  await page.getByRole('button', { name: '返回便签' }).click();

  await expect(page).toHaveURL(/\/notes$/);
  await expect(page.getByText('便签已保存')).toBeVisible();
  await expect(page.getByRole('button', { name: /即使模型不可用也要保存的资料/ })).toBeVisible();
});

test('便签图片保存后可重新打开和删除', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/notes');
  await page.getByRole('button', { name: '新建便签' }).click();
  await page.getByLabel('便签标题').fill('材料图片');
  await page.getByLabel('选择便签图片').setInputFiles({
    name: 'reference.svg', mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="green"/></svg>'),
  });
  await expect(page.getByRole('img', { name: '便签图片 1' })).toBeVisible();
  await page.getByRole('button', { name: '返回便签' }).click();
  await page.reload();
  await page.getByRole('button', { name: /材料图片/ }).click();
  await expect(page.getByRole('img', { name: '便签图片 1' })).toBeVisible();
  await page.getByRole('button', { name: '删除便签图片 1' }).click();
  await expect(page.getByRole('img', { name: '便签图片 1' })).not.toBeVisible();
});

test('错过任务只在需要重新决定展示，重新安排后回到下一步', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/today');
  await addTodayTask(page, '补做旧任务');
  await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('alice');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction('calendarBlocks', 'readwrite');
        const store = transaction.objectStore('calendarBlocks');
        const getAll = store.getAll();
        getAll.onsuccess = () => {
          const block = getAll.result.find((item) => item.title === '补做旧任务');
          if (!block) { reject(new Error('找不到测试任务')); return; }
          block.status = 'missed';
          block.startAt = new Date(Date.now() - 60 * 60_000).toISOString();
          block.endAt = new Date(Date.now() - 35 * 60_000).toISOString();
          store.put(block);
        };
        transaction.oncomplete = () => { database.close(); resolve(); };
        transaction.onerror = () => reject(transaction.error);
      };
    });
  });
  await page.reload();
  await page.getByRole('dialog').getByRole('button', { name: '稍后处理' }).click();
  const recovery = page.getByRole('region', { name: '需要重新决定' });
  await expect(recovery.getByText('补做旧任务')).toBeVisible();
  await expect(page.locator('.task-list').getByRole('heading', { name: '补做旧任务' })).toHaveCount(0);
  await expect(recovery.getByRole('button', { name: '安排 25 分钟' })).toHaveCount(0);
  await expect(recovery.getByRole('button', { name: '删除任务：补做旧任务' })).toBeVisible();
  await recovery.getByRole('button', { name: '今天找时间' }).click();
  const dialog = page.getByRole('dialog', { name: '调整时间草案' });
  await expect(dialog).toBeVisible();
  const bounds = await dialog.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(360);
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(640);
  await page.setViewportSize({ width: 320, height: 480 });
  const compactBounds = await dialog.boundingBox();
  expect(compactBounds).not.toBeNull();
  expect(compactBounds!.x).toBeGreaterThanOrEqual(0);
  expect(compactBounds!.x + compactBounds!.width).toBeLessThanOrEqual(320);
  expect(compactBounds!.y).toBeGreaterThanOrEqual(0);
  expect(compactBounds!.y + compactBounds!.height).toBeLessThanOrEqual(480);
  await dialog.locator('.proposal-content').evaluate((content) => {
    const details = document.createElement('p');
    details.textContent = '后续步骤较多，需要逐项确认时间。'.repeat(60);
    content.append(details);
  });
  const dialogBody = dialog.locator('.app-dialog-body');
  await expect.poll(() => dialogBody.evaluate((body) => body.scrollHeight > body.clientHeight)).toBe(true);
  const tallBounds = await dialog.boundingBox();
  expect(tallBounds!.y).toBeGreaterThanOrEqual(0);
  expect(tallBounds!.y + tallBounds!.height).toBeLessThanOrEqual(480);
  await dialog.getByRole('button', { name: '关闭弹窗' }).click();
  await expect(dialog).toHaveCount(0);
  await recovery.getByRole('button', { name: '查看待确认的时间调整' }).click();
  await dialog.getByRole('button', { name: '确认安排' }).click();
  await expect(page.getByRole('region', { name: '下一步' }).getByRole('heading', { name: '补做旧任务' })).toBeVisible();
});

test('长任务可以编辑拆分后一次性确认', async ({ page }) => {
  await page.goto('/alice');
  await page.getByRole('button', { name: '安排', exact: true }).click();
  await page.getByLabel('给 Alice 发消息').fill('明天上午九点安排三个小时准备项目汇报');
  await page.getByRole('button', { name: '发送' }).click();

  const breakdown = page.locator('.breakdown-card');
  await expect(breakdown).toContainText('可编辑的拆分草案');
  await breakdown.getByLabel('步骤 1 名称').fill('收集汇报资料');
  await breakdown.getByRole('button', { name: '删除步骤 3' }).click();
  await breakdown.getByRole('button', { name: '修改安排' }).click();
  await expect(breakdown.getByRole('status')).toContainText('修改已保存');
  await breakdown.getByRole('button', { name: '确认安排' }).click();
  await expect(page.getByText('已经把 2 个步骤保存到本地日程。')).toBeVisible();
  await expect(breakdown).not.toBeVisible();
});

test('窄屏拆分草案的序号、输入框和三个操作保持可用', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/alice');
  await page.getByRole('button', { name: '安排', exact: true }).click();
  await page.getByLabel('给 Alice 发消息').fill('明天上午九点安排三个小时准备项目汇报');
  await page.getByRole('button', { name: '发送' }).click();

  const breakdown = page.locator('.breakdown-card');
  await expect(breakdown).toBeVisible();
  const firstStep = breakdown.locator('.breakdown-steps li').first();
  const indexStyle = await firstStep.locator('.step-index').evaluate((element) => {
    const style = getComputedStyle(element);
    return { display: style.display, placeItems: style.placeItems };
  });
  expect(indexStyle).toEqual({ display: 'grid', placeItems: 'center' });
  const titleBox = await firstStep.getByLabel('步骤 1 名称').boundingBox();
  expect(titleBox?.width).toBeGreaterThan(200);

  const labels = ['确认安排', '暂不安排', '修改安排'];
  const widths = await Promise.all(labels.map(async (label) => {
    const button = breakdown.getByRole('button', { name: label });
    await expect(button).toBeVisible();
    return (await button.boundingBox())?.width ?? 0;
  }));
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
});

test('任务可以推迟并完成，同时反馈推迟次数', async ({ page }) => {
  await page.goto('/today');
  await addTodayTask(page, '拆分下一步');

  const task = page.locator('.task-card').filter({ hasText: '拆分下一步' });
  await task.getByRole('button', { name: '推迟10分钟' }).click();
  await expect(page.locator('.proposal-card')).toContainText('拆分下一步');
  await page.locator('.proposal-card').getByRole('button', { name: '确认安排' }).click();
  await expect(page.getByText('已经推迟 1 次')).toBeVisible();
  await task.getByRole('button', { name: '先做 5 分钟' }).click();
  await task.getByRole('button', { name: '完成' }).click();
  await expect(task.getByText('已完成')).toBeVisible();
});

test('追问后的新版日程草案替代旧版', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/v1/assistant/respond', async (route) => {
    calls += 1;
    const start = new Date(Date.now() + (calls + 2) * 3_600_000);
    await route.fulfill({ json: {
      reply: calls === 1 ? '你希望保留这个时间吗？' : '按补充信息更新了时间。',
      confidence: 0.9, explanation: '测试规划追问', provider: 'mock',
      proposals: [{ kind: 'create_schedule', title: calls === 1 ? '旧版安排' : '新版安排',
        start_at: start.toISOString(), end_at: new Date(start.getTime() + 1_800_000).toISOString(),
        estimated_minutes: 30, priority: 'medium', rationale: '测试' }],
      follow_up_questions: calls === 1 ? ['要改到稍晚吗？'] : [], warnings: [], suggested_steps: [],
    } });
  });
  await page.goto('/alice');
  await page.getByRole('button', { name: '安排', exact: true }).click();
  await page.getByLabel('给 Alice 发消息').fill('明天安排整理');
  await page.getByRole('button', { name: '发送' }).click();
  await expect(page.locator('.proposal-card')).toContainText('旧版安排');
  await page.getByRole('button', { name: '安排', exact: true }).click();
  await page.getByLabel('给 Alice 发消息').fill('请改晚一点');
  await page.getByRole('button', { name: '发送' }).click();
  await expect(page.locator('.proposal-card')).toHaveCount(1);
  await expect(page.locator('.proposal-card')).toContainText('新版安排');
});

test('开发者提示词保存后随请求发送', async ({ page }) => {
  await page.getByLabel('显示开发者工具').click();
  await expect(page.getByRole('link', { name: 'Debug' })).toBeVisible();
  await page.goto('/debug');
  await page.getByLabel('编辑系统提示词').fill('请用简洁的中文给出日程建议。');
  await page.getByRole('button', { name: '保存提示词' }).click();
  await expect(page.getByRole('status')).toContainText('保存在当前设备');
  let received = '';
  await page.route('**/api/v1/assistant/respond', async (route) => {
    received = route.request().postData() || '';
    await route.fulfill({ json: { reply: '收到', confidence: 1, explanation: '测试',
      provider: 'mock', proposals: [], follow_up_questions: [], warnings: [], suggested_steps: [] } });
  });
  await page.goto('/alice');
  await page.getByRole('button', { name: '安排', exact: true }).click();
  await page.getByLabel('给 Alice 发消息').fill('帮我规划一下');
  await page.getByRole('button', { name: '发送' }).click();
  await expect(page.getByText('收到', { exact: true })).toBeVisible();
  expect(received).toContain('请用简洁的中文给出日程建议。');
});

test('错过事项弹窗只出现一次，刷新后不重复', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto('/today');
  await addTodayTask(page, '需要补报的任务', { imminent: true });
  await page.reload();
  const reminderDialog = page.getByRole('dialog', { name: 'Alice 提醒' });
  await expect(reminderDialog).toContainText('需要补报的任务');
  const reminderBounds = await reminderDialog.boundingBox();
  expect(reminderBounds).not.toBeNull();
  expect(reminderBounds!.y).toBeGreaterThanOrEqual(0);
  expect(reminderBounds!.y + reminderBounds!.height).toBeLessThanOrEqual(480);
  await page.getByRole('button', { name: '稍后处理' }).click();
  await page.reload();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('临近任务弹窗可直接开始', async ({ page }) => {
  await page.goto('/alice');
  await page.getByRole('button', { name: '安排', exact: true }).click();
  await page.getByLabel('给 Alice 发消息').fill('五分钟后安排30分钟准备会议材料');
  await page.getByRole('button', { name: '发送' }).click();
  await page.locator('.proposal-card').getByRole('button', { name: '确认安排' }).click();
  await expect(page.locator('.proposal-card')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('dialog')).toContainText('准备会议材料');
  await page.getByRole('dialog').getByRole('button', { name: '开始' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '准备会议材料' })).toBeVisible();
  await expect(page.getByText('进行中')).toBeVisible();
});

test('高优先级冲突提供联合调整草案', async ({ page }) => {
  await page.goto('/alice');
  await page.getByRole('button', { name: '安排', exact: true }).click();
  await page.getByLabel('给 Alice 发消息').fill('明天下午三点安排一小时锻炼身体');
  await page.getByRole('button', { name: '发送' }).click();
  await page.locator('.proposal-card').getByRole('button', { name: '确认安排' }).click();
  await page.getByRole('button', { name: '安排', exact: true }).click();
  await page.getByLabel('给 Alice 发消息').fill('明天下午三点安排一小时紧急重要会议');
  await page.getByRole('button', { name: '发送' }).click();
  await expect(page.locator('.proposal-card')).toContainText('锻炼身体');
  await expect(page.locator('.proposal-card')).toContainText('18:00');
  await page.locator('.proposal-card').getByRole('button', { name: '确认安排' }).click();
  await page.getByRole('link', { name: '今天' }).first().click();
  await page.getByRole('button', { name: '后一天' }).click();
  await expect(page.getByRole('heading', { name: /紧急重要会议/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: '锻炼身体' })).toBeVisible();
});

test('手写便签标题不会被后台自动命名覆盖', async ({ page }) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: '新建便签' }).click();
  await page.getByLabel('便签标题').fill('我的标题');
  await page.getByLabel('便签内容').fill('需要整理的会议资料');
  await page.getByRole('button', { name: '返回便签' }).click();
  await expect(page.getByRole('button', { name: /我的标题/ })).toBeVisible();
});

test('表达风格和监督强度刷新后仍然保留', async ({ page }) => {
  await page.getByRole('button', { name: '开启开发者模式' }).click();
  await page.getByRole('button', { name: /鲸鱼娘/ }).click();
  await page.getByRole('button', { name: '热情' }).click();
  await page.getByLabel('监督强度').selectOption('strict');
  await page.getByLabel('模型提供者').selectOption('ollama');
  await page.getByLabel('模型名称').selectOption('qwen3:8b');
  await page.reload();

  await expect(page.getByRole('button', { name: /鲸鱼娘/ })).toHaveClass(/selected/);
  await expect(page.getByRole('button', { name: '热情' })).toHaveClass(/selected/);
  await expect(page.getByLabel('监督强度')).toHaveValue('strict');
  await expect(page.getByLabel('模型提供者')).toHaveValue('ollama');
  await expect(page.getByLabel('模型名称')).toHaveValue('qwen3:8b');
  await expect(page.getByText('structured_schedule_proposals')).toBeVisible();
});

test('开发者模式可以查看提示词并捕获本次 API 调试事件', async ({ page }) => {
  await page.getByLabel('显示开发者工具').click();
  await expect(page.getByRole('link', { name: 'Debug' })).toBeVisible();
  await page.goto('/alice');
  await page.getByRole('button', { name: '安排', exact: true }).click();
  await page.getByLabel('给 Alice 发消息').fill('我想学习一下');
  await page.getByRole('button', { name: '发送' }).click();
  await expect(page.getByText('我还需要确认：')).toBeVisible();

  await page.getByRole('link', { name: 'Debug' }).first().click();
  await expect(page.getByRole('heading', { name: '看见 Alice 如何思考。' })).toBeVisible();
  await expect(page.getByText('基础系统提示词')).toBeVisible();
  await expect(page.getByText('人格角色提示词')).toBeVisible();
  await expect(page.getByText('POST http://127.0.0.1:8000/api/v1/assistant/respond')).toBeVisible();
});

test('中转站配置与 小记忆 API 地址分开保存', async ({ page }) => {
  await page.getByRole('button', { name: '开启开发者模式' }).click();
  await page.route('**/api/v1/relay/models', async (route) => {
    await route.fulfill({ json: { models: ['deepseek-chat', 'deepseek-reasoner'] } });
  });
  await page.getByLabel('模型提供者').selectOption('openai_compatible');
  await page.getByLabel('中转站 API 根地址').fill('https://relay.example/v1');
  await page.getByLabel('中转站 API 密钥').fill('test-secret');
  await page.getByRole('button', { name: '检索可用模型' }).click();
  await expect(page.getByLabel('中转站模型名称')).toHaveValue('deepseek-chat');
  await page.getByLabel('中转站模型名称').selectOption('deepseek-reasoner');
  await page.getByRole('button', { name: '保存中转站配置' }).click();
  await expect(page.getByRole('status')).toContainText('中转站配置已保存');

  await page.reload();
  await expect(page.getByLabel('模型提供者')).toHaveValue('openai_compatible');
  await expect(page.getByLabel('中转站 API 根地址')).toHaveValue('https://relay.example/v1');
  await expect(page.getByLabel('中转站模型名称')).toHaveValue('deepseek-reasoner');
  await expect(page.getByLabel('小记忆 API 地址')).toHaveValue('http://127.0.0.1:8000');
  await expect(page.getByLabel('中转站 API 密钥')).toBeEmpty();
  await expect(page.getByLabel('中转站 API 密钥')).toHaveAttribute('placeholder', /密钥已保存/);
});
