import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => window.localStorage.setItem('alice:android-preview', '1'));
});

test('安卓布局从今天进入 Alice 手动安排并确认', async ({ page }, testInfo) => {
  await page.goto('/today');
  await expect(page.locator('.android-app')).toBeVisible();
  await expect(page.getByRole('heading', { name: '今天', exact: true })).toBeVisible();
  await expect(page.getByText('今天，先做好一件事。')).toHaveCount(0);
  await expect(page.getByLabel('快速添加今天的任务')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('today.png') });

  await page.getByRole('button', { name: '添加安排' }).click();
  await expect(page).toHaveURL(/\/alice$/);
  await expect(page.getByRole('button', { name: '手动', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '对话', exact: true }).click();
  await expect(page.getByRole('heading', { name: '今天想聊些什么？' })).toBeVisible();
  await page.getByRole('button', { name: '手动', exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath('manual.png') });
  await page.getByLabel('手动任务名称').fill('明晚阅读');
  await page.getByRole('button', { name: '明天' }).click();
  await page.getByRole('button', { name: '20:00' }).click();
  await page.getByRole('button', { name: '30 分钟' }).click();
  await page.getByRole('button', { name: '预览安排' }).click();
  await expect(page.getByRole('region', { name: '待确认的手动安排' })).toContainText('明晚阅读');
  await page.screenshot({ path: testInfo.outputPath('proposal.png') });
  await page.getByRole('region', { name: '待确认的手动安排' }).getByRole('button', { name: '确认安排' }).click();
  await expect(page.getByRole('status')).toContainText('安排已保存');

  await page.getByRole('link', { name: '今天' }).click();
  const tomorrow = await page.evaluate(() => {
    const date = new Date();
    date.setDate(date.getDate() + 1);
    return date.toISOString().slice(0, 10);
  });
  await page.getByLabel('切换日期').fill(tomorrow);
  await expect(page.getByText('明晚阅读')).toBeVisible();
});

test('安卓任务按状态收纳，长标题不撑高，专注跟随点选任务', async ({ page }, testInfo) => {
  await page.clock.setFixedTime(new Date('2026-10-24T11:15:00+08:00'));
  await page.goto('/today');
  await expect(page.getByRole('heading', { name: '今天', exact: true })).toBeVisible();
  await page.evaluate(async () => {
    const modulePath = '/src/db/database.ts';
    const { db } = await import(modulePath);
    const now = new Date().toISOString();
    const rows = [
      ['a', '整理资料', 'in_progress', '10:00'],
      ['b', '完成报告', 'in_progress', '11:00'],
      ['c', '短任务', 'planned', '14:00'],
      ['d', '这是一个非常长的任务名称，需要保证卡片尺寸不被名称撑开，也能够点击查看全部文字', 'planned', '15:00'],
      ['e', '已经完成的任务', 'completed', '07:00'],
      ['f', '昨日错过的任务', 'missed', '08:00'],
    ];
    await db.calendarBlocks.clear();
    await db.tasks.clear();
    for (const [id, title, status, time] of rows) {
      const date = id === 'f' ? '2026-10-23' : '2026-10-24';
      const startAt = new Date(`${date}T${time}:00+08:00`).toISOString();
      await db.tasks.put({ id, title, status: status === 'missed' ? 'planned' : status, notes: '', priority: 'medium', estimatedMinutes: 30, createdAt: now, updatedAt: now });
      await db.calendarBlocks.put({ id, taskId: id, title, status, startAt, endAt: new Date(Date.parse(startAt) + 30 * 60_000).toISOString(), timezone: 'Asia/Shanghai', reminderMinutesBefore: 0, createdAt: now, updatedAt: now });
      if (status === 'in_progress') await db.executionRecords.put({ id: `start-${id}`, taskId: id, blockId: id, event: 'started', occurredAt: startAt });
      await db.reminderReceipts.put({ id: `missed-${id}-${startAt}`, deliveredAt: now });
    }
  });
  await page.reload();
  await expect(page.getByRole('region', { name: '进行中', exact: true }).locator('.task-card')).toHaveCount(2);
  const planned = page.getByRole('region', { name: '待办', exact: true });
  await expect(planned.locator('.task-card')).toHaveCount(2);
  await expect(page.getByRole('region', { name: '已完成', exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: '待决定', exact: true })).toHaveCount(0);
  const heights = await planned.locator('.task-card').evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().height));
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('task-groups.png') });
  await page.getByRole('tab', { name: /已完成/ }).click();
  await expect(page.getByRole('region', { name: '已完成', exact: true }).locator('.task-card')).toHaveCount(1);
  await expect(page.getByRole('region', { name: '进行中', exact: true })).toHaveCount(0);
  await page.getByRole('tab', { name: /待决定/ }).click();
  await expect(page.getByRole('button', { name: '查看任务：昨日错过的任务' })).toBeVisible();
  await page.getByRole('tab', { name: /待办/ }).click();
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('task-groups-320.png') });
  await page.locator('.task-card').filter({ hasText: '完成报告' }).getByRole('button', { name: '继续专注', exact: true }).click();
  await expect(page.getByRole('region', { name: '当前专注任务' })).toContainText('完成报告');
  await expect(page.getByRole('region', { name: '当前专注任务' })).not.toContainText('整理资料');
  await expect(page.getByRole('timer', { name: '专注计时' })).toContainText('15:00');
  await page.screenshot({ path: testInfo.outputPath('focus-320.png') });
  await page.getByRole('button', { name: '返回任务' }).click();
  await page.locator('.task-card').filter({ hasText: '完成报告' }).getByRole('button', { name: '继续专注', exact: true }).click();
  await expect(page.getByRole('timer', { name: '专注计时' })).toContainText('15:00');
  await page.getByRole('button', { name: '完成任务', exact: true }).click();
  await expect(page.getByRole('tab', { name: /已完成 2/ })).toBeVisible();
  await page.getByLabel('切换日期').fill('2026-10-25');
  await expect(page.getByText('这一天没有安排')).toBeVisible();
  await expect(page.getByRole('button', { name: '查看任务：昨日错过的任务' })).toHaveCount(0);
  await page.getByRole('button', { name: '回到今天' }).click();
  await expect(planned.locator('.task-card')).toHaveCount(2);
  await page.evaluate(async () => {
    const modulePath = '/src/db/database.ts';
    const { db } = await import(modulePath);
    for (const [id, title] of [['a', '整理项目资料'], ['c', '完成阅读训练'], ['d', '晚间拉伸']]) {
      await db.tasks.update(id, { title });
      await db.calendarBlocks.update(id, { title });
    }
    await db.executionRecords.update('start-a', { occurredAt: new Date(Date.now() - 768_000).toISOString() });
  });
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: '查看任务：整理项目资料' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('today-design-390.png') });
  await page.getByRole('button', { name: '继续专注', exact: true }).click();
  await expect(page.getByRole('region', { name: '当前专注任务' })).toContainText('整理项目资料');
  await expect(page.getByRole('navigation', { name: '移动端导航' })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('focus-design-390.png') });
});

test('窄屏手动安排可滚动到确认操作且无横向溢出', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/alice');
  await page.getByRole('button', { name: '手动', exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('manual-320.png') });
  await page.getByLabel('手动任务名称').fill('短任务');
  await page.getByRole('button', { name: '明天' }).click();
  await page.getByRole('button', { name: '每天重复' }).click();
  await expect(page.getByRole('button', { name: '每天重复' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '预览安排' }).click();
  await expect(page.getByRole('region', { name: '待确认的手动安排' })).toBeVisible();
  await expect(page.getByRole('region', { name: '待确认的手动安排' })).toContainText('未来 30 天');
});

test('安卓便签和设置保留操作，去掉常驻说明', async ({ page }, testInfo) => {
  await page.goto('/notes');
  await expect(page.getByRole('heading', { name: '便签', exact: true })).toBeVisible();
  await expect(page.getByText('只留下任务需要的东西。')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('notes.png') });
  await page.getByRole('button', { name: '新建', exact: true }).click();
  await expect(page.getByLabel('便签内容')).toBeVisible();
  await page.getByRole('button', { name: '返回便签' }).click();

  await page.getByRole('link', { name: '设置' }).click();
  await expect(page.getByRole('heading', { name: '设备同步' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('settings.png') });
  await page.getByRole('button', { name: '陪伴' }).click();
  await expect(page.getByRole('heading', { name: '选择陪伴方式' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '设备同步' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByRole('link', { name: '分析' }).click();
  await expect(page.getByRole('heading', { name: '问问 Alice' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('analysis.png') });
});

test('安卓独立连接中转站，清晰反馈且不依赖局域网 API', async ({ page }, testInfo) => {
  await page.clock.setFixedTime(new Date('2026-10-25T10:00:00+08:00'));
  let models: string[] = ['test-model'];
  let rejectKey = false;
  const computerRequests: string[] = [];
  page.on('request', (request) => { if (/api\/v1\/(relay\/models|assistant\/respond)/.test(request.url())) computerRequests.push(request.url()); });
  await page.route('https://relay.example/**', async (route) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return; }
    if (rejectKey) { await route.fulfill({ status: 401, json: { error: { message: 'invalid key' } }, headers }); return; }
    if (route.request().url().endsWith('/models')) {
      await route.fulfill({ json: { data: models.map((id) => ({ id })) }, headers }); return;
    }
    const request = route.request().postDataJSON();
    const probe = request.messages.at(-1).content.includes('请确认连接');
    await route.fulfill({ headers, json: { choices: [{ message: { content: JSON.stringify({
      reply: probe ? '连接成功' : '草案已准备好，确认后再安排。', confidence: 0.9, explanation: '按照你的要求。',
      proposals: probe ? [] : [{ kind: 'create_schedule', title: '阅读训练', start_at: '2026-10-26T14:00:00+08:00', end_at: '2026-10-26T14:30:00+08:00', estimated_minutes: 30, priority: 'medium', rationale: '用户明确指定。' }],
    }) } }] } });
  });
  await page.goto('/settings');
  await page.getByRole('button', { name: '开发' }).click();
  await page.getByRole('button', { name: '开启开发者模式' }).click();
  await page.getByLabel('模型提供者').selectOption('openai_compatible');
  await expect(page.getByLabel('小记忆 API 地址')).toHaveCount(0);
  await page.getByLabel('中转站 API 根地址').fill('https://relay.example/v1');
  await page.getByLabel('中转站 API 密钥').fill('test-secret');
  const checkbox = page.getByRole('checkbox', { name: '在此设备记住密钥' });
  const checkSize = await checkbox.boundingBox();
  expect(checkSize!.width).toBe(18); expect(checkSize!.height).toBe(18);
  await page.getByRole('button', { name: '检索可用模型' }).click();
  await expect(page.getByLabel('中转站模型名称')).toHaveValue('test-model');
  await expect(page.locator('.relay-connection-status')).toContainText('中转站已连接');
  await page.getByRole('button', { name: '验证并保存中转站' }).click();
  await expect(page.locator('.relay-connection-status')).toContainText('连接成功 · test-model 已响应');
  await expect(page.locator('.relay-connection-status')).toContainText('无需电脑');
  await page.screenshot({ path: testInfo.outputPath('relay-connected.png') });
  models = [];
  await page.getByRole('button', { name: '检索可用模型' }).click();
  await expect(page.getByRole('alert')).toContainText('中转站没有返回模型列表');
  await expect(page.getByLabel('中转站模型名称')).toHaveValue('test-model');
  rejectKey = true;
  await page.getByLabel('中转站 API 密钥').fill('invalid-key');
  await page.getByRole('button', { name: '验证并保存中转站' }).click();
  await expect(page.getByRole('alert')).toContainText('中转站拒绝了密钥');
  expect(await page.evaluate(() => localStorage.getItem('alice-relay-api-key'))).toBe('test-secret');
  rejectKey = false;
  await page.getByRole('link', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: '安排', exact: true }).click();
  await page.getByLabel('给 Alice 发消息').fill('明天下午两点安排半小时阅读');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.locator('.proposal-card')).toContainText('阅读训练');
  expect(await page.evaluate(async () => { const path = '/src/db/database.ts'; const { db } = await import(path); return db.calendarBlocks.count(); })).toBe(0);
  await page.getByRole('button', { name: '确认安排', exact: true }).click();
  await expect.poll(() => page.evaluate(async () => { const path = '/src/db/database.ts'; const { db } = await import(path); return db.calendarBlocks.count(); })).toBe(1);
  expect(computerRequests).toEqual([]);
});
