import { expect, test } from '@playwright/test';

for (const persona of ['alice', 'whale_girl'] as const) {
  const name = persona === 'alice' ? 'Alice' : '大肥鱼';
  test(`${name}：只有聊天记录滚动，顶部与输入栏独立`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem('alice:android-preview', '1');
      const original = Element.prototype.scrollTo;
      Element.prototype.scrollTo = function (...args: Parameters<Element['scrollTo']>) {
        if (this.classList.contains('conversation')) {
          const calls = JSON.parse(sessionStorage.getItem('chat-scroll-calls') ?? '[]');
          calls.push(typeof args[0] === 'object' ? args[0].behavior : 'auto');
          sessionStorage.setItem('chat-scroll-calls', JSON.stringify(calls));
        }
        return original.apply(this, args);
      };
    });
    await page.goto('/today');
    await expect(page.getByRole('heading', { name: '今天', exact: true })).toBeVisible();
    await page.evaluate(async (personaId) => {
      const path = '/src/db/database.ts';
      const { db, initializeDatabase } = await import(path);
      await initializeDatabase();
      await db.preferences.update('default', { personaId });
      await db.messages.bulkPut(Array.from({ length: 40 }, (_, i) => ({
        id: `scroll-${i}`, role: i % 2 ? 'assistant' : 'user',
        content: `第 ${i + 1} 条：一起看看今天的安排。任务草案仍然需要确认。`,
        createdAt: new Date(Date.now() - (40 - i) * 1000).toISOString(),
      })));
    }, persona);
    const nav = page.getByRole('navigation', { name: '移动端导航' });
    await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
    await nav.getByRole('link', { name, exact: true }).click();
    const header = page.locator('.assistant-header');
    const chat = page.getByRole('region', { name: '聊天记录', exact: true });
    await expect(chat.locator('.message-row')).toHaveCount(40);
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('chat-scroll-calls') ?? '[]')[0])).toBe('instant');
    await expect.poll(() => chat.evaluate((node) => Math.abs(node.scrollHeight - node.clientHeight - node.scrollTop))).toBeLessThan(2);
    for (const size of [{ width: 390, height: 844 }, { width: 320, height: 640 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(size);
      await chat.evaluate((node) => node.scrollTo({ top: 0, behavior: 'instant' }));
      const top = await header.boundingBox();
      const composer = await page.locator('.composer').boundingBox();
      await chat.hover();
      await page.mouse.wheel(0, 600);
      await expect.poll(() => chat.evaluate((node) => node.scrollTop)).toBeGreaterThan(100);
      expect((await header.boundingBox())!.y).toBeCloseTo(top!.y, 0);
      expect((await page.locator('.composer').boundingBox())!.y).toBeCloseTo(composer!.y, 0);
      expect(await page.locator('.main-content').evaluate((node) => node.scrollTop)).toBe(0);
      await expect(page.getByRole('button', { name: '手动', exact: true })).toBeInViewport();
      await expect(page.getByRole('button', { name: '发送', exact: true })).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`chat-scroll-${size.width}.png`) });
    }

    const beforeReply = await header.boundingBox();
    await page.evaluate(async () => {
      const path = '/src/db/database.ts';
      const { db } = await import(path);
      await db.messages.add({ id: 'new-reply', role: 'assistant', content: '新回复只滚动聊天区域。', createdAt: new Date().toISOString() });
    });
    await expect(chat.getByText('新回复只滚动聊天区域。', { exact: true })).toBeInViewport();
    expect((await header.boundingBox())!.y).toBeCloseTo(beforeReply!.y, 0);
    expect(await page.locator('.main-content').evaluate((node) => node.scrollTop)).toBe(0);

    // Simulate Android's resized viewport after the keyboard opens.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByLabel('给 Alice 发消息').focus();
    await page.setViewportSize({ width: 390, height: 420 });
    await expect(header).toBeInViewport();
    await expect(page.getByRole('button', { name: '发送', exact: true })).toBeInViewport();
    await expect(nav).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('chat-keyboard.png') });
    await page.getByRole('button', { name: '手动', exact: true }).click();
    const manual = page.locator('.manual-planning');
    const top = await header.boundingBox();
    await page.getByRole('button', { name: '预览安排', exact: true }).scrollIntoViewIfNeeded();
    expect(await manual.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    expect((await header.boundingBox())!.y).toBeCloseTo(top!.y, 0);
    await expect(page.getByRole('button', { name: '对话', exact: true })).toBeInViewport();
  });
}
