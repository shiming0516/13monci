import type { AccountRecord, DynamicRecord, LiveEventRecord, LiveStatus, VideoRecord } from './types.js';
import { createHash } from 'node:crypto';

const USER_AGENT = 'BiliLocalDesk/0.1 (+local companion)';

interface BiliResponse<T> { code: number; message?: string; data: T; }

function stripHtml(input: unknown): string {
  return String(input ?? '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
}

async function request<T>(url: string, cookie = ''): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT, ...(cookie ? { Cookie: cookie } : {}) },
  });
  if (!response.ok) throw new Error(`BILIBILI_HTTP_${response.status}`);
  const body = await response.json() as BiliResponse<T>;
  if (body.code !== 0) throw new Error(`BILIBILI_${body.code}:${body.message ?? 'request failed'}`);
  return body.data;
}

export class BilibiliAdapter {
  private wbiCache?: { imgKey: string; subKey: string; expiresAt: number };

  private async wbiSign(params: Record<string, string | number>, cookie: string): Promise<string> {
    if (!this.wbiCache || this.wbiCache.expiresAt < Date.now()) {
      const nav = await request<any>('https://api.bilibili.com/x/web-interface/nav', cookie);
      const key = (url: string) => url.slice(url.lastIndexOf('/') + 1, url.lastIndexOf('.'));
      this.wbiCache = { imgKey: key(nav.wbi_img.img_url), subKey: key(nav.wbi_img.sub_url), expiresAt: Date.now() + 6 * 60 * 60 * 1000 };
    }
    const table = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52];
    const source = this.wbiCache.imgKey + this.wbiCache.subKey;
    const mixin = table.map((index) => source[index] ?? '').join('').slice(0, 32);
    const entries = Object.entries({ ...params, wts: Math.floor(Date.now() / 1000) })
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value).replace(/[!'()*]/g, ''))}`);
    const query = entries.join('&');
    const rid = createHash('md5').update(query + mixin).digest('hex');
    return `${query}&w_rid=${rid}`;
  }

  async getAccount(cookie: string): Promise<AccountRecord> {
    const nav = await request<any>('https://api.bilibili.com/x/web-interface/nav', cookie);
    const mid = Number(nav.mid);
    const stat = await request<any>(`https://api.bilibili.com/x/relation/stat?vmid=${mid}`, cookie);
    return {
      mid,
      name: nav.uname ?? 'Bilibili 用户',
      face: nav.face ?? '',
      following: Number(stat.following ?? 0),
      follower: Number(stat.follower ?? 0),
      videoCount: 0,
    };
  }

  async getVideos(mid: number, cookie: string, page = 1): Promise<VideoRecord[]> {
    const query = await this.wbiSign({ mid, pn: page, ps: 50, order: 'pubdate', platform: 'web' }, cookie);
    const data = await request<any>(`https://api.bilibili.com/x/space/wbi/arc/search?${query}`, cookie);
    const list = data?.list?.vlist ?? [];
    return list.map((item: any) => ({
      bvid: item.bvid,
      aid: Number(item.aid ?? 0),
      title: stripHtml(item.title),
      description: stripHtml(item.description),
      cover: String(item.pic ?? '').startsWith('//') ? `https:${item.pic}` : item.pic ?? '',
      publishedAt: Number(item.created ?? 0) * 1000,
      duration: item.length ?? '',
      views: Number(item.play ?? 0),
      danmaku: Number(item.video_review ?? 0),
      comments: Number(item.comment ?? 0),
      favorites: Number(item.favorites ?? 0),
      url: `https://www.bilibili.com/video/${item.bvid}`,
    }));
  }

  async getAllVideos(mid: number, cookie: string): Promise<VideoRecord[]> {
    const videos: VideoRecord[] = [];
    for (let page = 1; page <= 200; page += 1) {
      const batch = await this.getVideos(mid, cookie, page);
      videos.push(...batch);
      if (batch.length < 50) break;
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
    return videos;
  }

  async getDynamics(mid: number, cookie: string): Promise<DynamicRecord[]> {
    const items: any[] = [];
    let offset = '';
    for (let page = 0; page < 10 && items.length < 100; page += 1) {
      const params = new URLSearchParams({ host_mid: String(mid) });
      if (offset) params.set('offset', offset);
      const data = await request<any>(`https://api.bilibili.com/x/polymer/web-dynamic/v1/feed/space?${params}`, cookie);
      items.push(...(data?.items ?? []));
      const next = String(data?.offset ?? '');
      if (!data?.has_more || !next || next === offset) break;
      offset = next;
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
    return items.slice(0, 100).map((item: any) => ({
      id: String(item.id ?? item.modules?.module_dynamic?.major?.opus?.jump_url ?? crypto.randomUUID()),
      type: item.type ?? 'DYNAMIC_TYPE_GENERAL',
      text: stripHtml(item.modules?.module_dynamic?.desc?.text ?? item.modules?.module_dynamic?.major?.opus?.summary?.text),
      publishedAt: Number(item.modules?.module_author?.pub_ts ?? 0) * 1000,
      url: item.modules?.module_dynamic?.major?.opus?.jump_url ?? `https://t.bilibili.com/${item.id}`,
      images: item.modules?.module_dynamic?.major?.opus?.pics?.map((pic: any) => pic.url) ?? [],
      stats: {
        like: Number(item.modules?.module_stat?.like?.count ?? 0),
        comment: Number(item.modules?.module_stat?.comment?.count ?? 0),
      },
    }));
  }

  async getLiveStatus(mid: number, cookie: string): Promise<LiveStatus> {
    const room = await request<any>(`https://api.live.bilibili.com/room/v1/Room/getRoomInfoOld?mid=${mid}`, cookie);
    return {
      roomId: Number(room.roomid ?? 0),
      live: Number(room.live_status ?? 0) === 1,
      title: room.title ?? '',
      cover: room.user_cover ?? room.cover ?? '',
      area: room.area_name ?? '',
      online: Number(room.online ?? 0),
      startedAt: room.live_time ? new Date(room.live_time).getTime() : undefined,
      updatedAt: new Date().toISOString(),
    };
  }

  async createQr(): Promise<{ url: string; key: string }> {
    const response = await fetch('https://passport.bilibili.com/x/passport-login/web/qrcode/generate', { headers: { 'User-Agent': USER_AGENT } });
    const body = await response.json() as BiliResponse<{ url: string; qrcode_key: string }>;
    if (body.code !== 0) throw new Error(`BILIBILI_${body.code}`);
    return { url: body.data.url, key: body.data.qrcode_key };
  }

  async pollQr(key: string): Promise<{ status: 'waiting' | 'scanned' | 'confirmed' | 'expired'; cookie?: string; refreshToken?: string; message: string }> {
    const response = await fetch(`https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=${encodeURIComponent(key)}`, { headers: { 'User-Agent': USER_AGENT } });
    const body = await response.json() as BiliResponse<any>;
    const code = Number(body.data?.code);
    const map: Record<number, { status: 'waiting' | 'scanned' | 'confirmed' | 'expired'; message: string }> = {
      86101: { status: 'waiting', message: '等待扫码' },
      86090: { status: 'scanned', message: '已扫码，请在 B 站确认' },
      0: { status: 'confirmed', message: '登录成功' },
      86038: { status: 'expired', message: '二维码已过期' },
    };
    const result = map[code] ?? { status: 'waiting', message: body.data?.message ?? '等待登录' };
    const setCookie = response.headers.getSetCookie?.() ?? (response.headers.get('set-cookie')?.split(/,(?=[A-Za-z0-9_]+=)/g) ?? []);
    const fromHeaders = setCookie.map((item) => item.split(';')[0]);
    const fromUrl: string[] = [];
    if (body.data?.url) {
      const loginUrl = new URL(body.data.url);
      for (const name of ['DedeUserID', 'DedeUserID__ckMd5', 'SESSDATA', 'bili_jct', 'sid']) {
        const value = loginUrl.searchParams.get(name);
        if (value) fromUrl.push(`${name}=${value}`);
      }
    }
    const cookies = new Map<string, string>();
    [...fromHeaders, ...fromUrl].forEach((item) => cookies.set(item.split('=')[0], item));
    const cookie = result.status === 'confirmed' ? [...cookies.values()].join('; ') : undefined;
    return {
      ...result,
      cookie,
      refreshToken: result.status === 'confirmed' ? body.data?.refresh_token : undefined,
      message: result.status === 'confirmed' && !cookie ? 'B 站已确认，但登录态未返回，请重新生成二维码后再试' : result.message,
    };
  }
}

export function demoAccount(): AccountRecord { return { mid: 10001, name: '等待绑定 B 站账号', face: '', following: 0, follower: 0, videoCount: 0 }; }
export function demoLive(): LiveStatus { return { roomId: 0, live: false, title: '尚未连接直播间', cover: '', area: '', online: 0, updatedAt: new Date().toISOString() }; }
export function demoEvent(): LiveEventRecord { return { id: crypto.randomUUID(), type: 'system', roomId: 0, content: '本地伴随服务已启动，扫码后开始接收直播事件', occurredAt: Date.now() }; }
