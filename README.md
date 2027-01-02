# JM 在线短信接码网站

单页官网 + 轻量 Node 后端（零第三方依赖，Node.js 18+；生产数据存放在 Supabase PostgreSQL 独立表，也可用内置 SQLite / JSON 文件做本地开发）。

## 启动

```bash
copy .env.example .env   # 首次运行，填写 PingMe 凭证、Supabase、初始管理员、邮件发送等
node server.js           # 默认 http://127.0.0.1:3000
```

- 用户前台：`http://127.0.0.1:3000/`
- 管理后台：`http://127.0.0.1:3000/admin`（等价 `/admin.html`；未登录只显示登录窗口，不展示后台界面。管理员账号密码存数据库 `jm_admins` 表；`.env` 中的 `ADMIN_LOGIN_*` 只用于首次初始化）

必须在由 `server.js` 提供的地址访问（不能直接双击 `index.html`）。

## 环境变量（.env，不会进代码仓库）

| 变量 | 说明 |
| --- | --- |
| `PORT` / `HOST` | 监听端口与地址，本地默认 `3000` / `127.0.0.1`；宝塔生产固定 `PORT=18120`、`HOST=127.0.0.1`（由 Nginx 反代，不监听公网） |
| `PUBLIC_BASE_URL` | 对外域名，用于生成短信回调地址，如 `https://jm.example.com` |
| `TRUST_PROXY` | 反向代理后设为 `1`，启用 Secure Cookie / 获取真实 IP |
| `PINGME_APP_KEY` / `PINGME_USER_ID` | PingMe 开通后提供的 `x-app-key` 与 `userId`，只保存在服务端 |
| `PINGME_API_BASE` | `https://api.pingmeapp.net`（境内）/ `https://api.pingme.tel`（境外） |
| `PINGME_CALLBACK_TOKEN` | 短信回调 URL 校验口令，公网务必设置 |
| `PINGME_TIMEOUT_MS` | 上游请求超时，默认 15000 |
| `PINGME_WEB_SMS_POLL_MS` | 网页端短信补拉间隔（毫秒），默认 20000；设 `0` 关闭（需后台已登录 PingMe 网页端） |
| `JM_STORE` | `auto`（默认：填了 Supabase 配置则用 Supabase，否则优先 SQLite）/ `supabase` / `sqlite` / `json` |
| `SUPABASE_URL` / `SUPABASE_SECRET_KEY` | Supabase 项目地址与服务端专用密钥（`sb_secret_` 开头，或 service_role JWT），只保存在服务端 |
| `SUPABASE_TIMEOUT_MS` | Supabase 单次请求超时，默认 20000 |
| `JM_DATA_DIR` | 数据目录，默认项目下 `data/`；使用 Supabase 时不需要 |
| `ADMIN_LOGIN_EMAIL` / `ADMIN_LOGIN_SALT` / `ADMIN_LOGIN_HASH` | 初始管理员种子：首次启动若 `jm_admins` 无此邮箱则写入一次；之后以数据库为准（后台可改密/新增/停用） |
| `ADMIN_TOKEN` | 旧版管理端接口口令，仍兼容（Header `x-admin-token`） |
| `REQUIRE_EMAIL_VERIFY` | 已停用：注册时已校验邮箱验证码，注册后可直接登录，无需二次邮箱验证 |
| `CAPTCHA_REQUIRED` | 是否启用图形验证码，默认 1 |
| `AGREEMENT_VERSION` | 用户协议版本，注册时需同意该版本 |
| `BANNED_APPS` / `COMPLIANCE_KEYWORDS` | 禁止接码项目与短信合规关键词 |
| `MAIL_DRIVER` | `console`（开发）/ `webhook` / `smtp` |
| `MAIL_FROM` / `MAIL_WEBHOOK_URL` / `MAIL_WEBHOOK_TOKEN` / `SMTP_*` | 邮件发送配置 |
| `ALIPAY_APP_ID` | 支付宝开放平台应用 ID |
| `ALIPAY_PRIVATE_KEY` / `ALIPAY_PUBLIC_KEY` | 应用私钥 / 支付宝公钥，PEM 或裸 base64 均可 |
| `ALIPAY_SANDBOX` | `1` 使用沙箱网关，生产保持 `0` |
| `ALIPAY_NOTIFY_URL` / `ALIPAY_RETURN_URL` | 公网 HTTPS 异步通知 / 同步返回地址 |
| `ALIPAY_GATEWAY` / `ALIPAY_TIMEOUT_MS` / `ALIPAY_SELLER_ID` | 网关覆盖、超时、可选收款账号校验 |

> 支付宝商户参数（应用 APPID、应用私钥、支付宝公钥、正式/沙箱模式、回调地址）推荐直接在 `/admin.html` 的「邮件与支付」页面填写并保存：配置写入数据库 `jm_settings` 表，保存后即时生效、无需重启，后台接口只返回掩码与「已保存」标记，绝不下发明文密钥。`.env` 中的 `ALIPAY_*` 仅作为数据库未填写时的兜底。
>
> 邮件通道同理：在后台「邮件与支付」选择 `console` / `smtp` / `webhook`，填写发件人、SMTP 或 Webhook 参数并保存，配置写入 `jm_settings` 的 `mail` 字段；密码与 Token 不回传浏览器，留空表示不修改，保存后可直接点「发送测试邮件」验证。`.env` 中的 `MAIL_*` / `SMTP_*` 仅作兜底。后台同一页可配置「用户充值成功通知」：开启后，用户支付宝到账、虚拟币链上到账或管理员确认充值成功时自动发邮件到通知邮箱（多个用逗号分隔，最多 5 个；留空则回退到管理员登录邮箱 `ADMIN_LOGIN_EMAIL`）。其中「充值通知单独走 SMTP」开关（`mail.notifyViaSmtp=true`）让充值通知改用「SMTP 设置」里的服务器与账号发送（发件人自动取 SMTP 账号，兼容 QQ 邮箱），不消耗 Resend 额度，也不受主发信通道影响；验证码邮件仍走主通道；SMTP 未配置完整时通知不发送且不回退 Resend。
>
> 虚拟币收款（TRX / USDT-TRC20 / USDT-BEP20）在后台「邮件与支付 → 虚拟币收款」配置收款地址、汇率模式与手动兜底汇率（网络手续费无需后台配置），写入 `jm_settings.crypto`；最后一次成功的币安汇率存在 `jm_settings.cryptoLastRates`。以下环境变量仅用于测试/私有节点覆盖（一般不用填）：`BINANCE_P2P_URL`、`BINANCE_PRODUCT_URL`、`BINANCE_SPOT_URL`、`BINANCE_SPOT_FALLBACK_URL`、`TRON_API_BASE`、`BSC_RPC_URL` / `BSC_RPC_URLS`、`BSC_CONFIRMATIONS`（默认 12）、`CRYPTO_HTTP_FALLBACK=0`（关闭 Node fetch 失败时的系统 curl 回退）。

## 已实现的营业化能力

### 账号与合规
- 邮箱验证、找回密码（邮箱验证码）、图形验证码、注册/登录/发信限流、操作审计日志。
- 用户协议 `/terms.html`、隐私政策 `/privacy.html`，注册时必须勾选同意并记录协议版本。
- 内容合规：命中关键词的短信不会展示验证码；可配置禁止接码的项目标识。

### 计费体系
- 余额、充值订单、消费流水、按次定价、每日/持有数量额度、欠费停用、对账导出。
- 扣费全部在服务端完成：获取号码、订阅号码、收到短信时自动记账，前端无法篡改。
- 充值支持**支付宝官方网关**与虚拟币（TRX/USDT-TRC20/USDT-BEP20）：支付宝订单由官方异步通知 + 主动查单双重确认后自动入账；虚拟币订单由服务端查链上到账后自动入账。用户端已下线人工充值入口（`/api/billing/pay-methods` 不再返回 `manual`，新建 `manual` 订单返回 400 `manual_recharge_disabled`），历史人工订单仍可在后台确认或拒绝。
- 支付宝 RSA2 签名（请求签名内容包含 `sign_type=RSA2`，与官方网关校验串一致；异步通知验签按规范排除 `sign`/`sign_type`）、通知验签、金额校验、订单状态与余额同锁写入（幂等），人工无法重复确认支付宝订单。
- 扫码充值走 `alipay.trade.precreate`（当面付），并按二维码轮询查单自动入账；「手机直付」与降级二维码统一使用手机网站支付 `alipay.trade.wap.pay`（电脑/手机浏览器均可打开，不依赖未签约的电脑网站支付）。
- 价格与额度可由管理员在运行时调整，无需改代码。

### 虚拟币收款（TRX / USDT-TRC20 / USDT-BEP20）
- 参考 `gdspns/djs-faka` 的虚拟币收款实现：用户下单后获得「收款地址二维码 + 应付币额 + 实际转账/提币数量」，转账后服务端自动核对链上到账并入账，全程只读查询，**不需要私钥/助记词**。
- 汇率：优先币安实时价——USDT/CNY 取币安 P2P（`p2p.binance.com`）买一价中位数，失败回退币安产品汇率接口；TRX/CNY = 币安现货 TRX/USDT × USDT/CNY；缓存 10 分钟。实时获取失败时依次回退「最后一次成功的币安实时汇率」→「后台手填的兜底汇率」（后台手动保存配置时，兜底汇率留空会自动填入最后一次实时汇率）。
- 防撞单：每笔订单先按汇率把充值金额换算成 2 位小数的币额（XX.XX），再在小数点后第 2 位随机加 0.01~0.09 个币（如 5.00 TRX → 5.07 TRX、1.38 USDT → 1.42 USDT），对应人民币参考金额按「币额 × 汇率」折算并展示；同时避开 48 小时内同方式未完成订单已占用的金额；用户余额仍按订单原人民币金额（`amountFen`）入账。
- 手续费：后台不配置手续费。用户收银台显示的实际提币数量为**未加手续费的实际到账数量**（即应付币额），复制金额也复制到账数量；提币时的网络手续费在**币安购买与提币教程**中说明（TRC20 约 `2 USDT`、BEP20 约 `0.01 USDT`，教程会给出「实际到账 + 手续费」的提币填写数量）。**TRX** 的网络费由波场从付款方钱包余额自动扣除，收款方全额到账，用户按应付 TRX 数量转账即可（钱包内需额外保留少量 TRX 作网络费，教程中会提示）。二维码下方的**币安购买与提币教程**按当前订单金额动态生成（5 步，含网络与手续费说明），支持中/英文。
- 链上校验：TRON 走 TronGrid（TRX `TransferContract` 金额按 SUN 校验；TRC20 校验合约 `TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t`、收款地址与 `value`）；BSC 走 JSON-RPC `eth_blockNumber` + `eth_getLogs` 扫 USDT 合约 `0x55d398326f99059fF775485246999027B3197955` 的 Transfer 事件，默认 12 个确认、区块游标断点续扫。到账金额必须与订单应付币额完全一致才入账，同一笔链上交易不可重复入账。
- 自动到账：后台每 15 秒轮询 48 小时内待支付的虚拟币订单；用户收银台每 5 秒查询一次；后台「充值订单」可「链上查单 / 确认到账 / 拒绝 / 删除」，确认前也会先查链上；管理员删除订单（含已到账的测试订单）为软删除（记录保留用于审计，列表/用户端/收入统计/导出均排除，不改变用户余额与充值流水），待处理订单删除前仍先核对支付状态（虚拟币查链、支付宝查单/关单）。
- 后台「邮件与支付 → 虚拟币收款」支持三种方式独立开关、收款地址校验（TRON `T` 开头 34 位 / BSC `0x` 开头 40 位十六进制）、汇率模式（实时/手动）、兜底汇率、TronGrid API Key（可选，不回显）、BSC RPC 节点（可选，需 https）、「刷新币安汇率」与「用最后一次实时汇率填入兜底汇率」；不提供手续费配置项。

### 管理后台
`/admin.html` 提供总览、用户管理（创建/删除/启停/调额/详情，重置密码在用户详情的抽屉内；支持按「全部用户 / 有余额 / 无余额 / 已停用」分类查看并显示各分类人数与余额合计；删除用户会移除账号、清除余额并注销会话，持有中的号码或待处理充值订单需先处理，历史充值订单与流水保留用于对账；状态列在「正常/停用」标签后显示「在线/离线」标签，在线按前台 30 秒心跳、90 秒内有活动判定，悬停可看最后在线时间（离线后仍保留最后在线时间），列表每 15 秒自动刷新在线标签）、充值订单（支付宝查单/虚拟币链上查单、单选/多选批量删除、按邮箱/昵称/用户ID 搜索用户记录、今日/本月/今年/总收入卡片与自定义日期范围查看，已删除订单不计入）、流水对账（单选/多选批量删除、按邮箱/昵称/用户ID 搜索用户记录、今日/本月/今年/总计的 PingMe 原价成本/用户消费/网站收益统计，支持自定义日期筛选与 CSV 导出，已删除流水不计入；收益只按已消费部分计算，用户预存余额属预收款不计入收益，合计显示在用户管理「余额」列标题后）、审计日志、访客记录（IP、地区、访问时间、停留时间、访问页面、来源应用、设备，支持单条删除与自动刷新）、资费额度设置、账号安全（修改自己的密码、新增/停用/重置其他管理员）、邮件/支付宝/虚拟币收款配置状态；总览页提供「备份数据 / 恢复数据」，可导出/导入包含全部配置、用户、充值订单、余额流水、号码、短信、管理员与平台原价等数据的 JSON 备份（恢复为整库覆盖，不可撤销，恢复后前台用户与其他管理员需重新登录）。管理员账号密码与登录会话都保存在数据库（`jm_admins` / `jm_admin_sessions`），密码为 scrypt 加盐哈希；登录成功后下发 HttpOnly 会话 Cookie（12 小时，重启不掉线），失败 8 次/15 分钟锁定。旧的 `ADMIN_TOKEN`（Header `x-admin-token`）继续兼容，方便脚本调用。

访客记录由前台公开页的 `assets/visitor-track.js` 采集（访问/心跳/离开事件上报 `POST /api/track`），后台不记录；IP 优先取 Cloudflare `CF-Connecting-IP`，地区优先用 `CF-IPCountry` 并异步补全，停留时间按心跳累计，最多保留 3000 条会话记录。后台顶部「自动刷新」按钮可开关定时刷新（10/30/60 秒），访客记录页开启时只增量刷新列表，不打断操作。

### Supabase 分表数据库（生产使用）
1. 在 Supabase 控制台 **SQL Editor** 执行 `supabase/schema.sql`（可重复执行），创建所有业务表并开启 RLS（无策略，公开密钥无法读写）。
2. 数据按记录存进独立表：

| 表 | 内容 |
| --- | --- |
| `jm_admins` | 管理员（邮箱、scrypt 密码哈希、角色、状态、最后登录） |
| `jm_admin_sessions` | 管理员登录会话 |
| `jm_users` | 注册用户（含余额、密码哈希、状态） |
| `jm_sessions` | 用户登录会话 |
| `jm_orders` | 充值订单 |
| `jm_ledger` | 余额流水（充值/扣费/调整） |
| `jm_numbers` / `jm_messages` | 号码归属 / 短信验证码记录 |
| `jm_codelog` / `jm_audit` | 邮箱验证码 / 审计日志 |
| `jm_visitors` | 访客记录（IP、地区、停留时间、页面、来源应用、设备） |
| `jm_app_prices` | PingMe 平台原价库（按平台 + 国家，每天 04:00 按国家轮换自动同步） |
| `jm_price_changes` | 平台调价记录（同步时对比旧价发现变化后写入） |
| `jm_settings` | 资费与额度配置（含平台原价同步摘要） |

3. 在 **Settings → API** 取得 Project URL（`https://xxx.supabase.co`）与服务端密钥（`sb_secret_` 开头的 secret key，或兼容旧的 service_role JWT），填到 `.env` 的 `SUPABASE_URL` / `SUPABASE_SECRET_KEY`，重启服务；`JM_STORE=auto` 会自动切换到 Supabase，也可显式设 `supabase`。
4. 校验：`GET /api/health` 返回 `"store":"supabase"`；管理后台「总览」显示存储引擎；在 Supabase Table Editor 可直接看到上述表的数据行。
5. 启动时会自动把旧 `jm_state` 单行数据迁移到新表（仅当新表为空且旧数据非空）；之后只读写新表。
6. SQLite / JSON 仅用于本地开发与测试（如无 Supabase 凭证），管理员与所有业务数据同样保存在本地存储文件中。
7. secret key 绕过 RLS、权限等同管理员，**只能放服务端 `.env`**，不得写入前端、截图或提交仓库；如已泄露请在 Supabase 后台轮换。连接失败时服务直接报错，不会静默写回本地文件。

### 生产部署
- `node:sqlite` 存储（Node 22.5+，WAL + 跨进程文件锁），老版本 Node 自动回退 JSON 文件；配置 Supabase 后由外部 PostgreSQL 分表接管。
- 反向代理后支持 `X-Forwarded-Proto` Secure Cookie、真实 IP、HSTS。
- 短信回调支持 token 校验；公网部署必须配置 `PINGME_CALLBACK_TOKEN` 与 `PUBLIC_BASE_URL`。
- 邮件发送记录、余额流水等业务数据全部服务端保存；敏感文件（`server.js`/`.env`/`data/`）不对外暴露。

### 宝塔单机生产部署（jm.ip520.top）
固定环境约定（Supervisor 以 `www` 用户运行 `node server.js`，工作目录为站点根）：

- 站点根目录：`/www/wwwroot/jm.ip520.top`，域名 `https://jm.ip520.top`（Cloudflare 橙云代理）。
- Node 版本 `/usr/bin/node` **v18.19.1**：代码保持兼容 Node 18；`node:sqlite` 在 18 不可用，启动时会自动回退 JSON（仅开发用），生产存储务必用 Supabase。
- 监听地址固定 `127.0.0.1:18120`，不监听 `0.0.0.0`；端口被占用时默认直接报错退出（不会自动漂移到 18121 造成 502），只有显式设置 `JM_ALLOW_PORT_SHIFT=1` 才允许顺延重试。
- 生产 `.env` 放在 `/www/wwwroot/jm.ip520.top/.env`：`chown www:www .env && chmod 600 .env`，不提交 git。启动时**先加载 `.env` 再加载各 lib 并计算数据目录**，单独运行 `node server.js` 时 `MAIL_*`、`ALIPAY_*`、`JM_DATA_DIR` 等全部生效。
- 先在 Supabase 控制台 SQL Editor 执行 `supabase/schema.sql`。

生产 `.env` 必填键：

```ini
PORT=18120
HOST=127.0.0.1
PUBLIC_BASE_URL=https://jm.ip520.top
TRUST_PROXY=1
JM_STORE=supabase
JM_DATA_DIR=/www/bt-apps/data/jm   # 仅 JSON 回退时使用，运维已建目录并授权 www 可写
SUPABASE_URL=                      # Supabase 项目地址
SUPABASE_SECRET_KEY=               # Supabase 服务端密钥（sb_secret_ 开头，或 service_role JWT）
```

其余按功能填写：`PINGME_APP_KEY`、`PINGME_USER_ID`、`PINGME_CALLBACK_TOKEN`、`PINGME_API_BASE`；`ADMIN_LOGIN_EMAIL` / `ADMIN_LOGIN_SALT` / `ADMIN_LOGIN_HASH`（首次初始化管理员）；`MAIL_*` / `SMTP_*`、`ALIPAY_*` 可留空，直接在管理后台「邮件与支付」填写并保存到数据库。

Supervisor 配置示例（宝塔「Supervisor 管理器」）：

```ini
[program:jm]
command=/usr/bin/node server.js
directory=/www/wwwroot/jm.ip520.top
user=www
autostart=true
autorestart=true
stopasgroup=true
killasgroup=true
environment=NODE_ENV="production"
```

Nginx 配置要点（SSL 证书在宝塔面板申请；Cloudflare 橙云下用 Full (strict)）：

```nginx
# http 块内：真实客户端 IP，优先 CF-Connecting-IP
map $http_cf_connecting_ip $jm_client_ip {
    default $http_cf_connecting_ip;
    ""      $remote_addr;
}

server {
    listen 443 ssl http2;
    server_name jm.ip520.top;
    root /www/wwwroot/jm.ip520.top;
    index index.html;

    # 后台入口：https://jm.ip520.top/admin 与 /admin/ 都指向 admin.html（未登录只显示登录窗口）
    location = /admin  { try_files /admin.html =404; }
    location = /admin/ { try_files /admin.html =404; }

    # 静态文件直出（仅白名单）
    location ~ ^/(index\.html|admin\.html|helper\.js|admin\.js|terms\.html|privacy\.html)$ { try_files $uri =404; }
    location ~ ^/assets/[A-Za-z0-9._-]+\.(png|svg|webp|jpg|jpeg|gif|css|js)$ { try_files $uri =404; }

    # 敏感路径一律 404
    location ~ ^/(server\.js|lib/|data/|supabase/|\.env|\.git|README) { return 404; }

    # API 反代到固定端口 18120（含 PingMe 回调、支付宝 notify/return，不加 Cookie/登录校验）
    location /api/ {
        proxy_pass http://127.0.0.1:18120;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $jm_client_ip;
        proxy_set_header X-Forwarded-For $jm_client_ip;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-Host jm.ip520.top;
        proxy_read_timeout 60s;
    }

    location / { return 404; }
}
```

- 回调地址：PingMe `https://jm.ip520.top/api/pingme/callback`（保留 `PINGME_CALLBACK_TOKEN` 校验），支付宝 `https://jm.ip520.top/api/alipay/notify` 与 `https://jm.ip520.top/api/alipay/return`。这些路由不需要登录或 Cookie。
- 静态白名单：`/index.html`、`/admin.html`、`/helper.js`、`/admin.js`、`/terms.html`、`/privacy.html`、`/assets/*`（png/svg/webp/jpg/jpeg/gif/css/js）；`/admin`、`/admin/` 为 `admin.html` 的别名路由，未新增根目录静态文件。
- 后台登录状态校验通过前，`admin.html` 不渲染后台布局（仅展示登录窗口）；所有管理接口仍需管理员会话 Cookie 鉴权。

## API 概览

### 用户接口（需登录）
- `GET /api/auth/captcha` 图形验证码；`POST /api/auth/send-code` 发送邮箱验证码（用途 register/reset/verify）
- `POST /api/auth/register`（邮箱验证码 + 图形验证码 + 同意协议）、`POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me`
- `POST /api/auth/verify-email`、`POST /api/auth/reset-password`
- `POST /api/presence/heartbeat`（登录用户前台心跳，刷新内存中的最近活跃时间；所有需登录请求也会自动刷新；在线状态按 90 秒内有活动判定，退出登录/被停用/重置密码立即离线；最后在线时间另写入用户记录 `lastSeenAt`（每用户最多每 2 分钟写一次，退出/停用/重置密码时落库），离线或服务重启后后台仍显示「最后在线」时间）
- `GET /api/billing/summary`、`GET /api/billing/ledger`、`GET /api/billing/orders`、`POST /api/billing/orders`（`method: alipay|crypto`；支付宝传 `channel: "qr"` 返回扫码二维码内容 `qrCode` 与手机直付 `payUrl`，当面付未签约时自动降级为网页支付链接二维码；虚拟币传 `method: "crypto"` + `cryptoMethod: "trx|usdt_trc20|usdt_bep20"`，返回 `order.crypto` 含 `payableFen/payableCnyText/coinAmount/sendAmount/feeCoin/rateCnyPerCoin/rateSource/address/networkLabel` 等；TRX 的 `feeCoin` 恒为 `0`、`sendAmount` 等于 `coinAmount`；人工充值已下线，传 `manual` 或其他未知方式返回 400 `manual_recharge_disabled`）
- `GET /api/billing/pay-methods`、`POST /api/billing/order/query`（支付宝主动查单；虚拟币订单查链上到账并自动入账；前端支付弹窗支付宝每 3 秒、虚拟币每 5 秒轮询到账并刷新余额）
- `POST /api/billing/orders/delete`（用户删除自己未完成的充值订单，body `{orderId}`；已到账订单不可删；支付宝待支付订单先官方查单，虚拟币订单先查链上，已付款会自动入账并拒绝删除，未付款则支付宝尝试关闭交易/虚拟币直接删除；钱包页「充值订单」「消费流水」可展开/收起，订单列表每 10 秒静默同步一次）
- `GET /api/pingme/status`、`GET /api/pingme/quote?app=&countryCode=`、`POST /api/pingme/apps`、`POST /api/pingme/lock`、`GET /api/pingme/lock-status?id=...`、`GET /api/pingme/numbers`、`POST /api/pingme/sub`、`POST /api/pingme/unsub`、`GET /api/pingme/messages`

### 回调
- PingMe 短信：`POST https://你的域名/api/pingme/callback?token=口令`
  - **必须先在 PingMe 网页端账户 → API 管理栏填写「回调 URL」（支持 POST）**，否则短信只会停留在 PingMe 后台，不会推送到本站，用户端会一直显示「等待验证码短信…」；PingMe 官方 API 没有拉取短信的接口，只能由 PingMe 推送。
  - 后台「邮件与支付」页顶部「PingMe 短信回调」会显示当前应填写的完整回调 URL（含 token，可一键复制）与回调诊断：累计收到次数、已入库/重复/未匹配号码/口令错误/缺字段计数、最近一次回调的号码/内容/归属是否匹配/来源 IP。「从未收到」即代表 PingMe 未请求本站，请先核对上面这个 URL。
  - 兼容 `text/content/msg/message`、`to/receiver/phone/number`、`from/sender/msisdn`、`time/date/timestamp` 字段及 `data` 嵌套对象；`userId` 与本地配置不一致时不再丢弃（仍按号码与时间区间校验归属），并在诊断中标记。
- 支付宝异步通知：`POST https://你的域名/api/alipay/notify`（必须让支付宝直接访问，不能被前端跳转替代）
- 支付宝同步返回：`GET https://你的域名/api/alipay/return`（只展示结果，不作为到账依据）

### 管理接口（管理员会话 Cookie，或 Header `x-admin-token: ADMIN_TOKEN`）
- `POST /api/admin/login`（body `{email,password}`）、`GET /api/admin/session`、`POST /api/admin/logout`
- `POST /api/admin/password`（body `{currentPassword,newPassword}`，修改当前登录管理员密码并使其他设备会话失效）
- `GET /api/admin/admins`、`POST /api/admin/admins`（新增管理员）、`POST /api/admin/admins/reset-password`、`POST /api/admin/admins/status`（启用/停用）
- `GET /api/admin/overview`、`GET /api/admin/config`（邮件/支付/PingMe 配置状态，密钥不下发）
- `GET /api/admin/backup`（总览页「备份数据」，需管理员账号登录；下载 JSON 备份，内容含 `users/numbers/messages/ledger/orders/codeLog/kyc/audit/visitors/admins/appPrices/priceChanges/settings` 全部业务数据与设置，不含临时登录会话 `sessions/adminSessions`）、`POST /api/admin/restore`（总览页「恢复数据」，body `{confirm:"RESTORE", backup: <备份文件 JSON>}`，请求体上限 64MB，需管理员账号登录；严格校验 `format="jm-admin-backup"`、`version=1` 及各集合记录含 `id` 后，在单次 `mutate` 内整体覆盖全部数据与设置：清空前台用户会话、后台仅保留当前管理员会话并确保当前管理员账号存在且启用、备份中的设置立即重新注入邮件/支付宝模块，并记审计 `admin_backup` / `admin_restore`）
- `GET /api/admin/users`（支持 `filter=all|balance|zero|suspended`，返回 `counts` 分类人数、`filteredBalanceText` 当前分类余额合计与 `totalBalanceText` 全部用户余额合计）、`/orders`、`/ledger`、`/audit`
- `POST /api/admin/order/confirm`、`/order/reject`（历史人工订单与虚拟币待支付订单可用；虚拟币确认前会先查链上，命中则按链上交易入账；支付宝订单不可人工确认，body `{orderId}`）
- `POST /api/admin/order/query`（支付宝官方查单或虚拟币链上查单，body `{orderId}`，返回 `paid/tradeStatus/order/crypto`）
- `POST /api/admin/crypto/rate`（立即刷新币安实时汇率 USDT/CNY 与 TRX/USDT，写入 `jm_settings.cryptoLastRates` 并返回 `rates` 与 `crypto` 状态；失败返回 502 `crypto_rate_failed`）
- `POST /api/admin/settings` 支持 `crypto` 字段（三种方式各自 `enabled/address/rateMode/manualRate/fee/apiKey/rpcUrl`；`trx` 的 `fee` 会被忽略并固定存为 `0`；API Key 留空保留、`clearApiKey: true` 清除；`cryptoRateFill: true` 仅按最后一次实时汇率填入空的兜底汇率）
- `POST /api/admin/order/delete`（兼容旧接口，管理员删除单条订单，body `{orderId}`）、`POST /api/admin/orders/delete`（管理员单选/多选批量删除订单，body `{orderIds:[...]}`，单次最多 500 条；允许删除已到账的测试订单，软删除标记 `deleted/deletedAt/deletedBy`，不再展示且不计入收入统计/对账导出，不改变用户余额与充值流水；待处理订单删除前先核对支付状态）、`POST /api/admin/ledger/delete`（管理员单选/多选删除流水对账记录，body `{ids:[...]}`，软删除标记，仅从流水列表/统计/CSV 导出排除，不改变用户余额与短信扣费状态）
- `GET /api/admin/orders?from=&to=&limit=`（返回未删除订单列表与 `stats`：`today/month/year/total/range` 各含 `{fen,text,count}`，按已到账且未删除订单的 `paidAt||createdAt` 统计，`from/to` 为北京时间 `YYYY-MM-DD`）、`GET /api/admin/ledger?from=&to=&limit=`（返回未删除流水列表与 `stats`：`today/month/year/total/range` 各含 `consumedFen/consumedText/costFen/costText/profitFen/profitText/count`，另有 `userBalanceFen/userBalanceText` 与 `deletedExcluded`；PingMe 原价成本按每条短信所属号码首条/后续原价或订阅月租原价 × 当前美元汇率估算，网站收益 = 用户消费（短信+订阅扣费）− 原价成本）
- `POST /api/admin/alipay/test`（实际调用支付宝网关校验签名：返回 `valid`/`key_mismatch`、网关原文，以及由已存应用私钥推导出的应用公钥 `derivedPublicKey`，用于核对开放平台登记的应用公钥；后台「邮件与支付」页面已提供「验证签名」按钮）
- `POST /api/admin/user/create`、`/user/delete`、`/user/reset-password`、`/user/suspend`、`/user/activate`、`/user/adjust`（删除用户：有持有中的号码返回 409 `user_has_active_numbers`，有待处理充值订单返回 409 `user_has_pending_orders`；删除后会话注销，历史订单与流水保留）
- `GET /api/admin/user/detail?userId=...`
- `POST /api/admin/mail/test`（body `{email}`）
- `POST /api/admin/settings`（body 可含 `usdRate/priceSub/priceSms/quotaDailyLock/quotaMaxNumbers/arrearsLimit`；`priceSub`、`priceSms` 为「在 PingMe 原价基础上的加价」，单位分；`usdRate` 为 1 美元兑人民币汇率，默认 7.2；`priceLock` 已废弃，获取号码固定免费）
- `GET /api/admin/prices?q=&changedOnly=&country=&limit=&offset=`（平台原价库列表、当前站内售价、最近调价记录与同步状态；`country` 按国家筛选，响应含 `countries` 各已开放国家条数与 `countryFilter`）、`GET /api/admin/prices/status`（含 `byCountry` 每个国家最近同步结果、`maxCountriesPerRun`、`rule`）、`POST /api/admin/prices/sync`（手动立即同步，后台执行，只查价不锁号；body 可带 `{country:"AU"}` 只同步单个已开放国家，不带则按「最久未同步」轮换最多 `PRICE_SYNC_MANUAL_MAX_COUNTRIES` 国）
- `GET /api/admin/countries`（PingMe 官网国家/地区列表，响应 `countries` 含每国 `{code,name,telCode,hot,channel,enabled,locked,priceRows,monthly,oneTime,lastAt,lastStatus,saved,error}`、`openCountries`，支持 `?refresh=1` 强制刷新官网国家缓存）、`POST /api/admin/countries`：`{code, enabled:true|false}` 开启/关闭单个网页端国家（新开放会立即排队同步价格）；`{action:"enableAll"}` 一键开放官网可查到的全部国家（每轮先同步前 4 国，其余由每日 04:00 轮换补齐）；`{action:"reset"}` 恢复默认 AU/CA/HK/JP。US/GB 走官方 API 始终开放，不能关闭（返回 `api_country_locked`）
- `POST /api/admin/apps/visibility`（body `{app, hidden:true|false}`）：按平台隐藏/启用前台项目。隐藏后 `/api/pingme/apps` 不返回该项目（前台项目列表搜索不到），`/api/pingme/quote` 与 `/api/pingme/lock` 均返回 `app_hidden` 拒绝新取号；已有号码的短信查看、取消订阅、恢复不受影响。状态保存在 `jm_settings.hiddenApps`。`POST /api/admin/apps/note`（body `{app, note}`，备注最多 500 字，留空清除）：按平台保存管理员备注说明到 `jm_settings.appNotes`；后台「平台原价」每行可添加/编辑备注；`GET /api/pingme/status` 返回 `appNotes`、`GET /api/pingme/quote` 返回 `appNote`（规范化平台标识），前台用户选中平台后在「国家 / 地区」选择框下方显示说明（自动隐藏平台不下发备注）。
- `POST /api/admin/pingme-web/poll-sms`：立即用网页登录态从 PingMe 网页端补拉一次活跃号码短信（返回 `checked/added/error`；后台「邮件与支付 → PingMe 短信回调」面板也会显示定时补拉状态）
- `GET /api/admin/reconcile?from=...&to=...&format=csv`（CSV 对账导出）

### 健康检查
`GET /api/health`

## 多用户隔离

PingMe 上游只认一套 `x-app-key`/`userId`，所有号码与短信在上游都挂在同一个 API 账号下，PingMe 后台能看到全部数据。用户隔离由本服务端维护：

- **号码归属**：锁号成功后服务端记录归属；「我的号码」只返回当前用户号码。
- **操作鉴权**：订阅、取消订阅、复用号码都校验归属，越权返回 404/409。
- **短信归属**：回调按收信号码 + 短信时间匹配归属区间；号码重新分配后旧短信仍归原主。
- **过期回收**：号码从上游列表消失时关闭归属区间。

## 计费说明（v3：PingMe 原价 × 汇率 + 后台加价）

- **售价公式**：首条短信 = 该号码的 PingMe 首条原价 `lockPriceUsd`（`lockNumber` 返回的 `price`，美元）× `usdRate` + `priceSms` 加价；后续每条短信 = `codeRate`（美元）× `usdRate` + `priceSms` 加价；订阅月租 = `subRent`（美元）× `usdRate` + `priceSub` 加价。`priceSms` 默认 80 分（加价 ¥0.80）、`priceSub` 默认 500 分（加价 ¥5.00）、`usdRate` 默认 7.2。
- **PingMe 原价来源**：锁号成功时把 `lockNumber.price` 记为 `lockPriceUsd`（首条短信原价，复用旧号码保留首次记录）；随后回查 `getNumberList` 并把 `codeRate / subRent / monthRent` 写入号码记录，刚锁号列表可能延迟，未拿到时后台 1.2 秒后自动重试最多 3 次；每次拉取「我的号码」也会同步。若回查仍缺字段，会优先用平台原价库（未收录时实时回查 PingMe 官网）补齐。上游暂未返回时按首条 `$0.50`、后续 `$0.10/条`、月租 `$0.50/月` 兜底估算，下次同步后自动修正。不同平台原价不同，售价也随之不同。
- **多国家 / 地区双通道（US/GB 官方 API + 其他地区网页端）**：PingMe 官方第三方 API 仅支持美国/英国；其他国家/地区（官网网页端共 83 个）改走后台已登录的 PingMe 网页端接口（`x-auth-token`，token 存 `jm_settings.pingmeWeb`，12h 自动续期、6h 保活）。开放国家列表存 `jm_settings.openCountries`（默认 `["AU","CA","HK","JP"]`），US/GB 始终开放。`GET /api/pingme/status` 返回启用国家 `countries:[{code,name,telCode,channel}]` 供前台「国家 / 地区」选择框动态渲染。前台该控件为「可输入 + 自定义下拉」组合框（不用原生浅色下拉，深色主题自定义列表，下方空间不足时自动向上展开）：可手动输入国家/地区名称、两位地区代码或电话区号（如 `日本`、`JP`、`+81`、`852`、`Hong Kong`），输入即自动匹配到对应国家并立即刷新资费预览（无匹配时红框提示、报价区提示未找到且禁止提交）；也可点右侧箭头展开全部已开放国家列表点选，支持键盘 ↑/↓ 移动、Enter 选中、Esc 关闭；切换国家会清空旧号码结果与复用号码并切换「复用旧号码/网页端不支持复用」字段；`GET /api/pingme/quote` 响应含 `channel`（`api|web`）、`hasOneTime`、`oneTimeMinText/oneTimeMaxText`（一次性号码每条短信区间价，站内价 = 原价 × 汇率 + `priceSms`）。网页端取号 `POST /api/pingme/lock` 调 `GET /web/lockVerificationCodePhone?number="Get a New Number"&numberType=1|2`（按原价库判断类型：有月度价取 1，仅一次性取 2；`500000` → `no_number_available`，`100023` → `web_phone_required`），记录写入 `channel:"web"`、`countryCode`、`numberType`、`telCode`、`subStatus`，并按官网该「项目+国家」资费写入原价（一次性号码按区间最高价记 `lockPriceUsd=codeRateUsd`，`subRentUsd=0`；月度按首条/后续/月租写入）；网页端地区暂不支持复用旧号码（传 `number` 返回 `reuse_unsupported`）。`GET /api/pingme/numbers` 合并第三方列表与本地活跃网页端号码，每项含 `channel/countryCode/oneTime/canSub`；一次性号码 `subFee=0`、不可订阅（`POST /api/pingme/sub` 返回 `one_time_no_sub`）；网页端月度号码订阅调 `GET /web/subVerificationCodePhone` 并扣月租，取消订阅调 `GET /web/unSubVerificationCodePhone`（已订阅取消后进入订阅记录，可恢复），订阅记录 `GET /api/pingme/sub-history` 合并第三方与网页端 `/web/getSubCodeNumberList` 记录，恢复 `POST /api/pingme/restore` 走网页端 `POST /web/reSubVerificationCodePhone {historyId,date}` 并轮询 `/web/getCodeNumberListByAccount` 确认生效。网页端号码绝不被第三方 `getNumberList` 同步误关。若后台未登录网页端，网页端地区接口返回 `web_login_required`；登录过期返回 `web_login_expired`。**开放更多国家**：后台「平台原价」页顶部「国家 / 地区开放管理」可逐国开关、一键开放全部可查国家、恢复默认；开放后该国立即进入价格同步队列，前台下拉框随即出现。
- **平台原价库（每天 04:00 按国家轮换更新）**：服务端每天 04:00（北京时间，不依赖服务器时区）检查一次，从已开放国家中按「最久未同步优先」选出到期（超过 7 天未同步）的国家，每轮最多 `PRICE_SYNC_MAX_COUNTRIES_PER_RUN`（默认 4）个；按「PingMe 全部有效平台 × 本轮国家」调用 `GET /web/getCodeNumberFeeByAppV2?app=&code=`（US/GB 与其他国家同一官网接口），结果写入 `jm_app_prices`（id=`app|国家`）；只查询价格，不锁号、不消耗 PingMe 余额。每个国家约 7 天同步一次（到期阈值 7 天；若开放国家较多，超过「每轮国家数 × 7 天」时会按最久未同步优先顺延，可调大 `PRICE_SYNC_MAX_COUNTRIES_PER_RUN`）；同步时与上次价格对比，发现变化写入 `jm_price_changes` 并在后台标记调价次数；每个国家最近同步时间/结果存 `jm_settings.priceSyncByCountry[cc] = {lastAt,lastFinishedAt,lastStatus,saved,changed,empty,merged,failed,error}`。后台「平台原价」页可查看同步状态、各国最近同步、按国家筛选、只看调价、搜索并手动同步（可只同步当前筛选国家）；「国家 / 地区开放管理」面板可开启/关闭/刷新 83 个国家（`GET/POST /api/admin/countries`）。新增开放的国家会立即排队同步前 4 个，其余在后续每天 04:00 轮换补齐。结果分为：收录（含仅一次性号码可售的组合）、暂无可售（官网该组合暂无可用号码）、已合并（官网把该平台并入其他条目，接口返回 400 提示改用合并条目）、失败（仅网络/服务异常，会重试一次）。可选环境变量：`JM_PRICE_SYNC_DISABLED=1` 关闭自动同步（测试用）、`PRICE_SYNC_CONCURRENCY`、`PRICE_SYNC_DELAY_MS`、`PRICE_SYNC_LIMIT`（调试用限制平台数）、`PRICE_SYNC_MAX_COUNTRIES_PER_RUN`（每轮国家数，默认 4）、`PRICE_SYNC_MANUAL_MAX_COUNTRIES`（手动立即同步轮换国家数，默认 8）。
- **获取号码前的资费预览**：前端选定项目/国家后即调用 `GET /api/pingme/quote`（无需等获取号码），展示「获取号码 免费 / 首条短信 / 后续每条 / 订阅月租」；一次性号码改为展示「一次性号码（每条短信）¥min ~ ¥max / 条」并提示不可订阅。后端优先读取平台原价库中该项目 + 国家的价格（`source: "official"`，前端徽标「官方实时价」，用户前端不出现上游品牌名）；库中未收录（如新增平台/国家）时才实时调用 PingMe 官网同一接口 `GET {PINGME_API_BASE}/web/getCodeNumberFeeByAppV2?app=&code=`；网页端国家若无官网实时/库内价（`!official`）直接返回 `400 country_unavailable`（避免把无号地区当成有号）；US/GB 才回落到历史同步价（`exact` / `app`）和基础参考价（`default`），再套「原价 × 汇率 + 后台加价」返回 `firstSmsText / smsText / subText / oneTimeMinText / oneTimeMaxText / hasOneTime / channel / source`。锁号成功后前端会重新拉取一次报价，结果与号码实际单价一致。项目报价已有缓存/请求中时前端直接复用，不会重复防抖导致一直转圈。`PINGME_WEB_VERSION` 可覆盖网页端版本号参数（默认 `202612211000`）。
- **获取号码免费**：`POST /api/pingme/lock` 不收锁号费，号码不好用可免费重新获取；同一项目重新获取会释放并替换旧号码。每日获取上限/同时持有上限仍生效（首次升级为 20 次/天、10 个）。
- **短信按条按号码计费**：按时间顺序，该号码的第一条短信按「首条短信」售价、之后每条按「后续每条」售价；余额足够下一条短信（还没收到过短信按首条价，否则按后续价）时下发完整号码与短信。**短信回调到达即按首条/后续单价自动扣费并写入一条 `type: "sms"` 的消费流水**（备注 `短信 <项目>`，ref 为短信 id，`charged=true` 幂等防重复）；若到达时余额不足则不扣费（保持未付费，后台回调诊断注明「余额不足暂未扣费」），等用户查看短信时由 `/api/pingme/messages` 兜底重试并提示充值，重复刷新不会重复扣费。余额扣减与流水在同一次事务写入。
- **余额不足只给打码号码**：余额低于该号码下一条短信售价时，服务端只返回 `maskedNumber`（如 `+1 ******2836`，仅保留后 4 位）和充值提示，`number` 为 `null`，`/numbers`、`/messages`、`/lock-status` 也不会下发完整号码或短信内容；充值到账后轮询 `/api/pingme/lock-status` 自动解锁并补扣未付费短信。
- **订阅扣费**：点击订阅时按该号码的月租售价 `subFeeForRecord`（`subRent × usdRate + priceSub`）扣费，记为 `sub` 流水；不会走首条短信价格。本站没有本地定时续费扣款任务，也不对订阅到期做二次扣款；上游 PingMe 按月自动续订（费用从其平台账户扣），用户恢复未到期号码不额外扣费。
- **短信回调自动扣费**：PingMe 短信回调到达即按「首条短信 / 后续每条」价格自动扣费并写入 `sms` 流水（幂等，重复回调不重扣）；到达时余额不足则保持未付费、不写流水，查看短信时再提示充值并兜底重试。回调时间字段为无时区 UTC 文本，接口输出会补成 `...Z` 的 ISO 时间，避免前端显示少 8 小时。
- **首条短信判定**：同一用户同一号码跨取消订阅/恢复/重新获取的记录共享短信历史，恢复号码后新短信仍按「后续每条」计价，不重置首条短信价格。
- **防爆破**：复用号码、订阅、取消订阅时输错号码计失败次数，15 分钟内失败 6 次锁定并返回 429；订阅先按兜底月租校验余额再校验号码归属，余额不足时不暴露号码是否存在。

## 自动续费说明

- 没有单独的「续费」接口。`subNumber` 即按月订阅，上游会在 `nextPaymentDate` 自动从 PingMe 账户余额扣费。
- `unSubNumber` 停止自动续费（页面右侧抽屉的「取消订阅」）。按 PingMe 规则，取消订阅即停止使用该号码：号码从「我的号码」移出并进入「订阅记录」，期间无法接收验证码，未到期前可恢复。
- **订阅记录 / 恢复号码**：`GET /api/pingme/sub-history?ym=YYYY-MM` 读取上游 `getSubHistory`（`ym` 为月份），只返回当前用户名下号码的订阅/删除记录（`type=1` 订阅号码、`type=100` 删除号码），附带到到期日与是否可恢复；`POST /api/pingme/restore` 从订阅记录恢复未到期的删除号码：
  1. 先回查 `getNumberList`，若号码**已在上游恢复为有效订阅**（`subStatus=1` 且非过期日）则直接重新激活本地记录返回成功；
  2. 若后台已登录 PingMe 网页端（`jm_settings.pingmeWeb.token`），调用网页端恢复接口 `POST /web/reSubVerificationCodePhone`（body `{ historyId: 删除记录._id, date: 删除记录.date, platform: "pingme" }`，header `x-auth-token`，带 `Origin/Referer: https://messages.pingmeapp.net`）——与 PingMe 网页端「恢复」按钮完全一致，可真正恢复已取消订阅/被释放的号码；调用前 token 超过 12 小时自动用 `GET /web/refreshToken` 续期并写回数据库，返回会话过期（100012）时先续期重试一次，仍失败则提示管理员在后台重新登录；
  3. 回退：用官方第三方接口 `lockNumber` 带原号码（`{ userId, app, number }`）复用旧号——仅对上游仍保留的号码有效，已被 `unSubNumber` 释放的号码上游返回 500002。
  恢复后都会用 `getNumberList` 回查确已生效；成功后新建该用户的持有记录且**不额外扣费**（到期前恢复）；若号码已被其他用户占用或已过期则拒绝。
  - 注意：**不要用 `subNumber` 恢复已删除号码**——它对「已删除记录」只会生成一条 `nextPaymentDate` 为过期日的垃圾订阅记录（号码实际不生效）。PingMe 官方第三方 API 文档只开放 `getAppList / lockNumber / subNumber / unSubNumber / getNumberList / 短信回调`，**没有恢复接口**；「恢复」只有网页端私有接口 `/web/reSubVerificationCodePhone` 能做。
  - **后台登录网页端（恢复号码前置）**：管理后台「邮件与支付」页新增「PingMe 网页端登录」面板与接口 `GET /api/admin/pingme-web/captcha`（图形验证码 SVG）、`POST /api/admin/pingme-web/send-code`（`/web/preLogin`，邮箱 4 位验证码）、`POST /api/admin/pingme-web/login`（`/web/login`，保存 token）、`POST /api/admin/pingme-web/logout`（清除 token）、`POST /api/admin/pingme-web/check`（立即续期检测并返回登录态状态）。用 PingMe 主账号登录一次即可，token 仅存服务端数据库，`publicSettings` 与后台配置接口都不会下发 token；**服务端定时保活** `initPingmeWebKeepAlive()` 每小时检查一次，token 签发满 6 小时自动调用 `/web/refreshToken` 续期并写回，启动 1 分钟后也会先检查一次；后台面板显示登录/续期时间、token 签发与预计到期时间、最近检测结果（正常/异常/已失效及原因），并支持「立即检测登录状态」「重新登录」。用户端恢复按钮自动同步上游，无需用户自己去 PingMe 网页端。用户在 PingMe 网页端/后台手动恢复号码后，本站也能自动识别并同步。**网页端短信补拉兜底**：服务启动后 `initPingmeWebSmsPoller()` 默认每 20 秒（`PINGME_WEB_SMS_POLL_MS` 毫秒，`0` 关闭）遍历本地活跃号码，用同一网页登录态调用 `GET /web/getCodeSmsList?app=&number=&pageSize=20&ym=当月`，把网页端短信以 `source: "webPoll"` 写入消息库；与回调共用同一入库/去重/扣费逻辑（按 `smsId`、或同 `app+号码+内容+±3 分钟时间` 去重，避免回调与补拉重复扣费）。回调失效、PingMe 后台回调地址 token 填错或漏推时，用户端仍能收到验证码。网页端还验证过 `GET /web/getVerificationCodePhoneListV2`、`GET /web/getCodeSmsList`、`GET /web/unSubVerificationCodePhone`、`GET /web/subVerificationCodePhone`、`GET /web/lockVerificationCodePhone` 等接口可复用（官方第三方 API 仅支持 US/GB；官网账号支持 83 个国家，其他地区如需开放需改走网页端接口）。
- **前台用户自助完成网页端风控图形验证码**：网页端通道（非 US/GB）取号/订阅/取消/恢复遇到 PingMe `retcode=100010`（「请输入图形验证码以进行下一步操作」）时，服务端返回错误码 `web_captcha_required`。新增登录用户接口 `GET /api/pingme/captcha`（服务端生成 `captchaId` 并调用 `/web/genCaptcha`，返回 `{captchaId, svg, expiresAt}`；每用户 10 分钟最多 20 次、每 IP 80 次）与 `POST /api/pingme/captcha`（body `{captchaId, captchaText}`，校验 `captchaId` 归属当前用户且未过期未使用（5 分钟、一次一用），调用 `/web/confirmCaptcha` 通过后返回 `{ok:true}`；每用户 10 分钟最多 40 次、每 IP 150 次）。前端 `helper.js` 的统一请求入口 `api()` 捕获 `web_captcha_required` 后弹出图形验证码弹窗（`#captchaModal`：图片点击/「换一张」刷新、输入框、错误提示、取消），用户输入图片字符提交，验证通过后自动重试原请求（最多 2 次）；用户取消则把原错误交给调用方展示。管理员后台仍保留「网页端安全验证」面板作为备用，无需管理员在线即可解除风控。
- 用户端「我的号码」顶部新增「我的号码 / 订阅记录」切换：订阅记录按月查看（上/下月切换），删除号码在到期前显示「恢复号码」按钮，恢复成功提示「号码恢复成功！您现在可以继续使用 … 接收验证码了！」，取消订阅确认框提示停止使用与移入订阅记录。
- **恢复校验**：回查号码是否生效时**不按 app 过滤**（上游 `getNumberList` 的 app 归属可能与本地记录不一致，过滤会误判为未生效），只按号码匹配；号码重新出现在有效列表且未带过期日即视为恢复成功，重试 5 次×800ms 以容忍上游同步延迟。仅当上游明确返回过期日才拒绝恢复；若提交成功但暂未查到，会提示「稍后刷新我的号码查看」而非误报过期。
- **上游恢复自动同步**：`GET /api/pingme/numbers` 会先用上游有效列表（`subStatus=1` 且非过期日）重新激活本用户已关闭但仍在上游有效的号码记录（`reactivateUpstreamOwnedNumbers`），再按上游列表同步并关闭失效号码。因此用户在 PingMe 网页端/后台恢复号码后，回到本站刷新「我的号码」即可看到该号码，订阅记录里也显示为「使用中」而非「已过期」。重新激活只作用于当前用户自己的、未被其他活动记录占用的号码，避免误激活已释放或被他人占用的号码。
- **居中弹窗**：订阅 / 取消订阅 / 恢复号码的确认框与成功、失败提示统一改为网页居中弹窗 `#hDialog`（替代浏览器原生 `confirm` 与角落 toast），支持 Esc / 点遮罩关闭，移动端按钮竖排。
- 本站的订阅扣费发生在用户点击「订阅号码」时，记为 `sub` 流水；上游后续扣费由 PingMe 账户承担，请定期对账。
- **网页端未订阅号码到期自动释放**：网页端通道取号时上游返回的 `nextPaymentDate` 对未订阅临时号即「有效期至」（已订阅号则是下次扣费日）。服务端 `sweepExpiredWebNumbers()` 在取号额度检查、`GET /api/pingme/numbers`、`GET /api/pingme/sub-history`、号码状态查询、后台用户详情以及启动后每分钟定时任务中执行：未订阅（`subStatus!==1`）且超过有效期（`expiresAt || nextPaymentAt`）的网页端号码自动关闭本地记录（`to=now`、`releasedReason:"validity_expired"`、`expiredAt`）并写审计 `web_number_expired`，同时尽力调用 `/web/unSubVerificationCodePhone` 通知上游释放（未订阅号上游返回 100000 忽略）；已订阅号码不受影响，未收到短信的未订阅号不扣费。后台用户详情只展示该用户持有中的号码（`to===null`）：显示「持有中 · 未订阅（有效期至 YYYY-MM-DD）」或「持有中 · 已订阅（下次扣费 YYYY-MM-DD）」，已释放号码不再展示。
- **网页端未订阅且未收到短信的号码 30 分钟自动释放**：`webNumberIdleReleaseAt(rec)` 判定「网页端 + 未订阅（`subStatus!==1`）+ 该用户该号码从未收到短信 + 活跃」的记录，取号时间 `from` 满 30 分钟（可用环境变量 `WEB_IDLE_RELEASE_MS` 覆盖，默认 `1800000`）即由 `sweepIdleUnsubscribedWebNumbers()` 关闭本地记录（`to=now`、`releasedReason:"idle_timeout"`、`expiredAt`/`releasedAt`），写审计 `web_number_idle_released`，并经 `notifyUpstreamWebDelete()` 调用 `/web/unSubVerificationCodePhone` 通知上游删除该临时号（与 PingMe 网页端未订阅号的「删除」按钮同一接口；`retcode=100000` 视为无需删除忽略，失败写审计 `web_number_upstream_delete_failed` 不阻塞本地释放）。已订阅号码、收到过短信的号码、US/GB 官方 API 通道号码都不受闲置释放影响。`sweepWebNumbersLifecycle()` 把「到期释放 + 闲置释放」合并执行，随启动与每分钟定时任务、`checkQuota`、`/api/pingme/numbers`、`/api/pingme/lock-status`、`/api/pingme/sub-history`、后台用户详情触发。取号结果（`buildLockView`）与 `/api/pingme/numbers` 对未订阅且无短信的网页端号码返回 `idleReleaseAt`/`idleReleaseText`，前台显示「保留至 YYYY-MM-DD HH:mm:ss」与 30 分钟自动释放提示；后台用户详情不再展示已释放号码。
- **接口通道（US/GB）号码与上游对账**：这类号码由 PingMe 上游持有/自动失效，本地不设固定 30 分钟闲置释放；`initApiNumberReconciler()` 在服务启动时及每 5 分钟调用 `syncApiNumbersFromUpstream()` 拉取 `getNumberList`，把上游已不存在（且最后活跃超过 10 分钟宽限）的本地活跃 API 号码关闭（`to=now`、`releasedReason:"upstream_gone"`、`releasedAt`），写审计 `api_number_upstream_gone`；后台用户详情不再展示已释放号码。
- **已释放号码自动清理**：`purgeReleasedNumbers()` 随 `sweepWebNumbersLifecycle()` 在启动、每分钟定时任务及号码相关接口触发：只清理 `to!==null` 且释放时间超过保留时长（`RELEASED_NUMBER_RETENTION_MS`，默认 24 小时）的记录；每次清理前在最新状态中再次校验，持有中的号码（`to===null`）绝不清理，同一号码仍有任意用户持有中记录时跳过，未到期的可恢复订阅记录（无 `releasedReason` 且 `expiresAt/nextPaymentAt > now`）保留，避免破坏「订阅记录」恢复功能。

## 目录

- `index.html` 官网页面（含登录/注册/找回密码弹窗、验证码助手、协议链接）
- `admin.html` / `admin.js` 管理后台
- `helper.js` 用户端逻辑（含支付宝/虚拟币充值弹窗、二维码渲染与到账轮询）；`assets/qrcode.js` 本地二维码生成库（MIT，无外部 CDN）
- `server.js` 后端服务（静态托管、认证、计费、支付宝、虚拟币收款、PingMe 代理、回调、管理接口）
- `lib/alipay.js` 支付宝官方网关（RSA2 签名/验签/查单）；`lib/crypto.js` 虚拟币收款（币安汇率/定点金额换算/TRX·TRC20·BEP20 链上校验）；`lib/store.js` 存储调度；`lib/supabase-store.js` Supabase 分表驱动（按变化行增量 upsert/delete，自动迁移旧 `jm_state`）；`lib/captcha.js` 图形验证码；`lib/mailer.js` 邮件发送
- `terms.html` / `privacy.html` 用户协议与隐私政策
- `assets/` 图片与图标
- `supabase/schema.sql` Supabase 建表脚本（SQL Editor 执行一次）
- `data/` 运行时数据（SQLite 或 JSON，不提交；使用 Supabase 时不存业务数据）

## 仍需运营方确认（非代码可解决）

- PingMe 是否允许将该 API 用于对外经营、一个 API 账号服务多个终端用户（以对方条款为准）。
- 支付宝：需要企业/个体工商户资质、开放平台应用与签约；上线前用沙箱完成完整支付/回调/退款对账演练，并确认回调公网可达。
- 虚拟币收款：需在后台「邮件与支付 → 虚拟币收款」填写真实收款地址并启用后才会对用户显示；收款地址务必核对网络（TRC20 与 BEP20 地址不通用），默认公共 TronGrid/BSC 节点可能限流，量大可配置 TronGrid API Key 与自建 BSC RPC；虚拟币不可逆，退款/错转无法由系统追回，法规合规与税务申报由运营方自行确认。
- 邮件发送渠道：生产环境请配置 `MAIL_DRIVER=webhook` 或 `smtp`，不要使用 `console`；邮箱用授权码而非登录密码。
- 退款：目前未实现支付宝退款接口；如需退款需补充 `alipay.trade.refund` 与对应流水。
- 经营资质、反诈与内容合规要求以当地法规与平台政策为准。
- 多实例水平扩展时，当前「内存缓存 + 增量写库」适合单实例部署；多实例并发写需要改为无状态直连数据库或加分布式锁（Redis）。SQLite + 文件锁适合单实例/小规模多实例共享磁盘。
