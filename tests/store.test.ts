import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

process.env.BILI_LOCAL_ALLOW_PLAINTEXT = '1';

test('store upserts and orders videos without duplicates', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bili-local-store-'));
  const { JsonStore } = await import('../src/main/store.ts');
  const store = new JsonStore(path.join(directory, 'state.json'));
  await store.load();
  await store.setCredential({ cookie: 'SESSDATA=private-cookie', createdAt: new Date().toISOString() });
  await store.upsertVideos([
    { bvid: 'BV1', aid: 1, title: 'old', description: '', cover: '', publishedAt: 1, duration: '', views: 1, danmaku: 0, comments: 0, favorites: 0, url: '' },
    { bvid: 'BV2', aid: 2, title: 'new', description: '', cover: '', publishedAt: 3, duration: '', views: 1, danmaku: 0, comments: 0, favorites: 0, url: '' },
  ]);
  await store.upsertVideos([{ bvid: 'BV1', aid: 1, title: 'updated', description: '', cover: '', publishedAt: 2, duration: '', views: 2, danmaku: 0, comments: 0, favorites: 0, url: '' }]);
  assert.deepEqual(store.videos.map((item) => item.bvid), ['BV2', 'BV1']);
  assert.equal(store.videos[1].title, 'updated');
  assert.doesNotMatch(await readFile(path.join(directory, 'state.json'), 'utf8'), /SESSDATA/);
});

test('live events update current session summaries', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bili-local-events-'));
  const { JsonStore } = await import('../src/main/store.ts');
  const store = new JsonStore(path.join(directory, 'state.json'));
  await store.load();
  await store.startSession(123);
  await store.addEvent({ id: 'e1', type: 'danmu', roomId: 123, content: 'hello', occurredAt: Date.now() });
  await store.addEvent({ id: 'e2', type: 'gift', roomId: 123, content: 'gift', occurredAt: Date.now() });
  assert.equal(store.sessions[0].eventCount, 2);
  assert.equal(store.sessions[0].danmakuCount, 1);
  assert.equal(store.sessions[0].giftCount, 1);
});
