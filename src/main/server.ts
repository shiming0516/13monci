import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { parse, serialize } from 'parse5';
import QRCode from 'qrcode';
import type { JsonStore } from './store.js';
import type { AppConfig, LiveEventRecord } from './types.js';
import { BilibiliAdapter } from './bilibili.js';
import { SyncManager } from './sync.js';

interface ServerOptions {
  store: JsonStore;
  sync: SyncManager;
  onHeartbeat: () => void;
  onWorkbenchExit: () => void;
}

function json(reply: FastifyReply, payload: unknown, status = 200): void { reply.code(status).type('application/json').send(payload); }
function safePath(root: string, requested: string): string | undefined {
  const candidate = path.resolve(root, requested);
  const relative = path.relative(path.resolve(root), candidate);
  return relative.startsWith('..') || path.isAbsolute(relative) ? undefined : candidate;
}

function contentType(filePath: string): string {
  const extension = path.extname(filePath).toLowerCase();
  return ({ '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2' } as Record<string, string>)[extension] ?? 'application/octet-stream';
}

export class LocalServer {
  readonly app: FastifyInstance = Fastify({ logger: false });
  readonly sessionToken = randomBytes(24).toString('hex');
  readonly adapter = new BilibiliAdapter();
  private readonly listeners = new Set<(event: LiveEventRecord) => void>();
  private port = 32145;

  constructor(private readonly options: ServerOptions) {
    this.routes();
    options.sync.onEvent((event) => this.listeners.forEach((listener) => listener(event)));
  }

  get address(): string { return `http://127.0.0.1:${this.port}`; }
  get workbenchAddress(): string { return `${this.address}/workbench/`; }

  async start(preferredPort: number): Promise<number> {
    for (let port = preferredPort; port < preferredPort + 20; port += 1) {
      try { await this.app.listen({ host: '127.0.0.1', port }); this.port = port; return port; } catch (error: any) { if (error?.code !== 'EADDRINUSE') throw error; }
    }
    throw new Error('没有可用的本地端口');
  }

  async stop(): Promise<void> { await this.app.close(); }

  private authenticate(request: FastifyRequest, reply: FastifyReply): boolean {
    const header = request.headers.authorization?.replace(/^Bearer\s+/i, '');
    const cookie = request.headers.cookie?.match(/bili_local_session=([^;]+)/)?.[1];
    if (header === this.sessionToken || cookie === this.sessionToken) return true;
    json(reply, { error: { code: 'UNAUTHORIZED', message: '本地工作台会话无效' } }, 401); return false;
  }

  private routes(): void {
    this.app.get('/api/v1/health', async (_request, reply) => json(reply, { ok: true, service: 'BiliLocalDesk', version: '0.1.0', address: this.address }));
    this.app.get('/api/v1/session', async (_request, reply) => {
      reply.header('Set-Cookie', `bili_local_session=${this.sessionToken}; HttpOnly; SameSite=Strict; Path=/`);
      json(reply, { data: { token: this.sessionToken, workbench: this.workbenchAddress } });
    });
    this.app.addHook('onRequest', async (request, reply) => {
      if (request.url.startsWith('/api/v1/') && !['/api/v1/health', '/api/v1/session'].includes(request.url.split('?')[0]) && !this.authenticate(request, reply)) return reply;
    });
    this.app.get('/api/v1/account', async (_request, reply) => json(reply, { data: this.options.store.account, lastSyncedAt: this.options.store.getSync('all').lastSyncedAt, stale: this.options.store.getSync('all').status === 'error' }));
    this.app.get('/api/v1/videos', async (request, reply) => {
      const query = request.query as { cursor?: string; limit?: string };
      const limit = Math.min(Math.max(Number(query.limit ?? 20), 1), 100);
      const offset = Number(query.cursor ?? 0);
      const data = this.options.store.videos.slice(offset, offset + limit);
      json(reply, { data, nextCursor: offset + data.length < this.options.store.videos.length ? String(offset + data.length) : undefined, lastSyncedAt: this.options.store.getSync('all').lastSyncedAt, stale: this.options.store.getSync('all').status === 'error' });
    });
    this.app.get('/api/v1/dynamics', async (request, reply) => {
      const query = request.query as { cursor?: string; limit?: string };
      const limit = Math.min(Math.max(Number(query.limit ?? 20), 1), 100);
      const offset = Number(query.cursor ?? 0);
      const data = this.options.store.dynamics.slice(offset, offset + limit);
      json(reply, { data, nextCursor: offset + data.length < this.options.store.dynamics.length ? String(offset + data.length) : undefined, lastSyncedAt: this.options.store.getSync('all').lastSyncedAt, stale: this.options.store.getSync('all').status === 'error' });
    });
    this.app.get('/api/v1/live', async (_request, reply) => json(reply, { data: this.options.store.live, lastSyncedAt: this.options.store.getSync('live').lastSyncedAt, stale: this.options.store.getSync('live').status === 'error' }));
    this.app.get('/api/v1/live/sessions', async (_request, reply) => json(reply, { data: this.options.store.sessions }));
    this.app.get('/api/v1/live/events', async (request, reply) => {
      const query = request.query as { limit?: string };
      json(reply, { data: this.options.store.events.slice(0, Math.min(Number(query.limit ?? 50), 500)) });
    });
    this.app.get('/api/v1/live/events/stream', async (request, reply) => {
      reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'Access-Control-Allow-Origin': 'null' });
      const listener = (event: LiveEventRecord) => reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
      this.listeners.add(listener);
      request.raw.on('close', () => this.listeners.delete(listener));
    });
    this.app.post('/api/v1/sync', async (_request, reply) => { void this.options.sync.sync(); json(reply, { data: { accepted: true } }, 202); });
    this.app.post('/api/v1/heartbeat', async (_request, reply) => { this.options.onHeartbeat(); json(reply, { data: { ok: true, at: new Date().toISOString() } }); });
    this.app.post('/api/v1/workbench/exit', async (_request, reply) => { this.options.onWorkbenchExit(); json(reply, { data: { ok: true } }); });
    this.app.get('/api/v1/config', async (_request, reply) => json(reply, { data: this.options.store.config ?? null }));
    this.app.post('/api/v1/config', async (request, reply) => {
      const body = request.body as Partial<AppConfig>;
      if (!body.workbenchRoot || !body.entryFile) return json(reply, { error: { code: 'INVALID_CONFIG', message: '请提供工作台目录和入口文件' } }, 400);
      const config: AppConfig = { workbenchRoot: body.workbenchRoot, entryFile: body.entryFile, autoInject: body.autoInject !== false, preferredPort: Number(body.preferredPort ?? this.port), fileAccessToken: body.fileAccessToken ?? randomBytes(16).toString('hex') };
      await this.options.store.setConfig(config);
      json(reply, { data: config });
    });
    this.app.get('/api/v1/qrcode', async (_request, reply) => {
      try {
        const qr = await this.adapter.createQr();
        json(reply, { data: { key: qr.key, image: await QRCode.toDataURL(qr.url, { margin: 1, width: 280 }) } });
      } catch (error) { json(reply, { error: { code: 'QR_CREATE_FAILED', message: error instanceof Error ? error.message : '二维码生成失败' } }, 502); }
    });
    this.app.get('/api/v1/qrcode/:key', async (request, reply) => {
      const key = (request.params as { key: string }).key;
      try {
        const result = await this.adapter.pollQr(key);
        if (result.status === 'confirmed' && result.cookie) {
          await this.options.store.setCredential({ cookie: result.cookie, refreshToken: result.refreshToken, createdAt: new Date().toISOString() });
          void this.options.sync.sync();
        }
        json(reply, { data: result });
      } catch (error) { json(reply, { error: { code: 'QR_POLL_FAILED', message: error instanceof Error ? error.message : '二维码状态获取失败' } }, 502); }
    });
    this.app.get('/workbench/*', async (request, reply) => this.serveWorkbench(request, reply));
    this.app.get('/workbench', async (request, reply) => this.serveWorkbench(request, reply));
    this.app.get('/static/*', async (request, reply) => {
      const suffix = request.url.replace(/^\/static\/?/, '').split('?')[0];
      const filePath = safePath(path.join(import.meta.dirname, '..', 'static'), suffix);
      if (!filePath) return reply.code(404).send('Not found');
      try { return reply.header('Cache-Control', 'no-store').type(contentType(filePath)).send(await readFile(filePath)); } catch { return reply.code(404).send('Not found'); }
    });
    this.app.get('/', async (_request, reply) => reply.redirect('/workbench/'));
  }

  private async serveWorkbench(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const config = this.options.store.config;
    if (!config || !existsSync(config.workbenchRoot)) return reply.type('text/html').send('<h1>还没有配置工作台</h1><p>请从桌面快捷方式启动设置向导。</p>');
    const suffix = request.url.replace(/^\/workbench\/?/, '').split('?')[0] || config.entryFile;
    const filePath = safePath(config.workbenchRoot, suffix) ?? path.join(config.workbenchRoot, config.entryFile);
    try {
      const fileStat = await stat(filePath);
      if (fileStat.isDirectory()) return reply.redirect(`/workbench/${suffix.replace(/\/$/, '')}/${config.entryFile}`);
      const contents = await readFile(filePath);
      if (!/\.html?$/i.test(filePath)) return reply.type(contentType(filePath)).send(contents);
      const html = new TextDecoder().decode(contents);
      const document = parse(html) as any;
      const head = document.childNodes?.find((node: any) => node.nodeName === 'html')?.childNodes?.find((node: any) => node.nodeName === 'head');
      if (config.autoInject && head) {
        head.childNodes ??= [];
        head.childNodes.push({ nodeName: 'script', tagName: 'script', attrs: [{ name: 'src', value: '/static/bili-local-sdk.js?v=2' }], namespaceURI: 'http://www.w3.org/1999/xhtml', childNodes: [] });
        head.childNodes.push({ nodeName: 'script', tagName: 'script', attrs: [], namespaceURI: 'http://www.w3.org/1999/xhtml', childNodes: [{ nodeName: '#text', value: `window.__BILI_LOCAL_BOOTSTRAP__=${JSON.stringify({ token: this.sessionToken, baseUrl: this.address })};` }] });
      }
      reply.type('text/html').header('Set-Cookie', `bili_local_session=${this.sessionToken}; HttpOnly; SameSite=Strict; Path=/`).send(serialize(document));
    } catch { reply.code(404).type('text/plain').send('工作台资源不存在'); }
  }
}
