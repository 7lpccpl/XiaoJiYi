import { expect, test } from '@playwright/test';
import { addTodayTask } from './helpers';

test('分析先给出结论，能根据真实任务继续对话并保留记录', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('/settings');
  await page.getByRole('button', { name: '清除本地数据' }).click();
  await expect(page.getByRole('status')).toHaveText('本地数据已清除。');
  await page.goto('/today');
  await addTodayTask(page, '完成阅读训练');
  await page.getByRole('button', { name: '先做 5 分钟' }).click();
  await page.getByRole('button', { name: '完成' }).click();
  await expect(page.getByRole('status').filter({ hasText: '完成阅读训练' })).toBeVisible();

  const requests: Array<{ mode: string; tasks: Array<{ title: string; status: string }> }> = [];
  await page.route('**/api/v1/analysis/respond', async (route) => {
    const body = route.request().postDataJSON() as { mode: string; tasks: Array<{ title: string; status: string }> };
    requests.push(body);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      headline: '阅读已经完成，可以保留这段有效节奏。',
      evidence: ['「完成阅读训练」已完成。'],
      suggestion: '如果愿意，明天也可以从一个小步骤开始。',
      reply: '你完成了阅读训练。今天最有帮助的条件是什么？',
      provider: 'mock',
    }) });
  });

  await page.goto('/analysis');
  await expect(page.getByRole('heading', { name: '有疑问，直接问 Alice' })).toBeVisible();
  await page.getByRole('button', { name: '请 Alice 分析' }).click();
  await expect(page.getByRole('heading', { name: '阅读已经完成，可以保留这段有效节奏。' })).toBeVisible();
  expect(requests[0].mode).toBe('summary');
  expect(requests[0].tasks).toEqual(expect.arrayContaining([
    expect.objectContaining({ title: '完成阅读训练', status: 'completed' }),
  ]));
  await page.getByLabel('向 Alice 提问').fill('我怎样保持这个节奏？');
  await page.getByRole('button', { name: '发送分析问题' }).click();
  await expect(page.getByText('你完成了阅读训练。今天最有帮助的条件是什么？')).toBeVisible();
  expect(requests[1].mode).toBe('chat');
  await page.reload();
  await expect(page.getByRole('heading', { name: '阅读已经完成，可以保留这段有效节奏。' })).toBeVisible();
  await expect(page.getByText('我怎样保持这个节奏？')).toBeVisible();
  await page.goto('/alice');
  await expect(page.getByText('我怎样保持这个节奏？')).toHaveCount(0);
});
