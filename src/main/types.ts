export interface AppConfig {
  workbenchRoot: string;
  entryFile: string;
  autoInject: boolean;
  preferredPort: number;
  fileAccessToken: string;
}

export interface StoredCredential {
  cookie: string;
  refreshToken?: string;
  createdAt: string;
}

export interface AccountRecord {
  mid: number;
  name: string;
  face: string;
  following: number;
  follower: number;
  videoCount: number;
  roomId?: number;
}

export interface VideoRecord {
  bvid: string;
  aid: number;
  title: string;
  description: string;
  cover: string;
  publishedAt: number;
  duration: string;
  views: number;
  danmaku: number;
  comments: number;
  favorites: number;
  url: string;
}

export interface DynamicRecord {
  id: string;
  type: string;
  text: string;
  publishedAt: number;
  url: string;
  images: string[];
  stats: Record<string, number>;
}

export interface LiveStatus {
  roomId: number;
  live: boolean;
  title: string;
  cover: string;
  area: string;
  online: number;
  startedAt?: number;
  updatedAt: string;
}

export interface LiveEventRecord {
  id: string;
  type: 'danmu' | 'gift' | 'superchat' | 'guard' | 'interaction' | 'system';
  roomId: number;
  userId?: number;
  userName?: string;
  content: string;
  value?: number;
  occurredAt: number;
  raw?: unknown;
}

export interface SyncState {
  key: string;
  lastSyncedAt?: string;
  status: 'idle' | 'syncing' | 'ok' | 'error' | 'auth_required';
  message?: string;
}

export interface QrLoginState {
  key: string;
  image: string;
  status: 'waiting' | 'scanned' | 'confirmed' | 'expired' | 'error';
  message: string;
}
