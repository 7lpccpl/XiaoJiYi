import { expect, test } from '@playwright/test';

test('手机自由聊天、角色日记、表情包和便签编辑形成完整闭环', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date('2026-10-26T20:00:00+08:00'));
  await page.addInitScript(() => localStorage.setItem('alice:android-preview', '1'));
  const requests: Array<Record<string, unknown>> = [];
  await page.route('**/api/v1/conversation/respond', async (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: {
      provider: 'test-text-model', reply: body.purpose === 'diary'
        ? '今日主题：书页里的小欢喜\n今天主人完成了阅读，09:12 才开始，但还是做到了。哼，本鱼的尾巴自己晃起来了。[[sticker:happy]]'
        : '开心的事情当然可以聊，不必每句话都变成计划。[[sticker:hello]]',
    } });
  });
  await page.goto('/alice');
  await expect.poll(() => page.evaluate(async () => { const path = '/src/db/database.ts'; const { db } = await import(path); return db.preferences.count(); })).toBe(1);
  await page.evaluate(async () => {
    const path = '/src/db/database.ts';
    const { db } = await import(path);
    await db.preferences.update('default', { personaId: 'whale_girl' });
    const now = new Date().toISOString();
    await db.tasks.put({ id: 'diary-task', title: '阅读', status: 'completed', notes: '', priority: 'medium', estimatedMinutes: 30, createdAt: now, updatedAt: now });
    await db.calendarBlocks.put({ id: 'diary-block', taskId: 'diary-task', title: '阅读', status: 'completed', startAt: '2026-10-26T09:00:00+08:00', endAt: '2026-10-26T09:30:00+08:00', timezone: 'Asia/Shanghai', reminderMinutesBefore: 0, createdAt: now, updatedAt: now });
    await db.executionRecords.bulkPut([
      { id: 'diary-start', taskId: 'diary-task', blockId: 'diary-block', event: 'started', occurredAt: '2026-10-26T09:12:00+08:00' },
      { id: 'diary-end', taskId: 'diary-task', blockId: 'diary-block', event: 'completed', occurredAt: '2026-10-26T09:40:00+08:00', metadata: { actualMinutes: 28 } },
    ]);
  });
  await expect(page.getByRole('heading', { name: '大肥鱼', exact: true })).toBeVisible();
  await page.getByLabel('给 Alice 发消息').fill('今天有点开心');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByText('开心的事情当然可以聊', { exact: false })).toBeVisible();
  await expect(page.getByAltText('表情包：hello')).toBeVisible();
  expect(requests[0].purpose).toBe('chat');
  await page.getByRole('button', { name: '写今天日记', exact: true }).click();
  await expect(page.getByRole('button', { name: '查看日记' })).toBeVisible();
  expect(await page.locator('.message-row').last().innerText()).toContain('日记写好了');
  expect(await page.locator('.character-text').first().evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(14);
  const diaryRequest = requests.at(-1)!;
  expect(diaryRequest.purpose).toBe('diary');
  expect(diaryRequest.day).toBe('2026-10-26');
  expect(JSON.stringify(diaryRequest.day_context)).toContain('start_offset_minutes');
  expect(JSON.stringify(diaryRequest.recent_messages)).toContain('今天有点开心');
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(page.getByRole('button', { name: '查看日记' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole('button', { name: '写今天日记', exact: true })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('chat-diary-320.png') });
  await page.getByRole('button', { name: '查看日记' }).click();
  await expect(page.getByText('作者：大肥鱼', { exact: false })).toBeVisible();
  await expect(page.getByRole('region', { name: '日记预览' })).toContainText('主人完成了阅读');
  expect((await page.getByRole('region', { name: '日记预览' }).boundingBox())!.y).toBeLessThan(280);
  await expect(page.getByAltText('表情包：happy')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('diary-note-320.png') });
  await expect(page.getByLabel('便签标题')).toHaveValue('书页里的小欢喜');
  await page.getByText('查看今日封面').click();
  const download = page.waitForEvent('download');
  await page.getByText('保存插画').click();
  expect((await download).suggestedFilename()).toBe('小记忆-2026-10-26.png');
  await page.getByLabel('关闭弹窗').click();
  await page.getByRole('button', { name: '编辑正文' }).click();
  await page.getByLabel('便签内容').fill('用户修订的日记。[[sticker:working]]');
  await page.getByRole('button', { name: '预览日记' }).click();
  await page.reload();
  await expect(page.getByRole('region', { name: '日记预览' })).toContainText('用户修订');
  expect(await page.evaluate(async () => { const path = '/src/db/database.ts'; const { db } = await import(path); return [await db.notes.count(), await db.calendarBlocks.count(), await db.proposals.count()]; })).toEqual([1, 1, 0]);
});
