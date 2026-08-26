import { randomUUID } from 'node:crypto';
import type { JsonStore } from './store.js';
import { BilibiliAdapter, demoAccount, demoEvent, demoLive } from './bilibili.js';
import type { LiveEventRecord } from './types.js';

type EventSink = (event: LiveEventRecord) => void;

export class SyncManager {
  private timer?: NodeJS.Timeout;
  private liveTimer?: NodeJS.Timeout;
  private listener?: { close: () => void };
  private sessionId?: string;
  private busy = false;
  private readonly adapter = new BilibiliAdapter();
  private readonly sinks = new Set<EventSink>();

  constructor(private readonly store: JsonStore) {}

  async start(): Promise<void> {
    await this.store.load();
    if (!this.store.account) await this.store.setAccount(demoAccount());
    if (!this.store.live) await this.store.setLive(demoLive());
    if (this.store.events.length === 0) await this.store.addEvent(demoEvent());
    this.timer = setInterval(() => void this.sync(), 5 * 60 * 1000);
    this.liveTimer = setInterval(() => void this.pollLive(), 30 * 1000);
    await this.sync();
    await this.pollLive();
  }

  onEvent(sink: EventSink): () => void { this.sinks.add(sink); return () => this.sinks.delete(sink); }

  async sync(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    await this.store.setSync({ key: 'all', status: 'syncing', message: '正在同步 B 站数据' });
    try {
      const credential = this.store.credential;
      const account = credential ? await this.adapter.getAccount(credential.cookie) : this.store.account ?? demoAccount();
      await this.store.setAccount(account);
      if (credential && account.mid) {
        const [videos, dynamics] = await Promise.all([
          this.adapter.getAllVideos(account.mid, credential.cookie),
          this.adapter.getDynamics(account.mid, credential.cookie),
        ]);
        account.videoCount = videos.length;
        await Promise.all([this.store.upsertVideos(videos), this.store.upsertDynamics(dynamics), this.store.setAccount(account)]);
      }
      await this.store.setSync({ key: 'all', status: 'ok', lastSyncedAt: new Date().toISOString(), message: credential ? '同步完成' : '演示模式：扫码后同步真实数据' });
    } catch (error) {
      const message = error instanceof Error ? error.message : '同步失败';
      const authRequired = /BILIBILI_(101|−101|-101|400)/.test(message);
      await this.store.setSync({ key: 'all', status: authRequired ? 'auth_required' : 'error', lastSyncedAt: this.store.getSync('all').lastSyncedAt, message: authRequired ? '登录已失效，请重新扫码' : `同步失败：${message}` });
    } finally {
      this.busy = false;
    }
  }

  async pollLive(): Promise<void> {
    const credential = this.store.credential;
    const account = this.store.account;
    if (!credential || !account?.mid) return;
    try {
      const live = await this.adapter.getLiveStatus(account.mid, credential.cookie);
      const previous = this.store.live;
      await this.store.setLive(live);
      if (live.live && !previous?.live && live.roomId) {
        this.sessionId = await this.store.startSession(live.roomId);
        this.startListener(live.roomId, credential.cookie, account.mid);
      } else if (!live.live && previous?.live && this.sessionId) {
        await this.store.endSession(this.sessionId);
        this.sessionId = undefined;
        this.listener?.close();
        this.listener = undefined;
      }
    } catch (error) {
      await this.store.setSync({ key: 'live', status: 'error', message: error instanceof Error ? error.message : '直播状态获取失败', lastSyncedAt: this.store.getSync('live').lastSyncedAt });
    }
  }

  private async startListener(roomId: number, cookie: string, mid: number): Promise<void> {
    this.listener?.close();
    try {
      const module = await import('blive-message-listener');
      const listener = (module as any).startListen(roomId, {
        onIncomeDanmu: (msg: any) => void this.pushEvent({ id: randomUUID(), type: 'danmu', roomId, userId: msg.body?.user?.uid, userName: msg.body?.user?.uname, content: msg.body?.content ?? '', occurredAt: msg.timestamp ?? Date.now(), raw: msg.raw }),
        onIncomeSuperChat: (msg: any) => void this.pushEvent({ id: randomUUID(), type: 'superchat', roomId, userId: msg.body?.user?.uid, userName: msg.body?.user?.uname, content: msg.body?.content ?? '', value: Number(msg.body?.price ?? 0), occurredAt: msg.timestamp ?? Date.now(), raw: msg.raw }),
        onGift: (msg: any) => void this.pushEvent({ id: randomUUID(), type: 'gift', roomId, userId: msg.body?.user?.uid, userName: msg.body?.user?.uname, content: `${msg.body?.gift_name ?? '礼物'} × ${msg.body?.amount ?? 1}`, value: Number(msg.body?.price ?? 0), occurredAt: msg.timestamp ?? Date.now(), raw: msg.raw }),
        onGuardBuy: (msg: any) => void this.pushEvent({ id: randomUUID(), type: 'guard', roomId, userId: msg.body?.user?.uid, userName: msg.body?.user?.uname, content: msg.body?.gift_name ?? '上舰', value: Number(msg.body?.price ?? 0), occurredAt: msg.timestamp ?? Date.now(), raw: msg.raw }),
        onUserAction: (msg: any) => void this.pushEvent({ id: randomUUID(), type: 'interaction', roomId, userId: msg.body?.user?.uid, userName: msg.body?.user?.uname, content: msg.body?.action ?? '互动', occurredAt: msg.timestamp ?? Date.now(), raw: msg.raw }),
        onLiveStart: () => void this.pushEvent({ id: randomUUID(), type: 'system', roomId, content: '直播开始', occurredAt: Date.now() }),
        onLiveEnd: () => void this.pushEvent({ id: randomUUID(), type: 'system', roomId, content: '直播结束', occurredAt: Date.now() }),
      }, { ws: { headers: { Cookie: cookie }, uid: mid } });
      this.listener = listener;
    } catch {
      await this.pushEvent({ id: randomUUID(), type: 'system', roomId, content: '直播事件连接暂不可用，将继续轮询直播状态', occurredAt: Date.now() });
    }
  }

  private async pushEvent(event: LiveEventRecord): Promise<void> {
    await this.store.addEvent(event);
    this.sinks.forEach((sink) => sink(event));
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    if (this.liveTimer) clearInterval(this.liveTimer);
    this.listener?.close();
    this.listener = undefined;
  }
}
