import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const files = ['packages/contracts/openapi.json', 'packages/contracts/src/api.ts', 'apps/web/src/services/relay-contracts.json'];
const before = files.map((path) => readFileSync(path));
const generated = process.platform === 'win32'
  ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'pnpm contracts:generate'], {
    cwd: process.cwd(),
    stdio: 'inherit',
  })
  : spawnSync('pnpm', ['contracts:generate'], {
  cwd: process.cwd(),
  stdio: 'inherit',
  });
if (generated.error) throw generated.error;
if (generated.status !== 0) process.exit(generated.status ?? 1);

const stale = files.filter((path, index) => !before[index].equals(readFileSync(path)));
if (stale.length) {
  process.stderr.write(`接口契约已过期，请重新生成并提交：${stale.join(', ')}\n`);
  process.exit(1);
}
process.stdout.write('接口契约与 API 一致。\n');
