/* JM 登录 / 注册 + 验证码助手前端逻辑 */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   * 文案（中 / 英）
   * ------------------------------------------------------------------ */
  const STR = {
    zh: {
      authBtn: '登录 / 注册',
      menuHelper: '验证码助手',
      menuLogout: '退出登录',
      authTitleLogin: '登录 JM',
      authTitleRegister: '注册 JM 账号',
      authTitleReset: '找回密码',
      tabLogin: '登录',
      tabRegister: '注册',
      tabReset: '找回密码',
      labelEmail: '邮箱',
      phEmail: 'you@example.com',
      labelPassword: '密码',
      phPassword: '至少 6 位',
      labelNickname: '昵称（可选）',
      phNickname: '不填则使用邮箱前缀',
      labelPasswordNew: '密码',
      phPasswordNew: '6-128 位',
      labelPasswordConfirm: '确认密码',
      phPasswordConfirm: '再次输入密码',
      btnLogin: '登录',
      btnRegister: '注册并登录',
      btnReset: '重置密码',
      btnLoading: '请稍候…',
      labelCaptcha: '图形验证码',
      phCaptcha: '输入图中 4 位字符',
      labelEmailCode: '邮箱验证码',
      phEmailCode: '6 位数字',
      btnSendCode: '发送验证码',
      btnCodeSent: '已发送',
      forgotPassword: '忘记密码？',
      agreementPrefix: '我已阅读并同意',
      linkTerms: '用户协议',
      linkPrivacy: '隐私政策',
      errCaptcha: '请输入图形验证码',
      errEmailCode: '请输入邮箱验证码',
      errAgreement: '请先阅读并同意用户协议与隐私政策',
      codeSent: '验证码已发送（开发环境请查看服务端控制台）',
      resetSuccess: '密码已重置，请重新登录',
      verifyTitle: '请先验证邮箱',
      verifyBody: '为保证账号安全与合规，请先完成邮箱验证后再使用接码功能。',
      btnVerifyEmail: '验证邮箱',
      verified: '邮箱验证通过',

      footLogin: '还没有账号？',
      footLinkLogin: '立即注册',
      footRegister: '已有账号？',
      footLinkRegister: '直接登录',
      close: '关闭',
      errOffline: '无法连接后端服务。请先在项目目录运行 node server.js，再访问 http://127.0.0.1:3000（直接双击打开 index.html 无法使用登录功能）。',
      errNetwork: '网络异常，无法连接服务，请确认服务已启动',
      errServer: '服务暂时不可用，请稍后重试',
      errEmail: '请输入有效的邮箱地址',
      errPassword: '密码长度需为 6-128 位',
      errPasswordMismatch: '两次输入的密码不一致',
      errEmailRequired: '请输入邮箱和密码',
      errAppRequired: '请选择或填写项目 / 应用标识',
      welcome: '欢迎，{name}！',
      loggedOut: '已退出登录',
      sessionExpired: '登录已过期，请重新登录',
      copied: '已复制',
      copyFail: '复制失败，请手动选择复制',

      helperTitle: '验证码助手',
      helperSub: '登录后通过 JM 验证码小助手接口获取号码、接收并查看短信验证码。',
      statusChecking: '正在检查接口状态…',
      statusOk: '接口已就绪',
      statusOff: '接口 Key 未配置',
      statusError: '接口连接异常',
      noticeOffTitle: '服务暂未开通（配置完成后即可使用）',
      noticeOffBody: '服务端尚未完成接口配置，请联系管理员处理后再试。',
      tabGet: '获取号码',
      tabNumbers: '我的号码',
      tabInbox: '验证码记录',
      tabApps: '项目列表',
      tabWallet: '钱包 / 账单',
      menuWallet: '钱包 / 账单',

      getDesc: '选择项目与国家/地区后免费获取号码；接收短信按条计费（余额不足时号码会打码并提示充值，号码不好用可免费重新获取）。',
      labelApp: '项目 / 应用',
      phApp: '选择或输入项目标识（如 jd）',
      appHint: '项目标识来自「项目列表」接口；列表加载失败时可直接手动填写，例如 jd、amazon。',
      labelCountry: '国家 / 地区',
      countryPlaceholder: '输入或选择国家/地区（如 日本、JP、81）',
      countryToggle: '展开国家/地区列表',
      countryEmpty: '暂无匹配的国家 / 地区',
      countryNotFound: '未找到匹配的国家 / 地区，请从列表中选择已开放地区',
      errCountryRequired: '请选择或输入支持的国家 / 地区',
      countryUS: '美国 (+1)',
      countryGB: '英国 (+44)',
      labelReuse: '复用旧号码（可选）',
      phReuse: '留空 = 获取新号码；填写旧号码 = 继续使用该号码',
      reuseHint: '同一号码再次接码时填写完整号码；留空则获取新号码（同项目旧号码会被替换）。',
      quoteTitle: '资费预览',
      quoteLoading: '正在获取最新官方资费…',
      quoteLock: '获取号码',
      quoteFree: '免费',
      quoteFirstSms: '首条短信',
      quoteNextSms: '后续每条',
      quoteSms: '每条短信',
      quoteSub: '订阅月租（可选）',
      quotePerSms: '/ 条',
      quotePerMonth: '/ 月',
      quoteBadgeOfficial: '官方实时价',
      quoteBadgeExact: '历史同步价',
      quoteBadgeRef: '项目参考价',
      quoteBadgeBase: '获取后确认',
      quoteAfterLock: '获取后显示',
      quoteNoteOfficial: '按官方当前资费（首条短信、后续每条、续订月租）换算；最终以获取号码后显示的单价为准。',
      quoteNoteExact: '按该项目上次同步到的官方价格计算；获取号码后以实际单价为准。',
      quoteNoteRef: '暂未读取到官方价，按该项目历史参考价估算；获取号码后以实际单价为准。',
      quoteNoteBase: '暂未读取到官方价，获取号码后按实际单价计费并显示。',
      quoteError: '暂时无法获取该项目价格，获取号码后会显示实际单价。',
      quoteOneTime: '一次性号码（每条短信）',
      quoteNoteOneTime: '该地区为一次性号码：按接收到的每条短信计费，无需月租，也不支持订阅保留；最终以获取号码后显示的单价为准。',
      reuseWebHint: '该地区暂不支持复用旧号码，留空将直接获取新号码。',
      lockOneTimeBadge: '一次性号码',
      oneTimeHint: '一次性号码按每条短信计费，无需月租，不支持订阅保留；号码获取后可直接在下方接收验证码。',
      metaOneTime: '一次性',
      metaCountry: '地区',
      dwType: '号码类型',
      dwCountry: '国家 / 地区',
      dwTypeOneTime: '一次性号码（每条短信计费，不可订阅）',
      dwTypeMonthly: '月度号码（可订阅保留）',
      btnLock: '获取号码',
      btnLocking: '获取中…',
      lockPrice: '本次费用',
      lockAppLabel: '项目',
      lockTip: '号码已锁定；收到的短信验证码会直接显示在下方（每 5 秒自动刷新，每条短信按资费扣费）。',
      btnGoNumbers: '查看我的号码',
      btnSubKeep: '订阅保留（自动续费）',
      lockSubscribed: '已订阅（按月自动续费）',
      lockSmsTitle: '以下将显示您收到的验证码短信：',
      lockSmsEmpty: '等待验证码短信… 在目标 App/网站输入上面的号码并请求发送验证码，收到后会自动显示在这里。',
      lockSmsLoading: '正在加载短信…',
      lockSmsError: '短信加载失败：{msg}',
      btnNewNumber: '换个新号试试',
      btnCopyText: '复制短信全文',
      confirmNewNumber: '将重新获取一个新号码并扣除本次费用 {price}，确定继续吗？',
      confirmNewNumberNoPrice: '将重新获取一个新号码并再次计费，确定继续吗？',
      confirmNewNumberFree: '将免费重新获取一个新号码（同项目旧号码会被替换；短信按条计费），确定继续吗？',
      newNumberDone: '已获取新号码，请重新发送验证码',
      smsRefresh: '刷新短信',
      lockMaskedTip: '余额不足，无法接收短信：每条短信 {fee}，当前余额 {balance}。充值后点击「刷新状态」，即可查看完整号码并接收短信。',
      btnRecharge: '去充值',
      btnRefreshStatus: '刷新状态',
      numberMaskedHint: '余额不足，无法接收短信；充值后刷新即可显示完整号码。',
      lockUnlocked: '充值已到账，完整号码已显示',
      smsLimitedTip: '余额不足，还有短信未能显示；请充值后刷新查看。',

      numbersDesc: '仅展示你名下未过期的号码（如需保留号码，点击号码查看号码是否已经订阅）。点击号码可查看详情、接收验证码或取消订阅（停止自动续费）。',
      numbersTabNumbers: '我的号码',
      numbersTabHistory: '订阅记录',
      historyDesc: '记录每月的订阅 / 删除号码操作。取消订阅后号码会移入这里并停止接收验证码，未到期前可点击「恢复号码」继续使用。',
      historyEmptyTitle: '暂无订阅记录',
      historyEmptyBody: '本月还没有订阅或删除号码的记录，可切换月份查看。',
      historyTypeSub: '订阅号码',
      historyTypeDel: '删除号码',
      historyDate: '日期',
      historyExpire: '到期日',
      historyStatusActive: '使用中',
      historyStatusExpired: '已过期',
      historyStatusTaken: '已被使用',
      historyRestore: '恢复号码',
      historyRestoring: '恢复中…',
      historyRestoreConfirm: '确定恢复号码 {number} 吗？恢复后该号码会回到「我的号码」，到期前恢复不额外扣费。',
      historyRestoreSuccess: '号码恢复成功！您现在可以继续使用 {number} 接收验证码了！',
      historyRestoreAlready: '该号码已在「我的号码」中使用中',
      historyPrevMonth: '上个月',
      historyNextMonth: '下个月',
      btnRefresh: '刷新',
      btnSub: '订阅号码（自动续费）',
      btnUnsub: '取消订阅',
      btnCopy: '复制',
      btnReceive: '接收验证码',
      subOn: '已订阅',
      subOff: '未订阅',
      metaExpiry: '下次扣费',
      metaExpireDate: '到期日',
      metaIdleRelease: '保留至',
      metaRent: '月租',
      metaRate: '短信费率',
      numbersEmptyTitle: '暂无号码',
      numbersEmptyBody: '还没有未过期的号码，去「获取号码」获取一个吧。',
      subSuccess: '订阅成功，已开启按月自动续费',
      unsubSuccess: '已取消订阅，号码已移入「订阅记录」',
      subConfirmRent: '订阅号码 {number} 后，资费 {rent} 将按月自动续费扣款，确定订阅吗？',
      subConfirmNoRent: '订阅号码 {number} 后，将按月自动续费扣款，确定订阅吗？',
      confirmUnsub: '您确定想停止使用该号码 {number} 吗？\n如果选择取消订阅该号码，将无法收到来自该号码的验证码；号码会移入「订阅记录」，未到期前可在那里恢复。\n\n确定取消订阅吗？',
      dialogTitleConfirm: '请确认',
      dialogTitleSuccess: '操作成功',
      dialogTitleError: '操作失败',
      dialogOk: '确定',
      dialogCancel: '取消',
      captchaTitle: '请输入图形验证码',
      captchaTip: '当前操作过于频繁，需要先完成一次图形验证码校验。请输入图片中的字符，验证通过后会自动继续刚才的操作。',
      captchaPlaceholder: '请输入图片中的字母或数字',
      captchaRefresh: '换一张',
      captchaSubmit: '验证并继续',
      captchaLoading: '正在获取验证码…',
      captchaLoadFailed: '获取验证码失败，请点击「换一张」重试',
      captchaInvalid: '验证码不正确，请按新图片重新输入',
      captchaInputRequired: '请输入图片中的字符',
      loading: '加载中…',
      retry: '重试',

      drawerTitle: '号码详情',
      dwApp: 'App / 网站',
      dwNextCharge: '下次扣费日期',
      dwExpire: '过期日',
      dwRent: '资费',
      dwNote: '备注',
      dwNotePh: '请输入备注内容…',
      dwNoteHint: '备注仅保存在本机浏览器，接口未提供备注字段。',
      dwNoValue: '—',
      dwAutoRenew: '该号码已订阅：会在「下次扣费日期」自动从账户余额扣费续订（按月自动续费）。接口没有单独的“续费”接口，取消订阅即停止续费。',
      dwNotSub: '该号码尚未订阅：到期后可能被回收，订阅后按月自动续费；不想续费可随时取消订阅。',
      dwUnsub: '取消订阅',
      dwSub: '订阅号码（自动续费）',
      dwUnsubKeep: '已取消订阅：不再自动续费，号码保留至 {date}，期间仍可正常接收验证码。',
      idleReleaseTip: '未订阅且未收到短信的号码仅保留 30 分钟，将在 {time} 自动释放；订阅或收到短信后不受影响。',

      inboxFilter: '仅显示号码 {number} 的短信',
      clearFilter: '清除筛选',
      inboxEmptyTitle: '暂未收到验证码',
      inboxFrom: '发件',
      inboxTo: '收件',
      inboxTime: '时间',
      copyCode: '复制验证码',
      copyText: '复制全文',
      noCode: '未识别到验证码',

      appsEmptyTitle: '暂无项目数据',
      appsEmptyBody: '接口未返回项目列表，可稍后重试，或在「获取号码」中手动填写项目标识。',
      btnUseApp: '用此获取号码',
      appsSearchPh: '搜索项目：中文名 / 英文名 / 标识（如 京东、chatgpt、jd）',
      appsCount: '共 {total} 个项目，已显示 {shown} 个',
      appsMatch: '匹配到 {n} 个项目',
      appsSearchEmpty: '没有匹配的项目，换个关键词试试',
      appsMoreInMenu: '还有 {n} 个项目，输入关键词筛选',
      btnMoreApps: '显示更多',
      rawFallback: '查看接口原始返回',
      ncBody: '服务暂未完成配置，请联系管理员处理。',

      walletDesc: '余额用于接收短信与订阅号码，获取号码免费。充值由支付渠道确认后自动到账；所有扣费均在服务端完成。',
      walletBalance: '账户余额',
      walletArrears: '欠费停用中，请先充值恢复',
      walletPrices: '当前资费',
      walletPriceLock: '获取号码',
      walletPriceSub: '订阅月租',
      walletPriceSms: '每条短信',
      walletUsage: '使用情况',
      walletLockedToday: '今日已获取',
      walletActiveNumbers: '在用号码',
      walletQuota: '额度上限',
      walletRecharge: '立即充值',
      walletAmount: '充值金额',
      walletCustomAmount: '自定义金额',
      walletAmountHint: '单笔 ¥1.00 – ¥100,000.00，支付成功后自动到账',
      walletAmountMax: '单笔充值不能超过 ¥100,000.00',
      invalid_amount: '请输入有效的充值金额',
      walletRechargeNow: '立即充值 {amount}',
      walletOrderCreated: '订单已创建，请在支付宝完成支付',
      walletMethod: '支付方式',
      walletMethodAlipay: '支付宝',
      walletMethodAlipayNote: '推荐 · 扫码自动到账',
      walletMethodManual: '人工充值',
      walletMethodUnavailable: '当前暂无可用支付方式，请联系管理员',
      walletNoMethod: '当前暂无可用充值方式，请联系管理员',
      walletMethodRequired: '请选择支付方式',
      walletPayCreated: '已打开支付宝收银台；支付完成后点「查询到账」',
      walletPayChecking: '正在向支付宝查询订单状态…',
      walletPayPaid: '支付宝已确认到账，余额已更新',
      walletPayPending: '支付宝尚未确认到账，请完成支付后再查',
      walletPayCheck: '查询到账',
      walletPayJump: '打开收银台',
      walletPayQr: '查看二维码',
      walletTradeNo: '交易号',
      payQrTitle: '支付宝充值',
      payScanTip: '使用支付宝扫码支付',
      payOrderNo: '订单号',
      payCreditTip: '支付成功后自动到账',
      payRemain: '支付剩余时间',
      payPhoneBtn: '手机用户点这里直接支付',
      payWaiting: '等待支付中…',
      payChecking: '正在查询支付结果…',
      payPaidBtn: '我已支付，点击刷新',
      payCancel: '取消并关闭',
      payExpiredTitle: '二维码已过期',
      payExpiredDesc: '支付二维码有效期为 15 分钟，请重新下单获取新的二维码。',
      payRetry: '重新下单',
      paySuccessTitle: '充值成功',
      paySuccessBalance: '当前余额 {balance}',
      paySuccessDone: '完成',
      payQrMissing: '未获取到支付二维码，请关闭后重试',
      payPaidToast: '充值成功，余额已到账',
      payJumpFail: '无法打开支付页面，请检查浏览器是否拦截了弹窗',
      walletOrders: '充值订单',
      walletLedger: '消费流水',
      walletEmptyOrders: '暂无充值订单',
      walletEmptyLedger: '暂无流水记录',
      walletOrderStatus: { pending: '待确认', paid: '已到账', rejected: '已拒绝' },
      walletDeleteOrder: '删除',
      walletDeleteConfirm: '确定删除这条未完成的充值订单吗？删除后不再显示。',
      walletDeleteDone: '订单已删除',
      walletOrderGone: '该订单已失效或被取消',
      walletType: { recharge: '充值', lock: '获取号码', sub: '订阅号码', sms: '短信', adjust: '管理员调整' },
      walletRefresh: '刷新账单',
      walletMethodTrx: 'TRX（波场）',
      walletMethodTrxNote: 'TRON 网络 · 链上自动到账',
      walletMethodUsdtTrc20: 'USDT · TRC20',
      walletMethodUsdtTrc20Note: '波场 TRON 网络 · 链上自动到账',
      walletMethodUsdtBep20: 'USDT · BEP20',
      walletMethodUsdtBep20Note: 'BNB Chain 网络 · 链上自动到账',
      walletPayViewCrypto: '查看收款信息',
      payCryptoTitle: '虚拟币充值',
      payCryptoNetwork: '充值网络',
      payCryptoPayLabel: '应付金额（精确到小数点后 2 位）',
      payCryptoSendLabel: '实际提币数量（未加手续费，实际到账数量）',
      payCryptoSendLabelNoFee: '转账数量',
      payCryptoFeeLine: '提币另需网络手续费约 {fee} {coin}',
      payCryptoOnlyNetwork: '仅限通过 {network} 网络转入，选错网络资产将无法找回',
      payCryptoAddress: '收款地址',
      payCryptoCopyAddress: '复制地址',
      payCryptoCopyAmount: '复制金额',
      payCryptoRate: '参考汇率 1 {coin} ≈ ¥{rate}（{source}）',
      payCryptoGuideTitle: '币安（Binance）购买与提币教程',
      payCryptoStep1: '打开币安 App 或官网登录，进入「买币」用人民币买入 {coin}；如已持有 USDT，可在「闪兑」中兑换为 {coin}。',
      payCryptoStep2: '本次应付 {coinAmount} {coin}（对应 ¥{payable}，金额尾数随机用于系统识别订单，请勿改动）。',
      payCryptoStep3: '进入「钱包 → 提币」，选择币种 {coin}，网络必须选择 {network}。',
      payCryptoStep4: '粘贴收款地址，提币数量填写 {sendAmount} {coin}（= 实际到账 {coinAmount} + 网络手续费 {fee} {coin}），平台扣除手续费后转出，实际到账必须正好为 {coinAmount} {coin}，请勿增减数量。',
      payCryptoStep4NoFee: '粘贴收款地址，提币数量填写 {sendAmount} {coin}。',
      payCryptoStep4Trx: '粘贴收款地址，转账数量直接填写 {sendAmount} {coin}。网络手续费由波场从付款方钱包的 TRX 余额自动扣除（钱包内请额外保留少量 TRX 作为网络费），收款方实收全额 {sendAmount} {coin}，请勿增减数量。',
      payCryptoStep5: '核对地址、网络和数量后提交，等待区块确认；到账后本页面会自动提示成功。',
      payCryptoNote: '请严格按本页显示的金额与网络转账，转账金额与订单不一致时无法自动识别。',
      payCryptoWaiting: '等待链上到账中（约 1-3 分钟）…',
      payCryptoChecking: '正在查询链上到账…',
      payCryptoPending: '暂未查询到链上到账，请确认已转账并等待区块确认后再试',
      payCryptoPaid: '链上已确认到账，余额已更新'
    },
    en: {
      authBtn: 'Log in / Sign up',
      menuHelper: 'SMS Helper',
      menuLogout: 'Log out',
      authTitleLogin: 'Log in to JM',
      authTitleRegister: 'Create a JM account',
      authTitleReset: 'Reset password',
      tabLogin: 'Log in',
      tabRegister: 'Sign up',
      tabReset: 'Reset password',
      labelEmail: 'Email',
      phEmail: 'you@example.com',
      labelPassword: 'Password',
      phPassword: 'At least 6 characters',
      labelNickname: 'Nickname (optional)',
      phNickname: 'Defaults to the part before @',
      labelPasswordNew: 'Password',
      phPasswordNew: '6-128 characters',
      labelPasswordConfirm: 'Confirm password',
      phPasswordConfirm: 'Enter the password again',
      btnLogin: 'Log in',
      btnRegister: 'Sign up & log in',
      btnReset: 'Reset password',
      btnLoading: 'Please wait…',
      labelCaptcha: 'Image captcha',
      phCaptcha: 'Enter the 4 characters',
      labelEmailCode: 'Email code',
      phEmailCode: '6 digits',
      btnSendCode: 'Send code',
      btnCodeSent: 'Sent',
      forgotPassword: 'Forgot password?',
      agreementPrefix: 'I have read and agree to the',
      linkTerms: 'Terms of Service',
      linkPrivacy: 'Privacy Policy',
      errCaptcha: 'Please enter the image captcha',
      errEmailCode: 'Please enter the email code',
      errAgreement: 'Please accept the Terms and Privacy Policy first',
      codeSent: 'Code sent (in dev mode, check the server console)',
      resetSuccess: 'Password reset. Please log in again',
      verifyTitle: 'Verify your email first',
      verifyBody: 'For account security and compliance, please verify your email before using the helper.',
      btnVerifyEmail: 'Verify email',
      verified: 'Email verified',

      footLogin: "Don't have an account?",
      footLinkLogin: 'Sign up now',
      footRegister: 'Already have an account?',
      footLinkRegister: 'Log in instead',
      close: 'Close',
      errOffline: 'Cannot reach the backend. Run "node server.js" in the project folder and open http://127.0.0.1:3000 (opening index.html directly cannot use login).',
      errNetwork: 'Network error: cannot reach the server. Make sure it is running.',
      errServer: 'Service temporarily unavailable, please try again later',
      errEmail: 'Please enter a valid email address',
      errPassword: 'Password must be 6-128 characters',
      errPasswordMismatch: 'The two passwords do not match',
      errEmailRequired: 'Please enter your email and password',
      errAppRequired: 'Please choose or enter a project/app key',
      welcome: 'Welcome, {name}!',
      loggedOut: 'Logged out',
      sessionExpired: 'Session expired, please log in again',
      copied: 'Copied',
      copyFail: 'Copy failed, please select and copy manually',

      helperTitle: 'SMS Verification Helper',
      helperSub: 'Once logged in, get numbers and read incoming SMS codes through the JM helper API.',
      statusChecking: 'Checking API status…',
      statusOk: 'API ready',
      statusOff: 'API key not configured',
      statusError: 'API connection error',
      noticeOffTitle: 'Service not activated yet (available once configured)',
      noticeOffBody: 'The service setup has not been completed yet. Please contact the administrator.',
      tabGet: 'Get a Number',
      tabNumbers: 'My Numbers',
      tabInbox: 'Verification Codes',
      tabApps: 'Projects',
      tabWallet: 'Wallet / Billing',
      menuWallet: 'Wallet / Billing',

      getDesc: 'Pick a project and country to get a number for free; SMS is billed per message (if your balance is below the SMS fee the number is masked with a recharge prompt, and you can get another number for free).',
      labelApp: 'Project / App',
      phApp: 'Choose or type an app key (e.g. jd)',
      appHint: 'App keys come from the Projects list API. If the list fails to load, type the key manually (e.g. jd, amazon).',
      labelCountry: 'Country / Region',
      countryPlaceholder: 'Type or pick a country (e.g. Japan, JP, 81)',
      countryToggle: 'Show country list',
      countryEmpty: 'No matching country / region',
      countryNotFound: 'No matching country / region. Please pick an available one from the list.',
      errCountryRequired: 'Please choose or enter a supported country / region.',
      countryUS: 'United States (+1)',
      countryGB: 'United Kingdom (+44)',
      labelReuse: 'Reuse an existing number (optional)',
      phReuse: 'Empty = get a new number; fill in = keep using that number',
      reuseHint: 'Enter the full number when receiving another code on the same number; leave empty to get a new number (the old one for this project is replaced).',
      quoteTitle: 'Pricing preview',
      quoteLoading: 'Loading current official rates…',
      quoteLock: 'Get number',
      quoteFree: 'Free',
      quoteFirstSms: 'First SMS',
      quoteNextSms: 'Each additional',
      quoteSms: 'Per SMS',
      quoteSub: 'Monthly subscription (optional)',
      quotePerSms: '/ SMS',
      quotePerMonth: '/ month',
      quoteBadgeOfficial: 'Official live rate',
      quoteBadgeExact: 'Synced price',
      quoteBadgeRef: 'Project reference',
      quoteBadgeBase: 'Confirmed after lock',
      quoteAfterLock: 'Shown after lock',
      quoteNoteOfficial: 'Converted from the provider’s current official rates (first SMS, additional SMS, monthly renewal); the final rate shown after getting a number applies.',
      quoteNoteExact: 'Based on the last synced official price for this project; the actual rate shown after getting a number applies.',
      quoteNoteRef: 'Official rates could not be loaded; estimated from this project’s historical reference price. The actual rate applies after getting a number.',
      quoteNoteBase: 'Official rates could not be loaded; the actual rates are shown and charged after getting a number.',
      quoteError: 'Unable to load the price right now; the actual rate will be shown after getting a number.',
      quoteOneTime: 'One-time number (per SMS)',
      quoteNoteOneTime: 'This region offers one-time numbers billed per SMS received (no monthly rent, no subscription). The rate shown after getting a number applies.',
      reuseWebHint: 'Reusing an existing number is not supported for this region; leave it empty to get a new number.',
      lockOneTimeBadge: 'One-time number',
      oneTimeHint: 'One-time numbers are billed per SMS with no monthly rent and cannot be subscribed. Codes appear below right after you get the number.',
      metaOneTime: 'One-time',
      metaCountry: 'Region',
      dwType: 'Number type',
      dwCountry: 'Country / region',
      dwTypeOneTime: 'One-time (billed per SMS, no subscription)',
      dwTypeMonthly: 'Monthly (renewable)',
      btnLock: 'Get Number',
      btnLocking: 'Getting…',
      lockPrice: 'Charge',
      lockAppLabel: 'Project',
      lockTip: 'Number locked. Incoming SMS codes appear right below (auto-refresh every 5s; each SMS is billed at the current rate).',
      btnGoNumbers: 'View My Numbers',
      btnSubKeep: 'Keep it (subscribe, auto-renew)',
      lockSubscribed: 'Subscribed (monthly auto-renew)',
      lockSmsTitle: 'Verification codes you receive will appear below:',
      lockSmsEmpty: 'Waiting for SMS… Enter the number above in the target app/site and request a code; it will show up here automatically.',
      lockSmsLoading: 'Loading messages…',
      lockSmsError: 'Failed to load SMS: {msg}',
      btnNewNumber: 'Try another number',
      btnCopyText: 'Copy full text',
      confirmNewNumber: 'A new number will be locked and {price} will be charged again. Continue?',
      confirmNewNumberNoPrice: 'A new number will be locked and charged again. Continue?',
      confirmNewNumberFree: 'Get another new number for free (the old number for this project will be replaced; SMS is billed per message). Continue?',
      newNumberDone: 'New number locked. Please request the code again.',
      smsRefresh: 'Refresh SMS',
      lockMaskedTip: 'Insufficient balance to receive SMS: {fee} per SMS, current balance {balance}. Recharge and tap "Refresh status" to reveal the full number and receive messages.',
      btnRecharge: 'Recharge',
      btnRefreshStatus: 'Refresh status',
      numberMaskedHint: 'Insufficient balance for SMS. Recharge and refresh to reveal the full number.',
      lockUnlocked: 'Recharge received — full number revealed',
      smsLimitedTip: 'Insufficient balance: some messages are hidden. Recharge and refresh to view them.',

      numbersDesc: 'Only unexpired numbers owned by you are shown (to keep a number, click it to check whether it is subscribed). Click a number for details, to receive codes or to cancel the subscription (stop auto-renewal).',
      numbersTabNumbers: 'My Numbers',
      numbersTabHistory: 'Subscription Records',
      historyDesc: 'Monthly subscription / deletion records. After cancelling, the number moves here and stops receiving codes; before it expires you can restore it with "Restore number".',
      historyEmptyTitle: 'No subscription records',
      historyEmptyBody: 'No subscription or deletion records this month. Try another month.',
      historyTypeSub: 'Subscribed',
      historyTypeDel: 'Deleted',
      historyDate: 'Date',
      historyExpire: 'Expires',
      historyStatusActive: 'In use',
      historyStatusExpired: 'Expired',
      historyStatusTaken: 'In use by others',
      historyRestore: 'Restore number',
      historyRestoring: 'Restoring…',
      historyRestoreConfirm: 'Restore {number}? It will return to "My Numbers"; restoring before expiry costs nothing extra.',
      historyRestoreSuccess: 'Number restored! You can now use {number} to receive verification codes again.',
      historyRestoreAlready: 'This number is already in use in "My Numbers"',
      historyPrevMonth: 'Previous month',
      historyNextMonth: 'Next month',
      btnRefresh: 'Refresh',
      btnSub: 'Subscribe (auto-renew)',
      btnUnsub: 'Cancel subscription',
      btnCopy: 'Copy',
      btnReceive: 'Receive Code',
      subOn: 'Subscribed',
      subOff: 'Not subscribed',
      metaExpiry: 'Next charge',
      metaExpireDate: 'Expires',
      metaIdleRelease: 'Kept until',
      metaRent: 'Rent',
      metaRate: 'SMS rate',
      numbersEmptyTitle: 'No numbers yet',
      numbersEmptyBody: 'There are no unexpired numbers. Go to "Get a Number" to get one.',
      subSuccess: 'Subscribed — monthly auto-renewal enabled',
      unsubSuccess: 'Unsubscribed — the number moved to "Subscription Records"',
      subConfirmRent: 'Subscribing {number} enables monthly auto-renewal at {rent}. Continue?',
      subConfirmNoRent: 'Subscribing {number} enables monthly auto-renewal. Continue?',
      confirmUnsub: 'Do you really want to stop using {number}?\nIf you cancel the subscription, you will no longer receive verification codes for this number. It will move to "Subscription Records" and can be restored there before it expires.\n\nCancel the subscription?',
      dialogTitleConfirm: 'Please confirm',
      dialogTitleSuccess: 'Success',
      dialogTitleError: 'Something went wrong',
      dialogOk: 'OK',
      dialogCancel: 'Cancel',
      captchaTitle: 'Enter the captcha',
      captchaTip: 'Too many requests. Please complete a quick image captcha check. Enter the characters shown in the image; the previous action will continue automatically once verified.',
      captchaPlaceholder: 'Characters in the image',
      captchaRefresh: 'New image',
      captchaSubmit: 'Verify & continue',
      captchaLoading: 'Loading captcha…',
      captchaLoadFailed: 'Failed to load captcha. Click "New image" to retry.',
      captchaInvalid: 'Incorrect captcha. Please enter the characters from the new image.',
      captchaInputRequired: 'Please enter the characters shown in the image',
      loading: 'Loading…',
      retry: 'Retry',

      drawerTitle: 'Number details',
      dwApp: 'App / Site',
      dwNextCharge: 'Next charge date',
      dwExpire: 'Expiry date',
      dwRent: 'Rate',
      dwNote: 'Note',
      dwNotePh: 'Enter a note…',
      dwNoteHint: 'Notes are stored only in this browser; the API has no note field.',
      dwNoValue: '—',
      dwAutoRenew: 'Subscribed: the monthly rent is charged automatically on the "Next charge date" (monthly auto-renewal). The API has no separate renew endpoint — cancel the subscription to stop renewal.',
      dwNotSub: 'Not subscribed yet: the number may be recycled on expiry. Subscribe to keep it with monthly auto-renewal; you can cancel anytime.',
      dwUnsub: 'Cancel subscription',
      dwSub: 'Subscribe (auto-renew)',
      dwUnsubKeep: 'Subscription cancelled: auto-renewal stopped. The number stays available until {date} and can still receive codes until then.',
      idleReleaseTip: 'Unsubscribed numbers that have not received any SMS are kept for 30 minutes only and will be released automatically at {time}; subscribing or receiving an SMS keeps the number.',

      inboxFilter: 'Showing SMS to {number} only',
      clearFilter: 'Clear filter',
      inboxEmptyTitle: 'No codes yet',
      inboxFrom: 'From',
      inboxTo: 'To',
      inboxTime: 'Time',
      copyCode: 'Copy code',
      copyText: 'Copy full text',
      noCode: 'No code detected',

      appsEmptyTitle: 'No project data',
      appsEmptyBody: 'The API returned no projects. Retry later or type the app key manually under "Get a Number".',
      btnUseApp: 'Use this app',
      appsSearchPh: 'Search projects: name or key (e.g. jd, chatgpt)',
      appsCount: '{total} projects, showing {shown}',
      appsMatch: '{n} projects matched',
      appsSearchEmpty: 'No matching project. Try another keyword.',
      appsMoreInMenu: '{n} more projects — keep typing to filter',
      btnMoreApps: 'Show more',
      rawFallback: 'Show raw API response',
      ncBody: 'The service is not configured yet. Please contact the administrator.',

      walletDesc: 'Balance pays for SMS and subscriptions; getting a number is free. Recharges are credited automatically once the payment channel confirms. All charges happen server-side.',
      walletBalance: 'Balance',
      walletArrears: 'Suspended due to arrears. Please recharge.',
      walletPrices: 'Current pricing',
      walletPriceLock: 'Get a number',
      walletPriceSub: 'Monthly subscription',
      walletPriceSms: 'Per SMS',
      walletUsage: 'Usage',
      walletLockedToday: 'Numbers today',
      walletActiveNumbers: 'Active numbers',
      walletQuota: 'Quota',
      walletRecharge: 'Recharge',
      walletAmount: 'Amount',
      walletCustomAmount: 'Custom amount',
      walletAmountHint: '¥1.00 – ¥100,000.00 per order; credited automatically after payment',
      walletAmountMax: 'The maximum single recharge is ¥100,000.00',
      invalid_amount: 'Please enter a valid recharge amount',
      walletRechargeNow: 'Recharge {amount} now',
      walletOrderCreated: 'Order created. Please complete payment in Alipay.',
      walletMethod: 'Payment method',
      walletMethodAlipay: 'Alipay',
      walletMethodAlipayNote: 'Recommended · auto-credit',
      walletMethodManual: 'Manual top-up',
      walletMethodUnavailable: 'No payment method is available right now. Please contact the administrator.',
      walletNoMethod: 'No recharge method is available right now. Please contact the administrator.',
      walletMethodRequired: 'Please choose a payment method',
      walletPayCreated: 'Alipay checkout opened. Click "Check payment" after paying.',
      walletPayChecking: 'Checking order status with Alipay…',
      walletPayPaid: 'Alipay confirmed payment. Balance updated.',
      walletPayPending: 'Alipay has not confirmed payment yet. Please pay first.',
      walletPayCheck: 'Check payment',
      walletPayJump: 'Open checkout',
      walletPayQr: 'Show QR code',
      walletTradeNo: 'Trade no.',
      payQrTitle: 'Alipay top-up',
      payScanTip: 'Scan with Alipay to pay',
      payOrderNo: 'Order',
      payCreditTip: 'Balance is credited automatically after payment',
      payRemain: 'Time remaining',
      payPhoneBtn: 'On mobile? Tap here to pay directly',
      payWaiting: 'Waiting for payment…',
      payChecking: 'Checking payment status…',
      payPaidBtn: 'Already paid? Tap to refresh',
      payCancel: 'Cancel and close',
      payExpiredTitle: 'QR code expired',
      payExpiredDesc: 'The QR code is valid for 15 minutes. Please place a new order to get a fresh QR code.',
      payRetry: 'Place a new order',
      paySuccessTitle: 'Recharge successful',
      paySuccessBalance: 'Current balance {balance}',
      paySuccessDone: 'Done',
      payQrMissing: 'Failed to get the payment QR code. Please close and try again.',
      payPaidToast: 'Payment successful. Balance updated.',
      payJumpFail: 'Unable to open the payment page. Please allow pop-ups and try again.',
      walletOrders: 'Recharge orders',
      walletLedger: 'Transactions',
      walletEmptyOrders: 'No recharge orders yet',
      walletEmptyLedger: 'No transactions yet',
      walletOrderStatus: { pending: 'Pending', paid: 'Paid', rejected: 'Rejected' },
      walletDeleteOrder: 'Delete',
      walletDeleteConfirm: 'Delete this unfinished recharge order? It will be removed from the list.',
      walletDeleteDone: 'Order deleted',
      walletOrderGone: 'This order is no longer available or has been cancelled.',
      walletType: { recharge: 'Recharge', lock: 'Number', sub: 'Subscription', sms: 'SMS', adjust: 'Admin adjustment' },
      walletRefresh: 'Refresh billing',
      walletMethodTrx: 'TRX (Tron)',
      walletMethodTrxNote: 'TRON network · auto-credit on-chain',
      walletMethodUsdtTrc20: 'USDT · TRC20',
      walletMethodUsdtTrc20Note: 'TRON network · auto-credit on-chain',
      walletMethodUsdtBep20: 'USDT · BEP20',
      walletMethodUsdtBep20Note: 'BNB Chain network · auto-credit on-chain',
      walletPayViewCrypto: 'View payment info',
      payCryptoTitle: 'Crypto top-up',
      payCryptoNetwork: 'Network',
      payCryptoPayLabel: 'Amount due (2 decimals)',
      payCryptoSendLabel: 'Amount to withdraw (fee not included — actual amount received)',
      payCryptoSendLabelNoFee: 'Amount to send',
      payCryptoFeeLine: 'Network fee ≈ {fee} {coin} payable separately on withdrawal',
      payCryptoOnlyNetwork: 'Send via {network} only. Using another network may cause permanent loss.',
      payCryptoAddress: 'Receiving address',
      payCryptoCopyAddress: 'Copy address',
      payCryptoCopyAmount: 'Copy amount',
      payCryptoRate: 'Reference rate: 1 {coin} ≈ ¥{rate} ({source})',
      payCryptoGuideTitle: 'Binance buy & withdraw guide',
      payCryptoStep1: 'Open Binance (app or web) and buy {coin} with CNY via "Buy Crypto"; if you already hold USDT, convert it to {coin} with Convert.',
      payCryptoStep2: 'Amount due: {coinAmount} {coin} (≈ ¥{payable}). The random decimals identify your order — do not round or change it.',
      payCryptoStep3: 'Go to Wallet → Withdraw, choose {coin} and select the {network} network.',
      payCryptoStep4: 'Paste the receiving address and withdraw {sendAmount} {coin} (= {coinAmount} to be received + {fee} {coin} network fee). The platform deducts the fee before sending; the amount received must be exactly {coinAmount} {coin}. Do not change it.',
      payCryptoStep4NoFee: 'Paste the receiving address and withdraw {sendAmount} {coin}.',
      payCryptoStep4Trx: 'Paste the receiving address and send exactly {sendAmount} {coin}. The TRON network fee is deducted automatically from your wallet\'s TRX balance (keep a small extra TRX for the network fee); the recipient receives the full {sendAmount} {coin}. Do not change the amount.',
      payCryptoStep5: 'Check the address, network and amount, then submit. This page updates automatically after confirmation.',
      payCryptoNote: 'Send the exact amount on the exact network shown on this page; mismatched transfers cannot be matched automatically.',
      payCryptoWaiting: 'Waiting for on-chain confirmation (about 1–3 minutes)…',
      payCryptoChecking: 'Checking on-chain status…',
      payCryptoPending: 'No on-chain payment found yet. Please send the transfer and wait for confirmation.',
      payCryptoPaid: 'On-chain payment confirmed. Balance updated.'
    }
  };

  /* 服务端错误码的英文文案（中文直接使用服务端返回的 message） */
  const SERVER_ERR_EN = {
    not_configured: 'The service is not configured yet. Please contact the administrator.',
    unauthorized: 'Please log in first',
    too_many_attempts: 'Too many attempts. Try again in 15 minutes.',
    invalid_credentials: 'Incorrect email or password',
    email_taken: 'This email is already registered. Please log in.',
    invalid_email: 'Please enter a valid email address',
    invalid_password: 'Password must be 6-128 characters',
    invalid_app: 'Please enter a project/app key',
    invalid_country: 'This region is not available yet. Please choose another region.',
    country_unavailable: 'No numbers are available for this project in this region. Please choose another region or project.',
    no_number_available: 'No numbers are available for this project in this region right now. Please choose another region or project.',
    one_time_no_sub: 'One-time numbers cannot be subscribed; they expire after receiving a code.',
    reuse_unsupported: 'Reusing an existing number is not supported for this region. Please leave it empty to get a new number.',
    web_login_required: 'The PingMe web session is not logged in. Please contact the administrator.',
    web_login_expired: 'The PingMe web session has expired. Please contact the administrator to log in again.',
    web_captcha_required: 'Too many requests. Please complete the quick graphic captcha check to continue.',
    invalid_captcha: 'Please enter the characters shown in the image',
    captcha_invalid: 'Incorrect captcha. Please try again with the new image.',
    captcha_expired: 'The captcha has expired. Please refresh and try again.',
    captcha_failed: 'Unable to load a captcha right now. Please try again later.',
    web_phone_required: 'This region requires a linked phone number on the PingMe web account. Please contact the administrator.',
    web_list_failed: 'Unable to read the PingMe web number list. Please try again later.',
    sub_failed: 'Unable to subscribe this number right now. Please try again later.',
    unsub_failed: 'Unable to cancel the subscription right now. Please try again later.',
    restore_failed: 'Restore failed. Please try again later or contact support.',
    invalid_number: 'Invalid number format',
    missing_credentials: 'Please enter your email and password',
    upstream_forbidden: 'API access denied (403): check that x-app-key is valid and API access is enabled',
    upstream_unreachable: 'Cannot reach the verification service. Please try again later or contact the administrator.',
    upstream_timeout: 'API request timed out, please try again',
    upstream_bad_response: 'The API returned an unreadable response',
    server_error: 'Server internal error',
    retcode_100000: 'Internal API error, please try again later',
    retcode_100004: 'Missing required parameters',
    retcode_300002: 'Platform number service quota is insufficient (upstream account balance is low). Please contact the administrator.',
    retcode_500000: 'No numbers available right now',
    retcode_500001: 'Too many locked numbers, release some first',
    retcode_500002: 'Number does not exist or has expired',
    captcha_required: 'Please enter the image captcha',
    captcha_invalid: 'Incorrect image captcha',
    email_code_required: 'Please get and enter the email verification code',
    invalid_code: 'Incorrect or expired code',
    email_unverified: 'Please verify your email first',
    agreement_required: 'Please accept the Terms and Privacy Policy first',
    insufficient_balance: 'Insufficient balance, please recharge first',
    insufficient_balance_for_sms: 'Insufficient balance to receive SMS. Please recharge first.',
    number_expired: 'This number has expired. Please get a new one.',
    arrears: 'Account is suspended due to arrears, please recharge',
    quota_exceeded: 'Usage quota exceeded',
    invalid_amount: 'Invalid amount',
    too_many_registers: 'Too many registrations, try again in an hour',
    too_many_codes: 'Too many codes requested, try again in an hour',
    app_banned: 'This project is not allowed for receiving codes',
    app_hidden: 'This platform is not supported for verification codes yet.',
    app_unsupported: 'This platform is not supported for verification codes yet.',
    number_not_owned: 'This number is not on your account (it may have expired or been released)',
    number_taken: 'This number is already in use by another user. Please get a new number.',
    app_mismatch: 'The number does not match the selected project/app',
    upstream_no_number: 'The API did not return a number. Please try again.',
    order_not_found: 'Order not found',
    order_cannot_delete: 'This order is already paid and cannot be deleted',
    order_already_paid: 'This order has been paid and credited automatically. No need to delete it.',
    order_delete_failed: 'Unable to confirm this Alipay order status right now. Please try again later.'
  };

  /* 国家/地区英文名（服务端返回中文名；英文界面按此映射，未收录的回退为代码） */
  const COUNTRY_NAME_EN = {
    US: 'United States', GB: 'United Kingdom', AU: 'Australia', CA: 'Canada', HK: 'Hong Kong, China', MO: 'Macao, China', TW: 'Taiwan, China',
    JP: 'Japan', KR: 'South Korea', SG: 'Singapore', MY: 'Malaysia', TH: 'Thailand', VN: 'Vietnam', PH: 'Philippines', ID: 'Indonesia',
    IN: 'India', PK: 'Pakistan', BD: 'Bangladesh', LK: 'Sri Lanka', NP: 'Nepal', MM: 'Myanmar', KH: 'Cambodia', LA: 'Laos', MN: 'Mongolia',
    DE: 'Germany', FR: 'France', IT: 'Italy', ES: 'Spain', PT: 'Portugal', NL: 'Netherlands', BE: 'Belgium', CH: 'Switzerland', AT: 'Austria',
    SE: 'Sweden', NO: 'Norway', DK: 'Denmark', FI: 'Finland', IE: 'Ireland', PL: 'Poland', CZ: 'Czechia', RO: 'Romania', HU: 'Hungary',
    GR: 'Greece', UA: 'Ukraine', RU: 'Russia', TR: 'Turkey', IL: 'Israel', AE: 'United Arab Emirates', SA: 'Saudi Arabia', QA: 'Qatar',
    KW: 'Kuwait', EG: 'Egypt', ZA: 'South Africa', NG: 'Nigeria', KE: 'Kenya', GH: 'Ghana', MA: 'Morocco', DZ: 'Algeria',
    BR: 'Brazil', MX: 'Mexico', AR: 'Argentina', CL: 'Chile', CO: 'Colombia', PE: 'Peru', VE: 'Venezuela', EC: 'Ecuador', UY: 'Uruguay',
    PY: 'Paraguay', BO: 'Bolivia', CR: 'Costa Rica', PA: 'Panama', DO: 'Dominican Republic', GT: 'Guatemala', NZ: 'New Zealand', FJ: 'Fiji',
    KZ: 'Kazakhstan', UZ: 'Uzbekistan', AZ: 'Azerbaijan', GE: 'Georgia', AM: 'Armenia', BY: 'Belarus', MD: 'Moldova', RS: 'Serbia',
    HR: 'Croatia', SI: 'Slovenia', SK: 'Slovakia', BG: 'Bulgaria', LT: 'Lithuania', LV: 'Latvia', EE: 'Estonia', LU: 'Luxembourg',
    MT: 'Malta', CY: 'Cyprus', IS: 'Iceland'
  };
  const FALLBACK_COUNTRIES = [
    { code: 'US', name: '美国', telCode: '1', channel: 'api' },
    { code: 'GB', name: '英国', telCode: '44', channel: 'api' }
  ];
  /** 当前已开放国家列表（来自 /api/pingme/status 的 countries） */
  function countryList() {
    return (state.countries && state.countries.length) ? state.countries : FALLBACK_COUNTRIES;
  }
  function countryInfo(code) {
    const cc = String(code || '').trim().toUpperCase();
    return countryList().find((c) => String(c.code || '').toUpperCase() === cc) || { code: cc, name: '', telCode: '', channel: cc === 'US' || cc === 'GB' ? 'api' : 'web' };
  }
  function countryChannel(code) {
    const cc = String(code || '').trim().toUpperCase();
    if (cc === 'US' || cc === 'GB') return 'api';
    const info = countryInfo(cc);
    return info.channel || 'web';
  }
  function countryLabel(code) {
    const cc = String(code || '').trim().toUpperCase();
    if (!cc) return '';
    const info = countryInfo(cc);
    const name = lang === 'en' ? (COUNTRY_NAME_EN[cc] || info.name || cc) : (info.name || cc);
    return info.telCode ? name + ' (+' + info.telCode + ')' : name;
  }
  function countryShortName(code) {
    const cc = String(code || '').trim().toUpperCase();
    if (!cc) return '';
    const info = countryInfo(cc);
    return lang === 'en' ? (COUNTRY_NAME_EN[cc] || info.name || cc) : (info.name || cc);
  }

  /* ---------- 国家/地区输入联想与自定义下拉 ---------- */
  function matchCountryText(raw) {
    const q = String(raw || '').trim();
    if (!q) return '';
    const up = q.toUpperCase();
    const list = countryList();
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const cc = String(c.code || '').toUpperCase();
      const zh = String(c.name || '').toUpperCase();
      const en = String(COUNTRY_NAME_EN[cc] || '').toUpperCase();
      const label = countryLabel(cc).toUpperCase();
      if (up === cc || up === zh || up === en || up === label) return cc;
    }
    const bare = up.replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, ' ').trim();
    if (bare && bare !== up) {
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const cc = String(c.code || '').toUpperCase();
        if (bare === cc || bare === String(c.name || '').toUpperCase() || bare === String(COUNTRY_NAME_EN[cc] || '').toUpperCase()) return cc;
      }
    }
    const digits = up.replace(/[\s+-]/g, '');
    if (/^\d+$/.test(digits)) {
      const hits = list.filter((c) => String(c.telCode || '') === digits);
      if (hits.length === 1) return String(hits[0].code || '').toUpperCase();
    }
    const prefix = [];
    const contains = [];
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const cc = String(c.code || '').toUpperCase();
      const names = [cc, String(c.name || '').toUpperCase(), String(COUNTRY_NAME_EN[cc] || '').toUpperCase()];
      if (names.some((n) => n && n.indexOf(up) === 0)) prefix.push(cc);
      else if (names.some((n) => n && n.indexOf(up) > -1)) contains.push(cc);
    }
    if (prefix.length === 1) return prefix[0];
    if (!prefix.length && contains.length === 1) return contains[0];
    return '';
  }
  function countryFilterText() {
    const raw = String(state.countryText || '').trim();
    if (!raw) return '';
    // 输入框里就是当前已选国家的规范名称（未在编辑）时，视为无过滤条件，展开全部国家
    if (state.lastCountry && raw === countryLabel(state.lastCountry)) return '';
    return raw;
  }
  function countryMenuRows(filter) {
    const list = countryList();
    const q = String(filter || '').trim();
    if (!q) return list.slice();
    const up = q.toUpperCase();
    const digits = up.replace(/[\s+-]/g, '');
    return list.filter((c) => {
      const cc = String(c.code || '').toUpperCase();
      const names = [cc, String(c.name || '').toUpperCase(), String(COUNTRY_NAME_EN[cc] || '').toUpperCase(), countryLabel(cc).toUpperCase()];
      if (names.some((n) => n && n.indexOf(up) > -1)) return true;
      return /^\d+$/.test(digits) && String(c.telCode || '').indexOf(digits) > -1;
    });
  }
  function countryMenuHtml(filter, matchedCode) {
    const rows = countryMenuRows(filter);
    if (!rows.length) return '<div class="h-combo-empty">' + esc(t('countryEmpty')) + '</div>';
    const cur = matchedCode || state.lastCountry || '';
    return rows.map((c) => {
      const cc = String(c.code || '').toUpperCase();
      const sel = cc === cur;
      return '<button class="h-combo-item' + (sel ? ' is-selected' : '') + '" type="button" tabindex="-1" role="option" aria-selected="' + (sel ? 'true' : 'false') + '" data-action="country-pick" data-code="' + esc(cc) + '">' +
        '<span>' + esc(countryLabel(cc)) + '</span><small>' + esc(cc) + '</small></button>';
    }).join('');
  }
  function positionCountryMenu() {
    const menu = $('#countryMenu');
    const input = $('#lockCountryInput');
    if (!menu || !input || menu.hidden) return;
    const r = input.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const above = r.top;
    // 下方空间不够（如手机键盘弹出或输入框在视口底部）时向上展开
    menu.classList.toggle('is-up', below < 240 && above > below);
  }
  function paintCountryMenu(filter, matchedCode) {
    const menu = $('#countryMenu');
    if (!menu) return;
    menu.innerHTML = countryMenuHtml(typeof filter === 'string' ? filter : '', matchedCode);
    positionCountryMenu();
  }
  function openCountryMenu(focusInput) {
    state.countryOpen = true;
    const combo = $('#countryCombo');
    const menu = $('#countryMenu');
    const input = $('#lockCountryInput');
    if (combo) combo.classList.add('is-open');
    if (menu) menu.hidden = false;
    if (input) {
      input.setAttribute('aria-expanded', 'true');
      if (focusInput) input.focus();
    }
    paintCountryMenu(countryFilterText(), state.lastCountry);
  }
  function closeCountryMenu() {
    if (!state.countryOpen) return;
    state.countryOpen = false;
    const combo = $('#countryCombo');
    const menu = $('#countryMenu');
    const input = $('#lockCountryInput');
    if (combo) combo.classList.remove('is-open');
    if (menu) menu.hidden = true;
    if (input) input.setAttribute('aria-expanded', 'false');
  }
  function moveCountryActive(delta) {
    const menu = $('#countryMenu');
    if (!menu) return;
    const items = $$('.h-combo-item', menu);
    if (!items.length) return;
    let idx = -1;
    items.forEach((el, i) => { if (el.classList.contains('is-active')) idx = i; });
    if (idx < 0) idx = delta > 0 ? 0 : items.length - 1;
    else idx = Math.max(0, Math.min(items.length - 1, idx + delta));
    items.forEach((el, i) => el.classList.toggle('is-active', i === idx));
    if (items[idx].scrollIntoView) items[idx].scrollIntoView({ block: 'nearest' });
  }
  function resetCountryLockState() {
    state.lastReuse = '';
    state.lockResult = null;
    state.lockError = null;
    state.lockMessages = null;
    state.lockMessagesError = '';
    state.lockMessagesLimited = false;
    const numEl = $('#lockNumber');
    if (numEl) numEl.value = '';
    const slot = $('#lockResultSlot');
    if (slot) slot.innerHTML = '';
  }
  function applyCountryCode(code) {
    const next = String(code || '').toUpperCase();
    if (!next || next === state.lastCountry) return false;
    state.lastCountry = next;
    resetCountryLockState();
    return true;
  }
  function onCountryInput() {
    const raw = (state.countryText || '').trim();
    const code = raw ? matchCountryText(raw) : '';
    const invalid = !!raw && !code;
    let changed = false;
    if (invalid) {
      if (state.lastCountry !== '') { state.lastCountry = ''; resetCountryLockState(); changed = true; }
    } else if (code) {
      changed = applyCountryCode(code);
    }
    const combo = $('#countryCombo');
    if (combo) combo.classList.toggle('is-invalid', invalid);
    if (changed) refreshReuseSlot();
    if (state.countryOpen) paintCountryMenu(countryFilterText(), code || state.lastCountry);
    if (changed) { resetQuote(); ensureQuote(false); }
    else if (raw && !invalid) ensureQuote(false);
    else updateQuoteDom();
  }
  function commitCountryInput() {
    if (state.tab !== 'get' || state.lockBusy) return;
    const input = $('#lockCountryInput');
    if (!input) return;
    const raw = (state.countryText || '').trim();
    if (input.value.trim() !== raw) return;
    closeCountryMenu();
    const combo = $('#countryCombo');
    if (!raw) {
      state.countryText = '';
      if (!state.lastCountry) {
        state.lastCountry = 'US';
        resetCountryLockState();
        refreshReuseSlot();
        resetQuote();
      }
      if (combo) combo.classList.remove('is-invalid');
      input.value = countryLabel(state.lastCountry || 'US');
      ensureQuote(false);
      return;
    }
    const code = matchCountryText(raw);
    if (!code) {
      if (state.lastCountry !== '') {
        state.lastCountry = '';
        resetCountryLockState();
        refreshReuseSlot();
        resetQuote();
      }
      if (combo) combo.classList.add('is-invalid');
      input.value = raw;
      updateQuoteDom();
      return;
    }
    const changed = applyCountryCode(code);
    state.countryText = '';
    if (combo) combo.classList.remove('is-invalid');
    input.value = countryLabel(code);
    if (changed) { refreshReuseSlot(); resetQuote(); }
    ensureQuote(false);
  }
  function pickCountry(code) {
    const next = String(code || '').toUpperCase();
    if (!next) return;
    const changed = applyCountryCode(next);
    state.countryText = '';
    state.countryOpen = false;
    const combo = $('#countryCombo');
    if (combo) combo.classList.remove('is-invalid');
    // 先把输入框同步为所选国家，避免 renderPanel 前 syncLockInputs 读到旧值覆盖选择
    const countryInput = $('#lockCountryInput');
    if (countryInput) countryInput.value = countryLabel(next);
    if (!changed) closeCountryMenu();
    if (changed) resetQuote();
    renderPanel();
  }
  function toggleCountryMenu() {
    if (state.countryOpen) closeCountryMenu();
    else openCountryMenu(true);
  }

  const ICON_COPY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
  const ICON_REFRESH = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/></svg>';
  const ICON_CLOSE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const ICON_PHONE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/></svg>';
  const ICON_WALLET = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18"/><path d="M15 14.5h2"/></svg>';
  const ICON_CHEVRON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  const RC_PRESETS = [10, 50, 100];
  const PAY_TTL_MS = 15 * 60 * 1000;

  /* ------------------------------------------------------------------ *
   * 基础工具
   * ------------------------------------------------------------------ */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));

  let lang = (document.documentElement.lang || 'zh').slice(0, 2) === 'en' ? 'en' : 'zh';

  function t(key, vars) {
    const dict = STR[lang] || STR.zh;
    let s = dict[key] !== undefined ? dict[key] : (STR.zh[key] !== undefined ? STR.zh[key] : key);
    if (vars) {
      Object.keys(vars).forEach((k) => { s = s.split('{' + k + '}').join(String(vars[k])); });
    }
    return s;
  }

  function sep() { return lang === 'zh' ? '：' : ': '; }

  function esc(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function fmtTime(value) {
    if (!value) return '';
    const d = new Date(value);
    if (isNaN(d.getTime())) return String(value);
    const pad = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  // 号码展示：把国家码（+1 / +44）单独拆成前缀标签，不与号码连在一起；底层数据与复制值仍为纯数字
  function splitPhone(raw) {
    const s = String(raw === null || raw === undefined ? '' : raw).trim();
    if (s.indexOf('*') !== -1) {
      // 打码号码（如 "+1 ******2836"）：保留星号，只拆国家码标签
      const m = s.match(/^\+(\d{1,3})\s*(.+)$/);
      if (m) return { cc: '+' + m[1], local: m[2].replace(/\s+/g, '') };
      return { cc: '', local: s.replace(/\s+/g, '') };
    }
    const digits = s.replace(/\D/g, '');
    if (!digits) return { cc: '', local: s };
    if (digits.length === 11 && digits.charAt(0) === '1') return { cc: '+1', local: digits.slice(1) };
    if (digits.length === 12 && digits.slice(0, 2) === '44') return { cc: '+44', local: digits.slice(2) };
    return { cc: '', local: digits };
  }
  function groupLocal(cc, local) {
    // 本地号码按整串连贯显示，不在中间插入空格；仅国家码单独拆成标签（复制仍为纯数字）
    return local;
  }
  function phoneHtml(raw) {
    const p = splitPhone(raw);
    if (!p.cc) return '<span class="phone-local">' + esc(p.local) + '</span>';
    return '<span class="phone-cc">' + esc(p.cc) + '</span><span class="phone-local">' + esc(groupLocal(p.cc, p.local)) + '</span>';
  }
  function phoneText(raw) {
    const p = splitPhone(raw);
    return p.cc ? p.cc + ' ' + groupLocal(p.cc, p.local) : p.local;
  }

  /* 常见平台中文名：仅用于展示，接口仍使用原始项目标识（如 jd / chatgpt） */
  const APP_ZH = {
      "7-eleven": "7-11 便利店",
      "7cups": "7 Cups（心理倾听）",
      "99ranch": "大华超市 99 Ranch",
      "acorns": "Acorns（零钱投资）",
      "adidas": "阿迪达斯 adidas",
      "adobe": "奥多比 Adobe",
      "affirm": "Affirm（先买后付）",
      "afterpay": "Afterpay（先买后付）",
      "airbnb": "爱彼迎 Airbnb",
      "airchina": "中国国航",
      "airtasker": "Airtasker",
      "airtm": "Airtm",
      "ajio": "AJIO（印度时尚）",
      "alibaba": "阿里巴巴（1688）",
      "aliexpress": "速卖通",
      "aliyun": "阿里云",
      "allegro": "Allegro（波兰电商）",
      "amazon": "亚马逊",
      "americanairlines": "美国航空 American Airlines",
      "amway": "安利 Amway",
      "anthropic": "Anthropic（Claude 母公司）",
      "apple": "苹果 Apple ID",
      "auspost": "澳洲邮政 AusPost",
      "autodesk": "欧特克 Autodesk",
      "axiomtalentai": "Axiom",
      "azar": "Azar 视频交友",
      "badoo": "Badoo",
      "bandai": "万代 Bandai",
      "battlenet": "暴雪战网 Battle.net",
      "bestbuy": "百思买 Best Buy",
      "bigbasket": "BigBasket（印度生鲜）",
      "bigo": "Bigo Live",
      "bilibili": "哔哩哔哩 B站",
      "binance": "币安 Binance",
      "bitget": "Bitget",
      "bitrefill": "Bitrefill",
      "blablacar": "BlaBlaCar（拼车）",
      "blink": "Blink（共享充电/单车）",
      "blizzard": "暴雪 Blizzard",
      "blued": "小蓝 Blued",
      "bol": "Bol.com（荷兰电商）",
      "bolt": "Bolt（欧洲出行）",
      "bumble": "Bumble",
      "bunq": "bunq",
      "bybit": "Bybit",
      "careem": "Careem（中东出行）",
      "carrefour": "家乐福 Carrefour",
      "cathaypacific": "国泰航空",
      "cdek": "CDEK（俄罗斯快递）",
      "cdiscount": "Cdiscount（法国电商）",
      "chatgpt": "ChatGPT",
      "chatwork": "Chatwork",
      "chewy": "Chewy（宠物用品）",
      "chipotle": "Chipotle",
      "citibike": "Citi Bike（共享单车）",
      "citizens": "Citizens Bank",
      "claude": "Claude（Anthropic）",
      "clubhouse": "Clubhouse",
      "coca-cola": "可口可乐 Coca-Cola",
      "coinbase": "Coinbase",
      "cointiply": "Cointiply",
      "couchsurfing": "Couchsurfing",
      "coupang": "酷澎 Coupang",
      "credai": "Cred.ai",
      "crumbl": "Crumbl Cookies",
      "crypto": "Crypto.com",
      "csair": "南方航空",
      "ctrip": "携程 Ctrip",
      "current": "Current",
      "cursor": "Cursor（AI 编辑器）",
      "curve": "Curve（聚合银行卡）",
      "dave": "Dave",
      "daznbet": "DAZN Bet",
      "deepseek": "DeepSeek（深度求索）",
      "deliveroo": "Deliveroo（英国外卖）",
      "depop": "Depop",
      "dewu": "得物",
      "dhgate": "敦煌网 DHgate",
      "dianping": "大众点评",
      "didi": "滴滴出行",
      "dingtalk": "钉钉",
      "discord": "Discord（语音社区）",
      "discover": "发现卡 Discover",
      "doordash": "DoorDash（美国外卖）",
      "douban": "豆瓣",
      "douyin": "抖音",
      "douyutv": "斗鱼直播",
      "dscout": "dScout",
      "dunkin": "唐恩都乐 Dunkin'",
      "duolingo": "多邻国 Duolingo",
      "ebay": "eBay",
      "emag": "eMAG（罗马尼亚电商）",
      "eneba": "Eneba（游戏激活码）",
      "epicgames": "Epic Games",
      "etoro": "eToro",
      "etrade": "E*TRADE",
      "etsy": "Etsy（手工艺品）",
      "exness": "Exness（外汇）",
      "exodus": "Exodus 钱包",
      "facebook": "脸书 Facebook",
      "fantuan": "饭团外卖 Fantuan",
      "fedex": "联邦快递 FedEx",
      "feeld": "Feeld",
      "feishu": "飞书",
      "fidelity": "富达 Fidelity",
      "firebase": "Firebase",
      "fiverr": "Fiverr（自由职业）",
      "flipkart": "Flipkart（印度电商）",
      "flysas": "北欧航空 SAS",
      "foodpanda": "Foodpanda（熊猫外卖）",
      "footlocker": "富乐客 Foot Locker",
      "freecash": "Freecash",
      "freelancer": "Freelancer",
      "g2a": "G2A（游戏激活码）",
      "g2g": "G2G（游戏交易）",
      "gamania": "游戏橘子",
      "gameflip": "Gameflip",
      "garena": "Garena（东南亚游戏）",
      "gate": "Gate.io 交易所",
      "gcash": "GCash（菲律宾支付）",
      "getir": "Getir（土耳其配送）",
      "github": "GitHub",
      "gitlab": "GitLab",
      "glovo": "Glovo",
      "gmarket": "Gmarket（韩国电商）",
      "godaddy": "GoDaddy（域名）",
      "gojek": "Gojek（印尼出行）",
      "google": "谷歌 Google / Gmail",
      "googlevoice": "Google Voice（谷歌虚拟号）",
      "gopay": "GoPay（印尼支付）",
      "gopuff": "Gopuff",
      "grab": "Grab（东南亚出行）",
      "greenlight": "Greenlight（家庭银行卡）",
      "grindr": "Grindr",
      "grok": "Grok（马斯克 AI）",
      "grubhub": "Grubhub（美国外卖）",
      "happn": "Happn",
      "hellotalk": "HelloTalk（语言交友）",
      "herbalife": "康宝莱 Herbalife",
      "hertz": "赫兹租车 Hertz",
      "hetzner": "Hetzner",
      "hinge": "Hinge（约会）",
      "hive": "Hive（区块链）",
      "homedepot": "家得宝 Home Depot",
      "homestay": "Homestay",
      "hopper": "Hopper",
      "hostinger": "Hostinger（主机）",
      "huawei": "华为 Huawei",
      "huobi": "火币 HTX",
      "hupu": "虎扑",
      "huya": "虎牙直播",
      "icard": "iCard",
      "icmarkets": "IC Markets（外汇）",
      "idealista": "Idealista（房产）",
      "idme": "ID.me（身份验证）",
      "ifood": "iFood（巴西外卖）",
      "iherb": "iHerb（保健品电商）",
      "imo": "imo",
      "inboxdollars": "InboxDollars",
      "instacart": "Instacart（生鲜配送）",
      "instagram": "Instagram",
      "interactivebrokers": "盈透证券 IBKR",
      "iqiyi": "爱奇艺",
      "ixigua": "西瓜视频",
      "jbhifi": "JB Hi-Fi（澳洲电器）",
      "jd": "京东",
      "jegotrip": "一起飞",
      "jollibee": "快乐蜂 Jollibee",
      "justeat": "Just Eat",
      "kaggle": "Kaggle",
      "kakaotalk": "KakaoTalk（韩国微信）",
      "kalshi": "Kalshi（预测市场）",
      "kikoff": "Kikoff",
      "kimi": "Kimi（月之暗面）",
      "klarna": "Klarna（先买后付）",
      "kohls": "科尔士 Kohl's",
      "koho": "KOHO",
      "kraken": "Kraken",
      "kuaishou": "快手",
      "kucoin": "库币 KuCoin",
      "kwai": "Kwai（快手海外版）",
      "laposte": "法国邮政 La Poste",
      "lark": "飞书 Lark",
      "lazada": "来赞达 Lazada",
      "leetcode": "力扣 LeetCode",
      "likee": "Likee（短视频）",
      "line": "LINE",
      "linkedin": "领英 LinkedIn",
      "linode": "Linode",
      "localbitcoins": "LocalBitcoins",
      "logingov": "Login.gov（美国政府登录）",
      "lowes": "劳氏 Lowe's",
      "luckincoffee": "瑞幸咖啡",
      "lyft": "Lyft",
      "macys": "梅西百货",
      "meeff": "MEEFF",
      "meesho": "Meesho（印度电商）",
      "meetme": "MeetMe",
      "meipian": "美篇",
      "meituan": "美团",
      "mercadolibre": "美客多 Mercado Libre",
      "mercadolivre": "美客多 Mercado Livre",
      "mercari": "煤炉 Mercari",
      "meta": "Meta（脸书母公司）",
      "metaapi": "Meta API",
      "metamask": "MetaMask（小狐狸钱包）",
      "mewe": "MeWe",
      "mexc": "MEXC（抹茶）",
      "microsoft": "微软 Microsoft（Hotmail/Outlook）",
      "mihoyo": "米哈游",
      "minimax": "MiniMax",
      "monese": "Monese",
      "moneygram": "MoneyGram（速汇金）",
      "monzo": "Monzo（英国数字银行）",
      "moomoo": "富途 Moomoo",
      "myopinions": "MyOpinions",
      "n26": "N26（德国数字银行）",
      "namecheap": "Namecheap（域名）",
      "naver": "Naver（韩国门户）",
      "ncsoft": "NCSoft",
      "netflix": "奈飞 Netflix",
      "netmarble": "网石 Netmarble",
      "newegg": "新蛋 Newegg",
      "nexon": "Nexon（韩国游戏）",
      "nike": "耐克 Nike",
      "nintendo": "任天堂 Nintendo",
      "noon": "Noon（中东电商）",
      "nordstrom": "诺德斯特龙 Nordstrom",
      "nuskin": "如新 Nu Skin",
      "nvidia": "英伟达 NVIDIA",
      "okcupid": "OkCupid",
      "okex": "OKX（欧易）",
      "okx": "欧易 OKX",
      "ollama": "Ollama",
      "onepass": "OnePass",
      "onlyfans": "OnlyFans",
      "codex": "Codex（OpenAI 编程助手）",
      "openai": "Codex（OpenAI 编程助手）",
      "oracle": "甲骨文 Oracle",
      "outlook": "Outlook（微软邮箱）",
      "ovhcloud": "OVHcloud",
      "ozon": "Ozon（俄罗斯电商）",
      "panerabread": "Panera Bread",
      "parler": "Parler",
      "patagonia": "巴塔哥尼亚 Patagonia",
      "paxful": "Paxful",
      "payoneer": "Payoneer（派安盈）",
      "paypal": "贝宝 PayPal",
      "paysafecard": "paysafecard",
      "paysend": "Paysend",
      "paysera": "Paysera",
      "pcgamesupply": "PCGameSupply",
      "pdd": "拼多多",
      "perplexity": "Perplexity（AI 搜索）",
      "pinterest": "Pinterest",
      "playerauctions": "PlayerAuctions（游戏交易）",
      "plentyoffish": "Plenty of Fish",
      "plynk": "Plynk",
      "poe": "Poe（AI 聚合）",
      "pof": "Plenty of Fish",
      "pokemon": "Pokémon GO",
      "polymarket": "Polymarket（预测市场）",
      "poshmark": "Poshmark",
      "postmates": "Postmates",
      "prolific": "Prolific",
      "pubgmobile": "PUBG Mobile（绝地求生手游）",
      "qantas": "澳洲航空 Qantas",
      "qianwen": "通义千问",
      "qiwi": "QIWI",
      "qoo10": "Qoo10（新加坡电商）",
      "qq": "腾讯 QQ / WorkBuddy",
      "quadpay": "Quadpay",
      "qunar": "去哪儿 Qunar",
      "rakuten": "乐天 Rakuten",
      "razerzone": "雷蛇 Razer",
      "reddit": "Reddit",
      "replit": "Replit",
      "revolut": "Revolut",
      "robinhood": "罗宾汉 Robinhood",
      "roblox": "Roblox（罗布乐思）",
      "rumble": "Rumble（视频平台）",
      "samsclub": "山姆会员店",
      "samsung": "三星 Samsung",
      "scaleway": "Scaleway",
      "sendwave": "SendWave",
      "sephora": "丝芙兰 Sephora",
      "sezzle": "Sezzle（先买后付）",
      "sharechat": "ShareChat（印度社交）",
      "shein": "SHEIN（希音）",
      "shopback": "ShopBack（返利）",
      "shopee": "虾皮 Shopee",
      "shopify": "Shopify（独立站）",
      "shoprite": "ShopRite（美国超市）",
      "signal": "Signal",
      "singaporeair": "新加坡航空",
      "skout": "Skout",
      "skrill": "Skrill",
      "skype": "Skype",
      "snapchat": "Snapchat",
      "sohu": "搜狐",
      "sony": "索尼 Sony",
      "soulapp": "Soul App",
      "southwest": "西南航空",
      "squareup": "Square",
      "stash": "Stash",
      "steam": "Steam",
      "steamchina": "Steam 中国",
      "step": "Step（青少年银行卡）",
      "stockx": "StockX（球鞋交易）",
      "stripe": "Stripe",
      "suning": "苏宁",
      "suno": "Suno（AI 音乐）",
      "surveyjunkie": "Survey Junkie",
      "swagbucks": "Swagbucks",
      "taobao": "淘宝",
      "target": "塔吉特 Target",
      "telegram": "电报 Telegram",
      "temu": "Temu",
      "threads": "Threads",
      "tide": "Tide",
      "tiktok": "TikTok（国际版抖音）",
      "tinder": "Tinder",
      "transferwise": "Wise（原 TransferWise）",
      "truthsocial": "Truth Social",
      "twitch": "Twitch（直播）",
      "twitter": "Twitter / X",
      "uber": "优步 Uber / Uber Eats",
      "ups": "UPS 快递",
      "upwork": "Upwork",
      "varo": "Varo",
      "venmo": "Venmo",
      "vercel": "Vercel",
      "viber": "Viber",
      "walmart": "沃尔玛",
      "walmartmoneycard": "沃尔玛 MoneyCard",
      "wayfair": "Wayfair（家居）",
      "webmoney": "WebMoney",
      "webull": "微牛 Webull",
      "wechat": "微信 WeChat",
      "weibo": "微博",
      "westernunion": "Western Union（西联汇款）",
      "whatsapp": "WhatsApp",
      "wolt": "Wolt",
      "worldremit": "WorldRemit",
      "xiaohongshu": "小红书",
      "xm": "XM（外汇）",
      "yoomoney": "ЮMoney",
      "youtube": "油管 YouTube",
      "zalo": "Zalo（越南微信）",
      "zellepay": "Zelle（转账）",
      "zillow": "Zillow（房产）",
      "zomato": "Zomato（印度外卖）",
      "zoom": "Zoom 视频会议"
  };

  function trAppName(name) {
    return String(name || '')
      .replace(/\bRecommended\b/gi, '推荐')
      .replace(/\bAvailable\b/gi, '可用')
      .replace(/\bOnly\b/gi, '专用')
      .replace(/\bUK\b/g, '英国')
      .replace(/\bUS\b/g, '美国');
  }

  // 把项目（app 标识 + 上游显示名）转成界面显示名；英文界面保持原名
  function appZh(key, rawName) {
    const k = String(key || '').trim();
    if (!k) return '';
    const raw = String(rawName || '').trim();
    if (lang !== 'zh') return raw && raw.toLowerCase() !== k.toLowerCase() ? raw : k;
    const hit = APP_ZH[k.toLowerCase()];
    let suffix = '';
    const m = raw.match(/\(([^)]+)\)/);
    if (m && /recommended|\+\d|\bUK\b|\bUS\b/i.test(m[1])) {
      suffix = '（' + m[1].replace(/\bRecommended\b/gi, '推荐').replace(/\bUK\b/g, '英国').replace(/\bUS\b/g, '美国').replace(/\s+/g, ' ').trim() + '）';
    }
    if (hit) return hit + suffix;
    return raw ? trAppName(raw) : k;
  }

  // 只有 app 标识时（短信记录、号码列表等），从已加载的项目列表里找原显示名
  function appLabel(key) {
    const k = String(key || '').trim();
    if (!k) return '';
    const hit = (state.apps || []).find((a) => String(a.app || '').toLowerCase() === k.toLowerCase());
    return appZh(k, hit ? hit.name : '');
  }

  // 项目在获取号码输入框里的显示写法：openai 上游名为 openai/codex，前台显示为 codex/openai，用户搜 codex 或 openai 都能命中
  const APP_INPUT_ALIAS = { openai: 'codex/openai' };
  function appInputLabel(app) {
    const k = String(app || '').trim().toLowerCase();
    return APP_INPUT_ALIAS[k] || String(app || '');
  }

  function appSearchText(a) {
    const name = String(a.name || '').toLowerCase();
    const parts = name.split(/[\/|,()\s]+/).filter(Boolean);
    const kw = String(a.keyword || '').toLowerCase();
    return (String(a.app || '') + ' ' + name + ' ' + parts.join(' ') + ' ' + kw + ' ' + appInputLabel(a.app) + ' ' + appZh(a.app, a.name)).toLowerCase();
  }

  // 用户可能直接输入中文名（如“京东”）或上游显示名里的别名（如 codex / codex/openai → openai），提交前换算回 app 标识
  function resolveAppInput(value) {
    const v = String(value || '').trim();
    if (!v) return '';
    const vl = v.toLowerCase();
    const slashNorm = vl.replace(/\s*\/\s*/g, '/');
    const list = state.apps || [];
    const exact = list.find((a) => String(a.app || '').toLowerCase() === vl);
    if (exact) return exact.app;
    // 输入框显示写法（codex/openai → openai），并兼容正反写法（openai/codex）
    const slashTokens = (s) => String(s || '').toLowerCase().split(/[\/,|\s]+/).filter(Boolean).sort().join('/');
    const aliasHit = list.find((a) => {
      const al = appInputLabel(a.app).toLowerCase();
      if (al === slashNorm) return true;
      return slashNorm.indexOf('/') !== -1 && slashTokens(al) === slashTokens(slashNorm);
    });
    if (aliasHit) return aliasHit.app;
    const zhHit = list.find((a) => appZh(a.app, a.name).toLowerCase() === vl);
    if (zhHit) return zhHit.app;
    // 上游 keyword 别名（逗号分隔，如 openai 的 keyword 含 codex）
    const kwHit = list.find((a) => String(a.keyword || '').toLowerCase().split(',').map((s) => s.trim()).indexOf(vl) !== -1);
    if (kwHit) return kwHit.app;
    // 上游名称本身或其切词（如 openai/codex 里的 codex）完全匹配
    const nameExact = list.find((a) => {
      const n = String(a.name || '').toLowerCase();
      if (!n) return false;
      if (n === vl) return true;
      return n.split(/[\/|,()\s]+/).filter(Boolean).indexOf(vl) !== -1;
    });
    if (nameExact) return nameExact.app;
    const prefix = list.find((a) => appZh(a.app, a.name).toLowerCase().startsWith(vl));
    if (prefix) return prefix.app;
    return v;
  }

  /* ---------- 项目/应用输入联想与自定义下拉（替代原生 datalist，背景与滚动条跟随站点深色主题） ---------- */
  function appMenuRows(filter) {
    const list = (state.apps || []).slice();
    const q = String(filter || '').trim().toLowerCase();
    if (!q) return list;
    const tokens = q.split(/\s+/).filter(Boolean);
    return list.filter((a) => {
      const hay = appSearchText(a);
      return tokens.every((tk) => hay.indexOf(tk) > -1);
    });
  }
  function appMenuHtml(filter, selectedApp) {
    const rows = appMenuRows(filter);
    if (!rows.length) return '<div class="h-combo-empty">' + esc(t('appsSearchEmpty')) + '</div>';
    const max = 200;
    const shown = rows.slice(0, max);
    const rawSel = String(selectedApp || '').trim();
    const cur = String(resolveAppInput(rawSel) || rawSel).toLowerCase();
    let html = shown.map((a) => {
      const app = String(a.app || '');
      const val = appInputLabel(app);
      const zh = appZh(app, a.name);
      const desc = val !== app ? zh : (zh === app ? app : zh + ' · ' + app);
      const sel = app.toLowerCase() === cur;
      return '<button class="h-combo-item h-combo-item-app' + (sel ? ' is-selected' : '') + '" type="button" tabindex="-1" role="option" aria-selected="' + (sel ? 'true' : 'false') + '" data-action="app-pick" data-app="' + esc(app) + '">' +
        '<span>' + esc(val) + '</span><small>' + esc(desc) + '</small></button>';
    }).join('');
    if (rows.length > shown.length) html += '<div class="h-combo-empty">' + esc(t('appsMoreInMenu', { n: rows.length - shown.length })) + '</div>';
    return html;
  }
  function positionAppMenu() {
    const menu = $('#appMenu');
    const input = $('#lockApp');
    if (!menu || !input || menu.hidden) return;
    const r = input.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const above = r.top;
    menu.classList.toggle('is-up', below < 240 && above > below);
  }
  function paintAppMenu(filter, selectedApp) {
    const menu = $('#appMenu');
    if (!menu) return;
    menu.innerHTML = appMenuHtml(typeof filter === 'string' ? filter : '', selectedApp);
    positionAppMenu();
  }
  function openAppMenu(focusInput, showAll) {
    state.appOpen = true;
    state.appMenuAll = !!showAll;
    const combo = $('#appCombo');
    const menu = $('#appMenu');
    const input = $('#lockApp');
    if (combo) combo.classList.add('is-open');
    if (menu) menu.hidden = false;
    if (input) {
      input.setAttribute('aria-expanded', 'true');
      if (focusInput) input.focus();
    }
    const filter = showAll ? '' : (input ? String(input.value || '').trim() : '');
    paintAppMenu(filter, state.lastApp || resolveQuoteApp(filter));
  }
  function closeAppMenu() {
    if (!state.appOpen) return;
    state.appOpen = false;
    state.appMenuAll = false;
    const combo = $('#appCombo');
    const menu = $('#appMenu');
    const input = $('#lockApp');
    if (combo) combo.classList.remove('is-open');
    if (menu) menu.hidden = true;
    if (input) input.setAttribute('aria-expanded', 'false');
  }
  function moveAppActive(delta) {
    const menu = $('#appMenu');
    if (!menu) return;
    const items = $$('.h-combo-item', menu);
    if (!items.length) return;
    let idx = -1;
    items.forEach((el, i) => { if (el.classList.contains('is-active')) idx = i; });
    if (idx < 0) idx = delta > 0 ? 0 : items.length - 1;
    else idx = Math.max(0, Math.min(items.length - 1, idx + delta));
    items.forEach((el, i) => el.classList.toggle('is-active', i === idx));
    if (items[idx].scrollIntoView) items[idx].scrollIntoView({ block: 'nearest' });
  }
  function applyAppSelection(value) {
    const raw = String(value || '').trim();
    const resolved = resolveAppInput(raw);
    state.lastApp = resolved || raw;
    const input = $('#lockApp');
    const label = resolved ? appInputLabel(resolved) : raw;
    if (input && label && input.value.trim() !== label) input.value = label;
    const hit = (state.apps || []).find((a) => String(a.app || '').toLowerCase() === String(resolved || '').toLowerCase());
    if (hit && /\+44|\bUK\b|英国/i.test(String(hit.name || '')) && (!state.lastCountry || state.lastCountry === 'US')) {
      state.lastCountry = 'GB';
      state.countryText = '';
      const countryInput = $('#lockCountryInput');
      if (countryInput) countryInput.value = countryLabel('GB');
      refreshReuseSlot();
    }
    updateAppNote();
    ensureQuote(false);
  }
  function pickApp(appKey) {
    const key = String(appKey || '').trim();
    if (!key) return;
    state.appOpen = false;
    state.appMenuAll = false;
    const combo = $('#appCombo');
    const menu = $('#appMenu');
    const input = $('#lockApp');
    if (combo) combo.classList.remove('is-open');
    if (menu) menu.hidden = true;
    if (input) {
      input.value = appInputLabel(key);
      input.setAttribute('aria-expanded', 'false');
    }
    applyAppSelection(key);
  }
  function toggleAppMenu() {
    if (state.appOpen) closeAppMenu();
    else openAppMenu(true, true);
  }

  /* ------------------------------------------------------------------ *
   * 状态
   * ------------------------------------------------------------------ */
  const state = {
    user: null,
    offline: false,
    status: null,
    statusError: null,
    tab: 'get',
    apps: null,
    appsRaw: null,
    appsLoading: false,
    appsError: null,
    appsQuery: '',
    appsLimit: 120,
    numbers: null,
    numbersLoading: false,
    numbersError: null,
    numbersView: 'numbers',
    subHistory: null,
    subHistoryYm: '',
    subHistoryLoading: false,
    subHistoryError: null,
    restoreBusy: '',
    messages: null,
    messagesLoading: false,
    messagesError: null,
    messagesLimited: false,
    lockBusy: false,
    lockError: null,
    lockResult: null,
    lockMessages: null,
    lockMessagesLoading: false,
    lockMessagesError: '',
    lockMessagesLimited: false,
    lockStatusLoading: false,
    lastApp: '',
    lastCountry: 'US',
    countryText: '',
    countryOpen: false,
    appOpen: false,
    appMenuAll: false,
    countries: null,
    appNotes: {},
    lastReuse: '',
    quote: null,
    quoteSeq: 0,
    quoteTimer: null,
    busyAction: null,
    modalMode: 'login',
    authBusy: false,
    selectedKey: null,
    inboxFilterNumber: '',
    pollTimer: null,
    presenceTimer: null,
    toastTimer: null,
    captcha: { login: null, register: null, reset: null },
    billing: null,
    billingLoading: false,
    billingError: null,
    ledger: null,
    orders: null,
    payMethods: null,
    payMethod: '',
    rcPreset: 10,
    rcCustom: '',
    rcBusy: false,
    payModal: null,
    payTickTimer: null,
    payCheckOrderId: '',
    payChecks: 0,
    payPollTimer: null,
    fold: { orders: true, ledger: true },
    orderDeleting: false,
    walletSyncing: false,
    pollTick: 0,
    verifyBusy: false,
    codeSending: ''
  };

  /* 备注仅保存在本机浏览器（接口没有备注字段） */
  const NOTE_STORE_KEY = 'jm_number_notes_v1';
  let numberNotes = {};
  try { numberNotes = JSON.parse(localStorage.getItem(NOTE_STORE_KEY) || '{}') || {}; } catch (e) { numberNotes = {}; }
  function saveNumberNote(phone, value) {
    if (!phone) return;
    numberNotes[phone] = value;
    try { localStorage.setItem(NOTE_STORE_KEY, JSON.stringify(numberNotes)); } catch (e) { /* ignore quota errors */ }
  }

  function numberKey(n) {
    return String((n && n.app) || '') + '|' + String((n && n.phone) || '');
  }

  function findNumber(key) {
    const list = state.numbers || [];
    for (let i = 0; i < list.length; i++) {
      if (numberKey(list[i]) === key) return list[i];
    }
    return null;
  }

  /* ------------------------------------------------------------------ *
   * API 封装
   * ------------------------------------------------------------------ */
  async function apiOnce(path, opts) {
    const o = opts || {};
    const init = {
      method: o.method || 'GET',
      credentials: 'same-origin',
      headers: { accept: 'application/json' }
    };
    if (o.body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(o.body);
    }
    let resp;
    try {
      resp = await fetch(path, init);
    } catch (e) {
      const err = new Error(t('errNetwork'));
      err.code = 'network';
      throw err;
    }
    let data = null;
    try { data = await resp.json(); } catch (e) { data = null; }
    if (!resp.ok || !data || data.ok === false) {
      const code = (data && data.code) || ('http_' + resp.status);
      let message = (data && data.message) || '';
      if (lang === 'en' && SERVER_ERR_EN[code]) message = SERVER_ERR_EN[code];
      if (!message) message = t('errServer');
      const err = new Error(message);
      err.code = code;
      err.status = resp.status;
      throw err;
    }
    return data;
  }

  /* 统一请求入口：网页端通道触发 PingMe 风控（web_captcha_required）时弹出图形验证码，
   * 由当前用户自行输入，验证通过后自动重试原请求（最多 2 次），无需管理员介入。 */
  async function api(path, opts) {
    const isCaptchaApi = /^\/api\/pingme\/captcha(\?|$)/.test(String(path || ''));
    for (let attempt = 0; ; attempt++) {
      try {
        return await apiOnce(path, opts);
      } catch (err) {
        if (err && err.code === 'web_captcha_required' && !isCaptchaApi && attempt < 2) {
          const solved = await solveWebCaptcha();
          if (solved) continue;
        }
        throw err;
      }
    }
  }

  function isConfigured() {
    return !!(state.status && state.status.configured);
  }

  /* ------------------------------------------------------------------ *
   * 顶部栏渲染
   * ------------------------------------------------------------------ */
  /* 在线状态心跳：登录后每 30 秒上报一次，切回页面时立即上报；服务端 90 秒内有心跳视为在线 */
  function pingPresence() {
    if (!state.user || document.hidden) return;
    api('/api/presence/heartbeat', { method: 'POST', body: {} }).catch(() => {});
  }
  function syncPresenceHeartbeat() {
    if (state.user) {
      if (!state.presenceTimer) {
        state.presenceTimer = setInterval(pingPresence, 30000);
        pingPresence();
      }
    } else if (state.presenceTimer) {
      clearInterval(state.presenceTimer);
      state.presenceTimer = null;
    }
  }

  function renderHeader() {
    syncPresenceHeartbeat();
    const authBtn = $('#authBtn');
    const userMenu = $('#userMenu');
    if (!authBtn || !userMenu) return;
    if (state.user) {
      authBtn.hidden = true;
      userMenu.hidden = false;
      const name = state.user.nickname || String(state.user.email || 'JM').split('@')[0];
      $('#userName').textContent = name;
      $('#userAvatar').textContent = (name.charAt(0) || 'J').toUpperCase();
      $('#userEmail').textContent = state.user.email || '';
    } else {
      authBtn.hidden = false;
      userMenu.hidden = true;
      const dd = $('#userDropdown');
      if (dd) dd.hidden = true;
      const chip = $('#userChip');
      if (chip) chip.setAttribute('aria-expanded', 'false');
    }
  }

  function closeUserMenu() {
    const dd = $('#userDropdown');
    const chip = $('#userChip');
    if (dd) dd.hidden = true;
    if (chip) chip.setAttribute('aria-expanded', 'false');
  }

  /* ------------------------------------------------------------------ *
   * 静态文案填充
   * ------------------------------------------------------------------ */
  function applyStatic() {
    $$('[data-h]').forEach((el) => { el.textContent = t(el.dataset.h); });
    $$('[data-hp]').forEach((el) => { el.placeholder = t(el.dataset.hp); });
    $$('[data-ha]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.ha)); });
    const closeBtn = $('#authClose');
    if (closeBtn) closeBtn.setAttribute('aria-label', t('close'));
    // 状态标签文字由状态决定，这里不要用静态文案覆盖
    if (state.statusError) {
      const st = $('#helperStatusText');
      if (st) st.textContent = t('statusError');
    }
  }

  /* ------------------------------------------------------------------ *
   * Toast / 复制
   * ------------------------------------------------------------------ */
  function toast(msg, isError) {
    const el = $('#hToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('is-error', !!isError);
    el.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  /* 网页居中的通用确认/提示弹窗（替代 window.confirm / window.alert）
   * showDialog({ title, text, tone, okText, cancelText, onCancel })
   *   → Promise.resolve(true)  点确定
   *   → Promise.resolve(false) 点取消 / 关闭 / Esc
   * cancelText 留空则只显示「确定」按钮（提示模式）。
   */
  function showDialog(opts) {
    const o = opts || {};
    const overlay = $('#hDialog');
    if (!overlay) return Promise.resolve(typeof window.confirm === 'function' ? !!window.confirm(o.text || '') : true);
    const icon = $('#hDialogIcon');
    const titleEl = $('#hDialogTitle');
    const textEl = $('#hDialogText');
    const okBtn = $('#hDialogOk');
    const cancelBtn = $('#hDialogCancel');
    const tone = o.tone === 'error' || o.tone === 'warn' ? o.tone : 'info';
    const isConfirm = !!o.cancelText;
    if (icon) { icon.textContent = tone === 'error' ? '!' : (tone === 'warn' ? '!' : '✓'); icon.className = 'dialog-icon' + (tone === 'info' ? '' : ' is-' + tone); }
    if (titleEl) titleEl.textContent = o.title || (isConfirm ? t('dialogTitleConfirm') : (tone === 'error' ? t('dialogTitleError') : t('dialogTitleSuccess')));
    if (textEl) textEl.textContent = o.text || '';
    if (okBtn) okBtn.textContent = o.okText || t('dialogOk');
    if (cancelBtn) {
      cancelBtn.textContent = o.cancelText || t('dialogCancel');
      cancelBtn.hidden = !isConfirm;
    }
    overlay.hidden = false;
    requestAnimationFrame(() => overlay.classList.add('open'));
    return new Promise((resolve) => {
      let settled = false;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        state.dialogOpen = false;
        overlay.classList.remove('open');
        setTimeout(() => { if (!overlay.classList.contains('open')) overlay.hidden = true; }, 200);
        if (okBtn) okBtn.onclick = null;
        if (cancelBtn) cancelBtn.onclick = null;
        overlay.onclick = null;
        if (document.removeEventListener) document.removeEventListener('keydown', onKey, true);
        resolve(val);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      };
      state.dialogOpen = true;
      if (okBtn) okBtn.onclick = () => finish(true);
      if (cancelBtn) cancelBtn.onclick = () => finish(false);
      overlay.onclick = (e) => { if (e.target === overlay) finish(false); };
      if (document.addEventListener) document.addEventListener('keydown', onKey, true);
      if (okBtn) setTimeout(() => { try { okBtn.focus(); } catch (e) {} }, 50);
    });
  }
  const confirmDialog = (text, opts) => showDialog(Object.assign({}, opts || {}, { text: text, cancelText: (opts && opts.cancelText) || t('dialogCancel'), tone: (opts && opts.tone) || 'warn' }));
  const alertDialog = (text, opts) => showDialog(Object.assign({}, opts || {}, { text: text, tone: (opts && opts.tone) || 'info' }));

  /* PingMe 网页端风控图形验证码弹窗：用户自己输入图片字符并提交；验证通过返回 true，取消返回 false */
  let captchaSolvePromise = null;
  function solveWebCaptcha() {
    if (captchaSolvePromise) return captchaSolvePromise;
    const overlay = $('#captchaModal');
    if (!overlay) return Promise.resolve(false);
    const imgBox = $('#captchaImg');
    const input = $('#captchaInput');
    const errEl = $('#captchaError');
    const form = $('#captchaForm');
    const refreshBtn = $('#captchaRefresh');
    const submitBtn = $('#captchaSubmit');
    const closeBtn = $('#captchaClose');
    const titleEl = $('#captchaTitle');
    const tipEl = $('#captchaTip');
    if (titleEl) titleEl.textContent = t('captchaTitle');
    if (tipEl) tipEl.textContent = t('captchaTip');
    if (input) { input.value = ''; input.placeholder = t('captchaPlaceholder'); }
    if (refreshBtn) refreshBtn.textContent = t('captchaRefresh');
    if (submitBtn) { submitBtn.textContent = t('captchaSubmit'); submitBtn.disabled = false; }
    if (closeBtn) closeBtn.setAttribute('aria-label', t('dialogCancel'));
    overlay.hidden = false;
    requestAnimationFrame(() => overlay.classList.add('open'));

    let captchaId = '';
    let busy = false;
    const setError = (msg) => {
      if (!errEl) return;
      errEl.textContent = msg || '';
      errEl.classList.toggle('show', !!msg);
    };

    captchaSolvePromise = new Promise((resolve) => {
      let settled = false;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        state.dialogOpen = false;
        document.removeEventListener('keydown', onKey, true);
        if (form) form.removeEventListener('submit', onSubmit);
        if (input) input.removeEventListener('keydown', onInputKey);
        if (refreshBtn) refreshBtn.removeEventListener('click', onRefresh);
        if (imgBox) imgBox.removeEventListener('click', onImgClick);
        if (closeBtn) closeBtn.removeEventListener('click', onCancel);
        overlay.removeEventListener('click', onOverlay);
        overlay.classList.remove('open');
        setTimeout(() => { if (!overlay.classList.contains('open')) overlay.hidden = true; }, 200);
        captchaSolvePromise = null;
        resolve(val);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
      };
      const onCancel = () => finish(false);
      const onOverlay = (e) => { if (e.target === overlay) finish(false); };
      const onRefresh = () => { loadCaptcha(); };
      const onImgClick = () => { loadCaptcha(); };
      const onSubmit = (e) => { if (e) e.preventDefault(); submitCaptcha(); };
      const onInputKey = (e) => {
        if (e && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); submitCaptcha(); }
      };

      async function loadCaptcha() {
        captchaId = '';
        setError('');
        if (input) input.value = '';
        if (imgBox) imgBox.innerHTML = '<span class="captcha-loading">' + esc(t('captchaLoading')) + '</span>';
        try {
          const d = await api('/api/pingme/captcha');
          if (settled) return;
          const svg = d && d.svg ? String(d.svg).replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son[a-z]+\s*=/gi, ' data-x=') : '';
          captchaId = d && d.captchaId ? String(d.captchaId) : '';
          if (imgBox) imgBox.innerHTML = svg;
          if (!captchaId || !svg) setError(t('captchaLoadFailed'));
          else if (input) { try { input.focus(); } catch (e) { /* ignore */ } }
        } catch (err) {
          if (settled) return;
          if (imgBox) imgBox.innerHTML = '';
          setError((err && err.message) || t('captchaLoadFailed'));
        }
      }

      async function submitCaptcha() {
        if (busy) return;
        const text = String((input && input.value) || '').trim();
        if (!text) { setError(t('captchaInputRequired')); if (input) input.focus(); return; }
        if (!captchaId) { await loadCaptcha(); return; }
        busy = true;
        if (submitBtn) submitBtn.disabled = true;
        setError('');
        try {
          await api('/api/pingme/captcha', { method: 'POST', body: { captchaId: captchaId, captchaText: text } });
          if (!settled) finish(true);
          return;
        } catch (err) {
          if (settled) return;
          const code = err && err.code;
          setError((err && err.message) || t('captchaInvalid'));
          if (code === 'captcha_invalid' || code === 'captcha_expired' || code === 'invalid_captcha') {
            await loadCaptcha();
            if (!settled) setError((err && err.message) || t('captchaInvalid'));
          }
        } finally {
          busy = false;
          if (submitBtn) submitBtn.disabled = false;
        }
      }

      state.dialogOpen = true;
      document.addEventListener('keydown', onKey, true);
      if (form) form.addEventListener('submit', onSubmit);
      if (input) input.addEventListener('keydown', onInputKey);
      if (refreshBtn) refreshBtn.addEventListener('click', onRefresh);
      if (imgBox) imgBox.addEventListener('click', onImgClick);
      if (closeBtn) closeBtn.addEventListener('click', onCancel);
      overlay.addEventListener('click', onOverlay);
      loadCaptcha();
    });
    return captchaSolvePromise;
  }

  async function copyText(text) {
    const value = String(text || '');
    if (!value) return false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch (e) { /* 继续尝试降级方案 */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  /* ------------------------------------------------------------------ *
   * 登录 / 注册弹窗
   * ------------------------------------------------------------------ */
  let lastFocusEl = null;

  function clearAuthErrors() {
    ['#loginError', '#registerError', '#resetError'].forEach((sel) => {
      const el = $(sel);
      if (el) { el.textContent = ''; el.classList.remove('show'); }
    });
  }

  function showAuthError(which, msg) {
    const box = which === 'login' ? $('#loginError') : which === 'reset' ? $('#resetError') : $('#registerError');
    if (!box) return;
    box.textContent = msg;
    box.classList.add('show');
  }

  function captchaFieldFor(mode) {
    return mode === 'login' ? $('#loginCaptchaField') : mode === 'reset' ? $('#resetCaptchaField') : $('#regCaptchaField');
  }

  function setCaptcha(mode, data) {
    state.captcha[mode] = data || null;
    const field = captchaFieldFor(mode);
    if (!field) return;
    const img = field.querySelector('.captcha-img');
    if (img && data) img.src = data.svg.startsWith('data:') ? data.svg : 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data.svg);
  }

  async function refreshCaptcha(mode) {
    try {
      const d = await api('/api/auth/captcha');
      setCaptcha(mode, d);
      return d;
    } catch (e) { return null; }
  }

  function captchaValue(mode) {
    const field = captchaFieldFor(mode);
    const input = field && field.querySelector('.captcha-input');
    return {
      captchaId: (state.captcha[mode] || {}).id || '',
      captchaText: input ? input.value.trim() : ''
    };
  }

  function clearCaptchaInput(mode) {
    const field = captchaFieldFor(mode);
    const input = field && field.querySelector('.captcha-input');
    if (input) input.value = '';
  }

  function updateModalMode() {
    const mode = state.modalMode;
    const isLogin = mode === 'login';
    const isReset = mode === 'reset';
    $$('.modal-tab').forEach((b) => {
      const on = b.dataset.mode === mode;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const loginForm = $('#loginForm');
    const regForm = $('#registerForm');
    const resetForm = $('#resetForm');
    if (loginForm) loginForm.hidden = !isLogin;
    if (regForm) regForm.hidden = mode !== 'register';
    if (resetForm) resetForm.hidden = !isReset;
    const title = $('#authModalTitle');
    if (title) title.textContent = t(isLogin ? 'authTitleLogin' : isReset ? 'authTitleReset' : 'authTitleRegister');
    const footText = $('#authFootText');
    if (footText) footText.textContent = t(isLogin ? 'footLogin' : 'footRegister');
    const sw = $('#authSwitch');
    if (sw) {
      sw.textContent = t(isLogin ? 'footLinkLogin' : 'footLinkRegister');
      sw.dataset.switch = isLogin ? 'register' : 'login';
    }
    const offline = $('#authOffline');
    if (offline) {
      if (state.offline) {
        offline.textContent = t('errOffline');
        offline.classList.add('show');
      } else {
        offline.classList.remove('show');
        offline.textContent = '';
      }
    }
    if (mode === 'register' && !state.captcha.register) refreshCaptcha('register');
    if (mode === 'reset' && !state.captcha.reset) refreshCaptcha('reset');
  }

  function openAuthModal(mode) {
    state.modalMode = mode === 'register' ? 'register' : mode === 'reset' ? 'reset' : 'login';
    clearAuthErrors();
    updateModalMode();
    const overlay = $('#authModal');
    if (!overlay) return;
    lastFocusEl = document.activeElement;
    overlay.hidden = false;
    // 强制一次重排，保证过渡动画生效
    void overlay.offsetWidth;
    overlay.classList.add('open');
    document.body.style.overflow = 'hidden';
    setTimeout(() => {
      const input = state.modalMode === 'login' ? $('#loginEmail') : state.modalMode === 'reset' ? $('#resetEmail') : $('#regEmail');
      if (input) input.focus();
    }, 120);
    refreshCaptcha(state.modalMode);
  }

  function closeAuthModal() {
    const overlay = $('#authModal');
    if (!overlay || overlay.hidden) return;
    overlay.classList.remove('open');
    document.body.style.overflow = '';
    setTimeout(() => {
      if (!overlay.classList.contains('open')) overlay.hidden = true;
    }, 210);
    if (lastFocusEl && typeof lastFocusEl.focus === 'function') {
      try { lastFocusEl.focus(); } catch (e) { /* ignore */ }
    }
    lastFocusEl = null;
  }

  function setAuthBusy(busy) {
    state.authBusy = busy;
    const loginBtn = $('#loginSubmit');
    const regBtn = $('#registerSubmit');
    if (loginBtn) {
      loginBtn.disabled = busy;
      loginBtn.textContent = busy ? t('btnLoading') : t('btnLogin');
    }
    if (regBtn) {
      regBtn.disabled = busy;
      regBtn.textContent = busy ? t('btnLoading') : t('btnRegister');
    }
    const resetBtn = $('#resetSubmit');
    if (resetBtn) {
      resetBtn.disabled = busy;
      resetBtn.textContent = busy ? t('btnLoading') : t('btnReset');
    }
  }

  async function submitLogin(e) {
    e.preventDefault();
    if (state.authBusy) return;
    clearAuthErrors();
    const email = ($('#loginEmail').value || '').trim();
    const password = $('#loginPassword').value || '';
    if (!email || !password) { showAuthError('login', t('errEmailRequired')); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showAuthError('login', t('errEmail')); return; }
    const capVisible = $('#loginCaptchaField') && !$('#loginCaptchaField').hidden;
    const cap = capVisible ? captchaValue('login') : {};
    setAuthBusy(true);
    try {
      const d = await api('/api/auth/login', { method: 'POST', body: Object.assign({ email, password }, cap) });
      onLoggedIn(d.user);
    } catch (err) {
      if (err.code === 'captcha_required' || err.code === 'captcha_invalid') {
        const field = $('#loginCaptchaField');
        if (field) field.hidden = false;
        refreshCaptcha('login');
        clearCaptchaInput('login');
      }
      if (err.code === 'network') {
        state.offline = true;
        updateModalMode();
      }
      showAuthError('login', err.message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function submitRegister(e) {
    e.preventDefault();
    if (state.authBusy) return;
    clearAuthErrors();
    const email = ($('#regEmail').value || '').trim();
    const nickname = ($('#regNickname').value || '').trim();
    const password = $('#regPassword').value || '';
    const password2 = $('#regPassword2').value || '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showAuthError('register', t('errEmail')); return; }
    if (password.length < 6 || password.length > 128) { showAuthError('register', t('errPassword')); return; }
    if (password !== password2) { showAuthError('register', t('errPasswordMismatch')); return; }
    const emailCode = ($('#regEmailCode') || {}).value ? $('#regEmailCode').value.trim() : '';
    if (!emailCode) { showAuthError('register', t('errEmailCode')); return; }
    const agreement = $('#regAgreement');
    if (!agreement || !agreement.checked) { showAuthError('register', t('errAgreement')); return; }
    const cap = captchaValue('register');
    if (!cap.captchaText) { showAuthError('register', t('errCaptcha')); return; }
    setAuthBusy(true);
    try {
      const d = await api('/api/auth/register', {
        method: 'POST',
        body: Object.assign({ email, nickname, password, emailCode, acceptAgreement: true, agreementVersion: '2026-12-20' }, cap)
      });
      onLoggedIn(d.user);
    } catch (err) {
      if (err.code === 'captcha_invalid' || err.code === 'captcha_required') { refreshCaptcha('register'); clearCaptchaInput('register'); }
      if (err.code === 'network') {
        state.offline = true;
        updateModalMode();
      }
      showAuthError('register', err.message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function sendCode(mode, button) {
    if (state.codeSending) return;
    const emailEl = mode === 'register' ? $('#regEmail') : $('#resetEmail');
    const email = ((emailEl || {}).value || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showAuthError(mode === 'register' ? 'register' : 'reset', t('errEmail'));
      return;
    }
    const cap = captchaValue(mode === 'register' ? 'register' : 'reset');
    if (!cap.captchaText) {
      showAuthError(mode === 'register' ? 'register' : 'reset', t('errCaptcha'));
      return;
    }
    state.codeSending = mode;
    const old = button.textContent;
    button.disabled = true;
    let left = 60;
    const timer = setInterval(() => {
      button.textContent = left + 's';
      left -= 1;
      if (left < 0) {
        clearInterval(timer);
        button.disabled = false;
        button.textContent = old;
      }
    }, 1000);
    try {
      await api('/api/auth/send-code', { method: 'POST', body: Object.assign({ email, purpose: mode === 'register' ? 'register' : 'reset' }, cap) });
      toast(t('codeSent'));
    } catch (err) {
      showAuthError(mode === 'register' ? 'register' : 'reset', err.message);
      refreshCaptcha(mode === 'register' ? 'register' : 'reset');
      clearCaptchaInput(mode === 'register' ? 'register' : 'reset');
    } finally {
      state.codeSending = '';
    }
  }

  async function submitReset(e) {
    e.preventDefault();
    if (state.authBusy) return;
    clearAuthErrors();
    const email = ($('#resetEmail').value || '').trim();
    const code = ($('#resetCode').value || '').trim();
    const password = $('#resetPassword').value || '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showAuthError('reset', t('errEmail')); return; }
    if (!code) { showAuthError('reset', t('errEmailCode')); return; }
    if (password.length < 6 || password.length > 128) { showAuthError('reset', t('errPassword')); return; }
    const cap = captchaValue('reset');
    if (!cap.captchaText) { showAuthError('reset', t('errCaptcha')); return; }
    setAuthBusy(true);
    try {
      await api('/api/auth/reset-password', { method: 'POST', body: Object.assign({ email, code, password }, cap) });
      toast(t('resetSuccess'));
      openAuthModal('login');
    } catch (err) {
      if (err.code === 'captcha_invalid' || err.code === 'captcha_required') { refreshCaptcha('reset'); clearCaptchaInput('reset'); }
      showAuthError('reset', err.message);
    } finally {
      setAuthBusy(false);
    }
  }

  function onLoggedIn(user) {
    state.user = user;
    state.offline = false;
    state.status = null;
    state.statusError = null;
    state.apps = null;
    state.appsRaw = null;
    state.appsError = null;
    state.numbers = null;
    state.numbersError = null;
    state.numbersView = 'numbers';
    state.subHistory = null;
    state.subHistoryYm = '';
    state.subHistoryLoading = false;
    state.subHistoryError = null;
    state.restoreBusy = '';
    state.messages = null;
    state.messagesError = null;
    state.lockResult = null;
    state.lockMessages = null;
    state.lockMessagesLoading = false;
    state.lockMessagesError = '';
    state.lockError = null;
    state.lastReuse = '';
    resetQuote();
    state.tab = 'get';
    state.numbersView = 'numbers';
    writeRouteHash('get', 'numbers');
    state.selectedKey = null;
    state.inboxFilterNumber = '';
    const loginForm = $('#loginForm');
    const regForm = $('#registerForm');
    if (loginForm) loginForm.reset();
    if (regForm) regForm.reset();
    renderHeader();
    closeAuthModal();
    syncTabUI();
    toast(t('welcome', { name: user.nickname || String(user.email || 'JM').split('@')[0] }));
    enterHelper(true);
  }

  async function doLogout() {
    try {
      await api('/api/auth/logout', { method: 'POST', body: {} });
    } catch (e) { /* 即使网络失败也在前端退出 */ }
    state.user = null;
    state.status = null;
    state.statusError = null;
    state.apps = null;
    state.appsRaw = null;
    state.appsError = null;
    state.numbers = null;
    state.numbersError = null;
    state.numbersView = 'numbers';
    state.subHistory = null;
    state.subHistoryYm = '';
    state.subHistoryLoading = false;
    state.subHistoryError = null;
    state.restoreBusy = '';
    state.messages = null;
    state.messagesError = null;
    state.lockResult = null;
    state.lockMessages = null;
    state.lockMessagesLoading = false;
    state.lockMessagesError = '';
    state.lockError = null;
    state.busyAction = null;
    state.inboxFilterNumber = '';
    resetQuote();
    state.tab = 'get';
    state.numbersView = 'numbers';
    writeRouteHash('get', 'numbers');
    closeDrawer(true);
    closePayModal();
    stopPolling();
    const sec = $('#helperSection');
    if (sec) sec.hidden = true;
    placeHelperAtTop(false);
    closeUserMenu();
    renderHeader();
    toast(t('loggedOut'));
  }

  function onSessionExpired() {
    state.user = null;
    state.numbersLoading = false;
    state.subHistoryLoading = false;
    state.messagesLoading = false;
    state.appsLoading = false;
    state.lockBusy = false;
    state.lockResult = null;
    state.lockMessages = null;
    state.lockMessagesLoading = false;
    state.lockMessagesError = '';
    state.busyAction = null;
    state.inboxFilterNumber = '';
    resetQuote();
    state.tab = 'get';
    state.numbersView = 'numbers';
    writeRouteHash('get', 'numbers');
    closeDrawer(true);
    closePayModal();
    stopPolling();
    const sec = $('#helperSection');
    if (sec) sec.hidden = true;
    placeHelperAtTop(false);
    renderHeader();
    toast(t('sessionExpired'), true);
    openAuthModal('login');
  }

  /* ------------------------------------------------------------------ *
   * 验证码助手：状态与提示
   * ------------------------------------------------------------------ */
  async function loadStatus() {
    state.statusError = null;
    try {
      const d = await api('/api/pingme/status');
      state.status = {
        configured: !!d.configured,
        apiBase: d.apiBase || '',
        requireEmailVerify: !!d.requireEmailVerify,
        captchaRequired: !!d.captchaRequired,
        mailDriver: d.mailDriver || 'console',
        prices: d.prices || {}
      };
      state.countries = Array.isArray(d.countries) && d.countries.length
        ? d.countries.map((c) => ({ code: String(c.code || '').toUpperCase(), name: String(c.name || ''), telCode: String(c.telCode || ''), channel: c.channel === 'api' ? 'api' : 'web' })).filter((c) => c.code)
        : FALLBACK_COUNTRIES.slice();
      state.appNotes = d.appNotes && typeof d.appNotes === 'object' && !Array.isArray(d.appNotes) ? d.appNotes : {};
      if (!state.countries.some((c) => c.code === state.lastCountry)) state.lastCountry = 'US';
      state.countryText = '';
      state.countryOpen = false;
    } catch (err) {
      if (err.status === 401) { onSessionExpired(); return; }
      state.status = null;
      state.appNotes = {};
      state.statusError = err.message;
    }
    renderStatus();
  }

  function renderVerifyBanner() {
    const box = $('#verifyBanner');
    if (!box) return;
    const required = !!(state.status && state.status.requireEmailVerify);
    if (!state.user || state.user.emailVerified || !required) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.innerHTML =
      '<strong>' + esc(t('verifyTitle')) + '</strong><div>' + esc(t('verifyBody')) + '</div>' +
      '<div class="h-field">' +
        '<input id="verifyCode" type="text" maxlength="6" inputmode="numeric" autocomplete="one-time-code" placeholder="' + esc(t('phEmailCode')) + '">' +
        '<div class="captcha-row" style="margin-top:8px">' +
          '<button class="h-btn h-btn-sm" data-action="verify-email"' + (state.verifyBusy ? ' disabled' : '') + '>' + esc(t('btnVerifyEmail')) + '</button>' +
          '<button class="h-btn-ghost h-btn-sm" data-action="send-verify-code">' + esc(t('btnSendCode')) + '</button>' +
        '</div>' +
      '</div>';
  }

  function renderStatus() {
    const box = $('#helperStatus');
    const text = $('#helperStatusText');
    const notice = $('#helperNotice');
    renderVerifyBanner();
    if (!box || !text || !notice) return;

    if (state.statusError) {
      box.dataset.state = 'error';
      text.textContent = t('statusError');
    } else if (!state.status) {
      box.dataset.state = 'unknown';
      text.textContent = t('statusChecking');
    } else if (state.status.configured) {
      box.dataset.state = 'ok';
      text.textContent = t('statusOk');
    } else {
      box.dataset.state = 'off';
      text.textContent = t('statusOff');
    }

    if (state.status && !state.status.configured) {
      notice.hidden = false;
      notice.innerHTML =
        '<strong>' + esc(t('noticeOffTitle')) + '</strong>' +
        '<p>' + esc(t('noticeOffBody')) + '</p>';
    } else {
      notice.hidden = true;
      notice.innerHTML = '';
    }
  }

  /* ------------------------------------------------------------------ *
   * 验证码助手：数据加载
   * ------------------------------------------------------------------ */
  async function loadApps(force) {
    if (state.appsLoading) return;
    if (!force && state.apps !== null && !state.appsError) return;
    if (!isConfigured()) { renderPanel(); return; }
    state.appsLoading = true;
    state.appsError = null;
    if (force) { state.appsLimit = 120; }
    renderPanel();
    try {
      const d = await api('/api/pingme/apps', { method: 'POST', body: {} });
      state.apps = Array.isArray(d.apps) ? d.apps : [];
      state.appsRaw = d.raw || null;
    } catch (err) {
      state.appsLoading = false;
      if (err.status === 401) { onSessionExpired(); return; }
      state.apps = null;
      state.appsError = err.message;
      renderPanel();
      return;
    }
    state.appsLoading = false;
    renderPanel();
  }

  async function loadNumbers(force) {
    if (state.numbersLoading) return;
    if (!force && state.numbers !== null && !state.numbersError) return;
    if (!isConfigured()) { renderPanel(); return; }
    state.numbersLoading = true;
    state.numbersError = null;
    renderPanel();
    try {
      const d = await api('/api/pingme/numbers');
      state.numbers = Array.isArray(d.numbers) ? d.numbers : [];
    } catch (err) {
      state.numbersLoading = false;
      if (err.status === 401) { onSessionExpired(); return; }
      state.numbers = null;
      state.numbersError = err.message;
      renderPanel();
      return;
    }
    state.numbersLoading = false;
    renderPanel();
  }

  function currentMonthStr() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }
  function shiftMonthStr(ym, delta) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
    if (!m) return currentMonthStr();
    const d = new Date(Number(m[1]), Number(m[2]) - 1 + delta, 1);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }
  async function loadSubHistory(force) {
    if (state.subHistoryLoading) return;
    if (!isConfigured()) { renderPanel(); return; }
    if (!state.subHistoryYm) state.subHistoryYm = currentMonthStr();
    const ym = state.subHistoryYm;
    if (!force && state.subHistory && state.subHistory.ym === ym) { renderPanel(); return; }
    state.subHistoryLoading = true;
    state.subHistoryError = null;
    renderPanel();
    try {
      const d = await api('/api/pingme/sub-history?ym=' + encodeURIComponent(ym));
      if (state.subHistoryYm !== ym) { state.subHistoryLoading = false; return; }
      state.subHistory = { ym: d.ym || ym, currentYm: d.currentYm || currentMonthStr(), records: Array.isArray(d.records) ? d.records : [] };
      state.subHistoryLoading = false;
      renderPanel();
    } catch (err) {
      state.subHistoryLoading = false;
      if (err.status === 401) { onSessionExpired(); return; }
      state.subHistory = null;
      state.subHistoryError = err.message;
      renderPanel();
    }
  }

  async function loadMessages(silent) {
    if (state.messagesLoading) return;
    if (!isConfigured()) { if (!silent) renderPanel(); return; }
    if (!silent) {
      state.messagesLoading = true;
      state.messagesError = null;
      renderPanel();
    }
    try {
      const query = new URLSearchParams({ limit: '50' });
      if (state.inboxFilterNumber) query.set('to', state.inboxFilterNumber);
      const d = await api('/api/pingme/messages?' + query.toString());
      const fresh = Array.isArray(d.messages) ? d.messages : [];
      const before = (state.messages || []).map((m) => m.id).join(',');
      const after = fresh.map((m) => m.id).join(',');
      state.messages = fresh;
      state.messagesError = null;
      state.messagesLimited = !!d.limited;
      if (typeof d.balanceFen === 'number' && state.user) state.user.balanceFen = d.balanceFen;
      state.messagesLoading = false;
      if (!silent || (before !== after && state.tab === 'inbox') || !!d.limited) renderPanel();
    } catch (err) {
      state.messagesLoading = false;
      if (err.status === 401) { onSessionExpired(); return; }
      if (!silent) {
        state.messages = null;
        state.messagesLimited = err.status === 402;
        state.messagesError = err.message;
        renderPanel();
      } else if (err.status === 402 && state.tab === 'inbox') {
        state.messages = [];
        state.messagesLimited = true;
        state.messagesError = err.message;
        renderPanel();
      }
    }
  }

  // 获取号码结果下方：拉取该号码收到的短信（与「验证码记录」数据一致，仅当前号码）
  // 获取号码后后台同步一次订阅状态（复用旧号码时避免把已订阅显示成未订阅）
  async function syncLockNumberState(target) {
    try {
      const d = await api('/api/pingme/numbers');
      const list = Array.isArray(d.numbers) ? d.numbers : [];
      state.numbers = list;
      const r = state.lockResult;
      if (!r) return;
      let hit = r.id ? list.find((n) => n.id === r.id) : null;
      if (!hit && target && !r.masked) {
        const nd = normDigits(target);
        hit = list.find((n) => !n.masked && (normDigits(n.phone) === nd || (nd.length >= 6 && normDigits(n.phone).endsWith(nd.slice(-6)))));
      }
      if (!hit || hit.masked) return;
      const nowSubscribed = Number(hit.subStatus) === 1;
      const nextIdleAt = hit.idleReleaseAt || 0;
      const nextIdleText = hit.idleReleaseText || '';
      const idleChanged = (r.idleReleaseAt || 0) !== nextIdleAt || (r.idleReleaseText || '') !== nextIdleText;
      r.idleReleaseAt = nextIdleAt;
      r.idleReleaseText = nextIdleText;
      if (r.subscribed !== nowSubscribed || idleChanged) {
        r.subscribed = nowSubscribed;
        if (state.tab === 'get') renderPanel();
      }
    } catch (err) { /* 忽略：不影响获取号码与短信显示 */ }
  }

  // 余额不足时轮询号码状态：充值到账后服务端会返回完整号码，再加载短信
  async function loadLockStatus(silent) {
    const r = state.lockResult;
    if (!r || !r.id) return;
    if (state.lockStatusLoading) return;
    state.lockStatusLoading = true;
    try {
      const d = await api('/api/pingme/lock-status?id=' + encodeURIComponent(r.id));
      state.lockStatusLoading = false;
      const cur = state.lockResult;
      if (!cur || cur.id !== r.id) return;
      const wasMasked = !!cur.masked || !cur.number;
      const next = Object.assign({}, cur, {
        number: d.masked ? '' : (d.number || cur.number || ''),
        maskedNumber: d.maskedNumber || cur.maskedNumber || '',
        masked: !!d.masked,
        canReceive: d.canReceive !== false,
        smsFeeFen: d.smsFeeFen, smsFeeText: d.smsFeeText, balanceFen: d.balanceFen
      });
      if (d.idleReleaseAt !== undefined) { next.idleReleaseAt = d.idleReleaseAt; next.idleReleaseText = d.idleReleaseText || ''; }
      if (d.subscribed !== undefined) next.subscribed = !!d.subscribed;
      state.lockResult = next;
      if (typeof d.balanceFen === 'number' && state.user) state.user.balanceFen = d.balanceFen;
      const nowFunded = !next.masked && !!next.number;
      if (wasMasked && nowFunded) {
        toast(t('lockUnlocked'));
        renderHeader();
        renderPanel();
        loadLockMessages(false);
        syncLockNumberState(next.number);
      } else if (!silent) {
        renderHeader();
        renderPanel();
      }
    } catch (err) {
      state.lockStatusLoading = false;
      if (err.status === 401) { onSessionExpired(); return; }
      if (err.status === 404) {
        state.lockResult = null;
        state.lockMessages = null;
        state.lockMessagesError = '';
        if (!silent) { toast(err.message, true); renderPanel(); }
      }
    }
  }

  async function loadLockMessages(silent) {
    const r = state.lockResult;
    if (!r || !r.number) return;
    if (state.lockMessagesLoading) return;
    if (!isConfigured()) { if (!silent) renderPanel(); return; }
    const target = r.number;
    if (!silent) {
      state.lockMessagesLoading = true;
      state.lockMessagesError = '';
      renderPanel();
    }
    try {
      const query = new URLSearchParams({ limit: '20', to: target });
      const d = await api('/api/pingme/messages?' + query.toString());
      const fresh = Array.isArray(d.messages) ? d.messages : [];
      if (!state.lockResult || state.lockResult.number !== target) { state.lockMessagesLoading = false; return; }
      const before = (state.lockMessages || []).map((m) => m.id).join(',');
      const after = fresh.map((m) => m.id).join(',');
      state.lockMessages = fresh;
      state.lockMessagesError = '';
      state.lockMessagesLimited = !!d.limited;
      if (typeof d.balanceFen === 'number' && state.user) state.user.balanceFen = d.balanceFen;
      state.lockMessagesLoading = false;
      if (!silent || before !== after || !!d.limited) {
        if (state.tab === 'get' && state.lockResult && state.lockResult.number === target) renderPanel();
      }
    } catch (err) {
      state.lockMessagesLoading = false;
      if (err.status === 401) { onSessionExpired(); return; }
      state.lockMessagesError = err.message;
      if (err.status === 402) {
        state.lockMessages = [];
        if (typeof err.balanceFen === 'number') state.user.balanceFen = err.balanceFen;
      }
      if (!silent && state.tab === 'get') renderPanel();
      else if (err.status === 402 && state.tab === 'get' && state.lockResult && state.lockResult.number === target) renderPanel();
    }
  }

  async function loadBilling(force) {
    if (state.billingLoading) return;
    if (!force && state.billing) return;
    state.billingLoading = true;
    state.billingError = null;
    renderPanel();
    try {
      const [summary, ledger, orders, pay] = await Promise.all([
        api('/api/billing/summary'),
        api('/api/billing/ledger?limit=50'),
        api('/api/billing/orders'),
        api('/api/billing/pay-methods')
      ]);
      state.billing = summary;
      state.user = Object.assign({}, state.user, { balanceFen: summary.balanceFen, arrears: summary.arrears });
      state.ledger = Array.isArray(ledger.ledger) ? ledger.ledger : [];
      state.orders = Array.isArray(orders.orders) ? orders.orders : [];
      state.payMethods = Array.isArray(pay.methods) ? pay.methods : [];
      const availMethods = state.payMethods.filter((m) => m && m.available);
      if (!availMethods.some((m) => m.id === state.payMethod)) {
        const preferred = availMethods.find((m) => m.id === 'alipay') || availMethods[0];
        state.payMethod = preferred ? preferred.id : '';
      }
    } catch (err) {
      if (err.status === 401) { onSessionExpired(); return; }
      state.billingError = err.message;
    } finally {
      state.billingLoading = false;
      renderHeader();
      renderPanel();
    }
  }

  /** 静默同步订单/流水（管理员删除未完成订单后，用户端列表自动消失；不动输入框） */
  async function syncWalletSilently() {
    if (state.walletSyncing || state.billingLoading || state.tab !== 'wallet' || !state.user) return;
    if (document.activeElement && document.activeElement.id === 'rechargeAmount') return;
    state.walletSyncing = true;
    try {
      const [orders, ledger] = await Promise.all([
        api('/api/billing/orders'),
        api('/api/billing/ledger?limit=50')
      ]);
      const nextOrders = Array.isArray(orders.orders) ? orders.orders : [];
      const nextLedger = Array.isArray(ledger.ledger) ? ledger.ledger : [];
      const changed = JSON.stringify(nextOrders) !== JSON.stringify(state.orders || []) ||
        JSON.stringify(nextLedger) !== JSON.stringify(state.ledger || []);
      if (!changed) return;
      state.orders = nextOrders;
      state.ledger = nextLedger;
      if (state.payModal && state.payModal.orderId && !nextOrders.some((o) => o.id === state.payModal.orderId)) {
        stopPayTimers();
        closePayModal();
        toast(t('walletOrderGone'), true);
      }
      if (state.tab === 'wallet' && !state.payModal) renderPanel();
    } catch (err) {
      if (err.status === 401) onSessionExpired();
    } finally {
      state.walletSyncing = false;
    }
  }

  function loadTabData(tab, force) {
    const useForce = force !== false;
    if (tab === 'numbers') {
      if (!isConfigured()) { renderPanel(); return; }
      if (state.numbersView === 'history') loadSubHistory(useForce);
      else loadNumbers(useForce);
      return;
    }
    if (tab === 'inbox') {
      if (isConfigured()) loadMessages(false); else renderPanel();
      return;
    }
    if (tab === 'wallet') { loadBilling(useForce); return; }
    if (tab === 'apps' || tab === 'get') {
      if (isConfigured()) loadApps(useForce); else renderPanel();
    }
  }

  function startPolling() {
    stopPolling();
    state.pollTimer = setInterval(() => {
      if (!state.user || !isConfigured() || document.hidden) return;
      state.pollTick = (state.pollTick || 0) + 1;
      if (state.tab === 'inbox') loadMessages(true);
      else if (state.tab === 'get' && state.lockResult && state.lockResult.number) loadLockMessages(true);
      else if (state.tab === 'get' && state.lockResult && state.lockResult.id) loadLockStatus(true);
      else if (state.tab === 'wallet' && state.pollTick % 2 === 0) syncWalletSilently();
    }, 5000);
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  /* ------------------------------------------------------------------ *
   * 验证码助手：面板渲染
   * ------------------------------------------------------------------ */
  function loadingBlock() {
    return '<div class="h-state"><span class="h-loading"><span class="h-spinner"></span>' + esc(t('loading')) + '</span></div>';
  }

  function errorBlock(msg, action) {
    return '<div class="h-state is-error"><strong>' + esc(msg) + '</strong>' +
      '<button class="h-btn-ghost h-btn-sm" type="button" data-action="' + action + '">' + esc(t('retry')) + '</button></div>';
  }

  function emptyBlock(titleKey, bodyKey, action) {
    return '<div class="h-state"><strong>' + esc(t(titleKey)) + '</strong>' + (bodyKey ? esc(t(bodyKey)) : '') +
      '<div><button class="h-btn-ghost h-btn-sm" type="button" data-action="' + action + '">' + esc(t('btnRefresh')) + '</button></div></div>';
  }

  function notConfiguredBlock() {
    return '<div class="h-state"><strong>' + esc(t('statusOff')) + '</strong>' + esc(t('ncBody')) + '</div>';
  }

  function syncLockInputs() {
    const form = $('#lockForm');
    if (!form) return;
    const appEl = $('#lockApp');
    const countryEl = $('#lockCountryInput');
    const numberEl = $('#lockNumber');
    if (appEl) state.lastApp = appEl.value.trim();
    if (countryEl) {
      const v = String(countryEl.value || '');
      const cc = state.lastCountry || '';
      let isDisplay = false;
      if (cc && v) {
        const info = countryInfo(cc) || {};
        const tel = info.telCode ? ' (+' + info.telCode + ')' : '';
        const labels = [countryLabel(cc), String(info.name || '') + tel, String(COUNTRY_NAME_EN[cc] || '') + tel];
        isDisplay = labels.indexOf(v) > -1;
      }
      state.countryText = isDisplay ? '' : v;
    }
    if (numberEl) state.lastReuse = numberEl.value.trim();
  }

  /* ---------- 选好项目/国家后、获取号码前的资费预览 ---------- */
  function resolveQuoteApp(value) {
    const v = String(value || '').trim();
    if (!v) return '';
    const list = state.apps || [];
    const exact = list.find((a) => String(a.app || '').toLowerCase() === v.toLowerCase());
    if (exact) return exact.app;
    const alias = resolveAppInput(v);
    if (alias && alias !== v) return alias;
    const zhHit = list.find((a) => appZh(a.app, a.name).toLowerCase() === v.toLowerCase());
    return zhHit ? zhHit.app : v;
  }
  function quoteKeyFor(app, country) {
    return String(app || '').trim().toLowerCase() + '|' + String(country || 'US').trim().toUpperCase();
  }
  /* 后台「平台原价」给每个平台配置的备注说明（按 app 标识共享，前台选中平台后显示在国家/地区选择框下方） */
  function appNoteText(app) {
    const raw = String(app || '').trim();
    if (!raw) return '';
    const notes = state.appNotes && typeof state.appNotes === 'object' ? state.appNotes : {};
    const resolved = resolveQuoteApp(raw);
    const keys = [raw.toLowerCase()];
    if (resolved) keys.push(String(resolved).toLowerCase());
    const rawLow = raw.toLowerCase();
    for (const a of state.apps || []) {
      const key = String((a && a.app) || '').toLowerCase();
      if (!key) continue;
      const zh = appZh(a.app, a.name);
      if (rawLow === key || rawLow === String((a && a.name) || '').toLowerCase() || rawLow === String(zh || '').toLowerCase()) keys.push(key);
    }
    for (const k of keys) if (k && notes[k]) return String(notes[k]);
    return '';
  }
  function updateAppNote() {
    const el = $('#lockAppNote');
    if (!el) return;
    const app = resolveQuoteApp(state.lastApp || '');
    const country = state.lastCountry || '';
    let note = appNoteText(state.lastApp || '');
    const q = state.quote;
    if (q && q.data && q.data.appNote !== undefined && app && country && q.key === quoteKeyFor(app, country)) {
      note = String(q.data.appNote || '');
    }
    el.textContent = note;
    el.hidden = !note;
  }
  function resetQuote() {
    state.quote = null;
    state.quoteSeq = (state.quoteSeq || 0) + 1;
    if (state.quoteTimer) { clearTimeout(state.quoteTimer); state.quoteTimer = null; }
  }
  function updateQuoteDom() {
    updateAppNote();
    const box = $('#lockQuote');
    if (!box) return;
    const app = resolveQuoteApp(state.lastApp || '');
    if (!app || !isConfigured()) { box.innerHTML = ''; return; }
    const country = state.lastCountry || '';
    if (!country) {
      const txt = (state.countryText || '').trim();
      box.innerHTML = txt ? '<div class="lock-quote is-error">' + esc(t('countryNotFound')) + '</div>' : '';
      return;
    }
    const key = quoteKeyFor(app, country);
    const q = state.quote && state.quote.key === key ? state.quote : null;
    if (!q) { box.innerHTML = ''; return; }
    if (q.loading) {
      box.innerHTML = '<div class="lock-quote is-loading" role="status"><span class="h-loading"><span class="h-spinner"></span>' + esc(t('quoteLoading')) + '</span></div>';
      return;
    }
    if (q.error || !q.data) {
      box.innerHTML = '<div class="lock-quote is-error">' + esc(q.error ? q.error : t('quoteError')) + '</div>';
      return;
    }
    const d = q.data;
    const src = d.source || 'default';
    const badge = src === 'official' ? t('quoteBadgeOfficial') : (src === 'exact' ? t('quoteBadgeExact') : (src === 'app' ? t('quoteBadgeRef') : t('quoteBadgeBase')));
    const hasStd = !!(d.hasFirst || d.hasSms || d.hasSub);
    const hasOneTime = !!d.hasOneTime;
    const note = (hasOneTime && !hasStd)
      ? t('quoteNoteOneTime')
      : (src === 'official' ? t('quoteNoteOfficial') : (src === 'exact' ? t('quoteNoteExact') : (src === 'app' ? t('quoteNoteRef') : t('quoteNoteBase'))));
    const isOfficial = src === 'official' || src === 'exact';
    let rows = '';
    if (hasOneTime) {
      const range = (d.oneTimeMaxText && d.oneTimeMaxText !== d.oneTimeMinText)
        ? esc(d.oneTimeMinText || '—') + ' ~ ' + esc(d.oneTimeMaxText)
        : esc(d.oneTimeMinText || '—');
      rows += '<div class="lock-quote-item is-primary"><span>' + esc(t('quoteOneTime')) + '</span><strong>' + range + '<small>' + esc(t('quotePerSms')) + '</small></strong></div>';
    }
    if (hasStd || !hasOneTime) {
      // 一次性号码（网页端）：首条/后续/月租均为月度号码资费，不适用于一次性号码，置灰弱化
      const oneTimeMode = hasOneTime && (d.channel ? d.channel === 'web' : countryChannel(country) === 'web');
      const feeCls = 'lock-quote-item' + (hasOneTime ? (oneTimeMode ? ' is-disabled' : '') : ' is-primary');
      rows +=
        '<div class="lock-quote-item' + (hasOneTime ? '' : ' is-primary') + '"><span>' + esc(t('quoteLock')) + '</span><strong>' + esc(t('quoteFree')) + '</strong></div>' +
        '<div class="' + feeCls + '"><span>' + esc(t('quoteFirstSms')) + '</span><strong>' + esc(d.hasFirst ? (d.firstSmsText || '—') : t('quoteAfterLock')) + '</strong></div>' +
        '<div class="' + feeCls + '"><span>' + esc(t('quoteNextSms')) + '</span><strong>' + esc(d.hasSms ? (d.smsText || '—') : t('quoteAfterLock')) + (d.hasSms ? '<small>' + esc(t('quotePerSms')) + '</small>' : '') + '</strong></div>' +
        '<div class="' + feeCls + '"><span>' + esc(t('quoteSub')) + '</span><strong>' + esc(d.hasSub ? (d.subText || '—') : t('quoteAfterLock')) + (d.hasSub ? '<small>' + esc(t('quotePerMonth')) + '</small>' : '') + '</strong></div>';
    }
    box.innerHTML =
      '<div class="lock-quote">' +
        '<div class="lock-quote-head">' +
          '<span>' + esc(t('quoteTitle')) + '</span>' +
          '<span class="lock-quote-badge' + (isOfficial ? ' is-exact' : '') + '">' + esc(badge) + '</span>' +
        '</div>' +
        rows +
        '<p class="lock-quote-note">' + esc(note) + '</p>' +
      '</div>';
  }
  function ensureQuote(force) {
    const app = resolveQuoteApp(state.lastApp || '');
    const country = state.lastCountry || '';
    const key = app && country ? quoteKeyFor(app, country) : '';
    // 同一项目/国家已有报价或正在请求（含尚未触发的防抖定时器）时直接复用，不能清掉定时器，否则会一直转圈
    if (!force && app && country && state.quote && state.quote.key === key) { updateQuoteDom(); return; }
    if (state.quoteTimer) { clearTimeout(state.quoteTimer); state.quoteTimer = null; }
    if (!isConfigured() || !app || !country) { state.quote = null; updateQuoteDom(); return; }
    const seq = ++state.quoteSeq;
    state.quote = { key: key, loading: true };
    updateQuoteDom();
    state.quoteTimer = setTimeout(async () => {
      state.quoteTimer = null;
      try {
        const d = await api('/api/pingme/quote?app=' + encodeURIComponent(app) + '&countryCode=' + encodeURIComponent(country));
        if (seq !== state.quoteSeq) return;
        state.quote = { key: key, loading: false, data: d };
      } catch (err) {
        if (seq !== state.quoteSeq) return;
        if (err.status === 401) { onSessionExpired(); return; }
        state.quote = { key: key, loading: false, error: err.message };
      }
      updateQuoteDom();
    }, 180);
  }

  function renderPanel() {
    const panel = $('#helperPanel');
    if (!panel) return;
    if (!state.user) { panel.innerHTML = ''; renderDrawer(); return; }
    syncLockInputs();
    if (state.tab === 'get') { panel.innerHTML = viewGet(); ensureQuote(false); }
    else if (state.tab === 'numbers') panel.innerHTML = viewNumbers();
    else if (state.tab === 'inbox') panel.innerHTML = viewInbox();
    else if (state.tab === 'apps') { panel.innerHTML = viewApps(); renderAppsGrid(); }
    else if (state.tab === 'wallet') panel.innerHTML = viewWallet();
    else { panel.innerHTML = viewGet(); ensureQuote(false); }
    renderDrawer();
  }

  function viewLockSmsItem(m) {
    const code = m.code || '';
    const metaBits = [];
    if (m.app) metaBits.push('<span class="h-badge is-app">' + esc(appLabel(m.app) || m.app) + '</span>');
    if (m.from) metaBits.push('<span>' + esc(t('inboxFrom')) + sep() + esc(m.from) + '</span>');
    const timeText = fmtTime(m.time) || fmtTime(m.receivedAt);
    if (timeText) metaBits.push('<span>' + esc(t('inboxTime')) + sep() + esc(timeText) + '</span>');
    return '' +
      '<div class="lock-sms-item">' +
        '<div class="lock-sms-code">' +
          (code
            ? '<span class="msg-code">' + esc(code) + '</span>' +
              '<button class="copy-btn" type="button" data-action="copy" data-copy="' + esc(code) + '" aria-label="' + esc(t('copyCode')) + '" title="' + esc(t('copyCode')) + '">' + ICON_COPY + '</button>'
            : '<span class="h-badge">' + esc(t('noCode')) + '</span>') +
        '</div>' +
        '<p class="msg-text">' + esc(m.text || '') + '</p>' +
        '<div class="lock-sms-meta">' + metaBits.join('') + '</div>' +
        '<div class="lock-sms-actions">' +
          (code ? '<button class="h-btn-ghost h-btn-sm" type="button" data-action="copy" data-copy="' + esc(code) + '">' + esc(t('copyCode')) + '</button>' : '') +
          '<button class="h-btn-ghost h-btn-sm" type="button" data-action="copy" data-copy="' + esc(m.text || '') + '">' + esc(t('btnCopyText')) + '</button>' +
        '</div>' +
      '</div>';
  }

  function viewLockSms() {
    const r = state.lockResult;
    if (!r || !r.number) return '';
    let body;
    if (state.lockMessagesError) {
      body = '<div class="lock-sms-state is-error">' + esc(t('lockSmsError', { msg: state.lockMessagesError })) +
        '<div class="lock-unfunded-actions is-center">' +
        '<button class="h-btn h-btn-sm" type="button" data-action="goto-wallet">' + esc(t('btnRecharge')) + '</button>' +
        '<button class="h-btn-ghost h-btn-sm" type="button" data-action="refresh-lock-messages">' + esc(t('btnRefresh')) + '</button></div></div>';
    } else if (state.lockMessagesLoading && state.lockMessages === null) {
      body = '<div class="lock-sms-state"><span class="h-loading"><span class="h-spinner"></span>' + esc(t('lockSmsLoading')) + '</span></div>';
    } else if (!state.lockMessages || !state.lockMessages.length) {
      body = '<div class="lock-sms-state">' + esc(t('lockSmsEmpty')) + '</div>';
    } else {
      body = '<div class="lock-sms-list">' + state.lockMessages.map(viewLockSmsItem).join('') + '</div>' +
        (state.lockMessagesLimited
          ? '<div class="lock-sms-state is-warn">' + esc(t('smsLimitedTip')) +
            '<div class="lock-unfunded-actions is-center"><button class="h-btn h-btn-sm" type="button" data-action="goto-wallet">' + esc(t('btnRecharge')) + '</button></div></div>'
          : '');
    }
    return '<div class="lock-sms">' +
      '<div class="lock-sms-head">' +
        '<span>' + esc(t('lockSmsTitle')) + '</span>' +
        '<button class="h-btn-ghost h-btn-sm" type="button" data-action="refresh-lock-messages">' + ICON_REFRESH + '<span>' + esc(t('smsRefresh')) + '</span></button>' +
      '</div>' +
      body +
      '<div class="lock-sms-foot">' +
        '<button class="h-btn-ghost h-btn-sm" type="button" data-action="new-lock-number">' + esc(t('btnNewNumber')) + '</button>' +
      '</div>' +
    '</div>';
  }

  function reuseFieldHtml(webCountry) {
    return webCountry
      ? '<div class="h-field"><label>' + esc(t('labelReuse')) + '</label><span class="h-hint">' + esc(t('reuseWebHint')) + '</span></div>'
      : '<div class="h-field">' +
          '<label for="lockNumber">' + esc(t('labelReuse')) + '</label>' +
          '<input id="lockNumber" name="number" type="text" inputmode="numeric" maxlength="32" autocomplete="off" placeholder="' + esc(t('phReuse')) + '" value="' + esc(state.lastReuse) + '">' +
          '<span class="h-hint">' + esc(t('reuseHint')) + '</span>' +
        '</div>';
  }
  function refreshReuseSlot() {
    const slot = $('#reuseSlot');
    if (!slot) return;
    const cc = state.lastCountry || '';
    slot.innerHTML = cc ? reuseFieldHtml(countryChannel(cc) === 'web') : '';
  }

  function viewGet() {
    let resultHtml = '';
    if (state.lockError) {
      resultHtml += '<div class="h-error show" style="margin-top:16px" role="alert">' + esc(state.lockError) + '</div>';
    }
    if (state.lockResult) {
      const r = state.lockResult;
      const masked = !!r.masked || !r.number;
      const isOneTime = !masked && (!!r.oneTime || Number(r.numberType) === 2 || r.canSub === false);
      let meta = '<span>' + esc(t('lockAppLabel')) + sep() + '<strong>' + esc(appLabel(r.app) || r.app) + (appLabel(r.app) && appLabel(r.app) !== r.app ? ' · ' + esc(r.app) : '') + '</strong></span>';
      if (r.countryCode) {
        meta += '<span>' + esc(t('dwCountry')) + sep() + '<strong>' + esc(countryLabel(r.countryCode)) + '</strong></span>';
      }
      if (isOneTime) {
        meta += '<span class="h-badge">' + esc(t('lockOneTimeBadge')) + '</span>';
      }
      if (!masked && Number(r.lockFeeFen) > 0 && r.lockFeeText) {
        meta += '<span>' + esc(t('lockPrice')) + sep() + '<strong>' + esc(r.lockFeeText) + '</strong></span>';
      }
      if (!masked && r.firstSmsFeeText) {
        meta += '<span>' + esc(t('quoteFirstSms')) + sep() + '<strong>' + esc(r.firstSmsFeeText) + '</strong></span>';
      }
      if (!masked && r.smsFeeText) {
        meta += '<span>' + esc(t('quoteNextSms')) + sep() + '<strong>' + esc(r.smsFeeText) + ' ' + esc(t('quotePerSms')) + '</strong></span>';
      }
      if (!masked && !isOneTime && r.subFeeText) {
        meta += '<span>' + esc(t('walletPriceSub')) + sep() + '<strong>' + esc(r.subFeeText) + ' ' + esc(t('quotePerMonth')) + '</strong></span>';
      }
      const idleTip = !r.subscribed && r.idleReleaseText ? t('idleReleaseTip', { time: r.idleReleaseText }) : '';
      if (masked) {
        const feeText = r.firstSmsFeeText || r.smsFeeText || (state.status && state.status.prices && (state.status.prices.firstSmsText || state.status.prices.smsText)) || '';
        const balText = '¥' + (Number(r.balanceFen || 0) / 100).toFixed(2);
        resultHtml +=
          '<div class="lock-result is-unfunded">' +
            '<div class="lock-result-main">' +
              '<div class="lock-number is-masked">' + phoneHtml(r.maskedNumber || '') + '</div>' +
              '<div class="lock-meta">' + meta + '</div>' +
            '</div>' +
            '<div class="lock-result-actions">' +
              '<button class="h-btn h-btn-sm" type="button" data-action="goto-wallet">' + esc(t('btnRecharge')) + '</button>' +
              '<button class="h-btn-ghost h-btn-sm" type="button" data-action="refresh-lock-status">' + esc(t('btnRefreshStatus')) + '</button>' +
              '<button class="h-btn-ghost h-btn-sm" type="button" data-action="goto-numbers">' + esc(t('btnGoNumbers')) + '</button>' +
            '</div>' +
            '<p class="lock-tip is-warn">' + esc(t('lockMaskedTip', { fee: feeText, balance: balText })) + '</p>' +
            (idleTip ? '<p class="lock-tip">' + esc(idleTip) + '</p>' : '') +
          '</div>';
      } else {
        const subCtrl = r.subscribed
          ? '<span class="h-badge is-on">' + esc(t('lockSubscribed')) + '</span>'
          : (isOneTime
            ? '<span class="h-badge">' + esc(t('lockOneTimeBadge')) + '</span>'
            : '<button class="h-btn h-btn-sm" type="button" data-action="sub" data-app="' + esc(r.app) + '" data-number="' + esc(r.number) + '">' + esc(t('btnSubKeep')) + '</button>');
        resultHtml +=
          '<div class="lock-result">' +
            '<div class="lock-result-main">' +
              '<div class="lock-number">' + phoneHtml(r.number) +
                '<button class="copy-btn" type="button" data-action="copy" data-copy="' + esc(r.number) + '" aria-label="' + esc(t('btnCopy')) + '" title="' + esc(t('btnCopy')) + '">' + ICON_COPY + '</button>' +
              '</div>' +
              '<div class="lock-meta">' + meta + '</div>' +
            '</div>' +
            '<div class="lock-result-actions">' +
              subCtrl +
              '<button class="h-btn-ghost h-btn-sm" type="button" data-action="goto-numbers">' + esc(t('btnGoNumbers')) + '</button>' +
            '</div>' +
            '<p class="lock-tip">' + esc(isOneTime ? t('oneTimeHint') : t('lockTip')) + '</p>' +
            (idleTip ? '<p class="lock-tip is-warn">' + esc(idleTip) + '</p>' : '') +
            viewLockSms() +
          '</div>';
      }
    }

    const activeCountry = state.lastCountry || '';
    const webCountry = activeCountry ? countryChannel(activeCountry) === 'web' : false;
    const countryText = state.countryText !== '' && state.countryText !== null && state.countryText !== undefined
      ? state.countryText
      : countryLabel(activeCountry || 'US');
    const countryInvalid = !!(String(countryText || '').trim() && !activeCountry);
    const appNote = appNoteText(state.lastApp);
    const appField =
      '<div class="h-field">' +
        '<label for="lockApp">' + esc(t('labelApp')) + '</label>' +
        '<div class="h-combo' + (state.appOpen ? ' is-open' : '') + '" id="appCombo">' +
          '<input id="lockApp" name="app" type="text" maxlength="64" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="' + (state.appOpen ? 'true' : 'false') + '" aria-controls="appMenu" placeholder="' + esc(t('phApp')) + '" value="' + esc(appInputLabel(state.lastApp)) + '" required>' +
          '<button class="h-combo-toggle" id="appComboToggle" type="button" tabindex="-1" data-action="app-toggle" aria-label="' + esc(t('labelApp')) + '">' + ICON_CHEVRON + '</button>' +
          '<div class="h-combo-menu" id="appMenu" role="listbox" aria-label="' + esc(t('labelApp')) + '"' + (state.appOpen ? '' : ' hidden') + '>' +
            (state.appOpen ? appMenuHtml('', state.lastApp) : '') +
          '</div>' +
        '</div>' +
        '<span class="h-hint">' + esc(t('appHint')) + '</span>' +
      '</div>';
    const countryField =
      '<div class="h-field">' +
        '<label for="lockCountryInput">' + esc(t('labelCountry')) + '</label>' +
        '<div class="h-combo' + (state.countryOpen ? ' is-open' : '') + (countryInvalid ? ' is-invalid' : '') + '" id="countryCombo">' +
          '<input id="lockCountryInput" name="countryText" type="text" maxlength="32" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="' + (state.countryOpen ? 'true' : 'false') + '" aria-controls="countryMenu" placeholder="' + esc(t('countryPlaceholder')) + '" value="' + esc(countryText) + '">' +
          '<button class="h-combo-toggle" id="countryComboToggle" type="button" tabindex="-1" data-action="country-toggle" aria-label="' + esc(t('countryToggle')) + '">' + ICON_CHEVRON + '</button>' +
          '<div class="h-combo-menu" id="countryMenu" role="listbox" aria-label="' + esc(t('labelCountry')) + '"' + (state.countryOpen ? '' : ' hidden') + '>' +
            countryMenuHtml(state.countryOpen ? countryFilterText() : '', activeCountry) +
          '</div>' +
        '</div>' +
        '<div class="h-app-note" id="lockAppNote"' + (appNote ? '' : ' hidden') + '>' + esc(appNote) + '</div>' +
      '</div>';

    return '' +
      '<p class="h-panel-desc">' + esc(t('getDesc')) + '</p>' +
      '<form class="lock-form" id="lockForm" novalidate>' +
        appField +
        countryField +
        '<div id="reuseSlot" class="h-field-slot">' + (activeCountry ? reuseFieldHtml(webCountry) : '') + '</div>' +
        '<button class="h-btn h-submit" id="lockSubmit" type="submit"' + (state.lockBusy ? ' disabled' : '') + '>' + esc(state.lockBusy ? t('btnLocking') : t('btnLock')) + '</button>' +
      '</form>' +
      '<div id="lockQuote" class="lock-quote-slot" aria-live="polite"></div>' +
      '<div id="lockResultSlot">' + resultHtml + '</div>';
  }

  function viewNumbers() {
    if (state.status && !state.status.configured) return notConfiguredBlock();
    const view = state.numbersView === 'history' ? 'history' : 'numbers';
    const tabs =
      '<div class="h-subtabs" role="tablist">' +
        '<button class="h-subtab' + (view === 'numbers' ? ' is-active' : '') + '" type="button" role="tab" aria-selected="' + (view === 'numbers' ? 'true' : 'false') + '" data-action="numbers-view" data-view="numbers">' + esc(t('numbersTabNumbers')) + '</button>' +
        '<button class="h-subtab' + (view === 'history' ? ' is-active' : '') + '" type="button" role="tab" aria-selected="' + (view === 'history' ? 'true' : 'false') + '" data-action="numbers-view" data-view="history">' + esc(t('numbersTabHistory')) + '</button>' +
      '</div>';
    return tabs + (view === 'history' ? viewNumberHistory() : viewNumberList());
  }

  function viewNumberList() {
    const toolbar =
      '<div class="h-toolbar">' +
        '<p class="h-panel-desc">' + esc(t('numbersDesc')) + '</p>' +
        '<button class="h-btn-ghost h-btn-sm" type="button" data-action="refresh-numbers">' + ICON_REFRESH + '<span>' + esc(t('btnRefresh')) + '</span></button>' +
      '</div>';
    let body;
    if (state.numbersLoading && state.numbers === null) body = loadingBlock();
    else if (state.numbersError) body = errorBlock(state.numbersError, 'refresh-numbers');
    else if (!state.numbers || !state.numbers.length) body = emptyBlock('numbersEmptyTitle', 'numbersEmptyBody', 'refresh-numbers');
    else body = '<div class="h-list">' + state.numbers.map(viewNumberItem).join('') + '</div>';
    return toolbar + body;
  }

  function viewHistoryItem(r) {
    const phone = String(r.phone || '');
    const app = String(r.app || '');
    const name = String(r.name || app || '');
    const label = appZh(app, name || app);
    const isDel = Number(r.type) === 100;
    const typeLabel = Number(r.type) === 1 ? t('historyTypeSub') : (isDel ? t('historyTypeDel') : (r.typeText || ''));
    const meta = [];
    meta.push('<span class="h-badge is-app">' + esc(label) + (app && label !== app ? ' · ' + esc(app) : '') + '</span>');
    meta.push('<span class="h-badge' + (isDel ? ' is-del' : ' is-on') + '">' + esc(typeLabel) + '</span>');
    if (r.date) meta.push('<span>' + esc(t('historyDate')) + sep() + esc(r.date) + '</span>');
    if (isDel && r.expireDate) meta.push('<span>' + esc(t('historyExpire')) + sep() + esc(r.expireDate) + '</span>');
    let action = '';
    if (r.canRestore) {
      const busy = state.restoreBusy === phone;
      action = '<button class="h-btn h-btn-sm" type="button" data-action="restore-number" data-id="' + esc(r.id) + '" data-phone="' + esc(phone) + '"' + (busy ? ' disabled' : '') + '>' + esc(busy ? t('historyRestoring') : t('historyRestore')) + '</button>';
    } else if (r.active) {
      action = '<span class="h-badge is-on">' + esc(t('historyStatusActive')) + '</span>';
    } else if (r.activeOther) {
      action = '<span class="h-badge">' + esc(t('historyStatusTaken')) + '</span>';
    } else if (r.expired) {
      action = '<span class="h-badge">' + esc(t('historyStatusExpired')) + '</span>';
    }
    return '' +
      '<div class="h-item h-history-item">' +
        '<div class="h-item-main">' +
          '<div class="h-item-phone">' + phoneHtml(phone) + '</div>' +
          '<div class="h-item-meta">' + meta.join('') + '</div>' +
        '</div>' +
        (action ? '<div class="h-item-actions">' + action + '</div>' : '') +
      '</div>';
  }

  function viewNumberHistory() {
    const ym = state.subHistoryYm || currentMonthStr();
    const cur = currentMonthStr();
    const canNext = ym < cur;
    const toolbar =
      '<div class="h-toolbar">' +
        '<p class="h-panel-desc">' + esc(t('historyDesc')) + '</p>' +
        '<button class="h-btn-ghost h-btn-sm" type="button" data-action="refresh-history">' + ICON_REFRESH + '<span>' + esc(t('btnRefresh')) + '</span></button>' +
      '</div>' +
      '<div class="h-monthbar">' +
        '<button class="h-btn-ghost h-btn-sm" type="button" data-action="history-prev" aria-label="' + esc(t('historyPrevMonth')) + '">‹</button>' +
        '<span class="h-month-label">' + esc(ym) + '</span>' +
        '<button class="h-btn-ghost h-btn-sm" type="button" data-action="history-next" aria-label="' + esc(t('historyNextMonth')) + '"' + (canNext ? '' : ' disabled') + '>›</button>' +
      '</div>';
    let body;
    const hist = state.subHistory && state.subHistory.ym === ym ? state.subHistory : null;
    if (state.subHistoryLoading && !hist) body = loadingBlock();
    else if (state.subHistoryError) body = errorBlock(state.subHistoryError, 'refresh-history');
    else if (!hist || !hist.records.length) body = emptyBlock('historyEmptyTitle', 'historyEmptyBody', 'refresh-history');
    else body = '<div class="h-list">' + hist.records.map(viewHistoryItem).join('') + '</div>';
    return toolbar + body;
  }

  function viewNumberItem(n) {
    const masked = !!n.masked;
    const phone = String(n.phone || '');
    const app = String(n.app || '');
    const name = String(n.name || app || '');
    const label = appZh(app, name || app);
    const subscribed = !masked && Number(n.subStatus) === 1;
    const oneTime = !masked && (!!n.oneTime || n.canSub === false || (n.channel === 'web' && Number(n.numberType) === 2));
    const key = numberKey(n);

    const meta = [];
    meta.push('<span class="h-badge is-app">' + esc(label) + (app && label !== app ? ' · ' + esc(app) : '') + '</span>');
    if (n.countryCode) {
      meta.push('<span>' + esc(t('metaCountry')) + sep() + esc(countryShortName(n.countryCode)) + '</span>');
    }
    if (!masked) {
      if (oneTime) meta.push('<span class="h-badge">' + esc(t('metaOneTime')) + '</span>');
      else meta.push('<span class="h-badge' + (subscribed ? ' is-on' : '') + '">' + esc(subscribed ? t('subOn') : t('subOff')) + '</span>');
      if (subscribed) {
        if (n.nextPaymentDate) meta.push('<span>' + esc(t('metaExpiry')) + sep() + esc(n.nextPaymentDate) + '</span>');
      } else {
        const idleText = n.idleReleaseText || '';
        const exp = n.expireDate || n.expireText || n.expireAt || '';
        if (idleText) meta.push('<span>' + esc(t('metaIdleRelease')) + sep() + esc(idleText) + '</span>');
        else if (!oneTime && exp) meta.push('<span>' + esc(t('metaExpireDate')) + sep() + esc(exp) + '</span>');
      }
      const rent = oneTime ? '' : (n.subFeeText || (subscribed ? (n.monthRent || n.subRent) : n.subRent));
      if (rent) meta.push('<span>' + esc(t('metaRent')) + sep() + esc(rent) + '</span>');
      const rateText = n.smsFeeText || n.codeRate;
      if (rateText) meta.push('<span>' + esc(t('metaRate')) + sep() + esc(rateText) + '</span>');
    }

    return '' +
      '<div class="h-item' + (masked ? ' is-masked' : '') + '" role="button" tabindex="0" data-action="open-number" data-key="' + esc(key) + '">' +
        '<div class="h-item-main">' +
          '<div class="h-item-phone">' + phoneHtml(phone) +
            (masked ? '' : '<button class="copy-btn" type="button" data-action="copy" data-copy="' + esc(phone) + '" aria-label="' + esc(t('btnCopy')) + '" title="' + esc(t('btnCopy')) + '">' + ICON_COPY + '</button>') +
          '</div>' +
          (masked ? '<div class="h-item-warn">' + esc(t('numberMaskedHint')) + '</div>' : '') +
          '<div class="h-item-meta">' + meta.join('') + '</div>' +
        '</div>' +
        '<div class="h-item-actions">' +
          (masked
            ? '<button class="h-btn h-btn-sm" type="button" data-action="goto-wallet">' + esc(t('btnRecharge')) + '</button>'
            : '<button class="h-btn h-btn-sm" type="button" data-action="receive" data-number="' + esc(phone) + '">' + esc(t('btnReceive')) + '</button>') +
        '</div>' +
      '</div>';
  }

  /* ---------- 号码详情侧边抽屉（点击号码弹出：详情 / 接收验证码 / 取消订阅） ---------- */
  function renderDrawer() {
    const overlay = $('#numberDrawer');
    if (!overlay) return;
    if (!state.user || !state.selectedKey) {
      if (!overlay.hidden) closeDrawer(true);
      return;
    }
    const n = findNumber(state.selectedKey);
    if (!n) {
      if (overlay.classList.contains('open') || !overlay.hidden) closeDrawer(true);
      return;
    }
    const masked = !!n.masked;
    const phone = String(n.phone || '');
    const app = String(n.app || '');
    const name = String(n.name || app || '');
    const label = appZh(app, name || app);
    const subscribed = !masked && Number(n.subStatus) === 1;
    const oneTime = !masked && (!!n.oneTime || n.canSub === false || (n.channel === 'web' && Number(n.numberType) === 2));
    const canSub = !masked && !oneTime;
    const busy = state.busyAction === numberKey(n);
    const rent = n.subFeeText || (subscribed ? (n.monthRent || n.subRent) : n.subRent);
    const idleReleaseText = !subscribed ? (n.idleReleaseText || '') : '';
    const idleHint = idleReleaseText ? t('idleReleaseTip', { time: idleReleaseText }) : '';
    const expireText = n.expireDate || n.expireText || n.expiredDate || n.expireAt || idleReleaseText || '';
    const nextChargeText = subscribed ? (n.nextPaymentDate || '') : '';
    const note = numberNotes[phone] || '';
    const appText = label + (app && label !== app ? ' (' + app + ')' : '');

    overlay.innerHTML =
      '<aside class="drawer" role="dialog" aria-modal="true" aria-label="' + esc(t('drawerTitle')) + '">' +
        '<div class="drawer-head">' +
          '<div class="drawer-avatar" aria-hidden="true">' + esc((name || 'J').charAt(0).toUpperCase()) + '</div>' +
          '<div class="drawer-head-main">' +
            '<div class="drawer-phone">' + phoneHtml(phone) +
              (masked ? '' : '<button class="copy-btn" type="button" data-action="copy" data-copy="' + esc(phone) + '" aria-label="' + esc(t('btnCopy')) + '" title="' + esc(t('btnCopy')) + '">' + ICON_COPY + '</button>') +
            '</div>' +
            '<div class="drawer-sub">' + esc(appText) + '</div>' +
          '</div>' +
          '<button class="drawer-close" type="button" data-action="close-drawer" aria-label="' + esc(t('close')) + '" title="' + esc(t('close')) + '">' + ICON_CLOSE + '</button>' +
        '</div>' +
        '<div class="drawer-body">' +
          '<div class="drawer-field"><label>' + esc(t('dwApp')) + '</label><div class="val">' + esc(appText) + '</div></div>' +
          (masked ? '' :
            (n.countryCode || n.channel
              ? '<div class="drawer-field"><label>' + esc(t('dwCountry')) + '</label><div class="val">' + esc(n.countryCode ? countryLabel(n.countryCode) : '') + '</div></div>' +
                '<div class="drawer-field"><label>' + esc(t('dwType')) + '</label><div class="val">' + esc(oneTime ? t('dwTypeOneTime') : t('dwTypeMonthly')) + '</div></div>'
              : '') +
            (oneTime ? '' :
              '<div class="drawer-field"><label>' + esc(t('dwNextCharge')) + '</label><div class="val">' + esc(nextChargeText || t('dwNoValue')) + '</div></div>' +
              '<div class="drawer-field"><label>' + esc(t('dwExpire')) + '</label><div class="val">' + esc(expireText || t('dwNoValue')) + '</div></div>' +
              '<div class="drawer-field"><label>' + esc(t('dwRent')) + '</label><div class="val">' + esc(rent || t('dwNoValue')) + '</div></div>')) +
          '<div class="drawer-field"><label for="drawerNote">' + esc(t('dwNote')) + '</label>' +
            '<input id="drawerNote" data-phone="' + esc(phone) + '" type="text" maxlength="120" autocomplete="off" placeholder="' + esc(t('dwNotePh')) + '" value="' + esc(note) + '">' +
          '</div>' +
          (masked
            ? '<p class="drawer-hint is-warn">' + esc(t('numberMaskedHint')) + '</p>'
            : (oneTime
              ? '<p class="drawer-hint">' + esc(t('oneTimeHint')) + '</p>' + (idleHint ? '<p class="drawer-hint is-warn">' + esc(idleHint) + '</p>' : '')
              : '<p class="drawer-hint' + (subscribed ? '' : ' is-warn') + '">' + esc(subscribed ? t('dwAutoRenew') : (idleHint || (expireText ? t('dwUnsubKeep', { date: expireText }) : t('dwNotSub')))) + '</p>') +
              '<p class="drawer-hint">' + esc(t('dwNoteHint')) + '</p>') +
        '</div>' +
        '<div class="drawer-foot">' +
          (masked
            ? '<button class="h-btn" type="button" data-action="goto-wallet">' + esc(t('btnRecharge')) + '</button>'
            : '<button class="h-btn" type="button" data-action="receive" data-number="' + esc(phone) + '">' + esc(t('btnReceive')) + '</button>' +
              (subscribed
                ? '<button class="drawer-btn-danger" type="button" data-action="unsub" data-app="' + esc(app) + '" data-number="' + esc(phone) + '"' + (busy ? ' disabled' : '') + '>' + esc(t('dwUnsub')) + '</button>'
                : (canSub
                  ? '<button class="h-btn-ghost" type="button" data-action="sub" data-app="' + esc(app) + '" data-number="' + esc(phone) + '"' + (busy ? ' disabled' : '') + '>' + esc(t('dwSub')) + '</button>'
                  : '<span class="h-badge">' + esc(t('lockOneTimeBadge')) + '</span>'))) +
        '</div>' +
      '</aside>';
  }

  function openDrawer(key) {
    const n = findNumber(key);
    const overlay = $('#numberDrawer');
    if (!n || !overlay) return;
    state.selectedKey = key;
    overlay.hidden = false;
    renderDrawer();
    void overlay.offsetWidth;
    overlay.classList.add('open');
    document.body.style.overflow = 'hidden';
    const closeBtn = overlay.querySelector('.drawer-close');
    if (closeBtn) closeBtn.focus();
  }

  function closeDrawer(immediate) {
    const overlay = $('#numberDrawer');
    state.selectedKey = null;
    if (!overlay || overlay.hidden) return;
    overlay.classList.remove('open');
    if (document.body.style.overflow === 'hidden') document.body.style.overflow = '';
    if (immediate) {
      overlay.hidden = true;
      overlay.innerHTML = '';
      return;
    }
    setTimeout(() => {
      if (!overlay.classList.contains('open')) {
        overlay.hidden = true;
        overlay.innerHTML = '';
      }
    }, 300);
  }

  function openInboxFor(number) {
    state.inboxFilterNumber = number || '';
    state.messages = null;
    state.messagesError = null;
    closeDrawer(true);
    switchTab('inbox');
  }

  function viewInbox() {
    if (state.status && !state.status.configured) return notConfiguredBlock();
    const toolbar =
      '<div class="h-toolbar">' +
        '<button class="h-btn-ghost h-btn-sm" type="button" data-action="refresh-inbox">' + ICON_REFRESH + '<span>' + esc(t('btnRefresh')) + '</span></button>' +
      '</div>';
    const filterChip = state.inboxFilterNumber
      ? '<div class="h-filter"><span>' + esc(t('inboxFilter', { number: phoneText(state.inboxFilterNumber) })) + '</span>' +
        '<button type="button" data-action="clear-inbox-filter">' + esc(t('clearFilter')) + '</button></div>'
      : '';
    let body;
    const rechargeHint = state.messagesLimited
      ? '<div class="lock-unfunded-actions is-center"><button class="h-btn h-btn-sm" type="button" data-action="goto-wallet">' + esc(t('btnRecharge')) + '</button></div>'
      : '';
    if (state.messagesError) body = errorBlock(state.messagesError, 'refresh-inbox') + rechargeHint;
    else if (state.messagesLoading && state.messages === null) body = loadingBlock();
    else if (!state.messages || !state.messages.length) body = emptyBlock('inboxEmptyTitle', '', 'refresh-inbox');
    else body = '<div class="h-list h-list-scroll">' + state.messages.map(viewMessageItem).join('') + '</div>' + rechargeHint;
    return toolbar + filterChip + body;
  }

  function viewMessageItem(m) {
    const code = m.code || '';
    const metaBits = [];
    if (m.app) metaBits.push('<span class="h-badge is-app">' + esc(appLabel(m.app) || m.app) + '</span>');
    if (m.from) metaBits.push('<span>' + esc(t('inboxFrom')) + sep() + esc(m.from) + '</span>');
    if (m.to) metaBits.push('<span>' + esc(t('inboxTo')) + sep() + phoneHtml(m.to) + '</span>');
    const timeText = fmtTime(m.time) || fmtTime(m.receivedAt);
    if (timeText) metaBits.push('<span>' + esc(t('inboxTime')) + sep() + esc(timeText) + '</span>');

    const head = code
      ? '<div class="h-item-phone"><span class="msg-code">' + esc(code) + '</span>' +
          '<button class="copy-btn" type="button" data-action="copy" data-copy="' + esc(code) + '" aria-label="' + esc(t('copyCode')) + '" title="' + esc(t('copyCode')) + '">' + ICON_COPY + '</button>' +
        '</div>'
      : '<div class="h-item-phone"><span class="h-badge">' + esc(t('noCode')) + '</span></div>';

    return '' +
      '<div class="h-item">' +
        '<div class="h-item-main">' +
          head +
          '<p class="msg-text">' + esc(m.text) + '</p>' +
          '<div class="h-item-meta">' + metaBits.join('') + '</div>' +
        '</div>' +
        '<div class="h-item-actions">' +
          (code ? '<button class="h-btn-ghost h-btn-sm" type="button" data-action="copy" data-copy="' + esc(code) + '">' + esc(t('copyCode')) + '</button>' : '') +
          '<button class="h-btn-ghost h-btn-sm" type="button" data-action="copy" data-copy="' + esc(m.text) + '">' + esc(t('copyText')) + '</button>' +
        '</div>' +
      '</div>';
  }

  function appsFiltered() {
    const q = String(state.appsQuery || '').trim().toLowerCase();
    const all = state.apps || [];
    if (!q) return all;
    return all.filter((a) => appSearchText(a).indexOf(q) !== -1);
  }

  function renderAppsGrid() {
    const wrap = $('#appsGrid');
    if (!wrap) return;
    const all = state.apps || [];
    const list = appsFiltered();
    const limit = Math.max(120, state.appsLimit || 120);
    const shown = list.slice(0, limit);
    wrap.innerHTML = shown.length
      ? shown.map((a) => {
          const zh = appZh(a.app, a.name);
          const changed = zh !== a.name;
          const sub = changed ? a.app + ' · ' + a.name : a.app;
          return '<div class="app-card">' +
            '<div>' +
              '<div class="app-name" title="' + esc(zh) + '">' + esc(zh) + '</div>' +
              '<div class="app-key" title="' + esc(sub) + '">' + esc(sub) + '</div>' +
            '</div>' +
            '<button class="h-btn h-btn-sm" type="button" data-action="use-app" data-app="' + esc(a.app) + '">' + esc(t('btnUseApp')) + '</button>' +
          '</div>';
        }).join('')
      : '<div class="h-state" style="grid-column:1/-1"><strong>' + esc(t('appsSearchEmpty')) + '</strong></div>';
    const count = $('#appsCount');
    if (count) {
      count.textContent = state.appsQuery
        ? t('appsMatch', { n: list.length })
        : t('appsCount', { total: all.length, shown: shown.length });
    }
    const more = $('#appsMore');
    if (more) {
      more.innerHTML = list.length > shown.length
        ? '<button class="h-btn-ghost h-btn-sm" type="button" data-action="more-apps">' + esc(t('btnMoreApps')) + '（' + (list.length - shown.length) + '）</button>'
        : '';
    }
  }

  function viewApps() {
    if (state.status && !state.status.configured) return notConfiguredBlock();
    const toolbar =
      '<div class="h-toolbar">' +
        '<button class="h-btn-ghost h-btn-sm" type="button" data-action="refresh-apps">' + ICON_REFRESH + '<span>' + esc(t('btnRefresh')) + '</span></button>' +
      '</div>';
    let body;
    if (state.appsError) body = errorBlock(state.appsError, 'refresh-apps');
    else if (state.appsLoading && state.apps === null) body = loadingBlock();
    else if (!state.apps || !state.apps.length) {
      body = emptyBlock('appsEmptyTitle', 'appsEmptyBody', 'refresh-apps');
      if (state.appsRaw) {
        body += '<details class="h-details"><summary>' + esc(t('rawFallback')) + '</summary><pre>' + esc(JSON.stringify(state.appsRaw, null, 2)) + '</pre></details>';
      }
    } else {
      body =
        '<div class="apps-search-row">' +
          '<input id="appsSearch" class="apps-search" type="search" autocomplete="off" placeholder="' + esc(t('appsSearchPh')) + '" value="' + esc(state.appsQuery || '') + '" aria-label="' + esc(t('appsSearchPh')) + '">' +
          '<span class="apps-count" id="appsCount"></span>' +
        '</div>' +
        '<div class="apps-grid apps-grid-scroll" id="appsGrid"></div>' +
        '<div class="apps-more" id="appsMore"></div>';
    }
    return toolbar + body;
  }

  function rcSelectedYuan() {
    if (state.rcPreset !== null) return Number(state.rcPreset);
    const v = Number(String(state.rcCustom || '').trim());
    return Number.isFinite(v) ? v : 0;
  }

  function rcSubmitLabel() {
    const y = rcSelectedYuan();
    const amount = y > 0 ? '¥' + (Math.round(y * 100) / 100).toFixed(2) : '—';
    return t('walletRechargeNow', { amount: amount });
  }

  function syncRechargeUI() {
    $$('.rc-amt').forEach((b) => {
      b.classList.toggle('is-active', state.rcPreset !== null && Number(b.dataset.amount) === Number(state.rcPreset));
    });
    const custom = $('.rc-custom');
    if (custom) custom.classList.toggle('is-active', state.rcPreset === null);
    const btn = $('#rechargeSubmit');
    if (btn) btn.textContent = rcSubmitLabel();
  }

  function isCryptoMethodId(id) {
    return id === 'trx' || id === 'usdt_trc20' || id === 'usdt_bep20';
  }
  function cryptoMethodLabel(id) {
    if (id === 'trx') return t('walletMethodTrx');
    if (id === 'usdt_trc20') return t('walletMethodUsdtTrc20');
    if (id === 'usdt_bep20') return t('walletMethodUsdtBep20');
    return id || t('payCryptoTitle');
  }
  function cryptoMethodNote(id) {
    if (id === 'trx') return t('walletMethodTrxNote');
    if (id === 'usdt_trc20') return t('walletMethodUsdtTrc20Note');
    if (id === 'usdt_bep20') return t('walletMethodUsdtBep20Note');
    return '';
  }

  function viewWallet() {
    if (state.billingError) return errorBlock(state.billingError, 'refresh-billing');
    if (state.billingLoading && !state.billing) return loadingBlock();
    const b = state.billing || {};
    const prices = b.prices || {};
    const usage = b.usage || {};
    const quota = b.quota || {};
    const card =
      '<div class="wallet-card">' +
        '<div class="wallet-balance">' + esc(b.balanceText || '¥0.00') + '</div>' +
        '<div class="wallet-sub">' + esc(t('walletBalance')) +
          (b.arrears ? ' · <strong style="color:#ffb4a6">' + esc(t('walletArrears')) + '</strong>' : '') + '</div>' +
        '<div class="wallet-grid">' +
          '<div class="wallet-metric"><strong>' + esc(prices.lockText || '—') + '</strong><span>' + esc(t('walletPriceLock')) + '</span></div>' +
          '<div class="wallet-metric"><strong>' + esc(usage.lockedToday || 0) + '/' + esc(quota.dailyLock || '∞') + '</strong><span>' + esc(t('walletLockedToday')) + '</span></div>' +
          '<div class="wallet-metric"><strong>' + esc(usage.activeNumbers || 0) + '/' + esc(quota.maxNumbers || '∞') + '</strong><span>' + esc(t('walletActiveNumbers')) + '</span></div>' +
        '</div>' +
      '</div>';
    const methods = (state.payMethods || []).filter((m) => m && m.id !== 'manual');
    const hasAvail = methods.some((m) => m.available);
    const methodTiles = methods.map((m) => {
      const avail = !!m.available;
      const on = avail && state.payMethod === m.id;
      const cryptoM = isCryptoMethodId(m.id);
      const label = m.id === 'alipay' ? t('walletMethodAlipay') : (cryptoM ? cryptoMethodLabel(m.id) : (m.name || m.id));
      const note = !avail
        ? (m.note || t('walletMethodUnavailable'))
        : (m.id === 'alipay' ? t('walletMethodAlipayNote') : (cryptoM ? cryptoMethodNote(m.id) : ''));
      const ic = m.id === 'alipay'
        ? '<span class="rc-method-ic is-alipay" aria-hidden="true">支</span>'
        : (cryptoM
          ? '<span class="rc-method-ic is-crypto is-' + esc(m.id) + '" aria-hidden="true">' + (m.id === 'trx' ? 'T' : '₮') + '</span>'
          : '<span class="rc-method-ic is-manual" aria-hidden="true">' + ICON_WALLET + '</span>');
      return '<button type="button" class="rc-method' + (on ? ' is-active' : '') + '" data-action="pick-method" data-method="' + esc(m.id) + '"' +
        (avail ? '' : ' disabled') + ' aria-pressed="' + (on ? 'true' : 'false') + '">' +
        ic + '<span class="rc-method-txt"><strong>' + esc(label) + '</strong>' + (note ? '<small>' + esc(note) + '</small>' : '') + '</span>' +
        (on ? '<span class="rc-method-check" aria-hidden="true">' + ICON_CHECK + '</span>' : '') +
      '</button>';
    }).join('');
    const presetBtns = RC_PRESETS.map((v) =>
      '<button type="button" class="rc-amt' + (state.rcPreset === v ? ' is-active' : '') + '" data-action="pick-amount" data-amount="' + v + '">¥' + v + '</button>'
    ).join('');
    const customValue = state.rcPreset === null ? state.rcCustom : '';
    const recharge =
      '<form class="recharge-box" id="rechargeForm" novalidate>' +
        '<div>' +
          '<div class="rc-label">' + esc(t('walletAmount')) + '</div>' +
          '<div class="rc-amounts">' + presetBtns +
            '<label class="rc-custom' + (state.rcPreset === null ? ' is-active' : '') + '">' +
              '<span>¥</span>' +
              '<input id="rechargeAmount" type="number" inputmode="decimal" min="1" step="0.01" max="100000" autocomplete="off" placeholder="' + esc(t('walletCustomAmount')) + '" value="' + esc(customValue) + '">' +
            '</label>' +
          '</div>' +
        '</div>' +
        (methods.length
          ? '<div><div class="rc-label">' + esc(t('walletMethod')) + '</div><div class="rc-methods">' + methodTiles + '</div></div>'
          : '') +
        '<button class="h-btn rc-submit" type="submit" id="rechargeSubmit"' + (hasAvail ? '' : ' disabled') + '>' + esc(rcSubmitLabel()) + '</button>' +
        (hasAvail ? '' : '<div class="rc-hint">' + esc(t('walletNoMethod')) + '</div>') +
        '<div class="rc-hint">' + esc(t('walletAmountHint')) + '</div>' +
      '</form>';
    const orders = (state.orders || []).slice()
      .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0) || String(b.id || '').localeCompare(String(a.id || '')))
      .map((o) => {
      const statusText = (t('walletOrderStatus')[o.status]) || o.status;
      const crypto = o.crypto || null;
      const canCheck = (o.method === 'alipay' || o.method === 'crypto') && o.status === 'pending';
      const canDelete = o.status !== 'paid';
      const delBtn = canDelete
        ? '<button class="h-btn-ghost h-btn-sm is-danger" type="button" data-action="order-delete" data-id="' + esc(o.id) + '">' + esc(t('walletDeleteOrder')) + '</button>'
        : '';
      const reopenBtn = crypto
        ? (crypto.address ? '<button class="h-btn-ghost h-btn-sm" type="button" data-action="reopen-pay" data-id="' + esc(o.id) + '">' + esc(t('walletPayViewCrypto')) + '</button>' : '')
        : ((o.qrCode || o.payUrl) ? '<button class="h-btn-ghost h-btn-sm" type="button" data-action="reopen-pay" data-id="' + esc(o.id) + '">' + esc(t(o.qrCode ? 'walletPayQr' : 'walletPayJump')) + '</button>' : '');
      const extra = canCheck
        ? '<button class="h-btn-ghost h-btn-sm" type="button" data-action="order-check" data-id="' + esc(o.id) + '">' + esc(t('walletPayCheck')) + '</button>' + reopenBtn
        : (o.tradeNo ? '<span class="h-hint">' + esc(t('walletTradeNo')) + ': ' + esc(o.tradeNo) + '</span>' : '');
      const methodLabel = o.method === 'alipay' ? t('walletMethodAlipay') : (o.method === 'manual' ? t('walletMethodManual') : (o.method === 'crypto' ? (crypto ? cryptoMethodLabel(crypto.method) : t('payCryptoTitle')) : (o.method || 'manual')));
      const cryptoBit = crypto ? ' · ' + esc(crypto.coinAmountText || crypto.coinAmount || '') + ' ' + esc(crypto.coin || '') : '';
      return '<div class="ledger-row"><span class="ledger-main">' + esc(fmtTime(o.createdAt)) + ' · ' + esc(o.id) + ' · ' + esc(methodLabel) + cryptoBit + '</span>' +
        '<span class="amount is-in">' + esc('¥' + (o.amountFen / 100).toFixed(2)) + '</span>' +
        '<span class="wallet-row-side">' + esc(statusText) + ' ' + extra + ' ' + delBtn + '</span></div>';
    }).join('');
    const ledger = (state.ledger || []).slice()
      .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0) || String(b.id || '').localeCompare(String(a.id || '')))
      .map((l) => {
      const typeText = (t('walletType')[l.type]) || l.type;
      return '<div class="ledger-row"><span class="ledger-main">' + esc(fmtTime(l.createdAt)) + ' · ' + esc(typeText) + (l.note ? ' · ' + esc(l.note) : '') + '</span>' +
        '<span class="amount ' + (l.direction === 'in' ? 'is-in' : 'is-out') + '">' + (l.direction === 'in' ? '+' : '−') + esc(l.amountText) + '</span></div>';
    }).join('');
    const foldOpen = (key) => !state.fold || state.fold[key] !== false;
    const foldSection = (key, title, count, body) =>
      '<div class="wallet-fold' + (foldOpen(key) ? ' is-open' : '') + '">' +
        '<button class="wallet-fold-head" type="button" data-action="toggle-fold" data-fold="' + key + '" aria-expanded="' + (foldOpen(key) ? 'true' : 'false') + '">' +
          '<span class="wallet-fold-title">' + esc(title) + '<em class="wallet-fold-count">' + esc(count) + '</em></span>' +
          '<span class="wallet-fold-arrow" aria-hidden="true">' + ICON_CHEVRON + '</span>' +
        '</button>' +
        (foldOpen(key) ? '<div class="wallet-fold-body">' + body + '</div>' : '') +
      '</div>';
    return '' +
      '<div class="h-toolbar"><p class="h-panel-desc">' + esc(t('walletDesc')) + '</p>' +
        '<button class="h-btn-ghost h-btn-sm" type="button" data-action="refresh-billing">' + ICON_REFRESH + '<span>' + esc(t('walletRefresh')) + '</span></button></div>' +
      card + recharge +
      foldSection('orders', t('walletOrders'), (state.orders || []).length, orders || '<div class="h-state">' + esc(t('walletEmptyOrders')) + '</div>') +
      foldSection('ledger', t('walletLedger'), (state.ledger || []).length, ledger || '<div class="h-state">' + esc(t('walletEmptyLedger')) + '</div>');
  }

  /* ------------------------------------------------------------------ *
   * 验证码助手：交互
   * ------------------------------------------------------------------ */
  /* 菜单路由：把当前菜单写入地址栏 hash，刷新后停留在原菜单页面；首页默认回到最顶部验证码助手 */
  const HELPER_ROUTE_TABS = ['get', 'numbers', 'inbox', 'apps', 'wallet'];
  function parseRouteHash() {
    const raw = String(location.hash || '').replace(/^#/, '').trim().toLowerCase();
    const parts = raw.split('/').filter(Boolean);
    let tab = parts[0] || 'get';
    let numbersView = 'numbers';
    if (tab === 'history') { tab = 'numbers'; numbersView = 'history'; }
    else if (tab === 'numbers' && parts[1] === 'history') { numbersView = 'history'; }
    if (HELPER_ROUTE_TABS.indexOf(tab) < 0) tab = 'get';
    return { tab: tab, numbersView: numbersView };
  }
  function routeHashFor(tab, numbersView) {
    if (!tab || tab === 'get') return '';
    if (tab === 'numbers' && numbersView === 'history') return '#numbers/history';
    return '#' + tab;
  }
  function writeRouteHash(tab, numbersView) {
    if (location.protocol === 'file:') return;
    const next = routeHashFor(tab || state.tab, numbersView || state.numbersView);
    if ((location.hash || '') === next) return;
    try { history.replaceState(null, '', location.pathname + location.search + next); }
    catch (e) { /* 忽略地址栏更新失败 */ }
  }
  function applyRouteHashToState() {
    const r = parseRouteHash();
    state.tab = r.tab;
    state.numbersView = r.numbersView;
    return r;
  }

  function syncTabUI() {
    $$('.helper-tab').forEach((b) => {
      const on = b.dataset.tab === state.tab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  function switchTab(tab) {
    state.countryOpen = false;
    state.appOpen = false;
    state.appMenuAll = false;
    if (tab !== 'get' && !state.lastCountry) {
      state.lastCountry = 'US';
      state.countryText = '';
      const cIn = $('#lockCountryInput');
      if (cIn) cIn.value = countryLabel('US');
      resetCountryLockState();
      resetQuote();
    }
    state.tab = tab;
    writeRouteHash(tab, state.numbersView);
    syncTabUI();
    renderPanel();
    loadTabData(tab, true);
    if (tab === 'get' && state.lockResult && state.lockResult.id) loadLockStatus(true);
  }

  // 登录后把「验证码助手」区块提到页面最顶部（右上角语言/用户栏保持在它上方）；退出后还原回首屏下方原位置
  function placeHelperAtTop(on) {
    const sec = $('#helperSection');
    const hero = document.querySelector('header.hero');
    const inner = hero && hero.querySelector('.hero-inner');
    const bar = hero && hero.querySelector('.lang-bar');
    if (!sec || !hero || !inner || !bar || !document.body) return;
    if (on) {
      if (bar.parentNode !== document.body) {
        bar.classList.add('lang-bar-top');
        document.body.insertBefore(bar, document.body.firstElementChild);
      }
      if (bar.nextElementSibling !== sec) document.body.insertBefore(sec, bar.nextElementSibling);
    } else {
      if (bar.parentNode !== inner) {
        bar.classList.remove('lang-bar-top');
        inner.insertBefore(bar, inner.firstElementChild);
      }
      if (hero.nextElementSibling !== sec) hero.parentNode.insertBefore(sec, hero.nextElementSibling);
    }
  }

  function enterHelper(scroll) {
    const sec = $('#helperSection');
    if (!sec) return;
    if (!state.user) {
      sec.hidden = true;
      placeHelperAtTop(false);
      stopPolling();
      return;
    }
    placeHelperAtTop(true);
    sec.hidden = false;
    syncTabUI();
    if (!state.status) {
      renderStatus();
      loadStatus().then(() => {
        if (!state.user) return;
        renderPanel();
        loadTabData(state.tab, true);
      });
    } else {
      renderStatus();
      renderPanel();
      loadTabData(state.tab, true);
    }
    startPolling();
    if (scroll) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // 首页 CTA（立即使用 / 立即在线接码 / 订阅套餐 / 获取虚拟手机号 / 选择您的号码 等）：
  // 未登录弹出注册登录框，已登录直接进入并回到顶部的验证码助手（获取号码页）
  function openHelperFromHome() {
    if (!state.user) {
      openAuthModal('login');
      return;
    }
    state.tab = 'get';
    state.numbersView = 'numbers';
    writeRouteHash('get', 'numbers');
    syncTabUI();
    enterHelper(false);
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); }
  }

  async function refreshSession() {
    if (location.protocol === 'file:') {
      state.offline = true;
      renderHeader();
      return;
    }
    try {
      const d = await api('/api/auth/me');
      state.user = d.user;
      state.offline = false;
    } catch (err) {
      state.user = null;
      if (err.code === 'network') state.offline = true;
    }
    renderHeader();
    if (state.user) {
      enterHelper(false);
      // 刷新/首次进入时先定位到最顶部（验证码助手区域），不沿用浏览器记忆的滚动位置
      try { window.scrollTo(0, 0); } catch (e) { /* 忽略 */ }
    }
  }

  async function handleSubAction(action, app, number) {
    if (state.busyAction) return;
    const key = app + '|' + number;
    if (action === 'sub') {
      const target = (state.numbers || []).find((n) => n && n.app === app && normDigits(n.phone) === normDigits(number));
      const oneTime = !!(target && (target.oneTime || target.canSub === false || (target.channel === 'web' && Number(target.numberType) === 2))) ||
        !!(state.lockResult && normDigits(state.lockResult.number) === normDigits(number) && (state.lockResult.oneTime || state.lockResult.canSub === false));
      if (oneTime) { await alertDialog(t('oneTimeHint')); return; }
    }
    if (action === 'unsub') {
      if (!await confirmDialog(t('confirmUnsub', { number: number }))) return;
    } else {
      const n = findNumber(key);
      const rent = n ? (n.subFeeText || n.monthRent || n.subRent || '') : '';
      const msg = rent
        ? t('subConfirmRent', { number: number, rent: rent })
        : t('subConfirmNoRent', { number: number });
      if (!await confirmDialog(msg)) return;
    }
    state.busyAction = key;
    renderPanel();
    try {
      await api(action === 'sub' ? '/api/pingme/sub' : '/api/pingme/unsub', { method: 'POST', body: { app: app, number: number } });
      state.busyAction = null;
      state.subHistory = null;
      if (state.lockResult && normDigits(state.lockResult.number) === normDigits(number)) {
        state.lockResult.subscribed = action === 'sub';
      }
      await alertDialog(t(action === 'sub' ? 'subSuccess' : 'unsubSuccess'));
      if (action === 'unsub') {
        // 取消订阅后号码移入「订阅记录」，直接切换到订阅记录便于恢复
        state.numbersView = 'history';
        writeRouteHash('numbers', 'history');
        if (!state.subHistoryYm) state.subHistoryYm = currentMonthStr();
        await loadNumbers(true); // 保留现有列表与抽屉，加载完成后原地更新状态
        await loadSubHistory(true);
        renderPanel();
      } else {
        await loadNumbers(true); // 保留现有列表与抽屉，加载完成后原地更新状态
        if (!state.numbers || !state.numbers.length) renderPanel();
      }
    } catch (err) {
      state.busyAction = null;
      if (err.status === 401) { onSessionExpired(); return; }
      renderPanel();
      await alertDialog(err.message, { tone: 'error' });
    }
  }

  async function handleRestore(rec) {
    if (state.restoreBusy) return;
    const phone = String(rec && rec.phone || '');
    if (!phone) return;
    const display = phoneText(phone);
    if (!await confirmDialog(t('historyRestoreConfirm', { number: display }))) return;
    state.restoreBusy = phone;
    renderPanel();
    try {
      const d = await api('/api/pingme/restore', { method: 'POST', body: { number: phone, app: rec.app || '' } });
      state.restoreBusy = '';
      state.numbers = null;
      state.subHistory = null;
      await alertDialog(d && d.alreadyActive ? t('historyRestoreAlready') : t('historyRestoreSuccess', { number: display }));
      if (state.lockResult && normDigits(state.lockResult.number) === normDigits(phone)) state.lockResult.subscribed = true;
      await loadSubHistory(true);
    } catch (err) {
      state.restoreBusy = '';
      if (err.status === 401) { onSessionExpired(); return; }
      renderPanel();
      await alertDialog(err.message, { tone: 'error' });
    }
  }

  function normDigits(value) {
    return String(value || '').replace(/\D/g, '');
  }

  async function submitLock(e) {
    e.preventDefault();
    if (state.lockBusy) return;
    syncLockInputs();
    const rawApp = (state.lastApp || '').trim();
    if (!rawApp) {
      state.lockError = t('errAppRequired');
      state.lockResult = null;
      state.lockMessages = null;
      renderPanel();
      return;
    }
    if (!state.lastCountry) state.lastCountry = matchCountryText(state.countryText || '');
    if (!state.lastCountry) {
      state.lockError = t('errCountryRequired');
      state.lockResult = null;
      state.lockMessages = null;
      renderPanel();
      return;
    }
    const app = resolveAppInput(rawApp);
    if (app !== rawApp) {
      state.lastApp = app;
      const appInput = $('#lockApp');
      if (appInput) appInput.value = appInputLabel(app);
    }
    // 把国家/地区输入框规范为「名称 (+区号)」，避免锁号重绘后仍显示手输的别名（如 81）
    state.countryText = '';
    const countryInput = $('#lockCountryInput');
    if (countryInput) countryInput.value = countryLabel(state.lastCountry);
    state.lockBusy = true;
    state.lockError = null;
    state.lockResult = null;
    state.lockMessages = null;
    state.lockMessagesLoading = false;
    state.lockMessagesError = '';
    state.lockMessagesLimited = false;
    renderPanel();
    try {
      const lockCountry = state.lastCountry;
      const d = await api('/api/pingme/lock', {
        method: 'POST',
        body: { app: app, countryCode: lockCountry, number: countryChannel(lockCountry) === 'web' ? '' : (state.lastReuse || '') }
      });
      applyLockResult(d, app);
      state.numbers = null; // 下次进入「我的号码」重新拉取
      resetQuote();
    } catch (err) {
      state.lockBusy = false;
      if (err.status === 401) { onSessionExpired(); return; }
      state.lockError = err.message;
      renderPanel();
      return;
    }
    state.lockBusy = false;
    renderHeader();
    renderPanel();
    if (state.lockResult && state.lockResult.number) {
      loadLockMessages(false);
      syncLockNumberState(state.lockResult.number);
    }
  }

  function applyLockResult(d, app) {
    const masked = !!d.masked || !d.number;
    state.lockResult = {
      id: d.id || '',
      number: masked ? '' : (d.number || ''),
      maskedNumber: d.maskedNumber || '',
      masked: masked,
      canReceive: d.canReceive !== false,
      firstSmsFeeFen: d.firstSmsFeeFen,
      firstSmsFeeText: d.firstSmsFeeText,
      smsFeeFen: d.smsFeeFen,
      smsFeeText: d.smsFeeText,
      subFeeFen: d.subFeeFen,
      subFeeText: d.subFeeText,
      balanceFen: d.balanceFen,
      lockFeeFen: d.lockFeeFen,
      lockFeeText: d.lockFeeText,
      channel: d.channel || 'api',
      countryCode: d.countryCode || state.lastCountry || 'US',
      numberType: d.numberType,
      oneTime: !!d.oneTime,
      canSub: d.canSub !== false,
      app: app,
      subscribed: !!d.subscribed
    };
    if (typeof d.balanceFen === 'number' && state.user) state.user.balanceFen = d.balanceFen;
    state.lockMessagesLimited = false;
  }

  // 「换个新号试试」：确认后免费重新获取一个新号码（同项目旧号码会被替换）
  async function reLockNew() {
    if (state.lockBusy) return;
    const r = state.lockResult;
    if (!r) return;
    const price = Number(r.lockFeeFen) > 0 && r.lockFeeText ? r.lockFeeText : '';
    const msg = price ? t('confirmNewNumber', { price: price }) : t('confirmNewNumberFree');
    if (!window.confirm(msg)) return;
    const app = (r.app || state.lastApp || '').trim();
    if (!app) return;
    state.lastReuse = '';
    state.lockBusy = true;
    state.lockError = null;
    state.lockResult = null;
    state.lockMessages = null;
    state.lockMessagesLoading = false;
    state.lockMessagesError = '';
    state.lockMessagesLimited = false;
    renderPanel();
    try {
      const d = await api('/api/pingme/lock', {
        method: 'POST',
        body: { app: app, countryCode: state.lastCountry || 'US', number: '' }
      });
      applyLockResult(d, app);
      state.numbers = null;
      resetQuote();
    } catch (err) {
      state.lockBusy = false;
      if (err.status === 401) { onSessionExpired(); return; }
      state.lockError = err.message;
      renderPanel();
      return;
    }
    state.lockBusy = false;
    renderHeader();
    renderPanel();
    toast(t('newNumberDone'));
    if (state.lockResult && state.lockResult.number) {
      loadLockMessages(false);
      syncLockNumberState(state.lockResult.number);
    }
  }

  function openPayWindow(url) {
    if (!url) return false;
    const win = window.open('', '_blank');
    if (!win) return false;
    win.location.href = url;
    return true;
  }

  function qrSvg(text) {
    try {
      if (typeof window.qrcode !== 'function' || !text) return '';
      const qr = window.qrcode(0, 'M');
      qr.addData(String(text));
      qr.make();
      const n = qr.getModuleCount();
      const cell = 8, quiet = 4, size = (n + quiet * 2) * cell;
      let path = '';
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (qr.isDark(r, c)) {
            path += 'M' + ((c + quiet) * cell) + ' ' + ((r + quiet) * cell) + 'h' + cell + 'v' + cell + 'h-' + cell + 'z';
          }
        }
      }
      if (!path) return '';
      return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="QR code">' +
        '<rect width="' + size + '" height="' + size + '" fill="#ffffff"/><path d="' + path + '" fill="#111111"/></svg>';
    } catch (err) { return ''; }
  }

  function openPayModal(data) {
    stopPayTimers();
    state.payModal = Object.assign({
      orderId: '', amountFen: 0, qrCode: '', payUrl: '', crypto: null,
      paid: false, expired: false, checking: false, error: '',
      createdAt: Date.now(), expiresAt: Date.now() + PAY_TTL_MS
    }, data || {});
    if (!state.payModal.expiresAt) state.payModal.expiresAt = Date.now() + PAY_TTL_MS;
    const overlay = $('#payModal');
    if (!overlay) return;
    overlay.hidden = false;
    requestAnimationFrame(() => overlay.classList.add('open'));
    renderPayModal();
    if (!state.payModal.paid && !state.payModal.expired) {
      const pollMs = state.payModal.crypto ? 5000 : 3000;
      state.payPollTimer = setInterval(() => {
        const m = state.payModal;
        if (!m || m.paid || m.expired) return;
        checkAlipayOrder(m.orderId, true);
      }, pollMs);
      state.payTickTimer = setInterval(updatePayCountdown, 250);
      updatePayCountdown();
    }
  }

  function stopPayTimers() {
    clearInterval(state.payPollTimer);
    state.payPollTimer = null;
    clearInterval(state.payTickTimer);
    state.payTickTimer = null;
  }

  function closePayModal() {
    stopPayTimers();
    state.payModal = null;
    const overlay = $('#payModal');
    if (!overlay) return;
    overlay.classList.remove('open');
    overlay.hidden = true;
    const card = $('#payCard');
    if (card) { card.innerHTML = ''; card.classList.remove('is-crypto'); }
  }

  function updatePayCountdown() {
    const m = state.payModal;
    if (!m || m.paid || m.expired) return;
    const left = m.expiresAt - Date.now();
    if (left <= 0) {
      m.expired = true;
      stopPayTimers();
      renderPayModal();
      return;
    }
    const el = $('#payCountdown');
    if (el) {
      const total = Math.ceil(left / 1000);
      el.textContent = String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
    }
  }

  function renderPayModal() {
    const m = state.payModal;
    const card = $('#payCard');
    if (!card) return;
    if (!m) { card.innerHTML = ''; card.classList.remove('is-crypto'); return; }
    if (!m.crypto) card.classList.remove('is-crypto');
    const amountText = '¥' + (Number(m.amountFen || 0) / 100).toFixed(2);
    const closeBtn = '<button class="modal-close" type="button" data-action="close-pay" aria-label="' + esc(t('close')) + '" title="' + esc(t('close')) + '">' + ICON_CLOSE + '</button>';
    if (m.paid) {
      card.classList.remove('is-crypto');
      const bal = state.user && typeof state.user.balanceFen === 'number' ? '¥' + (Number(state.user.balanceFen) / 100).toFixed(2) : '—';
      card.innerHTML =
        closeBtn +
        '<div class="pay-success-ic" aria-hidden="true">' + ICON_CHECK + '</div>' +
        '<h2 class="pay-success-title">' + esc(t('paySuccessTitle')) + '</h2>' +
        '<div class="pay-success-amount">' + esc(amountText) + '</div>' +
        '<p class="pay-success-bal">' + esc(t('paySuccessBalance', { balance: bal })) + '</p>' +
        '<button class="h-btn" type="button" data-action="close-pay" style="width:100%">' + esc(t('paySuccessDone')) + '</button>';
      return;
    }
    if (m.expired) {
      card.classList.remove('is-crypto');
      card.innerHTML =
        closeBtn +
        '<h2 class="pay-expired-title">' + esc(t('payExpiredTitle')) + '</h2>' +
        '<p class="pay-expired-desc">' + esc(t('payExpiredDesc')) + '</p>' +
        '<div class="pay-actions">' +
          '<button class="h-btn" type="button" data-action="retry-pay">' + esc(t('payRetry')) + '</button>' +
          '<button class="h-btn-ghost" type="button" data-action="close-pay">' + esc(t('payCancel')) + '</button>' +
        '</div>';
      return;
    }
    const c = m.crypto;
    if (c) {
      card.classList.add('is-crypto');
      const coin = c.coin || '';
      const network = lang === 'en' ? (c.networkLabelEn || c.networkLabel || '') : (c.networkLabel || '');
      const qrHtml = qrSvg(m.qrCode || c.address || '');
      const rateStr = Number(c.rateCnyPerCoin) > 0 ? Number(c.rateCnyPerCoin).toFixed(4) : '';
      const sourceLabel = lang === 'en'
        ? (c.rateSource === 'binance' ? 'Binance live rate' : (c.rateSource === 'last_binance' ? 'last Binance live rate' : (c.rateSource === 'manual' ? 'admin manual rate' : '')))
        : (c.rateSourceText || '');
      const amountCoin = c.coinAmountText || c.coinAmount || '';
      // 页面展示的实际提币数量 = 实际到账数量（不含网络手续费），手续费仅在教程中另行说明
      const displayCoin = amountCoin;
      const sendCoin = c.sendAmountText || c.sendAmount || amountCoin;
      const feeCoin = c.feeCoinText || c.feeCoin || '0';
      const hasFee = Number(feeCoin) > 0;
      const isTrx = c.method === 'trx';
      const titleName = lang === 'en' ? (c.nameEn || c.nameZh || '') : (c.nameZh || c.nameEn || '');
      const guideSteps =
        '<li>' + esc(t('payCryptoStep1', { coin: coin })) + '</li>' +
        '<li>' + esc(t('payCryptoStep2', { coinAmount: amountCoin, coin: coin, payable: c.payableCnyText || '' })) + '</li>' +
        '<li>' + esc(t('payCryptoStep3', { coin: coin, network: network })) + '</li>' +
        '<li>' + esc(isTrx
          ? t('payCryptoStep4Trx', { sendAmount: sendCoin, coin: coin })
          : (hasFee
            ? t('payCryptoStep4', { sendAmount: sendCoin, coin: coin, coinAmount: amountCoin, fee: feeCoin })
            : t('payCryptoStep4NoFee', { sendAmount: sendCoin, coin: coin }))) + '</li>' +
        '<li>' + esc(t('payCryptoStep5')) + '</li>';
      card.innerHTML =
        closeBtn +
        '<div class="pay-title"><span class="pay-brand-dot is-crypto" aria-hidden="true">' + (c.method === 'trx' ? 'T' : '₮') + '</span>' + esc(t('payCryptoTitle')) + ' · ' + esc(titleName) + '</div>' +
        '<div class="pay-crypto-net"><span>' + esc(t('payCryptoNetwork')) + '</span><strong>' + esc(network) + '</strong></div>' +
        '<p class="pay-order-id">' + esc(t('payOrderNo')) + ': ' + esc(m.orderId) + '</p>' +
        '<div class="pay-qr">' + (qrHtml || '<div class="pay-qr-empty">' + esc(t('payQrMissing')) + '</div>') + '</div>' +
        '<div class="pay-crypto-addr">' +
          '<div class="pay-crypto-k">' + esc(t('payCryptoAddress')) + '</div>' +
          '<div class="pay-crypto-v"><code>' + esc(c.address || '') + '</code>' +
            '<button class="pay-copy-btn" type="button" data-action="copy" data-copy="' + esc(c.address || '') + '">' + esc(t('payCryptoCopyAddress')) + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="pay-crypto-amt">' +
          '<div class="pay-crypto-k">' + esc(t('payCryptoPayLabel')) + '</div>' +
          '<div class="pay-crypto-big"><strong>' + esc(amountCoin) + '</strong> ' + esc(coin) + '</div>' +
          '<div class="pay-crypto-cny">≈ ¥' + esc(c.payableCnyText || '') + (hasFee ? ' · ' + esc(t('payCryptoFeeLine', { fee: feeCoin, coin: coin })) : '') + '</div>' +
          '<div class="pay-crypto-send"><span>' + esc(hasFee ? t('payCryptoSendLabel') : t('payCryptoSendLabelNoFee')) + '</span><strong>' + esc(displayCoin) + ' ' + esc(coin) + '</strong>' +
            '<button class="pay-copy-btn" type="button" data-action="copy" data-copy="' + esc(displayCoin) + '">' + esc(t('payCryptoCopyAmount')) + '</button>' +
          '</div>' +
        '</div>' +
        '<p class="pay-crypto-warn">' + esc(t('payCryptoOnlyNetwork', { network: network })) + '</p>' +
        '<p class="pay-countdown">' + esc(t('payRemain')) + '<strong id="payCountdown">15:00</strong></p>' +
        '<div class="pay-guide">' +
          '<div class="pay-guide-title">' + esc(t('payCryptoGuideTitle')) + '</div>' +
          '<ol class="pay-guide-steps">' + guideSteps + '</ol>' +
          '<p class="pay-guide-note">' + esc(t('payCryptoNote')) + '</p>' +
        '</div>' +
        (rateStr ? '<p class="pay-crypto-rate">' + esc(t('payCryptoRate', { coin: coin, rate: rateStr, source: sourceLabel })) + '</p>' : '') +
        '<p class="pay-waiting"><span class="h-spinner" aria-hidden="true"></span>' + esc(m.checking ? t('payCryptoChecking') : t('payCryptoWaiting')) + '</p>' +
        (m.error ? '<p class="pay-error">' + esc(m.error) + '</p>' : '') +
        '<div class="pay-links">' +
          '<button class="pay-link-btn" type="button" data-action="check-pay">' + esc(t('payPaidBtn')) + '</button>' +
          '<button class="pay-link-btn is-muted" type="button" data-action="close-pay">' + esc(t('payCancel')) + '</button>' +
        '</div>';
      updatePayCountdown();
      return;
    }
    const qrHtml = m.qrCode ? qrSvg(m.qrCode) : '';
    card.innerHTML =
      closeBtn +
      '<div class="pay-title"><span class="pay-brand-dot" aria-hidden="true">支</span>' + esc(t('payQrTitle')) + '</div>' +
      '<p class="pay-scan-tip">' + esc(t('payScanTip')) + '</p>' +
      '<p class="pay-order-id">' + esc(t('payOrderNo')) + ': ' + esc(m.orderId) + '</p>' +
      '<div class="pay-qr">' + (qrHtml || '<div class="pay-qr-empty">' + esc(t('payQrMissing')) + '</div>') + '</div>' +
      '<div class="pay-amount">' + esc(amountText) + '</div>' +
      '<p class="pay-credit">' + esc(t('payCreditTip')) + '</p>' +
      '<p class="pay-countdown">' + esc(t('payRemain')) + '<strong id="payCountdown">15:00</strong></p>' +
      (m.payUrl ? '<button class="pay-phone-btn" type="button" data-action="open-pay-url">' + ICON_PHONE + '<span>' + esc(t('payPhoneBtn')) + '</span></button>' : '') +
      '<p class="pay-waiting"><span class="h-spinner" aria-hidden="true"></span>' + esc(m.checking ? t('payChecking') : t('payWaiting')) + '</p>' +
      (m.error ? '<p class="pay-error">' + esc(m.error) + '</p>' : '') +
      '<div class="pay-links">' +
        '<button class="pay-link-btn" type="button" data-action="check-pay">' + esc(t('payPaidBtn')) + '</button>' +
        '<button class="pay-link-btn is-muted" type="button" data-action="close-pay">' + esc(t('payCancel')) + '</button>' +
      '</div>';
    updatePayCountdown();
  }

  async function deleteOrder(orderId) {
    if (!orderId || state.orderDeleting) return;
    const order = (state.orders || []).find((o) => o.id === orderId);
    if (!order) return;
    if (order.status === 'paid') { toast(t('order_cannot_delete'), true); return; }
    if (!window.confirm(t('walletDeleteConfirm'))) return;
    state.orderDeleting = true;
    try {
      await api('/api/billing/orders/delete', { method: 'POST', body: { orderId: orderId } });
      if (state.payModal && state.payModal.orderId === orderId) closePayModal();
      toast(t('walletDeleteDone'));
      await loadBilling(true);
    } catch (err) {
      if (err.status === 401) { onSessionExpired(); return; }
      toast(err.message, true);
      if (err.code === 'order_already_paid') {
        if (state.payModal && state.payModal.orderId === orderId) closePayModal();
        await loadBilling(true);
      }
    } finally {
      state.orderDeleting = false;
    }
  }

  async function checkAlipayOrder(orderId, silent) {
    if (!orderId) return false;
    const m = state.payModal && state.payModal.orderId === orderId ? state.payModal : null;
    if (!silent && m) { m.checking = true; m.error = ''; renderPayModal(); }
    try {
      const d = await api('/api/billing/order/query', { method: 'POST', body: { orderId: orderId } });
      if (d.paid) {
        if (m && state.payModal === m) {
          m.paid = true;
          m.checking = false;
          m.error = '';
          stopPayTimers();
          await loadBilling(true);
          renderPayModal();
          toast(t('payPaidToast'));
        } else {
          if (!silent) toast(t('walletPayPaid'));
          await loadBilling(true);
        }
        return true;
      }
      if (d.crypto && m) m.crypto = d.crypto;
      if (m) { m.checking = false; if (!silent) renderPayModal(); }
      if (!silent) {
        if (m && m.crypto) toast(d.error ? (d.error + '') : t('payCryptoPending'), true);
        else toast(t('walletPayPending'), true);
      }
      return false;
    } catch (err) {
      if (err.status === 401) { onSessionExpired(); return false; }
      if (err.code === 'order_not_found' || err.status === 404) {
        // 订单已被删除（例如管理员在后台删除了未完成订单）：关闭支付弹窗并刷新账单
        stopPayTimers();
        if (m && state.payModal === m) closePayModal();
        toast(t('walletOrderGone'), true);
        await loadBilling(true);
        return false;
      }
      if (m) {
        m.checking = false;
        m.error = err.message;
        if (!silent) renderPayModal();
      }
      if (!silent) toast(err.message, true);
      return false;
    }
  }

  async function retryPay() {
    const m = state.payModal;
    if (!m || state.rcBusy) return;
    const amountFen = Number(m.amountFen || 0);
    if (!(amountFen >= 100)) { toast(t('invalid_amount'), true); return; }
    closePayModal();
    state.rcBusy = true;
    try {
      if (m.crypto && m.crypto.method) {
        const d = await api('/api/billing/orders', { method: 'POST', body: { amountFen: amountFen, method: 'crypto', cryptoMethod: m.crypto.method } });
        const o = d.order || {};
        openPayModal({
          orderId: o.id || '', amountFen: o.amountFen || amountFen,
          crypto: o.crypto || null, qrCode: o.qrCode || '', payUrl: ''
        });
        loadBilling(true);
        return;
      }
      const d = await api('/api/billing/orders', { method: 'POST', body: { amountFen: amountFen, method: 'alipay', channel: 'qr' } });
      openPayModal({
        orderId: (d.order && d.order.id) || '',
        amountFen: (d.order && d.order.amountFen) || amountFen,
        qrCode: d.qrCode || '',
        payUrl: d.payUrl || ''
      });
      loadBilling(true);
    } catch (err) { toast(err.message, true); }
    finally { state.rcBusy = false; }
  }

  async function submitRecharge(e) {
    e.preventDefault();
    if (state.rcBusy) return;
    const input = $('#rechargeAmount');
    if (state.rcPreset === null && input) state.rcCustom = input.value;
    const yuan = state.rcPreset !== null ? Number(state.rcPreset) : Number(String(state.rcCustom || '').trim());
    if (!Number.isFinite(yuan) || yuan < 1) { toast(t('invalid_amount'), true); return; }
    if (yuan > 100000) { toast(t('walletAmountMax'), true); return; }
    const method = state.payMethod || '';
    if (!method) { toast(t('walletNoMethod'), true); return; }
    state.rcBusy = true;
    const btn = $('#rechargeSubmit');
    if (btn) btn.disabled = true;
    try {
      const isCrypto = isCryptoMethodId(method);
      const body = { amountFen: Math.round(yuan * 100), method: isCrypto ? 'crypto' : method };
      if (isCrypto) body.cryptoMethod = method;
      if (method === 'alipay') body.channel = 'qr';
      const d = await api('/api/billing/orders', { method: 'POST', body: body });
      if (method === 'alipay') {
        openPayModal({
          orderId: (d.order && d.order.id) || '',
          amountFen: (d.order && d.order.amountFen) || Math.round(yuan * 100),
          qrCode: d.qrCode || '',
          payUrl: d.payUrl || ''
        });
        loadBilling(true);
      } else if (isCrypto) {
        const o = d.order || {};
        openPayModal({
          orderId: o.id || '',
          amountFen: o.amountFen || Math.round(yuan * 100),
          crypto: o.crypto || null,
          qrCode: d.qrCode || (o.crypto && o.crypto.address) || '',
          payUrl: ''
        });
        loadBilling(true);
      } else {
        toast(t('walletNoMethod'), true);
      }
    } catch (err) { toast(err.message, true); }
    finally {
      state.rcBusy = false;
      const b = $('#rechargeSubmit');
      if (b) b.disabled = false;
    }
  }

  /* ------------------------------------------------------------------ *
   * 事件绑定
   * ------------------------------------------------------------------ */
  function bindEvents() {
    const authBtn = $('#authBtn');
    if (authBtn) authBtn.addEventListener('click', () => openAuthModal('login'));

    document.addEventListener('click', (e) => {
      const cta = e.target.closest('[data-cta="helper"]');
      if (!cta) return;
      e.preventDefault();
      openHelperFromHome();
    });

    const userChip = $('#userChip');
    const userDropdown = $('#userDropdown');
    if (userChip && userDropdown) {
      userChip.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = userDropdown.hidden;
        userDropdown.hidden = !willOpen;
        userChip.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      });
      userDropdown.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        closeUserMenu();
        if (btn.dataset.action === 'logout') doLogout();
        else if (btn.dataset.action === 'open-helper') enterHelper(true);
        else if (btn.dataset.action === 'open-wallet') { enterHelper(false); switchTab('wallet'); }
      });
      document.addEventListener('click', (e) => {
        if (!e.target.closest('.auth-area')) closeUserMenu();
      });
    }

    const modal = $('#authModal');
    if (modal) {
      modal.addEventListener('click', (e) => { if (e.target === modal) closeAuthModal(); });
    }
    const authClose = $('#authClose');
    if (authClose) authClose.addEventListener('click', closeAuthModal);
    $$('.modal-tab').forEach((b) => {
      b.addEventListener('click', () => {
        state.modalMode = ['register', 'reset'].includes(b.dataset.mode) ? b.dataset.mode : 'login';
        clearAuthErrors();
        updateModalMode();
        const input = state.modalMode === 'login' ? $('#loginEmail') : state.modalMode === 'reset' ? $('#resetEmail') : $('#regEmail');
        if (input) input.focus();
      });
    });
    const switchReset = $('[data-action="switch-reset"]');
    if (switchReset) switchReset.addEventListener('click', () => openAuthModal('reset'));
    $('#sendRegCode') && $('#sendRegCode').addEventListener('click', (e) => sendCode('register', e.currentTarget));
    $('#sendResetCode') && $('#sendResetCode').addEventListener('click', (e) => sendCode('reset', e.currentTarget));
    $$('.captcha-row .cap-refresh').forEach((b) => {
      b.addEventListener('click', () => {
        const field = b.closest('.h-field');
        const mode = field && field.id === 'loginCaptchaField' ? 'login' : field && field.id === 'resetCaptchaField' ? 'reset' : 'register';
        refreshCaptcha(mode);
        clearCaptchaInput(mode);
      });
    });
    $$('.captcha-row .captcha-img').forEach((img) => {
      img.addEventListener('click', () => {
        const field = img.closest('.h-field');
        const mode = field && field.id === 'loginCaptchaField' ? 'login' : field && field.id === 'resetCaptchaField' ? 'reset' : 'register';
        refreshCaptcha(mode);
        clearCaptchaInput(mode);
      });
    });
    const authSwitch = $('#authSwitch');
    if (authSwitch) {
      authSwitch.addEventListener('click', () => {
        state.modalMode = authSwitch.dataset.switch === 'register' ? 'register' : 'login';
        clearAuthErrors();
        updateModalMode();
        const input = state.modalMode === 'login' ? $('#loginEmail') : $('#regEmail');
        if (input) input.focus();
      });
    }
    const loginForm = $('#loginForm');
    if (loginForm) loginForm.addEventListener('submit', submitLogin);
    const regForm = $('#registerForm');
    if (regForm) regForm.addEventListener('submit', submitRegister);
    const resetForm = $('#resetForm');
    if (resetForm) resetForm.addEventListener('submit', submitReset);

    $$('.helper-tab').forEach((b) => {
      b.addEventListener('click', () => {
        if (state.tab === b.dataset.tab) return;
        if (b.dataset.tab === 'inbox') state.inboxFilterNumber = '';
        switchTab(b.dataset.tab);
      });
    });

    const banner = $('#verifyBanner');
    if (banner) {
      banner.addEventListener('click', async (e) => {
        const sendBtn = e.target.closest('[data-action="send-verify-code"]');
        if (sendBtn) {
          try {
            await api('/api/auth/send-code', { method: 'POST', body: { email: state.user.email, purpose: 'verify' } });
            toast(t('codeSent'));
          } catch (err) { toast(err.message, true); }
          return;
        }
        const btn = e.target.closest('[data-action="verify-email"]');
        if (!btn || state.verifyBusy) return;
        const code = ($('#verifyCode') || {}).value ? $('#verifyCode').value.trim() : '';
        if (!code) { toast(t('errEmailCode'), true); return; }
        state.verifyBusy = true;
        renderVerifyBanner();
        try {
          const d = await api('/api/auth/verify-email', { method: 'POST', body: { code } });
          state.user = d.user;
          toast(t('verified'));
          renderHeader();
          renderVerifyBanner();
        } catch (err) {
          toast(err.message, true);
          state.verifyBusy = false;
          renderVerifyBanner();
        } finally {
          state.verifyBusy = false;
        }
      });
    }

    const panel = $('#helperPanel');
    if (panel) {
      panel.addEventListener('click', async (e) => {
        if (e.target && e.target.id === 'lockCountryInput') {
          if (!state.countryOpen) openCountryMenu(false);
          return;
        }
        if (e.target && e.target.id === 'lockApp') {
          if (!state.appOpen) openAppMenu(false, true);
          return;
        }
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const action = btn.dataset.action;
        if (action === 'copy') {
          const ok = await copyText(btn.dataset.copy || '');
          toast(ok ? t('copied') : t('copyFail'), !ok);
          return;
        }
        if (action === 'goto-numbers') { switchTab('numbers'); return; }
        if (action === 'goto-wallet') { closeDrawer(true); switchTab('wallet'); return; }
        if (action === 'refresh-lock-status') { loadLockStatus(false); return; }
        if (action === 'refresh-lock-messages') { loadLockMessages(false); return; }
        if (action === 'new-lock-number') { reLockNew(); return; }
        if (action === 'open-number') { openDrawer(btn.dataset.key || ''); return; }
        if (action === 'receive') { openInboxFor(btn.dataset.number || ''); return; }
        if (action === 'clear-inbox-filter') { state.inboxFilterNumber = ''; state.messages = null; loadMessages(false); return; }
        if (action === 'refresh-numbers') { loadNumbers(true); return; }
        if (action === 'numbers-view') {
          const view = btn.dataset.view === 'history' ? 'history' : 'numbers';
          state.numbersView = view;
          writeRouteHash('numbers', view);
          if (view === 'history') {
            if (!state.subHistoryYm) state.subHistoryYm = currentMonthStr();
            loadSubHistory(!(state.subHistory && state.subHistory.ym === state.subHistoryYm));
          } else {
            if (!state.numbers) loadNumbers(true); else renderPanel();
          }
          return;
        }
        if (action === 'refresh-history') { loadSubHistory(true); return; }
        if (action === 'history-prev') {
          state.subHistoryYm = shiftMonthStr(state.subHistoryYm || currentMonthStr(), -1);
          state.subHistory = null;
          loadSubHistory(true);
          return;
        }
        if (action === 'history-next') {
          const next = shiftMonthStr(state.subHistoryYm || currentMonthStr(), 1);
          if (next > currentMonthStr()) return;
          state.subHistoryYm = next;
          state.subHistory = null;
          loadSubHistory(true);
          return;
        }
        if (action === 'restore-number') {
          const rec = ((state.subHistory && state.subHistory.records) || []).find((r) => String(r.id) === String(btn.dataset.id || ''));
          if (rec) handleRestore(rec);
          return;
        }
        if (action === 'refresh-inbox') { loadMessages(false); return; }
        if (action === 'refresh-apps') { state.appsQuery = ''; loadApps(true); return; }
        if (action === 'more-apps') { state.appsLimit = (state.appsLimit || 120) + 180; renderAppsGrid(); return; }
        if (action === 'refresh-billing') { loadBilling(true); return; }
        if (action === 'toggle-fold') {
          const key = btn.dataset.fold || '';
          if (!key) return;
          if (!state.fold) state.fold = { orders: true, ledger: true };
          state.fold[key] = state.fold[key] === false;
          renderPanel();
          return;
        }
        if (action === 'order-delete') { deleteOrder(btn.dataset.id || ''); return; }
        if (action === 'pick-amount') {
          const v = Number(btn.dataset.amount);
          state.rcPreset = RC_PRESETS.includes(v) ? v : 10;
          state.rcCustom = '';
          renderPanel();
          return;
        }
        if (action === 'pick-method') {
          if (btn.disabled) return;
          state.payMethod = btn.dataset.method || '';
          renderPanel();
          return;
        }
        if (action === 'order-check') { checkAlipayOrder(btn.dataset.id || '', false); return; }
        if (action === 'reopen-pay') {
          const id = btn.dataset.id || '';
          // 先与服务端核对订单是否仍然存在（管理员删除后，用户端点击旧订单不会打开付款码）
          try {
            const fresh = await api('/api/billing/orders');
            state.orders = Array.isArray(fresh.orders) ? fresh.orders : [];
          } catch (err) {
            if (err.status === 401) { onSessionExpired(); return; }
          }
          const order = (state.orders || []).find((o) => o.id === id);
          if (!order) {
            toast(t('walletOrderGone'), true);
            renderPanel();
            loadBilling(true);
            return;
          }
          if (order.status === 'paid') {
            toast(t('walletPayPaid'));
            renderPanel();
            loadBilling(true);
            return;
          }
          if (order.method === 'crypto' && order.crypto) {
            const created = Number(order.createdAt) || Date.now();
            openPayModal({
              orderId: order.id,
              amountFen: order.amountFen,
              crypto: order.crypto,
              qrCode: order.qrCode || order.crypto.address || '',
              payUrl: '',
              createdAt: created,
              expiresAt: created + PAY_TTL_MS
            });
          } else if (order.qrCode) {
            const created = Number(order.createdAt) || Date.now();
            openPayModal({
              orderId: order.id,
              amountFen: order.amountFen,
              qrCode: order.qrCode,
              payUrl: order.payUrl || '',
              createdAt: created,
              expiresAt: created + PAY_TTL_MS
            });
          } else if (!openPayWindow(order.payUrl)) {
            toast(t('walletPayJump'), true);
          }
          return;
        }
        if (action === 'use-app') {
          state.lastApp = btn.dataset.app || '';
          const hit = (state.apps || []).find((a) => String(a.app || '').toLowerCase() === state.lastApp.toLowerCase());
          if (hit && /\+44|\bUK\b|英国/i.test(String(hit.name || '')) && (!state.lastCountry || state.lastCountry === 'US')) {
            state.lastCountry = 'GB';
            state.countryText = '';
            const cIn = $('#lockCountryInput');
            if (cIn) cIn.value = countryLabel('GB');
          }
          switchTab('get');
          const input = $('#lockApp');
          if (input) { input.focus(); }
          return;
        }
        if (action === 'country-toggle') { toggleCountryMenu(); return; }
        if (action === 'country-pick') { pickCountry(btn.dataset.code || ''); return; }
        if (action === 'app-toggle') { toggleAppMenu(); return; }
        if (action === 'app-pick') { pickApp(btn.dataset.app || ''); return; }
        if (action === 'sub' || action === 'unsub') {
          handleSubAction(action, btn.dataset.app || '', btn.dataset.number || '');
        }
      });
      // 点国家下拉的箭头/选项时保持输入框焦点（preventDefault 阻止失焦）
      panel.addEventListener('mousedown', (e) => {
        const tgt = e.target;
        if (tgt && tgt.closest && (tgt.closest('#countryComboToggle') || tgt.closest('#appComboToggle') || tgt.closest('.h-combo-item'))) e.preventDefault();
      });
      panel.addEventListener('submit', (e) => {
        if (e.target && e.target.id === 'lockForm') submitLock(e);
        else if (e.target && e.target.id === 'rechargeForm') submitRecharge(e);
      });
      panel.addEventListener('input', (e) => {
        if (e.target && e.target.id === 'rechargeAmount') {
          state.rcPreset = null;
          state.rcCustom = e.target.value;
          syncRechargeUI();
          return;
        }
        if (e.target && e.target.id === 'lockApp') {
          state.lastApp = e.target.value.trim();
          state.appMenuAll = false;
          if (!state.appOpen) openAppMenu(false, false);
          else paintAppMenu(e.target.value.trim(), resolveQuoteApp(state.lastApp || ''));
          updateAppNote();
          ensureQuote(false);
          return;
        }
        if (e.target && e.target.id === 'lockCountryInput') {
          state.countryText = e.target.value;
          onCountryInput();
          return;
        }
        if (!e.target || e.target.id !== 'appsSearch') return;
        state.appsQuery = e.target.value || '';
        state.appsLimit = 120;
        renderAppsGrid();
      });
      panel.addEventListener('change', (e) => {
        if (!e.target) return;
        if (e.target.id !== 'lockApp') return;
        closeAppMenu();
        applyAppSelection(e.target.value);
      });
      panel.addEventListener('focusin', (e) => {
        if (!e.target || e.target.id !== 'lockCountryInput') return;
        if (!state.countryOpen) openCountryMenu(false);
      });
      panel.addEventListener('focusout', (e) => {
        if (!e.target) return;
        if (e.target.id === 'lockApp') {
          setTimeout(() => {
            if (state.tab !== 'get' || state.lockBusy) return;
            const combo = $('#appCombo');
            if (combo && document.activeElement && combo.contains(document.activeElement)) return;
            closeAppMenu();
            const input = $('#lockApp');
            if (input) applyAppSelection(input.value);
          }, 120);
          return;
        }
        if (e.target.id !== 'lockCountryInput') return;
        setTimeout(() => {
          if (state.tab !== 'get' || state.lockBusy) return;
          const combo = $('#countryCombo');
          if (combo && document.activeElement && combo.contains(document.activeElement)) return;
          commitCountryInput();
        }, 120);
      });
      panel.addEventListener('keydown', (e) => {
        const tgt = e.target;
        if (tgt && tgt.id === 'lockApp') {
          if (e.key === 'ArrowDown') { e.preventDefault(); if (!state.appOpen) openAppMenu(false, true); moveAppActive(1); return; }
          if (e.key === 'ArrowUp') { e.preventDefault(); if (!state.appOpen) openAppMenu(false, true); moveAppActive(-1); return; }
          if (e.key === 'Escape') { if (state.appOpen) { e.preventDefault(); closeAppMenu(); } return; }
          if (e.key === 'Enter') {
            if (state.appOpen) {
              const menu = $('#appMenu');
              const active = menu ? menu.querySelector('.h-combo-item.is-active') : null;
              if (active) { e.preventDefault(); pickApp(active.dataset.app || ''); return; }
              closeAppMenu();
            }
            return;
          }
          return;
        }
        if (tgt && tgt.id === 'lockCountryInput') {
          if (e.key === 'ArrowDown') { e.preventDefault(); if (!state.countryOpen) openCountryMenu(false); moveCountryActive(1); return; }
          if (e.key === 'ArrowUp') { e.preventDefault(); if (!state.countryOpen) openCountryMenu(false); moveCountryActive(-1); return; }
          if (e.key === 'Escape') { if (state.countryOpen) { e.preventDefault(); closeCountryMenu(); } return; }
          if (e.key === 'Enter') {
            e.preventDefault();
            if (state.countryOpen) {
              const menu = $('#countryMenu');
              const active = menu ? menu.querySelector('.h-combo-item.is-active') : null;
              const pick = active || (menu ? menu.querySelector('.h-combo-item.is-selected') : null) || (menu ? menu.querySelector('.h-combo-item') : null);
              if (pick) { pickCountry(pick.dataset.code || ''); return; }
            }
            commitCountryInput();
            return;
          }
          return;
        }
        if (e.key !== 'Enter' && e.key !== ' ') return;
        if (tgt && tgt.classList && tgt.classList.contains('h-item') && tgt.dataset.action === 'open-number') {
          e.preventDefault();
          openDrawer(tgt.dataset.key || '');
        }
      });
      // 点击选择框外部时收起项目/国家列表并规范输入
      document.addEventListener('mousedown', (e) => {
        if (state.appOpen) {
          const appCombo = $('#appCombo');
          if (!(appCombo && e.target && appCombo.contains(e.target))) {
            closeAppMenu();
            if (state.tab === 'get' && !state.lockBusy) {
              setTimeout(() => {
                if (state.tab !== 'get' || state.lockBusy) return;
                const input = $('#lockApp');
                if (input) applyAppSelection(input.value);
              }, 0);
            }
          }
        }
        if (!state.countryOpen) return;
        const combo = $('#countryCombo');
        if (combo && e.target && combo.contains(e.target)) return;
        closeCountryMenu();
        if (state.tab === 'get' && !state.lockBusy) {
          setTimeout(() => {
            if (state.tab !== 'get' || state.lockBusy) return;
            if ($('#lockCountryInput')) commitCountryInput();
          }, 0);
        }
      });
      window.addEventListener('resize', () => {
        if (state.countryOpen) positionCountryMenu();
        if (state.appOpen) positionAppMenu();
      });
    }

    const payOverlay = $('#payModal');
    if (payOverlay) {
      payOverlay.addEventListener('click', async (e) => {
        if (e.target === payOverlay) { closePayModal(); return; }
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const action = btn.dataset.action;
        if (action === 'copy') {
          const ok = await copyText(btn.dataset.copy || '');
          toast(ok ? t('copied') : t('copyFail'), !ok);
          return;
        }
        if (action === 'close-pay') { closePayModal(); return; }
        if (action === 'check-pay') {
          const m = state.payModal;
          if (m) checkAlipayOrder(m.orderId, false);
          return;
        }
        if (action === 'open-pay-url') {
          const m = state.payModal;
          if (!m || !m.payUrl) { toast(t('payJumpFail'), true); return; }
          if (!openPayWindow(m.payUrl)) window.location.href = m.payUrl;
          return;
        }
        if (action === 'retry-pay') { retryPay(); return; }
      });
    }

    const drawer = $('#numberDrawer');
    if (drawer) {
      drawer.addEventListener('click', async (e) => {
        if (e.target === drawer) { closeDrawer(); return; }
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const action = btn.dataset.action;
        if (action === 'close-drawer') { closeDrawer(); return; }
        if (action === 'copy') {
          const ok = await copyText(btn.dataset.copy || '');
          toast(ok ? t('copied') : t('copyFail'), !ok);
          return;
        }
        if (action === 'receive') { openInboxFor(btn.dataset.number || ''); return; }
        if (action === 'sub' || action === 'unsub') {
          handleSubAction(action, btn.dataset.app || '', btn.dataset.number || '');
        }
      });
      drawer.addEventListener('input', (e) => {
        if (e.target && e.target.id === 'drawerNote') {
          saveNumberNote(e.target.dataset.phone || '', e.target.value);
        }
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (state.dialogOpen) return; // 通用弹窗自行处理 Esc
      const payOverlay = $('#payModal');
      if (payOverlay && !payOverlay.hidden) { closePayModal(); return; }
      const drawer = $('#numberDrawer');
      if (drawer && !drawer.hidden) { closeDrawer(); return; }
      const overlay = $('#authModal');
      if (overlay && !overlay.hidden) { closeAuthModal(); return; }
      closeUserMenu();
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) pingPresence();
    });

    window.addEventListener('hashchange', () => {
      if (!state.user) return;
      const r = parseRouteHash();
      if (r.tab === state.tab && (r.tab !== 'numbers' || r.numbersView === state.numbersView)) return;
      state.numbersView = r.numbersView;
      if (r.tab === 'numbers' && r.numbersView === 'history' && !state.subHistoryYm) state.subHistoryYm = currentMonthStr();
      if (r.tab === 'inbox') state.inboxFilterNumber = '';
      switchTab(r.tab);
    });

    document.addEventListener('jm:langchange', (e) => {
      lang = e.detail && e.detail.lang === 'en' ? 'en' : 'zh';
      if (state.countryText && state.lastCountry && matchCountryText(state.countryText) === state.lastCountry) state.countryText = '';
      applyStatic();
      updateModalMode();
      if (state.user) {
        renderStatus();
        renderPanel();
        if (state.payModal) renderPayModal();
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 启动
   * ------------------------------------------------------------------ */
  function init() {
    if (typeof history !== 'undefined' && 'scrollRestoration' in history) {
      try { history.scrollRestoration = 'manual'; } catch (e) { /* 忽略 */ }
    }
    // 先按地址栏 hash 恢复菜单，再渲染/拉取数据：刷新后停留在原菜单页面（无 hash 时默认验证码助手）
    applyRouteHashToState();
    applyStatic();
    updateModalMode();
    renderHeader();
    bindEvents();
    refreshSession();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
