# JM 在线短信接码网站

单页官网 + 轻量 Node 后端（零第三方依赖，Node.js 18+；SQLite 存储需 Node 22.5+，旧版自动回退 JSON 文件）。

## 启动

```bash
copy .env.example .env   # 首次运行，填写 PingMe 凭证、ADMIN_TOKEN、邮件发送等
node server.js           # 默认 http://127.0.0.1:3000
```

- 用户前台：`http://127.0.0.1:3000/`
- 管理后台：`http://127.0.0.1:3000/admin.html`（输入 `.env` 中的 `ADMIN_TOKEN`）

必须在由 `server.js` 提供的地址访问（不能直接双击 `index.html`）。

## 环境变量（.env，不会进代码仓库）

| 变量 | 说明 |
| --- | --- |
| `PORT` / `HOST` | 监听端口与地址，默认 `3000` / `127.0.0.1`；公网部署设 `HOST=0.0.0.0` |
| `PUBLIC_BASE_URL` | 对外域名，用于生成短信回调地址，如 `https://jm.example.com` |
| `TRUST_PROXY` | 反向代理后设为 `1`，启用 Secure Cookie / 获取真实 IP |
| `PINGME_APP_KEY` / `PINGME_USER_ID` | PingMe 开通后提供的 `x-app-key` 与 `userId`，只保存在服务端 |
| `PINGME_API_BASE` | `https://api.pingmeapp.net`（境内）/ `https://api.pingme.tel`（境外） |
| `PINGME_CALLBACK_TOKEN` | 短信回调 URL 校验口令，公网务必设置 |
| `PINGME_TIMEOUT_MS` | 上游请求超时，默认 15000 |
| `JM_STORE` | `auto`（默认，优先 SQLite）/ `sqlite` / `json` |
| `JM_DATA_DIR` | 数据目录，默认项目下 `data/` |
| `ADMIN_TOKEN` | 管理端接口口令，启用对账/充值确认/实名审核 |
| `REQUIRE_EMAIL_VERIFY` | 是否强制邮箱验证，默认 1 |
| `CAPTCHA_REQUIRED` | 是否启用图形验证码，默认 1 |
| `KYC_REQUIRED` | 是否强制实名后才能接码，默认 0 |
| `AGREEMENT_VERSION` | 用户协议版本，注册时需同意该版本 |
| `BANNED_APPS` / `COMPLIANCE_KEYWORDS` | 禁止接码项目与短信合规关键词 |
| `MAIL_DRIVER` | `console`（开发）/ `webhook` / `smtp` |
| `MAIL_FROM` / `MAIL_WEBHOOK_URL` / `MAIL_WEBHOOK_TOKEN` / `SMTP_*` | 邮件发送配置 |
| `ALIPAY_APP_ID` | 支付宝开放平台应用 ID |
| `ALIPAY_PRIVATE_KEY` / `ALIPAY_PUBLIC_KEY` | 应用私钥 / 支付宝公钥，PEM 或裸 base64 均可 |
| `ALIPAY_SANDBOX` | `1` 使用沙箱网关，生产保持 `0` |
| `ALIPAY_NOTIFY_URL` / `ALIPAY_RETURN_URL` | 公网 HTTPS 异步通知 / 同步返回地址 |
| `ALIPAY_GATEWAY` / `ALIPAY_TIMEOUT_MS` / `ALIPAY_SELLER_ID` | 网关覆盖、超时、可选收款账号校验 |

## 已实现的营业化能力

### 账号与合规
- 邮箱验证、找回密码（邮箱验证码）、图形验证码、注册/登录/发信限流、操作审计日志。
- 用户协议 `/terms.html`、隐私政策 `/privacy.html`，注册时必须勾选同意并记录协议版本。
- 实名认证：用户提交姓名与证件号（服务端只保存哈希与后四位），管理员审核。
- 内容合规：命中关键词的短信不会展示验证码；可配置禁止接码的项目标识。

### 计费体系
- 余额、充值订单、消费流水、按次定价、每日/持有数量额度、欠费停用、对账导出。
- 扣费全部在服务端完成：获取号码、订阅号码、收到短信时自动记账，前端无法篡改。
- 充值支持**支付宝官方网关**与人工充值：支付宝订单由官方异步通知 + 主动查单双重确认后自动入账；人工订单由管理员确认。
- 支付宝 RSA2 签名、通知验签、金额校验、订单状态与余额同锁写入（幂等），人工无法重复确认支付宝订单。
- 价格与额度可由管理员在运行时调整，无需改代码。

### 管理后台
`/admin.html` 提供总览、用户管理（创建/启停/调额/重置密码/详情）、充值订单与支付宝查单、实名审核、流水对账与 CSV 导出、审计日志、资费额度设置、邮件与支付宝配置状态。管理口令只保存在浏览器标签会话中，所有请求带 `x-admin-token`。

### 生产部署
- `node:sqlite` 存储（WAL + 跨进程文件锁），老版本 Node 自动回退 JSON 文件。
- 反向代理后支持 `X-Forwarded-Proto` Secure Cookie、真实 IP、HSTS。
- 短信回调支持 token 校验；公网部署必须配置 `PINGME_CALLBACK_TOKEN` 与 `PUBLIC_BASE_URL`。
- 邮件、实名资料、余额流水全部服务端保存；敏感文件（`server.js`/`.env`/`data/`）不对外暴露。

## API 概览

### 用户接口（需登录）
- `GET /api/auth/captcha` 图形验证码；`POST /api/auth/send-code` 发送邮箱验证码（用途 register/reset/verify）
- `POST /api/auth/register`（邮箱验证码 + 图形验证码 + 同意协议）、`POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me`
- `POST /api/auth/verify-email`、`POST /api/auth/reset-password`
- `GET /api/billing/summary`、`GET /api/billing/ledger`、`GET /api/billing/orders`、`POST /api/billing/orders`（`method: alipay|manual`）
- `GET /api/billing/pay-methods`、`POST /api/billing/order/query`（支付宝主动查单，确认后入账）
- `GET /api/kyc/me`、`POST /api/kyc/submit`
- `GET /api/pingme/status`、`POST /api/pingme/apps`、`POST /api/pingme/lock`、`GET /api/pingme/numbers`、`POST /api/pingme/sub`、`POST /api/pingme/unsub`、`GET /api/pingme/messages`

### 回调
- PingMe 短信：`POST https://你的域名/api/pingme/callback?token=口令`
- 支付宝异步通知：`POST https://你的域名/api/alipay/notify`（必须让支付宝直接访问，不能被前端跳转替代）
- 支付宝同步返回：`GET https://你的域名/api/alipay/return`（只展示结果，不作为到账依据）

### 管理接口（Header `x-admin-token: ADMIN_TOKEN`）
- `GET /api/admin/overview`、`GET /api/admin/config`（邮件/支付/PingMe 配置状态，密钥不下发）
- `GET /api/admin/users`、`/orders`、`/ledger`、`/kyc`、`/audit`
- `POST /api/admin/order/confirm`、`/order/reject`（仅人工订单，body `{orderId}`）
- `POST /api/admin/order/query`（支付宝官方查单，body `{orderId}`）
- `POST /api/admin/user/create`、`/user/reset-password`、`/user/suspend`、`/user/activate`、`/user/adjust`
- `GET /api/admin/user/detail?userId=...`
- `POST /api/admin/mail/test`（body `{email}`），`POST /api/admin/kyc/review`（body `{kycId, action, note}`）
- `POST /api/admin/settings`（body 可含 `priceLock/priceSub/priceSms/quotaDailyLock/quotaMaxNumbers/arrearsLimit`，单位分）
- `GET /api/admin/reconcile?from=...&to=...&format=csv`（CSV 对账导出）

### 健康检查
`GET /api/health`

## 多用户隔离

PingMe 上游只认一套 `x-app-key`/`userId`，所有号码与短信在上游都挂在同一个 API 账号下，PingMe 后台能看到全部数据。用户隔离由本服务端维护：

- **号码归属**：锁号成功后服务端记录归属；「我的号码」只返回当前用户号码。
- **操作鉴权**：订阅、取消订阅、复用号码都校验归属，越权返回 404/409。
- **短信归属**：回调按收信号码 + 短信时间匹配归属区间；号码重新分配后旧短信仍归原主。
- **过期回收**：号码从上游列表消失时关闭归属区间。

## 自动续费说明

- 没有单独的「续费」接口。`subNumber` 即按月订阅，上游会在 `nextPaymentDate` 自动从 PingMe 账户余额扣费。
- `unSubNumber` 停止自动续费（页面右侧抽屉的「取消订阅」）。
- 本站的订阅扣费发生在用户点击「订阅号码」时，记为 `sub` 流水；上游后续扣费由 PingMe 账户承担，请定期对账。

## 目录

- `index.html` 官网页面（含登录/注册/找回密码弹窗、验证码助手、协议链接）
- `admin.html` / `admin.js` 管理后台
- `helper.js` 用户端逻辑（含支付宝充值与到账轮询）
- `server.js` 后端服务（静态托管、认证、计费、支付宝、PingMe 代理、回调、管理接口）
- `lib/alipay.js` 支付宝官方网关（RSA2 签名/验签/查单）；`lib/store.js` SQLite/JSON 存储；`lib/captcha.js` 图形验证码；`lib/mailer.js` 邮件发送
- `terms.html` / `privacy.html` 用户协议与隐私政策
- `assets/` 图片与图标
- `data/` 运行时数据（SQLite 或 JSON，不提交）

## 仍需运营方确认（非代码可解决）

- PingMe 是否允许将该 API 用于对外经营、一个 API 账号服务多个终端用户（以对方条款为准）。
- 支付宝：需要企业/个体工商户资质、开放平台应用与签约；上线前用沙箱完成完整支付/回调/退款对账演练，并确认回调公网可达。
- 邮件发送渠道：生产环境请配置 `MAIL_DRIVER=webhook` 或 `smtp`，不要使用 `console`；邮箱用授权码而非登录密码。
- 退款：目前未实现支付宝退款接口；如需退款需补充 `alipay.trade.refund` 与对应流水。
- 经营资质、实名/反诈/内容合规要求以当地法规与平台政策为准。
- 超大规模部署时，建议将 `lib/store.js` 替换为 PostgreSQL/MySQL + Redis；当前 SQLite + 文件锁适合单实例/小规模多实例共享磁盘。
