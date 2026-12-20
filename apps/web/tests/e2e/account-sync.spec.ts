import { expect, test } from '@playwright/test';

test('本地便签经账号确认后才进入云端快照', async ({ page }) => {
  let cloud: { revision: number; backup: Record<string, unknown> | null } = {
    revision: 0, backup: null,
  };
  await page.route('**/api/v1/account/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = {
      'Access-Control-Allow-Origin': 'http://127.0.0.1:5173',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'content-type, authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers });
      return;
    }
    let body: unknown;
    if (path.endsWith('/login')) body = { user_id: 'alice', username: 'alice', token: '' };
    else if (path.endsWith('/me')) body = { user_id: 'alice', username: 'alice', session_id: 'web-1' };
    else if (path.endsWith('/devices')) body = { current_session_id: 'web-1', devices: [] };
    else if (path.endsWith('/snapshot') && request.method() === 'GET') body = cloud;
    else if (path.endsWith('/snapshot') && request.method() === 'PUT') {
      const sent = request.postDataJSON() as { expected_revision: number; backup: Record<string, unknown> };
      expect(sent.expected_revision).toBe(cloud.revision);
      cloud = { revision: cloud.revision + 1, backup: sent.backup };
      body = { revision: cloud.revision };
    } else body = { ok: true };
    await route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(body) });
  });

  await page.goto('/notes');
  await page.getByRole('button', { name: '新建便签' }).click();
  await page.getByLabel('便签标题').fill('云端验收');
  await page.getByLabel('便签内容').fill('电脑上的便签正文');
  await page.getByRole('button', { name: '返回便签' }).click();
  await page.goto('/settings');
  await page.getByLabel('用户名').fill('alice');
  await page.getByLabel('密码', { exact: true }).fill('correct horse battery staple');
  expect(cloud.backup).toBeNull();
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByText('当前账号：')).toBeVisible();
  expect(cloud.backup).toBeNull();
  await page.getByRole('button', { name: '核对后合并并开启同步' }).click();
  await expect(page.getByText(/同步完成：云端版本 1/)).toBeVisible();
  const notes = cloud.backup?.notes as Array<{ title: string; content: string }>;
  expect(notes).toEqual(expect.arrayContaining([expect.objectContaining({
    title: '云端验收', content: '电脑上的便签正文',
  })]));
});
