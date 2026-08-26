import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, Check, ChevronRight, CircleHelp, FolderOpen, KeyRound, Link2, LoaderCircle, MonitorCog, QrCode, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import './styles.css';

type Step = 1 | 2 | 3;

const demoBridge: SetupBridge = {
  getState: async () => ({ config: null, authenticated: false, account: null, serverAddress: 'http://127.0.0.1:32145' }),
  chooseWorkbench: async () => ({ root: 'C:\\Users\\Friend\\Desktop\\workbench', entry: 'index.html' }),
  chooseEntry: async () => 'index.html',
  useExample: async () => ({ root: 'examples/workbench', entry: 'index.html' }),
  saveConfig: async (config) => config,
  createQr: async () => {
    const response = await fetch('https://passport.bilibili.com/x/passport-login/web/qrcode/generate');
    const payload = await response.json();
    if (payload.code !== 0) throw new Error(payload.message || '二维码生成失败');
    const image = await import('qrcode').then((module) => module.toDataURL(payload.data.url, { margin: 1, width: 280 }));
    return { key: payload.data.qrcode_key, image };
  },
  pollQr: async () => ({ status: 'waiting', message: '等待扫码' }),
  openWorkbench: async () => true,
};
const setup = window.BiliSetup ?? demoBridge;

function SetupApp(): React.JSX.Element {
  const [step, setStep] = useState<Step>(1);
  const [state, setState] = useState<Awaited<ReturnType<typeof setup.getState>>>();
  const [root, setRoot] = useState('');
  const [entry, setEntry] = useState('');
  const [autoInject, setAutoInject] = useState(true);
  const [qr, setQr] = useState<{ key: string; image: string }>();
  const [qrStatus, setQrStatus] = useState('等待扫码');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const qrAutoStarted = useRef(false);

  useEffect(() => { void setup.getState().then((value) => { setState(value); if (value.config) { setRoot(value.config.workbenchRoot); setEntry(value.config.entryFile); setAutoInject(value.config.autoInject); setStep(value.authenticated ? 3 : 2); } else setStep(1); }); }, []);
  useEffect(() => {
    if (step !== 2) { qrAutoStarted.current = false; return; }
    if (!qr && !busy && !qrAutoStarted.current && !state?.authenticated) {
      qrAutoStarted.current = true;
      void createQr();
    }
  }, [step, qr, busy, state?.authenticated]);
  useEffect(() => {
    if (!qr || step !== 2) return undefined;
    let stopped = false;
    let timer = 0;
    const poll = async (): Promise<void> => {
      try {
        const result = await setup.pollQr();
        if (stopped) return;
        setQrStatus(result.message);
        if (result.status === 'confirmed' && result.cookie) {
          window.clearInterval(timer);
          setStep(3);
        } else if (result.status === 'confirmed' && !result.cookie) {
          window.clearInterval(timer);
          setError(result.message || '登录态未返回，请重新生成二维码');
        } else if (result.status === 'expired') {
          window.clearInterval(timer);
          setQr(undefined);
          setQrStatus('二维码已过期，正在刷新…');
          void createQr();
        }
      } catch (cause) {
        if (!stopped) setError(cause instanceof Error ? cause.message : '二维码状态获取失败');
      }
    };
    void poll();
    timer = window.setInterval(() => void poll(), 2500);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [qr, step]);

  const canContinue = Boolean(root && entry);
  const accountLabel = useMemo(() => state?.authenticated ? `已绑定 ${state.account?.name ?? 'B 站账号'}` : '尚未绑定 B 站账号', [state]);

  async function pickFolder(): Promise<void> {
    setError('');
    const choice = await setup.chooseWorkbench();
    if (!choice) return;
    setRoot(choice.root);
    setEntry(choice.entry);
    if (!choice.entry) setError('没有自动找到 index.html，请手动选择入口文件。');
  }

  async function pickEntry(): Promise<void> {
    if (!root) return;
    const selected = await setup.chooseEntry(root);
    if (selected) setEntry(selected);
  }

  async function useExample(): Promise<void> {
    const choice = await setup.useExample();
    setRoot(choice.root);
    setEntry(choice.entry);
    setError('');
  }

  async function saveAndNext(): Promise<void> {
    if (!canContinue) return;
    setBusy(true); setError('');
    try { await setup.saveConfig({ workbenchRoot: root, entryFile: entry, autoInject }); setStep(2); } catch (cause) { setError(cause instanceof Error ? cause.message : '保存设置失败'); } finally { setBusy(false); }
  }

  async function createQr(): Promise<void> {
    setBusy(true); setError('');
    try {
      const result = await setup.createQr();
      if (!result?.image) throw new Error('二维码图片为空，请检查网络后重试');
      setQr(result);
      setQrStatus('等待扫码');
    } catch (cause) {
      setQr(undefined);
      setError(cause instanceof Error ? cause.message : '二维码生成失败，请检查网络后重试');
    } finally { setBusy(false); }
  }

  async function open(): Promise<void> {
    setBusy(true);
    try { await setup.openWorkbench(); } finally { setBusy(false); }
  }

  return <main className="setup-shell">
    <aside className="setup-aside">
      <div className="brand-mark"><span className="brand-dot" /><span>BiliLocalDesk</span></div>
      <div className="aside-copy"><p className="eyebrow">LOCAL COMPANION</p><h1>把你的 B 站数据，带回自己的工作台。</h1><p>本机加密保存登录态，工作台和采集服务一起开启，朋友拿到安装包也能快速绑定自己的账号。</p></div>
      <div className="privacy-note"><ShieldCheck size={17} /><span>数据只留在这台电脑</span></div>
      <div className="aside-foot"><span className="status-dot" /> 服务地址 {state?.serverAddress ?? '127.0.0.1'}</div>
    </aside>
    <section className="setup-content">
      <header className="setup-header"><div><p className="eyebrow">快速设置</p><h2>连接你的本地工作台</h2></div><span className="account-chip"><KeyRound size={15} /> {accountLabel}</span></header>
      <nav className="steps" aria-label="设置步骤">{[['1', '选择工作台'], ['2', '绑定 B 站'], ['3', '完成连接']].map(([number, label], index) => <div className={`step ${step === index + 1 ? 'active' : ''} ${step > index + 1 ? 'done' : ''}`} key={number}><span className="step-number">{step > index + 1 ? <Check size={14} /> : number}</span><span>{label}</span>{index < 2 && <ChevronRight size={15} />}</div>)}</nav>
      {step === 1 && <div className="form-panel"><div className="panel-title"><div className="icon-tile"><FolderOpen size={19} /></div><div><h3>选择朋友自己的工作台</h3><p>选择包含 `index.html` 的文件夹，原文件不会被修改。</p></div></div><button className="folder-picker" onClick={() => void pickFolder()}><div className="picker-icon"><FolderOpen size={22} /></div><div className="picker-copy"><strong>{root || '选择工作台文件夹'}</strong><span>{root ? '已选择文件夹' : '支持任意静态 HTML 工作台'}</span></div><ArrowRight size={18} /></button><button className="example-button" onClick={() => void useExample()}><Sparkles size={16} /><span><strong>先用内置示例体验</strong><small>不需要准备 HTML，验证完整接入流程</small></span><ChevronRight size={16} /></button>{root && <div className="entry-row"><div><span className="field-label">入口文件</span><strong>{entry || '尚未选择'}</strong></div><button className="text-button" onClick={() => void pickEntry()}>重新选择</button></div>}<label className="switch-row"><input type="checkbox" checked={autoInject} onChange={(event) => setAutoInject(event.target.checked)} /><span className="switch" /><span><strong>自动注入 B 站数据侧栏</strong><small>无需修改原 HTML，运行时注入 SDK 和侧栏。</small></span></label>{error && <div className="error-banner"><CircleHelp size={16} />{error}</div>}<button className="primary-button" disabled={!canContinue || busy} onClick={() => void saveAndNext()}>{busy ? <LoaderCircle className="spin" size={18} /> : <ArrowRight size={18} />}继续绑定 B 站</button></div>}
      {step === 2 && <div className="form-panel qr-panel"><div className="panel-title"><div className="icon-tile pink"><QrCode size={19} /></div><div><h3>绑定自己的 B 站账号</h3><p>二维码只用于本机登录，不会上传 Cookie 或账号信息。</p></div></div>{qr ? <div className="qr-stage"><img src={qr.image} alt="B站登录二维码" /><span className={`qr-state ${qrStatus.includes('成功') ? 'success' : ''}`}><span className="status-dot" />{qrStatus}</span><button className="secondary-button qr-refresh-button" disabled={busy} onClick={() => void createQr()}>{busy ? <LoaderCircle className="spin" size={16} /> : <RefreshCw size={16} />}{busy ? '正在刷新…' : '刷新二维码'}</button></div> : <div className="qr-empty"><QrCode size={40} /><strong>准备好扫码了吗？</strong><span>用 B 站 App 扫描二维码，在手机上确认登录。</span><button className="primary-button compact" disabled={busy} onClick={() => void createQr()}>{busy ? <LoaderCircle className="spin" size={18} /> : <QrCode size={18} />}{busy ? '正在连接 B 站…' : '生成二维码'}</button><button className="text-button centered" onClick={() => setStep(3)}>暂不登录，先看演示工作台</button></div>}{error && <div className="error-banner"><CircleHelp size={16} />{error}</div>}<div className="secure-list"><div><ShieldCheck size={17} /><span>Windows 用户级加密</span></div><div><MonitorCog size={17} /><span>仅监听 127.0.0.1</span></div><div><Link2 size={17} /><span>工作台关闭后自动待机</span></div></div><div className="button-row"><button className="secondary-button" onClick={() => setStep(1)}>返回</button>{qrStatus.includes('成功') && <button className="primary-button" onClick={() => setStep(3)}>继续 <ArrowRight size={18} /></button>}</div></div>}
      {step === 3 && <div className="form-panel complete-panel"><div className="success-icon"><Sparkles size={25} /></div><p className="eyebrow">READY TO WORK</p><h3>你的工作台已准备好</h3><p className="complete-copy">服务会在工作台开启时启动。以后双击桌面上的“打开我的工作台”，就会自动连接你自己的 B 站数据。</p><div className="ready-card"><div><span className="field-label">工作台入口</span><strong>{entry}</strong><small>{root}</small></div><div className="ready-check"><Check size={16} /></div></div><button className="primary-button" disabled={busy} onClick={() => void open()}>{busy ? <LoaderCircle className="spin" size={18} /> : <Link2 size={18} />}打开我的工作台</button><button className="text-button centered" onClick={() => setStep(2)}><RefreshCw size={15} />重新绑定账号</button></div>}
      <footer className="setup-footer"><span>v0.1.0</span><span>本地伴随服务 · 无云端账号</span></footer>
    </section>
  </main>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><SetupApp /></React.StrictMode>);
