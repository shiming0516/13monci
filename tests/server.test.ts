import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { JsonStore } from '../src/main/store.ts';
import { SyncManager } from '../src/main/sync.ts';
import { LocalServer } from '../src/main/server.ts';

test('server injects the SDK without modifying the source workbench', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bili-local-server-'));
  const workbench = path.join(directory, 'workbench');
  await import('node:fs/promises').then(({ mkdir }) => mkdir(workbench));
  const source = '<!doctype html><html><head><title>Test</title></head><body><h1>Workbench</h1></body></html>';
  await writeFile(path.join(workbench, 'index.html'), source, 'utf8');
  const store = new JsonStore(path.join(directory, 'state.json'));
  await store.load();
  await store.setConfig({ workbenchRoot: workbench, entryFile: 'index.html', autoInject: true, preferredPort: 44145, fileAccessToken: 'test' });
  const sync = new SyncManager(store);
  const server = new LocalServer({ store, sync, onHeartbeat: () => undefined, onWorkbenchExit: () => undefined });
  await server.start(44145);
  try {
    const response = await fetch(`${server.address}/workbench/`);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /bili-local-sdk\.js/);
    assert.match(html, /__BILI_LOCAL_BOOTSTRAP__/);
    assert.equal(await import('node:fs/promises').then(({ readFile }) => readFile(path.join(workbench, 'index.html'), 'utf8')), source);
    const health = await fetch(`${server.address}/api/v1/health`).then((item) => item.json()) as { ok: boolean };
    assert.equal(health.ok, true);
  } finally {
    await server.stop();
  }
});
