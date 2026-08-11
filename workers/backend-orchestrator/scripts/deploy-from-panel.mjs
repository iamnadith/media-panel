import { spawn } from 'node:child_process';
import { chmod, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const panelUrl = (process.env.MEDIA_PANEL_BASE_URL || '').replace(/\/+$/, '');
const secret = process.env.ORCHESTRATOR_SHARED_SECRET || '';
if (!panelUrl || !secret) {
  throw new Error('MEDIA_PANEL_BASE_URL and ORCHESTRATOR_SHARED_SECRET required');
}
const response = await fetch(`${panelUrl}/api/processing/deployment-config`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${secret}` },
  signal: AbortSignal.timeout(30_000),
});
if (!response.ok) {
  throw new Error(`Panel configuration request failed (${response.status})`);
}
const file = join(tmpdir(), `backend-orchestrator-${randomUUID()}.json`);
await writeFile(file, JSON.stringify(await response.json()), 'utf8');
await chmod(file, 0o600).catch(() => undefined);
try {
  const command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  await new Promise((resolve, reject) => {
    const child = spawn(command, ['wrangler', 'deploy', '--secrets-file', file], {
      stdio: 'inherit',
      env: process.env,
    });
    child.once('error', reject);
    child.once('exit', code => code === 0
      ? resolve()
      : reject(new Error(`Wrangler deploy failed (${code})`)));
  });
} finally {
  await rm(file, { force: true });
}
