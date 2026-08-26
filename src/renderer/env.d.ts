interface SetupBridge {
  getState(): Promise<{ config: { workbenchRoot: string; entryFile: string; autoInject: boolean } | null; authenticated: boolean; account: { name: string; mid: number } | null; serverAddress: string }>;
  chooseWorkbench(): Promise<{ root: string; entry: string } | undefined>;
  chooseEntry(root: string): Promise<string | undefined>;
  useExample(): Promise<{ root: string; entry: string }>;
  saveConfig(config: { workbenchRoot: string; entryFile: string; autoInject: boolean }): Promise<{ workbenchRoot: string; entryFile: string; autoInject: boolean }>;
  createQr(): Promise<{ key: string; image: string }>;
  pollQr(): Promise<{ status: string; message: string; cookie?: string; refreshToken?: string }>;
  openWorkbench(): Promise<boolean>;
}

interface Window { BiliSetup: SetupBridge; }
