import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('/settings');
  await page.getByRole('button', { name: '清除本地数据' }).click();
  await expect(page.getByRole('status')).toHaveText('本地数据已清除。');
});

test('手动闭环在刷新后仍然保留', async ({ page }) => {
  await page.goto('/today');
  await page.getByLabel('快速添加今天的任务').fill('完成 Alice 验收');
  await page.getByRole('button', { name: '加入今天' }).click();
  await expect(page.getByText('完成 Alice 验收')).toBeVisible();
  await page.getByRole('button', { name: '开始' }).click();
  await page.getByRole('button', { name: '完成' }).click();
  await expect(page.getByText('已完成')).toBeVisible();
  await page.reload();
  await expect(page.getByText('完成 Alice 验收')).toBeVisible();
  await page.getByRole('link', { name: '分析' }).click();
  await expect(page.getByText('完成率')).toBeVisible();
});

test('Alice 草案必须确认后才进入今天', async ({ page }) => {
  await page.goto('/alice');
  await page.getByLabel('给 Alice 发消息').fill('今天下午三点安排30分钟整理项目');
  await page.getByRole('button', { name: '发送' }).click();

  const proposal = page.locator('.proposal-card');
  await expect(proposal).toContainText('等待你的确认');
  await expect(proposal).toContainText('整理项目');
  await proposal.getByRole('button', { name: '确认安排' }).click();
  await expect(page.getByText('已经保存到本地日程。')).toBeVisible();

  await page.getByRole('link', { name: '今天' }).first().click();
  await expect(page.getByText('整理项目')).toBeVisible();
});

test('任务可以推迟并完成，同时反馈推迟次数', async ({ page }) => {
  await page.goto('/today');
  await page.getByLabel('快速添加今天的任务').fill('拆分下一步');
  await page.getByRole('button', { name: '加入今天' }).click();

  const task = page.locator('.task-card').filter({ hasText: '拆分下一步' });
  await task.getByRole('button', { name: '推迟10分钟' }).click();
  await expect(page.getByText('已经推迟 1 次')).toBeVisible();
  await task.getByRole('button', { name: '开始' }).click();
  await task.getByRole('button', { name: '完成' }).click();
  await expect(task.getByText('已完成')).toBeVisible();
});

test('表达风格和监督强度刷新后仍然保留', async ({ page }) => {
  await page.getByRole('button', { name: '热情' }).click();
  await page.getByLabel('监督强度').selectOption('strict');
  await page.reload();

  await expect(page.getByRole('button', { name: '热情' })).toHaveClass(/selected/);
  await expect(page.getByLabel('监督强度')).toHaveValue('strict');
});
