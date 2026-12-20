import { expect, test, type Page } from '@playwright/test';

async function selectBigFish(page: Page) {
  await page.goto('/settings');
  await page.getByRole('button', { name: '陪伴', exact: true }).click();
  await page.getByRole('button', { name: /大肥鱼 嘴硬/ }).click();
  await expect(page.locator('.app-frame')).toHaveClass(/big-fish-mode/);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('alice:android-preview', '1'));
  await page.clock.setFixedTime(new Date('2026-10-25T10:00:00+08:00'));
});

test('大肥鱼可选择、持久化，手动草案仍需确认才写入', async ({ page }, testInfo) => {
  await selectBigFish(page);
  await page.reload();
  await expect(page.locator('.app-frame')).toHaveClass(/big-fish-mode/);
  await page.getByRole('link', { name: '大肥鱼', exact: true }).click();
  await expect(page.getByRole('heading', { name: '大肥鱼', exact: true })).toBeVisible();
  await expect(page.locator('.big-fish-welcome-art')).toBeVisible();
  await expect(page.getByPlaceholder('和大肥鱼说说…')).toBeVisible();
  const composer = await page.locator('.composer').boundingBox();
  expect(composer!.x + composer!.width).toBeLessThanOrEqual(390 - 8);
  await expect(page.getByRole('button', { name: '发送', exact: true })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('chat-390.png') });
  await page.getByRole('button', { name: '手动', exact: true }).click();
  await page.getByLabel('手动任务名称').fill('阅读训练');
  await page.getByRole('button', { name: '明天', exact: true }).click();
  await page.getByRole('button', { name: '14:00', exact: true }).click();
  await page.getByRole('button', { name: '30 分钟', exact: true }).click();
  await page.getByRole('button', { name: '预览安排' }).click();
  const draft = page.getByRole('region', { name: '待确认的手动安排' });
  await expect(draft.locator('.big-fish-proposal-art')).toBeVisible();
  expect(await page.evaluate(async () => {
    const path = '/src/db/database.ts';
    const { db } = await import(path);
    return db.calendarBlocks.count();
  })).toBe(0);
  await page.screenshot({ path: testInfo.outputPath('draft-390.png') });
  await page.setViewportSize({ width: 320, height: 640 });
  await draft.getByRole('button', { name: '确认安排' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('draft-320.png') });
  await draft.getByRole('button', { name: '确认安排' }).click();
  await expect(page.getByRole('status')).toContainText('安排已保存');
  await page.getByRole('link', { name: '今天', exact: true }).click();
  await page.getByLabel('切换日期').fill('2026-10-26');
  await page.getByLabel('切换日期').focus();
  expect(await page.locator('.today-mobile-date').evaluate((node) => getComputedStyle(node).outlineStyle)).toBe('none');
  expect(await page.locator('.today-mobile-date').evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  await expect(page.getByRole('button', { name: '查看任务：阅读训练' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('深蓝任务卡、专注、完成及弹窗在小屏上保持可操作，原模式可恢复', async ({ page }, testInfo) => {
  await selectBigFish(page);
  await page.evaluate(async () => {
    const path = '/src/db/database.ts';
    const { db } = await import(path);
    const now = new Date().toISOString();
    for (const [id, title, time] of [
      ['fish-a', '整理项目资料', '14:00'], ['fish-b', '阅读训练', '16:00'],
      ['fish-c', '很长的任务名称也不能改变任务卡的高度，更不能挤掉右边的开始按钮', '20:00'],
    ]) {
      const startAt = new Date(`2026-10-25T${time}:00+08:00`).toISOString();
      await db.tasks.put({ id, title, status: 'planned', notes: '', priority: 'medium', estimatedMinutes: 30, createdAt: now, updatedAt: now });
      await db.calendarBlocks.put({ id, taskId: id, title, status: 'planned', startAt, endAt: new Date(Date.parse(startAt) + 1_800_000).toISOString(), timezone: 'Asia/Shanghai', reminderMinutesBefore: 0, createdAt: now, updatedAt: now });
    }
  });
  await page.getByRole('link', { name: '今天', exact: true }).click();
  await expect(page.locator('.is-featured')).toHaveCount(1);
  await expect(page.getByRole('tab', { name: /待办 3/ })).toBeVisible();
  const normalCards = page.getByRole('region', { name: '待办', exact: true }).locator('.task-card');
  const sizes = await normalCards.evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().height));
  expect(sizes).toEqual([88, 88]);
  expect(await normalCards.first().evaluate((card) => {
    const rail = getComputedStyle(card, '::before');
    return [rail.top, rail.bottom];
  })).toEqual(['-1px', '-1px']);
  await page.screenshot({ path: testInfo.outputPath('today-390.png') });
  await page.getByRole('button', { name: '开始专注', exact: true }).click();
  await page.evaluate(async () => {
    const path = '/src/db/database.ts';
    const { db } = await import(path);
    const record = await db.executionRecords.where('blockId').equals('fish-a').first();
    await db.executionRecords.update(record.id, { occurredAt: new Date(Date.now() - 768_000).toISOString() });
  });
  await expect(page.getByRole('timer')).toBeVisible();
  await expect(page.getByRole('timer')).toContainText('12:48');
  await expect(page.locator('.big-fish-focus-art')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('focus-390.png') });
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(page.getByRole('button', { name: '返回任务', exact: true })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('focus-320.png') });
  const art = await page.locator('.big-fish-focus-art').boundingBox();
  const finish = await page.getByRole('button', { name: '完成任务', exact: true }).boundingBox();
  expect(art!.y + art!.height).toBeLessThanOrEqual(finish!.y);
  await page.getByRole('button', { name: '完成任务', exact: true }).click();
  await expect(page.locator('.big-fish-companion')).toHaveAttribute('data-mood', 'happy');
  await page.getByRole('tab', { name: /已完成 1/ }).click();
  await expect(page.locator('.today-mobile-completed .task-card')).toHaveCount(1);
  await expect(page.locator('.today-mobile-completed .today-mobile-task-start')).toHaveCount(0);
  await page.getByRole('button', { name: '查看任务：整理项目资料' }).click();
  await expect(page.locator('.app-dialog-backdrop.big-fish-mode')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('details-320.png') });
  await page.getByRole('button', { name: '关闭弹窗' }).click();
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: '陪伴', exact: true }).click();
  await page.getByRole('button', { name: /Alice 可靠/ }).click();
  await expect(page.locator('.app-frame')).not.toHaveClass(/big-fish-mode/);
  await expect(page.getByRole('navigation', { name: '移动端导航' }).getByRole('link', { name: 'Alice', exact: true })).toBeVisible();
  await page.getByRole('link', { name: '今天', exact: true }).click();
  await expect(page.locator('.big-fish-companion')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: /已完成 1/ })).toBeVisible();
});

test('聊天中的头像、草案和发送操作不拥挤，桌面模式沿用相同主题', async ({ page }, testInfo) => {
  await selectBigFish(page);
  await page.evaluate(async () => {
    const path = '/src/db/operations.ts';
    const { addMessage, storeProposals } = await import(path);
    const user = await addMessage('user', '明天下午两点，安排半小时阅读。');
    const dbPath = '/src/db/database.ts';
    const { db } = await import(dbPath);
    await db.messages.update(user.id, { createdAt: new Date(Date.now() - 1000).toISOString() });
    const reply = await addMessage('assistant', '草案放好啦，确认后再安排。');
    await storeProposals(reply.id, [{ kind: 'create_schedule', title: '阅读训练', start_at: '2026-10-26T14:00:00+08:00', end_at: '2026-10-26T14:30:00+08:00', rationale: '按你选的时间安排。', task_id: null }]);
  });
  await page.getByRole('link', { name: '大肥鱼', exact: true }).click();
  await expect(page.locator('.big-fish-message-avatar')).toBeVisible();
  expect(await page.locator('.message-row.user .message-bubble').evaluate((bubble) => getComputedStyle(bubble).color)).toBe('rgb(28, 39, 64)');
  await expect(page.locator('.message-row.assistant .proposal-card')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('conversation-390.png') });
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(page.getByRole('button', { name: '确认安排' })).toBeVisible();
  const send = await page.getByRole('button', { name: '发送', exact: true }).boundingBox();
  expect(send!.x + send!.width).toBeLessThanOrEqual(320 - 8);
  await page.screenshot({ path: testInfo.outputPath('conversation-320.png') });
  await page.evaluate(() => localStorage.removeItem('alice:android-preview'));
  // addInitScript re-enables the preview only on reload; this navigation is client-side.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('link', { name: '便签', exact: true }).first().click();
  await expect(page).toHaveURL(/\/notes$/);
  await expect(page.getByRole('region', { name: '便签列表', exact: true })).toBeVisible();
  await expect(page.locator('.app-frame.big-fish-mode')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('desktop-notes.png') });
});

test('七张原图可加载，用餐和夜间插画仅作空闲状态呈现', async ({ page }, testInfo) => {
  await selectBigFish(page);
  for (const name of ['hello', 'meal', 'working', 'sleep', 'planning', 'start', 'happy']) {
    const response = await page.request.get(`/personas/big-fish/${name}.png`);
    expect(response.ok()).toBe(true);
    expect(response.headers()['content-type']).toContain('image/png');
  }
  await page.clock.setFixedTime(new Date('2026-10-25T12:00:00+08:00'));
  await page.getByRole('link', { name: '今天', exact: true }).click();
  await expect(page.locator('.big-fish-companion')).toHaveAttribute('data-mood', 'meal');
  await page.screenshot({ path: testInfo.outputPath('meal-390.png') });
  await page.clock.setFixedTime(new Date('2026-10-25T23:00:00+08:00'));
  await page.reload();
  await expect(page.locator('.big-fish-companion')).toHaveAttribute('data-mood', 'sleep');
  await page.evaluate(async () => {
    const path = '/src/state/ui.ts';
    const { useUiStore } = await import(path);
    useUiStore.getState().notify({ id: 'fish-reminder', title: '阅读训练', body: '14:00 开始', category: 'upcoming' });
  });
  await expect(page.locator('.big-fish-reminder-art')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('reminder-390.png') });
});
