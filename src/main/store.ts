import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import type { AccountRecord, AppConfig, DynamicRecord, LiveEventRecord, LiveStatus, StoredCredential, SyncState, VideoRecord } from './types.js';
import { protect, unprotect } from './crypto.js';

interface PersistedState {
  config?: AppConfig;
  credential?: { cookie: string; refreshToken?: string; createdAt: string };
  account?: AccountRecord;
  videos: VideoRecord[];
  dynamics: DynamicRecord[];
  live?: LiveStatus;
  sessions: Array<{ id: string; roomId: number; startedAt: number; endedAt?: number; eventCount: number; giftCount: number; danmakuCount: number }>;
  events: LiveEventRecord[];
  sync: Record<string, SyncState>;
}

const emptyState = (): PersistedState => ({ videos: [], dynamics: [], sessions: [], events: [], sync: {} });

export class JsonStore {
  private state: PersistedState = emptyState();
  private loaded = false;
  private saveChain: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {}

  async load(): Promise<void> {
    if (this.loaded) return;
    await mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      const text = await readFile(this.filePath, 'utf8');
      this.state = { ...emptyState(), ...JSON.parse(text) };
    } catch {
      this.state = emptyState();
    }
    this.loaded = true;
  }

  private async save(): Promise<void> {
    this.saveChain = this.saveChain.then(async () => {
      await writeFile(this.filePath, `${JSON.stringify(this.state, null, 2)}\n`, 'utf8');
    });
    return this.saveChain;
  }

  get config(): AppConfig | undefined { return this.state.config; }
  async setConfig(config: AppConfig): Promise<void> { this.state.config = config; await this.save(); }

  get credential(): StoredCredential | undefined {
    if (!this.state.credential) return undefined;
    const cookie = unprotect(this.state.credential.cookie);
    return cookie ? { ...this.state.credential, cookie } : undefined;
  }
  async setCredential(credential: StoredCredential): Promise<void> {
    this.state.credential = { ...credential, cookie: protect(credential.cookie) };
    await this.save();
  }
  async clearCredential(): Promise<void> { delete this.state.credential; delete this.state.account; await this.save(); }

  get account(): AccountRecord | undefined { return this.state.account; }
  async setAccount(account: AccountRecord): Promise<void> { this.state.account = account; await this.save(); }

  get videos(): VideoRecord[] { return [...this.state.videos]; }
  async upsertVideos(records: VideoRecord[]): Promise<void> {
    const byId = new Map(this.state.videos.map((item) => [item.bvid, item]));
    records.forEach((item) => byId.set(item.bvid, item));
    this.state.videos = [...byId.values()].sort((a, b) => b.publishedAt - a.publishedAt);
    await this.save();
  }

  get dynamics(): DynamicRecord[] { return [...this.state.dynamics]; }
  async upsertDynamics(records: DynamicRecord[]): Promise<void> {
    const byId = new Map(this.state.dynamics.map((item) => [item.id, item]));
    records.forEach((item) => byId.set(item.id, item));
    this.state.dynamics = [...byId.values()].sort((a, b) => b.publishedAt - a.publishedAt);
    await this.save();
  }

  get live(): LiveStatus | undefined { return this.state.live; }
  async setLive(live: LiveStatus): Promise<void> { this.state.live = live; await this.save(); }

  get sessions(): PersistedState['sessions'] { return [...this.state.sessions]; }
  async startSession(roomId: number): Promise<string> {
    const id = randomBytes(8).toString('hex');
    this.state.sessions.unshift({ id, roomId, startedAt: Date.now(), eventCount: 0, giftCount: 0, danmakuCount: 0 });
    await this.save();
    return id;
  }
  async endSession(id: string): Promise<void> {
    const session = this.state.sessions.find((item) => item.id === id);
    if (session) session.endedAt = Date.now();
    await this.save();
  }

  get events(): LiveEventRecord[] { return [...this.state.events]; }
  async addEvent(event: LiveEventRecord): Promise<void> {
    this.state.events.unshift(event);
    this.state.events = this.state.events.filter((item) => item.occurredAt > Date.now() - 180 * 24 * 60 * 60 * 1000).slice(0, 50000);
    const session = this.state.sessions.find((item) => item.roomId === event.roomId && !item.endedAt);
    if (session) {
      session.eventCount += 1;
      if (event.type === 'gift' || event.type === 'superchat' || event.type === 'guard') session.giftCount += 1;
      if (event.type === 'danmu') session.danmakuCount += 1;
    }
    await this.save();
  }

  getSync(key: string): SyncState { return this.state.sync[key] ?? { key, status: 'idle' }; }
  async setSync(sync: SyncState): Promise<void> { this.state.sync[sync.key] = sync; await this.save(); }
}
