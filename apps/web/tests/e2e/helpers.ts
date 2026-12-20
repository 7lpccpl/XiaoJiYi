import type { Page } from '@playwright/test';

export async function addTodayTask(page: Page, title: string, options: { imminent?: boolean } = {}): Promise<void> {
  await page.getByRole('button', { name: '添加安排' }).click();
  await page.getByLabel('手动任务名称').fill(title);
  if (options.imminent) {
    const soon = new Date(Date.now() + 2 * 60_000);
    const date = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, '0')}-${String(soon.getDate()).padStart(2, '0')}`;
    const time = `${String(soon.getHours()).padStart(2, '0')}:${String(soon.getMinutes()).padStart(2, '0')}`;
    await page.getByLabel('手动安排日期').fill(date);
    await page.getByLabel('手动安排时间').fill(time);
  }
  await page.getByRole('button', { name: '预览安排' }).click();
  await page.getByRole('region', { name: '待确认的手动安排' }).getByRole('button', { name: '确认安排' }).click();
  await page.getByRole('link', { name: '今天' }).first().click();
}
