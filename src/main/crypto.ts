import { createRequire } from 'node:module';
import type { safeStorage as ElectronSafeStorage } from 'electron';

const electronModule = createRequire(import.meta.url)('electron') as string | { safeStorage?: typeof ElectronSafeStorage };
const safeStorage = typeof electronModule === 'object' ? electronModule.safeStorage : undefined;

const FALLBACK_PREFIX = 'plain:';

export function protect(value: string): string {
  if (!value) return '';
  if (safeStorage?.isEncryptionAvailable()) {
    return `dpapi:${safeStorage.encryptString(value).toString('base64')}`;
  }
  if (process.env.BILI_LOCAL_ALLOW_PLAINTEXT === '1') return `${FALLBACK_PREFIX}${Buffer.from(value, 'utf8').toString('base64')}`;
  throw new Error('Windows 安全存储不可用，已拒绝保存 B 站登录态');
}

export function unprotect(value: string | undefined): string {
  if (!value) return '';
  try {
    if (value.startsWith('dpapi:') && safeStorage?.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(value.slice(6), 'base64'));
    }
    if (value.startsWith(FALLBACK_PREFIX)) {
      return Buffer.from(value.slice(FALLBACK_PREFIX.length), 'base64').toString('utf8');
    }
  } catch {
    return '';
  }
  return '';
}
