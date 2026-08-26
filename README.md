# BiliLocalDesk

给朋友使用的本地工作台伴随服务。安装后选择任意静态 HTML 工作台目录，扫码绑定自己的 B 站账号，点击桌面快捷方式即可打开。

公开 Release：<https://github.com/shiming0516/13monci/releases/latest>

普通用户下载 `BiliLocalDesk-0.1.0-x64.exe`，不想安装可下载朋友版便携包。Release 由 GitHub Actions 从本仓库源码构建，安装包不包含发布者的 B 站账号数据。

## 开发运行

```powershell
npm install
npm run start
```

首次运行会弹出设置向导。可以选择 `examples/workbench` 进行离线演示；网络可用后再扫码绑定真实账号。

## 朋友使用

1. 运行 `BiliLocalDesk-Setup.exe`。
2. 选择包含 `index.html` 的工作台文件夹。
3. 生成二维码并使用 B 站 App 扫码确认。
4. 点击“打开我的工作台”。以后直接双击“打开我的工作台”快捷方式即可。

## SDK

服务托管工作台时会自动注入 `static/bili-local-sdk.js`，页面可以使用 `window.BiliLocal`：

```js
await BiliLocal.connect();
const account = await BiliLocal.getAccount();
const videos = await BiliLocal.getVideos({ limit: 20 });
const dynamics = await BiliLocal.getDynamics({ limit: 20 });
const live = await BiliLocal.getLiveStatus();
const unsubscribe = BiliLocal.subscribeLiveEvents((event) => console.log(event));
```

`file://` 兼容模式只能由用户页面自行加载 SDK，并且受到浏览器来源策略限制。正式使用建议通过 BiliLocalDesk 的 localhost 工作台地址打开。

## 构建安装包

```powershell
npm run dist
```

生成文件位于 `release/`：NSIS 安装器和便携 zip。首版未配置代码签名证书，Windows SmartScreen 可能需要用户选择“仍要运行”。

## 接口

本地服务默认监听 `127.0.0.1:32145`，提供 `/api/v1/health`、`account`、`videos`、`dynamics`、`live`、`live/events`、`sync` 等接口。API 会话 Token 只在当前本机服务进程内有效，不会返回 B 站 Cookie。

真实账号数据依赖 B 站网页端接口，接口字段或风控策略变化时可能需要更新适配器。登录态仅保存在当前 Windows 用户的加密存储中。
