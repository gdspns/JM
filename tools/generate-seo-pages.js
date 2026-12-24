#!/usr/bin/env node
/**
 * 生成 JM 站点的中英文长尾 SEO 静态页面与 sitemap.xml。
 * 用法：node tools/generate-seo-pages.js
 * 页面目录：guides/、numbers/、solutions/（英文版在 en/ 下）
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BASE = 'https://www.911f.top';

const UI = {
  zh: {
    lang: 'zh-CN', home: '首页', helper: '验证码助手', guides: '平台教程', numbers: '国家号码',
    solutions: '使用场景', privacy: '隐私政策', terms: '用户协议', switch: 'English',
    cta: '立即获取号码', ctaTitle: '用一个第二号码，安心完成各类验证',
    ctaText: 'JM 提供美国、加拿大、英国、澳大利亚及中国香港本地号码，不成功不收费，支持长期订阅保留。',
    whyTitle: '为什么选择 JM', stepsTitle: '操作步骤', feeTitle: '费用说明',
    feeBody: 'JM 提供两类号码：普通订阅号码可收发短信、接打电话并用于支持平台的验证码，平均约 USD 1.99/月（以 JM Coins 结算）；专用接码号码按项目订阅，仅用于特定平台的验证码，按条计费，未成功收到验证码不收费。实际价格以页面实时报价为准。',
    relatedTitle: '相关内容', faqTitle: '常见问题', disclaimer: 'JM 与页面中提到的第三方平台无隶属或合作关系。请遵守各平台服务条款，勿将号码用于银行、金融、支付等敏感验证。',
    feat1: ['多地区本地号码', '美国、加拿大、英国、澳大利亚及中国香港号码，适配不同平台的地区要求。'],
    feat2: ['保护主号隐私', '不再向各类网站透露个人常用手机号，减少骚扰与信息关联。'],
    feat3: ['不成功不收费', '仅在成功接收到验证码时计费，费用透明，可按需订阅保留号码。'],
    step1: ['登录 JM', '通过网页端或 App 登录，进入「验证码助手」。'],
    step2: ['选择平台与国家', '在验证列表中选择目标平台，并挑选合适的号码所属国家/地区。'],
    step3: ['获取号码并填写', '获取号码后，复制到目标平台的手机号或验证页面。'],
    step4: ['查看短信验证码', '回到 JM 查看收到的短信并输入验证码；如需长期使用，可在首次接码后订阅保留该号码。'],
    commonFaq: [
      ['收不到验证码怎么办？', '可先确认在 JM 中选择的平台与国家是否与目标平台要求一致，随后尝试更换号码。由于各平台风控与运营商策略会变化，JM 无法保证 100% 送达；未成功收到验证码不会扣费。'],
      ['JM 的号码是共享的吗？', '部分号码为共享号码，到期后会冻结一段时间再重新分配。若希望长期稳定使用，建议首次接码成功后订阅该号码。'],
      ['支持哪些充值方式？', '支持微信、支付宝、PayPal、USDT/USDC/ETH/BCH 等加密货币，以及 App Store / Google Play 充值。'],
      [' JM 需要实名认证吗？', '使用 JM 虚拟号码无需实名认证，可保护个人身份与常用手机号隐私。']
    ]
  },
  en: {
    lang: 'en', home: 'Home', helper: 'Verification Helper', guides: 'Guides', numbers: 'Numbers by Country',
    solutions: 'Use Cases', privacy: 'Privacy Policy', terms: 'Terms', switch: '中文',
    cta: 'Get a Number', ctaTitle: 'Use a second number for worry-free verification',
    ctaText: 'JM provides local numbers in the US, Canada, the UK, Australia and Hong Kong, China. No charge for failed verifications, with optional monthly renewal.',
    whyTitle: 'Why Choose JM', stepsTitle: 'How It Works', feeTitle: 'Pricing',
    feeBody: 'JM offers two types of numbers: standard renewable numbers for calls, texts and supported OTP verifications (averaging around USD 1.99/month, billed in JM Coins), and app-specific verification numbers charged per received SMS. You are only charged when a verification code is successfully received. See live pricing on the site.',
    relatedTitle: 'Related Resources', faqTitle: 'Frequently Asked Questions',
    disclaimer: 'JM is not affiliated with any third-party platform mentioned on this page. Please follow each platform\'s terms of service and do not use numbers for banking, financial or payment verification.',
    feat1: ['Local numbers in multiple regions', 'US, Canadian, UK, Australian and Hong Kong, China numbers to match regional verification requirements.'],
    feat2: ['Keep your primary number private', 'Avoid sharing your real mobile number with websites and reduce spam and data linkage.'],
    feat3: ['No charge for failed verifications', 'Pay only when a code is successfully delivered, with optional subscription to keep a number.'],
    step1: ['Sign in to JM', 'Log in via the web app or mobile app and open the SMS Verification Code Helper.'],
    step2: ['Pick a platform and country', 'Select the target app or website and choose a number from the supported country/region.'],
    step3: ['Get your number and enter it', 'Copy the number shown in JM and paste it into the platform\'s phone verification field.'],
    step4: ['Read your SMS code', 'Return to JM to view the incoming SMS and enter the code. Subscribe after first use if you want to keep the number long term.'],
    commonFaq: [
      ['What if I do not receive the verification code?', 'Check that the selected platform and country match the requirements of the website, then try a different number. Delivery depends on each platform and carrier, so JM cannot guarantee 100% success; failed verifications are not charged.'],
      ['Are JM numbers shared?', 'Some numbers are shared and are frozen for a period before being reassigned. If you need a number long term, subscribe to it after your first successful verification.'],
      ['Which payment methods are supported?', 'WeChat Pay, Alipay, PayPal, USDT/USDC/ETH/BCH and other cryptocurrencies, plus App Store / Google Play top-ups.'],
      ['Do I need real-name registration?', 'No. JM virtual numbers do not require real-name verification, helping protect your identity and primary mobile number.']
    ]
  }
};

const PLATFORMS = [
  {
    slug: 'chatgpt', icon: 'assets/GPT.svg', cat: ['AI 助手', 'AI Assistant'],
    zh: { name: 'ChatGPT', lead: '注册 ChatGPT 或在新设备登录时，OpenAI 可能要求通过手机号接收验证短信。使用 JM 的海外第二号码，可以在不暴露个人主号的前提下完成验证，并减少个人号码与多个 AI 账户的关联。', why: 'ChatGPT 的手机号验证对号码地区与号段较为敏感，建议在 JM 中选择「ChatGPT」并优先选择美国、英国或加拿大号码，按页面提示完成短信验证；如未收到验证码，可更换号码重试，未成功不收费。', faq: [['ChatGPT 支持中国 +86 手机号验证吗？', 'ChatGPT 的手机号验证要求会因地区与时间变化，通常建议使用海外号码。具体以注册页面当时的提示为准。'], ['注册 ChatGPT 后还需要保留号码吗？', '如果计划长期使用该账户，或担心后续触发安全验证，建议首次成功后订阅该号码，避免号码被回收后无法接收验证码。']] },
    en: { name: 'ChatGPT', lead: 'OpenAI may ask for a mobile number when you create a ChatGPT account or sign in from a new device. A JM overseas second number lets you complete SMS verification without exposing your personal SIM or linking it to every AI account you open.', why: 'ChatGPT verification can be sensitive to number region and range. Select ChatGPT in JM and start with a US, UK or Canadian number, then follow the prompt on screen. If a code does not arrive, try another number; failed verifications are not charged.', faq: [['Does ChatGPT accept Chinese +86 numbers?', 'Verification requirements vary by region and can change over time. An overseas number is generally required. Always follow the live prompt on the sign-up screen.'], ['Should I keep the number after signing up?', 'If you plan to use the account long term, subscribe after your first successful verification so the number is not reassigned and you can still receive future codes.']] }
  },
  {
    slug: 'telegram', icon: '', cat: ['消息收发', 'Messaging'],
    zh: { name: 'Telegram', lead: '注册 Telegram 或在新设备登录时，Telegram 会向绑定的手机号发送登录验证码。使用 JM 的海外第二号码接收验证码，可以把手上的常用号码留给自己，让社群与工作沟通使用独立号码。', why: '在 JM 验证码助手中选择「Telegram」与号码国家，获取号码后填入 Telegram 登录页面，再回到 JM 查看验证码短信即可；如需长期持有该账户，建议在首次接码后订阅该号码。', faq: [['Telegram 验证码收不到怎么办？', 'Telegram 可能通过短信或应用内消息发送验证码。若短信未到达，可更换号码重试，未成功收到验证码不会扣费。'], ['JM 号码可以长期绑定 Telegram 吗？', '可以。首次接码成功后订阅该号码，即可在订阅期内持续持有，用于后续登录与安全验证。']] },
    en: { name: 'Telegram', lead: 'When you sign up for Telegram or log in on a new device, Telegram sends a login code to your linked number. A JM overseas second number receives that code for you, so your personal number stays private and your communities stay separate from your main SIM.', why: 'Select Telegram and a country in the JM helper, enter the number on the Telegram login screen, then read the code back in JM. Subscribe after first use if you want to keep the account on the same number long term.', faq: [['What if the Telegram code does not arrive?', 'Telegram may deliver codes by SMS or in-app message. If the SMS does not arrive, try another number in JM; failed verifications are not charged.'], ['Can I keep a JM number linked to Telegram long term?', 'Yes. Subscribe after your first successful verification to keep the number for future logins and security checks.']] }
  },
  {
    slug: 'apple-id', icon: 'assets/Apple.png', cat: ['应用平台', 'App & Platform'],
    zh: { name: 'Apple ID', lead: '注册或登录 Apple ID 时，Apple 通常会要求通过短信或电话验证一个手机号。使用 JM 的海外第二号码，可以在不暴露个人主号的前提下完成验证，并保护 Apple 账户与个人号码之间的关联。', why: 'Apple 对部分地区的号码验证较严格，建议选择美国、加拿大、英国或澳大利亚等当地号码，并在 JM 中直接选择「Apple / Apple ID」项目，获取经过预检的号码。', faq: [['Apple ID 验证支持语音验证码吗？', '部分 Apple 验证场景可能提供电话语音验证。JM 的普通订阅号码支持接打电话，可按需选择；具体以目标页面要求与号码能力为准。'], ['注册 Apple ID 后还能保留这个号码吗？', '可以。首次接码成功后订阅该号码，即可继续用于后续的账户安全验证与找回，避免号码被重新分配。']] },
    en: { name: 'Apple ID', lead: 'Apple often asks for a mobile number via SMS or phone call when you create or sign in to an Apple ID. A JM second number lets you complete verification without exposing your personal SIM number.', why: 'Apple verification can be strict about region. Choose a US, Canadian, UK or Australian number and select the Apple / Apple ID option in JM for a number pre-checked for that service.', faq: [['Does Apple ID verification support voice calls?', 'Some Apple flows offer a phone call option. JM standard subscription numbers support incoming calls; availability depends on the verification screen and the number type.'], ['Can I keep the number after creating my Apple ID?', 'Yes. Subscribe after the first successful verification to keep the same number for future security checks and account recovery.']] }
  },
  {
    slug: 'tiktok', icon: 'assets/TikTok.png', cat: ['社交网络', 'Social Networking'],
    zh: { name: 'TikTok', lead: 'TikTok 在注册、异地登录或开启创作者功能时可能要求手机号短信验证。使用 JM 提供的美国、加拿大、英国等本地号码，可顺利完成短信验证并把常用手机号留给更重要的事。', why: '在 JM 验证码助手中选择「TikTok」与号码国家，系统展示的是针对该平台预检过的号码，可减少因号段不支持而收不到短信的情况。', faq: [['TikTok 更换绑定手机号时必须用原号码吗？', '具体规则以 TikTok 当前账户安全策略为准。若需要长期管理 TikTok 账户，建议首次验证后订阅并保留 JM 号码。']] },
    en: { name: 'TikTok', lead: 'TikTok may request SMS verification when you sign up, log in from a new device, or enable creator features. A JM local number helps you verify without sharing your personal mobile number.', why: 'Select TikTok and a country in the JM helper to see numbers pre-checked for TikTok SMS delivery, reducing failed attempts caused by unsupported number ranges.', faq: [['Do I need the old number to change my TikTok phone number?', 'Rules depend on TikTok\'s current account security policy. If you manage a TikTok account long term, consider subscribing to keep your JM number.']] }
  },
  {
    slug: 'wechat', icon: 'assets/WeChat.png', cat: ['消息收发', 'Messaging'],
    zh: { name: '微信', lead: '注册或登录微信、以及为海外业务开通额外账户时，可能需要一个可接收短信的手机号。JM 提供美、加、英、澳及中国香港本地号码，帮助你在不占用个人主号的情况下完成验证。', why: '在 JM 中选择「微信」项目与号码地区，获取号码后按微信页面提示填写并及时查看短信。若需长期绑定，建议订阅该号码以免到期回收。', faq: [['微信绑定 JM 号码后多久需要续费？', '普通订阅号码按月续订；号码到期后可能被回收并重新分配，请及时更新微信中绑定的联系方式。']] },
    en: { name: 'WeChat', lead: 'Signing up or signing in to WeChat, or setting up an additional account for overseas business, may require an SMS-capable mobile number. JM offers US, Canadian, UK, Australian and Hong Kong, China numbers for this purpose.', why: 'Choose WeChat and a region in the JM helper, then enter the number on the WeChat screen and check JM for the incoming SMS. Subscribe if you plan to keep the number bound long term.', faq: [['How long can I keep a JM number bound to WeChat?', 'Standard numbers renew monthly. Once a number expires it may be reassigned, so update your WeChat contact number promptly if you stop renewing.']] }
  },
  {
    slug: 'google', icon: 'assets/Google.png', cat: ['应用平台', 'App & Platform'],
    zh: { name: 'Google', lead: '注册 Google 账号、开启两步验证或恢复账户时，Google 常要求手机号验证。使用 JM 的海外本地号码，可以减少个人号码被各类服务关联，同时满足 Google 对地区号码的要求。', why: '建议在 JM 中选择「Google」并挑选美国或英国等号码，按 Google 页面提示完成短信或语音验证；长期使用的号码可直接订阅保留。', faq: [['Google 两步验证可以用 JM 号码接收短信吗？', '普通订阅号码支持接收短信与通话，可用于支持短信验证的两步验证流程；请留意 Google 对号码复用的限制，长期绑定建议订阅专属号码。']] },
    en: { name: 'Google', lead: 'Google often requests phone verification when creating an account, enabling 2-Step Verification, or recovering access. A JM overseas local number helps keep your personal number unlinked from multiple services.', why: 'Select Google and a US or UK number in JM, then follow the on-screen SMS or voice verification prompt. Subscribe to keep a number you use regularly.', faq: [['Can a JM number receive Google 2-Step Verification SMS?', 'Standard subscription numbers support SMS and calls. Because Google may restrict reused numbers, subscribing to a dedicated number is recommended for long-term 2-Step Verification.']] }
  },
  {
    slug: 'amazon', icon: 'assets/Amazon.png', cat: ['电商平台', 'E-commerce'],
    zh: { name: 'Amazon', lead: '注册 Amazon 买家或卖家账户、绑定双重身份验证时，Amazon 会发送短信验证码。JM 的美国、加拿大、英国、澳大利亚号码可用于接收这类验证短信，同时保护主号隐私。', why: 'JM 的专用接码项目包含 Amazon，按项目提供经过预检的号码；在验证码助手中选择平台后即可查看对应价格与可用号码。', faq: [['Amazon 卖家注册对号码有什么要求？', 'Amazon 通常要求可接收短信的当地号码，且对号码历史较为敏感。建议选择订阅型号码长期绑定，避免共享号码带来的验证不稳定。']] },
    en: { name: 'Amazon', lead: 'Amazon sends SMS codes when you create a buyer or seller account or set up two-step verification. JM US, Canadian, UK and Australian numbers can receive these codes while keeping your personal number private.', why: 'JM offers app-specific verification numbers for Amazon. Choose the platform in the helper to see live pricing and pre-checked numbers.', faq: [['What number requirements apply to Amazon seller registration?', 'Amazon generally expects an SMS-capable local number and may scrutinize number history. A renewable subscription number is more reliable for long-term seller accounts than a shared number.']] }
  },
  {
    slug: 'whatsapp', icon: '', cat: ['消息收发', 'Messaging'],
    zh: { name: 'WhatsApp', lead: 'WhatsApp 注册和登录需要短信或语音验证手机号。使用 JM 的第二号码，可以在不把个人常用号连接到 WhatsApp 的情况下完成验证，并将工作与生活沟通分开。', why: '在 JM 中选择「WhatsApp」及目标国家，获取号码后按 WhatsApp 提示输入；若希望长期保留该 WhatsApp 账户，请订阅号码以持续持有。', faq: [['WhatsApp 支持语音验证码吗？', 'WhatsApp 通常提供短信与电话语音两种验证方式。JM 普通订阅号码同时支持短信与通话，可按页面提示选择。']] },
    en: { name: 'WhatsApp', lead: 'WhatsApp requires SMS or voice verification of a mobile number on sign-up and login. A JM second number lets you verify without linking your personal SIM to WhatsApp and helps separate work from personal chats.', why: 'Select WhatsApp and a country in JM, then enter the number in WhatsApp. Subscribe to the number if you intend to keep the account long term.', faq: [['Does WhatsApp support voice verification with JM numbers?', 'WhatsApp usually offers both SMS and voice call verification. JM standard subscription numbers support texts and calls, so you can follow the option shown on screen.']] }
  },
  {
    slug: 'discord', icon: 'assets/Discord.png', cat: ['通讯', 'Communication'],
    zh: { name: 'Discord', lead: 'Discord 在注册新账户或触发安全校验时，可能要求进行手机号验证。JM 提供多地区真实号码，帮助你完成验证，同时避免个人手机号出现在社区平台。', why: '在 JM 验证码助手选择「Discord」与国家，获取号码后输入 Discord 验证页面并查看短信即可。', faq: [['Discord 手机号验证会收费吗？', 'JM 仅在成功收到验证码时按对应项目计费，未收到验证码不收费；具体单价以助手页面实时报价为准。']] },
    en: { name: 'Discord', lead: 'Discord may ask for phone verification when creating an account or completing a security check. JM real numbers across multiple regions help you verify without exposing your personal mobile number.', why: 'Choose Discord and a country in the JM helper, enter the number on Discord, and read the SMS back in JM.', faq: [['Am I charged if Discord verification fails?', 'JM only charges when a verification code is successfully received. Check the live rate shown in the helper before requesting a number.']] }
  },
  {
    slug: 'netflix', icon: 'assets/Netflix.png', cat: ['娱乐', 'Entertainment'],
    zh: { name: 'Netflix', lead: '在部分地区注册或重新激活 Netflix 账户时，平台可能要求手机号验证。JM 的美国、英国、加拿大等当地号码可用来接收验证短信，方便管理地区账户且保护主号。', why: '在 JM 中选择「Netflix」并挑选与账户地区匹配的号码，按页面提示完成验证；需要长期续费的账户建议订阅号码。', faq: [['Netflix 验证对号码地区有要求吗？', '不同地区的验证策略可能不同，通常建议使用与账户地区一致的当地号码，具体以 Netflix 页面提示为准。']] },
    en: { name: 'Netflix', lead: 'In some regions, Netflix asks for mobile verification when creating or reactivating an account. JM US, UK and Canadian local numbers can receive those SMS codes while protecting your primary number.', why: 'Select Netflix and a country matching your account region in JM, then complete the verification prompt. Subscribe if the account is long term.', faq: [['Does Netflix require a number from a specific region?', 'Verification rules vary by region. A local number matching the account region is generally the safest choice, subject to what Netflix displays.']] }
  },
  {
    slug: 'ebay', icon: 'assets/eBay.png', cat: ['电商平台', 'E-commerce'],
    zh: { name: 'eBay', lead: 'eBay 注册、异地登录或账户安全设置时可能发送短信验证码。使用 JM 的海外本地号码接收验证码，可以减少个人号码被多个电商平台共用带来的骚扰。', why: '在 JM 中选择「eBay」项目与号码国家，按提示填写号码并回到 JM 读取验证码；用于经营的账户建议订阅保留专属号码。', faq: [['eBay 账户手机号可以换成 JM 号码长期用吗？', '可以，但请在 eBay 账户设置中完成绑定，并持续订阅对应 JM 号码，避免号码回收后影响账户安全验证。']] },
    en: { name: 'eBay', lead: ' eBay may send SMS codes for sign-up, new-device login, or security settings. Receiving them through a JM local number reduces spam caused by sharing your personal number across marketplaces.', why: 'Pick eBay and a country in JM, enter the number on eBay, and read the code in JM. Subscribe if the number is tied to a business account.', faq: [['Can I keep a JM number on my eBay account long term?', 'Yes. Bind it in eBay account settings and keep the JM subscription active so the number is not reassigned.']] }
  },
  {
    slug: 'etsy', icon: 'assets/Etsy.png', cat: ['电商平台', 'E-commerce'],
    zh: { name: 'Etsy', lead: 'Etsy 注册与开店流程中常需要手机号短信验证。JM 的美国、加拿大、英国、澳大利亚等号码可帮助完成验证，让店铺联系号码与个人号码分开。', why: '在 JM 验证码助手选择「Etsy」及国家，获取号码后输入 Etsy 页面；若用于店铺运营，订阅后可持续持有该号码。', faq: [['Etsy 开店验证收不到短信怎么办？', '可更换国家/号码重试，并确认在 JM 中选择的项目为 Etsy。未成功收到验证码不会产生费用。']] },
    en: { name: 'Etsy', lead: 'Etsy often requires SMS verification during sign-up and shop setup. JM US, Canadian, UK and Australian numbers help you verify while keeping your shop and personal numbers separate.', why: 'Select Etsy and a country in the JM helper, enter the number on Etsy, and check JM for the SMS. Subscribe if the number is used for your shop.', faq: [['What if Etsy SMS does not arrive?', 'Try another country or number and confirm Etsy is selected in JM. You are not charged for failed verifications.']] }
  },
  {
    slug: 'temu', icon: 'assets/Temu.png', cat: ['电商平台', 'E-commerce'],
    zh: { name: 'Temu', lead: '注册 Temu 或在新设备登录时可能需要手机号验证。使用 JM 第二号码完成验证，可以减少个人号码收到的营销短信与账户关联。', why: '在 JM 中选择「Temu」与号码国家，获取后按 Temu 提示填写并查看短信验证码。', faq: [['Temu 验证码短信多久到达？', '通常情况下验证码会在短时间内送达；若延迟或未收到，可在 JM 中更换号码重试，未成功不收费。']] },
    en: { name: 'Temu', lead: 'Temu may ask for phone verification on sign-up or new-device login. A JM second number helps you complete it without exposing your personal number to marketing and account linking.', why: 'Select Temu and a country in JM, enter the number on Temu, and read the SMS code in JM.', faq: [['How long does a Temu SMS take?', 'Codes usually arrive quickly. If delayed or missing, switch to another number in JM; failed verifications are not charged.']] }
  },
  {
    slug: 'bumble', icon: 'assets/Bumble.png', cat: ['社交网络', 'Social Networking'],
    zh: { name: 'Bumble', lead: 'Bumble 注册时需要手机号验证。使用 JM 的海外号码可以在保护个人主号隐私的同时完成验证，减少社交平台与真实身份的直接关联。', why: '在 JM 中选择「Bumble」与号码所属国家，获取号码后填写至 Bumble 并查看短信；长期使用的号码建议订阅保留。', faq: [['Bumble 是否会对号码进行复用检测？', '各社交平台风控策略不同，建议使用订阅型号码并遵循平台使用规范，避免频繁更换设备与登录地点。']] },
    en: { name: 'Bumble', lead: 'Bumble requires mobile verification at sign-up. A JM overseas number lets you complete it while keeping your personal number private and reducing direct identity linkage.', why: 'Choose Bumble and a country in JM, enter the number on Bumble, and read the SMS. Subscribe if you plan to keep the account.', faq: [['Does Bumble check for reused numbers?', 'Platform screening varies. A renewable subscription number, together with normal usage habits, is more dependable than frequently rotated numbers.']] }
  },
  {
    slug: 'hinge', icon: 'assets/Hinge.png', cat: ['社交网络', 'Social Networking'],
    zh: { name: 'Hinge', lead: 'Hinge 在注册时通过短信验证手机号。JM 提供美国、加拿大、英国、澳大利亚及中国香港号码，帮助你在不提供个人主号的情况下完成验证。', why: '在 JM 验证码助手选择「Hinge」及目标地区，获取号码后输入 Hinge 验证页面并读取短信。', faq: [['Hinge 验证失败会扣费吗？', '不会。JM 仅在成功收到验证码时计费，未收到验证码不产生扣费。']] },
    en: { name: 'Hinge', lead: 'Hinge verifies mobile numbers by SMS at sign-up. JM US, Canadian, UK, Australian and Hong Kong, China numbers let you complete verification without sharing your personal number.', why: 'Select Hinge and the target region in the JM helper, enter the number on Hinge, and read the code in JM.', faq: [['Am I charged if Hinge verification fails?', 'No. JM only charges when a verification code is successfully received.']] }
  },
  {
    slug: 'claude', icon: 'assets/Claude.svg', cat: ['AI 助手', 'AI Assistant'],
    zh: { name: 'Claude', lead: '注册 Claude 或开通 Claude Pro 时，Anthropic 可能要求海外手机号验证。JM 的美国、加拿大、英国等号码可接收验证短信，方便国内用户完成账户注册与验证。', why: '在 JM 中选择「Claude」与支持的国家，获取号码后填入 Claude 注册页面；如需长期使用该账号，建议订阅该号码用于后续安全验证。', faq: [['Claude 支持中国 +86 手机号验证吗？', 'Claude 的手机号验证对号码地区有要求，通常需使用海外号码。具体以 Claude 注册页面当时提示为准。']] },
    en: { name: 'Claude', lead: 'Anthropic may require an overseas mobile number when creating a Claude account or upgrading to Claude Pro. JM US, Canadian and UK numbers can receive the verification SMS.', why: 'Select Claude and a supported country in JM, enter the number on the Claude sign-up screen, and subscribe if you want to keep the number for future security checks.', faq: [['Does Claude accept Chinese +86 numbers?', 'Claude verification is region-sensitive and generally requires an overseas number. Check the live prompt on Claude\'s sign-up page.']] }
  },
  {
    slug: 'x-twitter', icon: '', cat: ['社交网络', 'Social Networking'],
    zh: { name: 'X（Twitter）', lead: '注册 X（原 Twitter）或进行账户安全验证时，平台可能要求手机号验证。使用 JM 的海外号码可完成验证，同时保护个人常用号码不被关联。', why: '在 JM 验证码助手选择「X / Twitter」与号码国家，获取号码后按 X 的提示填写并查看短信验证码。', faq: [['X 提示号码被拒绝怎么办？', '部分号段可能被平台限制，可在 JM 中更换其他国家或号码重试；未成功收到验证码不收费。']] },
    en: { name: 'X (Twitter)', lead: 'X, formerly Twitter, may require a mobile number when creating an account or completing a security check. A JM overseas number helps you verify without linking your personal SIM.', why: 'Select X / Twitter and a country in the JM helper, enter the number on X, and read the SMS code in JM.', faq: [['What if X says the number is not accepted?', 'Some number ranges can be restricted. Try another country or number in JM; failed verifications are not charged.']] }
  }
];

const COUNTRIES = [
  {
    slug: 'us', dial: '+1',
    zh: { name: '美国', title: '美国虚拟手机号：接收短信验证码与国际通话 | JM', lead: 'JM 提供美国本地虚拟手机号（+1），可用于接收美国平台短信验证码、拨打国际长途与保护个人主号隐私。支持按月订阅保留，不成功不收费。', scene: '适合注册要求美国号码的 App 与服务、接收 Amazon / Apple ID / Google / TikTok 等平台验证码，以及需要美国本地号码沟通的场景。', faq: [['美国号码可以收发短信和接打电话吗？', '普通订阅号码支持收发短信与通话；专用接码号码仅用于指定平台的验证码，购买前请查看对应说明。'], ['美国号码可以在 JM 中长期保留吗？', '可以。选择按月订阅后，号码在订阅期内归您使用，避免到期被回收分配。']] },
    en: { name: 'United States', title: 'US Virtual Phone Number for SMS Verification & Calls | JM', lead: 'JM provides US local virtual numbers (+1) for receiving SMS verification codes, affordable international calling, and keeping your primary number private. Monthly renewal available; no charge for failed verifications.', scene: 'Ideal for services that require a US number, SMS verification on Amazon, Apple ID, Google and TikTok, and communicating with a US local number.', faq: [['Can a US JM number send and receive SMS and calls?', 'Standard subscription numbers support texting and calling; app-specific verification numbers are limited to codes for the selected platform. Check each plan before ordering.'], ['Can I keep a US number long term?', 'Yes. With a monthly subscription the number stays assigned to your account for the subscription period.']] }
  },
  {
    slug: 'ca', dial: '+1',
    zh: { name: '加拿大', title: '加拿大虚拟手机号：在线接收验证码与短信 | JM', lead: 'JM 提供加拿大本地号码（+1），适合注册需要加拿大号码的平台、接收短信验证码及保护隐私，支持灵活订阅。', scene: '适合北美账户验证、加拿大本地服务注册，以及希望使用加拿大区号与北美联系人沟通的用户。', faq: [['加拿大号码与美国号码都是 +1，怎么区分？', 'JM 会在获取号码时明确标注所属国家与区号，可按目标平台对地区的要求选择对应国家。']] },
    en: { name: 'Canada', title: 'Canadian Virtual Phone Number for SMS Verification | JM', lead: 'JM offers Canadian local numbers (+1) for registering on platforms that require a Canadian number, receiving SMS codes, and keeping your main number private.', scene: 'Suitable for North American account verification, Canadian local services, and calling or texting with a Canadian area code.', faq: [['Both Canada and the US use +1. How do I tell them apart?', 'JM labels each number with its country and area code, so you can pick the exact region required by the platform.']] }
  },
  {
    slug: 'uk', dial: '+44',
    zh: { name: '英国', title: '英国虚拟手机号：接收英国短信验证码 | JM', lead: 'JM 提供英国本地虚拟号码（+44），可接收英国网站与应用的短信验证码，用于账户验证、隐私保护及国际沟通。', scene: '适合需要英国号码的电商、社交与金融以外类服务注册，以及接收英国本地服务的短信通知。', faq: [['英国号码能用于国际通话吗？', '普通订阅号码支持通话功能，具体资费与可拨打地区请在 JM 内查看实时说明。']] },
    en: { name: 'United Kingdom', title: 'UK Virtual Phone Number for SMS Codes | JM', lead: 'JM provides UK local virtual numbers (+44) to receive SMS verification codes from UK websites and apps, protect your privacy, and stay reachable internationally.', scene: 'Useful for UK e-commerce, social and community services, and receiving SMS notices from UK-based providers.', faq: [['Can a UK number make international calls?', 'Standard subscription numbers support calling. Check current rates and destination coverage inside JM.']] }
  },
  {
    slug: 'au', dial: '+61',
    zh: { name: '澳大利亚', title: '澳大利亚虚拟手机号：接收澳洲短信验证码 | JM', lead: 'JM 提供澳大利亚本地号码（+61），可用于澳洲平台注册、短信验证码接收与第二号码隐私保护。', scene: '适合要求澳大利亚手机号验证的网站与服务，以及需要澳洲本地号码接收短信的用户。', faq: [['澳洲号码收不到验证码怎么办？', '可先在 JM 中确认所选平台与号码国家是否正确，再更换号码重试；未成功收到验证码不收费。']] },
    en: { name: 'Australia', title: 'Australia Virtual Phone Number for SMS Verification | JM', lead: 'JM provides Australian local numbers (+61) for Australian platform sign-ups, SMS verification codes, and second-number privacy.', scene: 'Suitable for websites that require an Australian mobile number and for receiving SMS from Australian services.', faq: [['What if an Australian SMS code does not arrive?', 'Confirm the platform and country selected in JM, then try another number. Failed verifications are not charged.']] }
  },
  {
    slug: 'hk', dial: '+852',
    zh: { name: '中国香港', title: '中国香港虚拟手机号：接收短信验证码 | JM', lead: 'JM 提供中国香港本地号码（+852），可用于接收香港地区平台短信验证码、注册本地账户并保护个人主号隐私。', scene: '适合需要中国香港号码的社交、电商与本地服务验证，以及希望将香港地区账户与个人号码分开的用户。', faq: [['中国香港号码支持哪些功能？', '普通订阅号码支持收发短信与通话，可用于支持短信验证的平台；具体可用项目以 JM 助手内显示为准。']] },
    en: { name: 'Hong Kong, China', title: 'Hong Kong, China Virtual Phone Number for SMS | JM', lead: 'JM provides local numbers in Hong Kong, China (+852) for receiving SMS verification codes from regional platforms, registering local accounts, and protecting your primary number.', scene: 'Suitable for regional social, e-commerce and local service verification, and for keeping regional accounts separate from your personal SIM.', faq: [['What can a Hong Kong, China number do?', 'Standard subscription numbers support SMS and calls for supported platforms. See live availability in the JM helper.']] }
  }
];

const SOLUTIONS = [
  {
    slug: 'free-trial-accounts',
    zh: {
      title: '免费试用账户注册：用海外第二号码完成手机号验证 | JM',
      lead: '许多海外 AI 工具、开发者平台与软件试用需要绑定海外手机号才能开通。JM 提供美加英澳及中国香港本地号码，帮助完成验证并保护个人主号。',
      pains: [['地区限制', '部分平台不接受 +86 等号码，导致注册流程中断。'], ['主号隐私风险', '把个人手机号填给大量试用服务，容易收到营销短信与数据关联。'], ['短期需求不想长期占用', '按项目或按月灵活使用，不成功不收费。']],
      steps: [['选择目标平台', '在 JM 验证码助手中选择需要验证的 App / 网站（如 Claude、Google 等）。'], ['挑选国家与号码', '选择美国、加拿大、英国、澳大利亚或中国香港号码，查看实时报价。'], ['获取号码完成验证', '把号码填入目标平台，回到 JM 查看短信验证码并输入。'], ['按需订阅或释放', '需要长期使用的号码可在首次接码后订阅保留，短期验证则无需续费。']],
      faq: [['JM 支持 Claude、ChatGPT 等 AI 平台的验证吗？', 'JM 支持众多热门平台，可在验证码助手的平台列表中查询；如未列出可联系客服确认是否可预检。'], ['试用账户验证失败会扣费吗？', '不会。JM 仅在成功收到验证码后按对应价格扣费。']]
    },
    en: {
      title: 'Free Trial Account Setup with a Second Phone Number | JM',
      lead: 'Many overseas AI tools, developer platforms and software trials require an overseas mobile number to activate. JM provides local numbers in the US, Canada, the UK, Australia and Hong Kong, China to complete verification while protecting your primary SIM.',
      pains: [['Regional limits', 'Some platforms reject certain country codes and interrupt sign-up.'], ['Privacy exposure', 'Entering your real mobile number on many trial services invites spam and data linkage.'], ['Short-term need', 'Use by project or by month, with no charge for failed verifications.']],
      steps: [['Select the platform', 'Pick the app or website in the JM Verification Code Helper.'], ['Choose a country and number', 'Select a US, Canadian, UK, Australian or Hong Kong, China number and review live pricing.'], ['Verify', 'Enter the JM number on the platform, then read the SMS code back in JM.'], ['Renew or release', 'Subscribe after first use if you need the number long term; otherwise simply let it expire.']],
      faq: [['Does JM support AI platforms such as Claude?', 'JM supports many popular apps. Check the platform list in the helper or contact support to request a pre-check.'], ['Am I charged if trial verification fails?', 'No. JM only charges when a verification code is successfully received.']]
    }
  },
  {
    slug: 'privacy-protection',
    zh: {
      title: '保护主号隐私：用第二手机号隔离网站注册与骚扰 | JM',
      lead: '在各类网站、社区与电商留下个人手机号，容易带来营销短信、号码泄露与跨平台身份关联。JM 第二号码将验证场景与个人主号隔开。',
      pains: [['营销与骚扰短信', '注册后用不了多久便收到大量推广与验证码轰炸。'], ['数据关联', '同一手机号关联多个平台后，个人画像更容易被拼合。'], ['号码更换成本高', '主号一旦更换，需要逐个更新已绑定的重要账户。']],
      steps: [['开通 JM 账户', '网页端或 App 登录，无需实名认证即可进入验证码助手。'], ['按场景获取号码', '为不同类别的服务选择当地号码接收验证码。'], ['长期账户订阅保留', '对需要长期登录或找回的账户，订阅该号码避免被重新分配。'], ['主号只留给重要账户', '银行、支付等敏感服务仍建议使用本人实名主号。']],
      faq: [['使用虚拟号码能完全避免信息泄露吗？', '第二号码可显著降低主号暴露与跨平台关联，但仍需遵守各平台规范，妥善保管账户密码。'], ['JM 会泄露我的信息吗？', '请参照 JM 隐私政策。JM 不要求实名认证，也不会向第三方出售您的账户信息。']]
    },
    en: {
      title: 'Protect Your Primary Number with a Second Phone Number | JM',
      lead: 'Leaving your real mobile number across websites, communities and marketplaces can lead to marketing spam, number leaks and cross-platform identity linking. A JM second number keeps verification separate from your primary SIM.',
      pains: [['Spam and unwanted SMS', 'Promotional texts and verification floods often follow sign-up.'], ['Data linkage', 'Reusing one number makes it easier to connect your profiles across services.'], ['Costly number changes', 'Switching your real SIM means updating every important account one by one.']],
      steps: [['Create a JM account', 'Sign in on the web or app; no real-name registration is required.'], ['Get a number per use case', 'Choose a regional number for each category of service.'], ['Subscribe for long-term accounts', 'Renew numbers tied to accounts you will keep so they are not reassigned.'], ['Reserve your main SIM', 'Keep your real, verified number for banking and payment services.']],
      faq: [['Does a virtual number eliminate all privacy risk?', 'A second number greatly reduces exposure and cross-platform linking, but you should still follow each platform\'s rules and protect your credentials.'], ['Will JM disclose my information?', 'See the JM Privacy Policy. JM does not require real-name verification and does not sell your account information.']]
    }
  },
  {
    slug: 'multi-account-management',
    zh: {
      title: '多号码与多账号管理：一号专用与灵活续费 | JM',
      lead: '如果你需要分别管理多个项目、地区账户或工作与生活场景，JM 的多号码管理与按月订阅可以帮助每个账户拥有稳定、独立的联系方式。',
      pains: [['号码反复使用触发风控', '同一号码在多个账户间重复使用，容易触发平台安全校验。'], ['共享号码到期被回收', '号码到期后重新分配，可能影响账户找回与后续验证。'], ['管理分散效率低', '在多个页面之间切换与续费耗费时间。']],
      steps: [['按项目规划号码', '在 JM 中为不同平台或地区选择独立号码，避免混用。'], ['首次接码后订阅', '验证成功后订阅该号码，确保持续持有并降低被复用概率。'], ['集中查看与续费', '在「我的号码」中统一管理订阅状态与到期时间。'], ['配合 API 自动化', '有批量需求的开发者可联系 JM 了解 API 集成方案。']],
      faq: [['订阅号码和一次性接码有什么区别？', '一次性/专用接码号码用于指定平台的验证码，按条计费；订阅号码可收发短信、接打电话并长期按月保留。'], ['多号码管理支持哪些地区？', '目前提供美国、加拿大、英国、澳大利亚及中国香港等地区号码，具体以 JM 内实时库存为准。']]
    },
    en: {
      title: 'Multiple Numbers & Account Management | JM',
      lead: 'If you manage several projects, regional accounts, or work and personal scenarios, JM multi-number management and monthly subscriptions give each account a stable, independent contact number.',
      pains: [['Reused numbers trigger checks', 'Using one number across many accounts can trigger platform security screens.'], ['Shared numbers get reassigned', 'An expired number may go to someone else, affecting recovery and later verification.'], ['Scattered management', 'Tracking renewals across pages wastes time.']],
      steps: [['Plan one number per project', 'Select separate numbers by platform or region in JM.'], ['Subscribe after first use', 'Renew a number after successful verification to keep it assigned to you.'], ['Manage centrally', 'Review subscriptions and expiry dates under "My Numbers".'], ['Explore API automation', 'Developers with larger workflows can contact JM about API integration.']],
      faq: [['What is the difference between a subscription number and a one-time verification number?', 'Verification numbers are app-specific and charged per received SMS; subscription numbers support calls and texts and can be renewed monthly.'], ['Which regions are available?', 'The US, Canada, the UK, Australia and Hong Kong, China are offered; check live inventory in JM.']]
    }
  }
];

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function jsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}
function write(rel, content) {
  const full = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

function renderPage(cfg) {
  const t = UI[cfg.lang];
  const zh = cfg.lang === 'zh';
  const alt = cfg.altUrl ? `${BASE}${cfg.altUrl}` : '';
  const canonical = `${BASE}${cfg.url}`;
  const homeUrl = zh ? '/' : '/en/';
  const prefix = zh ? '' : '/en';
  const crumbs = cfg.crumbs.map((c, i) => i === cfg.crumbs.length - 1
    ? `<span>${esc(c[0])}</span>`
    : `<a href="${esc(c[1])}">${esc(c[0])}</a><span aria-hidden="true"> / </span>`).join('');
  const faqJson = cfg.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } }));
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: cfg.crumbs.map((c, i) => ({
          '@type': 'ListItem', position: i + 1, name: c[0], item: BASE + (c[1] === '/' ? '/' : c[1])
        }))
      },
      {
        '@type': 'Article',
        headline: cfg.title,
        description: cfg.desc,
        url: canonical,
        inLanguage: t.lang,
        author: { '@type': 'Organization', name: 'JM', url: BASE + '/' },
        publisher: { '@type': 'Organization', name: 'JM', url: BASE + '/' }
      },
      { '@type': 'FAQPage', mainEntity: faqJson }
    ]
  };
  const cssPath = zh ? '/assets/seo-pages.css' : '/assets/seo-pages.css';
  const hreflang = zh
    ? `<link rel="alternate" hreflang="zh-CN" href="${canonical}">${alt ? `\n<link rel="alternate" hreflang="en" href="${alt}">` : ''}\n<link rel="alternate" hreflang="x-default" href="${canonical}">`
    : `<link rel="alternate" hreflang="en" href="${canonical}">${alt ? `\n<link rel="alternate" hreflang="zh-CN" href="${alt}">` : ''}\n<link rel="alternate" hreflang="x-default" href="${alt || canonical}">`;

  return `<!DOCTYPE html>
<html lang="${t.lang}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(cfg.title)}</title>
<meta name="description" content="${esc(cfg.desc)}">
<meta name="keywords" content="${esc(cfg.keywords)}">
<meta name="robots" content="index,follow,max-snippet:-1">
<meta name="theme-color" content="#130c05">
<link rel="canonical" href="${canonical}">
${hreflang}
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<meta property="og:type" content="article">
<meta property="og:site_name" content="JM">
<meta property="og:locale" content="${zh ? 'zh_CN' : 'en_US'}">
<meta property="og:title" content="${esc(cfg.title)}">
<meta property="og:description" content="${esc(cfg.desc)}">
<meta property="og:url" content="${canonical}">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${jsonLd(ld)}</script>
<link rel="stylesheet" href="${cssPath}">
</head>
<body>
<div class="topbar"><div class="topbar-inner">
  <a class="brand" href="${homeUrl}"><img src="/assets/favicon.svg" alt="JM">JM</a>
  <nav class="nav" aria-label="主导航">
    <a href="${homeUrl}">${t.home}</a>
    <a href="/#helperSection">${t.helper}</a>
    <a href="${prefix}/guides/">${t.guides}</a>
    <a href="${prefix}/numbers/">${t.numbers}</a>
    <a href="${prefix}/solutions/">${t.solutions}</a>
    <a href="/privacy.html">${t.privacy}</a>
    <a href="/terms.html">${t.terms}</a>
    <a href="${esc(alt || canonical)}">${t.switch}</a>
    <a class="nav-cta" href="/#helperSection">${t.cta}</a>
  </nav>
</div></div>
<div class="wrap">
  <div class="crumb">${crumbs}</div>
  <header class="hero">
    ${cfg.icon ? `<div class="app-head"><img src="/${esc(cfg.icon)}" alt="${esc(cfg.iconAlt || cfg.title)}" width="58" height="58"></div>` : ''}
    <h1>${esc(cfg.title)}</h1>
    <p class="lead">${esc(cfg.lead)}</p>
    <div class="meta-row"><span class="badge">${t.lang === 'zh-CN' ? '不成功不收费' : 'No charge for failed verifications'}</span><span class="badge">${t.lang === 'zh-CN' ? '无需实名认证' : 'No real-name registration'}</span><span class="badge">US / CA / UK / AU / HK</span></div>
  </header>
  ${cfg.body}
  <section class="card" id="faq"><h2>${t.faqTitle}</h2>${cfg.faq.map(([q, a]) => `<div class="faq-item"><h3>${esc(q)}</h3><p>${esc(a)}</p></div>`).join('')}</section>
  <section class="card"><h2>${t.relatedTitle}</h2><div class="links">${cfg.related.map(([label, href]) => `<a class="pill" href="${esc(href)}">${esc(label)}</a>`).join('')}</div></section>
  <div class="cta-box"><h2>${t.ctaTitle}</h2><p>${t.ctaText}</p><a class="btn" href="/#helperSection">${t.cta}</a></div>
  <p class="note">${t.disclaimer}</p>
</div>
<footer><div class="wrap"><span>© ${new Date().getFullYear()} JM · ${t.ctaTitle}</span><span><a href="/privacy.html">${t.privacy}</a> · <a href="/terms.html">${t.terms}</a></span></div></footer>
<script src="/assets/visitor-track.js"></script>
<script src="/assets/contact-float.js?v=20261224c" defer></script>
</body>
</html>
`;
}

function commonBody(t) {
  return `
  <section class="card"><h2>${t.whyTitle}</h2><div class="grid">
    <div class="tile"><strong>${esc(t.feat1[0])}</strong><span>${esc(t.feat1[1])}</span></div>
    <div class="tile"><strong>${esc(t.feat2[0])}</strong><span>${esc(t.feat2[1])}</span></div>
    <div class="tile"><strong>${esc(t.feat3[0])}</strong><span>${esc(t.feat3[1])}</span></div>
  </div></section>
  <section class="card"><h2>${t.stepsTitle}</h2><ol class="steps">
    ${[t.step1, t.step2, t.step3, t.step4].map(([h, p]) => `<li><strong>${esc(h)}</strong><p>${esc(p)}</p></li>`).join('')}
  </ol></section>
  <section class="card"><h2>${t.feeTitle}</h2><p>${esc(t.feeBody)}</p></section>`;
}

const pages = []; // { url, altUrl, lastmod, priority }
const today = new Date().toISOString().slice(0, 10);

// 1. 平台教程页
for (const p of PLATFORMS) {
  for (const lang of ['zh', 'en']) {
    const t = UI[lang], d = p[lang];
    const zh = lang === 'zh';
    const url = `${zh ? '' : '/en'}/guides/${p.slug}.html`;
    const altUrl = `${zh ? '/en' : ''}/guides/${p.slug}.html`;
    const title = zh
      ? `如何接收 ${d.name} 短信验证码：${d.name} 虚拟手机号教程 | JM`
      : `How to Receive a ${d.name} Verification Code with a Virtual Number | JM`;
    const lead = zh
      ? `${d.lead} 本指南介绍如何用 JM 第二号码完成 ${d.name} 手机号验证。`
      : `${d.lead} This guide explains how to complete ${d.name} phone verification with a JM second number.`;
    const desc = zh
      ? `用 JM 海外虚拟手机号接收 ${d.name} 短信验证码，保护个人主号隐私。${d.why} 不成功不收费，支持长期订阅。`
      : `Receive ${d.name} SMS verification codes with a JM virtual phone number and keep your primary number private. No charge for failed verifications.`;
    const keywords = zh
      ? `${d.name}验证码,${d.name}手机号验证,${d.name}虚拟号码,接码,海外手机号,短信验证码,JM`
      : `${d.name} verification code, ${d.name} virtual phone number, SMS verification, second phone number, OTP, JM`;
    const body = `<section class="card"><h2>${zh ? '使用 JM 验证 ' + d.name + ' 的优势' : 'Why use JM for ' + d.name + ' verification'}</h2><p>${esc(d.why)}</p></section>` + commonBody(t);
    const related = [
      [zh ? `${d.name} 验证常见问题` : `${d.name} verification FAQ`, '#' + (zh ? 'faq' : 'faq')],
      ...PLATFORMS.filter(x => x.slug !== p.slug).slice(0, 2).map(x => [zh ? `${x[lang].name} 验证码教程` : `${x[lang].name} verification guide`, `${zh ? '' : '/en'}/guides/${x.slug}.html`]),
      [zh ? '美国虚拟手机号' : 'US virtual number', `${zh ? '' : '/en'}/numbers/us.html`],
      [zh ? '免费试用账户注册' : 'Free trial account setup', `${zh ? '' : '/en'}/solutions/free-trial-accounts.html`],
      [zh ? '返回首页' : 'Back to home', zh ? '/' : '/en/']
    ];
    const faq = [...d.faq, ...t.commonFaq];
    write(url, renderPage({
      lang, url, altUrl, title, desc, keywords, lead, body, faq, related,
      icon: p.icon, iconAlt: d.name,
      crumbs: [[t.home, zh ? '/' : '/en/'], [t.guides, `${zh ? '' : '/en'}/guides/`], [d.name, url]]
    }));
    pages.push({ url, altUrl, lastmod: today, priority: '0.8' });
  }
}

// 2. 国家号码页
for (const c of COUNTRIES) {
  for (const lang of ['zh', 'en']) {
    const t = UI[lang], d = c[lang], zh = lang === 'zh';
    const url = `${zh ? '' : '/en'}/numbers/${c.slug}.html`;
    const altUrl = `${zh ? '/en' : ''}/numbers/${c.slug}.html`;
    const title = zh ? d.title : d.title;
    const lead = d.lead;
    const desc = zh
      ? `${d.name}虚拟手机号（${c.dial}）在线接收短信验证码，支持通话与按月订阅，保护个人主号隐私，不成功不收费。`
      : `Get a ${d.name} virtual phone number (${c.dial}) for SMS verification and calls. Keep your primary number private with JM.`;
    const keywords = zh
      ? `${d.name}虚拟手机号,${d.name}手机号,${d.name}接码,${c.dial}号码,接收短信验证码,海外号码,JM`
      : `${d.name} virtual phone number, ${d.name} SMS verification, ${c.dial} number, disposable number, JM`;
    const body = `
    <section class="card"><h2>${zh ? '号码区号与适用场景' : 'Country code and use cases'}</h2>
      <p>${zh ? `${d.name}号码区号为 <strong>${c.dial}</strong>。` : `The country code for ${d.name} is <strong>${c.dial}</strong>.`} ${esc(d.scene)}</p>
      <div class="grid"><div class="tile"><strong>${esc(t.feat1[0])}</strong><span>${esc(t.feat1[1])}</span></div>
      <div class="tile"><strong>${esc(t.feat2[0])}</strong><span>${esc(t.feat2[1])}</span></div></div>
    </section>` + commonBody(t);
    const related = [
      ...COUNTRIES.filter(x => x.slug !== c.slug).slice(0, 3).map(x => [zh ? `${x[lang].name}虚拟号码` : `${x[lang].name} virtual number`, `${zh ? '' : '/en'}/numbers/${x.slug}.html`]),
      ...PLATFORMS.slice(0, 3).map(x => [zh ? `${x[lang].name} 验证码教程` : `${x[lang].name} verification guide`, `${zh ? '' : '/en'}/guides/${x.slug}.html`]),
      [zh ? '保护主号隐私' : 'Protect your primary number', `${zh ? '' : '/en'}/solutions/privacy-protection.html`],
      [zh ? '返回首页' : 'Back to home', zh ? '/' : '/en/']
    ];
    write(url, renderPage({
      lang, url, altUrl, title, desc, keywords, lead, body,
      faq: [...d.faq, ...t.commonFaq], related,
      crumbs: [[t.home, zh ? '/' : '/en/'], [t.numbers, `${zh ? '' : '/en'}/numbers/`], [d.name, url]]
    }));
    pages.push({ url, altUrl, lastmod: today, priority: '0.8' });
  }
}

// 3. 场景解决方案页
for (const s of SOLUTIONS) {
  for (const lang of ['zh', 'en']) {
    const t = UI[lang], d = s[lang], zh = lang === 'zh';
    const url = `${zh ? '' : '/en'}/solutions/${s.slug}.html`;
    const altUrl = `${zh ? '/en' : ''}/solutions/${s.slug}.html`;
    const desc = zh ? `${d.lead} JM 提供美加英澳及中国香港第二号码，不成功不收费，支持按月订阅。` : `${d.lead} JM second numbers with no charge for failed verifications.`;
    const keywords = zh
      ? '第二手机号,虚拟号码,隐私保护,多账号管理,试用账户注册,海外手机号验证,短信验证码,JM'
      : 'second phone number, virtual number, privacy protection, multiple accounts, free trial signup, SMS verification, JM';
    const body = `
    <section class="card"><h2>${zh ? '常见痛点' : 'Common challenges'}</h2><div class="grid">
      ${d.pains.map(([h, p]) => `<div class="tile"><strong>${esc(h)}</strong><span>${esc(p)}</span></div>`).join('')}
    </div></section>
    <section class="card"><h2>${zh ? 'JM 解决方案与步骤' : 'How JM solves it'}</h2><ol class="steps">
      ${d.steps.map(([h, p]) => `<li><strong>${esc(h)}</strong><p>${esc(p)}</p></li>`).join('')}
    </ol></section>
    <section class="card"><h2>${t.feeTitle}</h2><p>${esc(t.feeBody)}</p></section>`;
    const related = [
      ...COUNTRIES.slice(0, 3).map(x => [zh ? `${x[lang].name}虚拟号码` : `${x[lang].name} virtual number`, `${zh ? '' : '/en'}/numbers/${x.slug}.html`]),
      ...PLATFORMS.slice(0, 3).map(x => [zh ? `${x[lang].name} 验证码教程` : `${x[lang].name} verification guide`, `${zh ? '' : '/en'}/guides/${x.slug}.html`]),
      [zh ? '返回首页' : 'Back to home', zh ? '/' : '/en/']
    ];
    write(url, renderPage({
      lang, url, altUrl, title: d.title, desc, keywords, lead: d.lead, body,
      faq: [...d.faq, ...t.commonFaq], related,
      crumbs: [[t.home, zh ? '/' : '/en/'], [t.solutions, `${zh ? '' : '/en'}/solutions/`], [d.title.split('：')[0].slice(0, 24), url]]
    }));
    pages.push({ url, altUrl, lastmod: today, priority: '0.7' });
  }
}

// 4. 分类索引页（中英各 3 个）
const INDEX_PAGES = [
  { url: '/guides/', altUrl: '/en/guides/', lang: 'zh', title: '平台短信验证码教程大全 | JM', desc: '查看 JM 支持的各大平台短信验证码接收教程：Apple ID、TikTok、微信、Google、Amazon、WhatsApp、Discord、Claude 等。', items: PLATFORMS.map(p => [`${p.zh.name} 验证码教程`, `/guides/${p.slug}.html`]), crumbs: [['首页', '/'], ['平台教程', '/guides/']] },
  { url: '/en/guides/', altUrl: '/guides/', lang: 'en', title: 'SMS Verification Guides for Popular Apps | JM', desc: 'Step-by-step guides for receiving SMS verification codes on Apple ID, TikTok, WeChat, Google, Amazon, WhatsApp, Discord, Claude and more with JM.', items: PLATFORMS.map(p => [`${p.en.name} verification guide`, `/en/guides/${p.slug}.html`]), crumbs: [['Home', '/en/'], ['Guides', '/en/guides/']] },
  { url: '/numbers/', altUrl: '/en/numbers/', lang: 'zh', title: '各国虚拟手机号：美国、加拿大、英国、澳大利亚、中国香港 | JM', desc: '按需选择美国、加拿大、英国、澳大利亚及中国香港虚拟手机号，接收短信验证码、拨打电话并保护主号隐私。', items: COUNTRIES.map(c => [`${c.zh.name}虚拟手机号（${c.dial}）`, `/numbers/${c.slug}.html`]), crumbs: [['首页', '/'], ['国家号码', '/numbers/']] },
  { url: '/en/numbers/', altUrl: '/numbers/', lang: 'en', title: 'Virtual Phone Numbers by Country | JM', desc: 'Choose virtual phone numbers in the United States, Canada, United Kingdom, Australia and Hong Kong, China for SMS verification and calls.', items: COUNTRIES.map(c => [`${c.en.name} virtual number (${c.dial})`, `/en/numbers/${c.slug}.html`]), crumbs: [['Home', '/en/'], ['Numbers by Country', '/en/numbers/']] },
  { url: '/solutions/', altUrl: '/en/solutions/', lang: 'zh', title: '第二手机号使用场景：试用注册、隐私保护与多账号管理 | JM', desc: '了解如何用 JM 第二号码注册海外试用账户、隔离主号隐私、管理多个号码与账户。', items: SOLUTIONS.map(s => [s.zh.title.split('：')[0], `/solutions/${s.slug}.html`]), crumbs: [['首页', '/'], ['使用场景', '/solutions/']] },
  { url: '/en/solutions/', altUrl: '/solutions/', lang: 'en', title: 'Second Phone Number Use Cases | JM', desc: 'Use a JM second number for free trial signups, primary number privacy and managing multiple accounts.', items: SOLUTIONS.map(s => [s.en.title, `/en/solutions/${s.slug}.html`]), crumbs: [['Home', '/en/'], ['Use Cases', '/en/solutions/']] }
];
for (const idx of INDEX_PAGES) {
  const t = UI[idx.lang];
  const cards = `<section class="card"><h2>${t.guides}${idx.lang === 'zh' ? ' / 列表' : ' / Index'}</h2><div class="links">${idx.items.map(([label, href]) => `<a class="pill" href="${esc(href)}">${esc(label)}</a>`).join('')}</div></section>`;
  write(idx.url.replace(/^\//, '') + '/index.html', renderPage({
    lang: idx.lang, url: idx.url, altUrl: idx.altUrl, title: idx.title, desc: idx.desc,
    keywords: 'JM,虚拟手机号,短信验证码,第二号码,接码', lead: idx.desc, body: cards,
    faq: t.commonFaq, related: [[t.home, idx.lang === 'zh' ? '/' : '/en/']], crumbs: idx.crumbs
  }));
  pages.push({ url: idx.url, altUrl: idx.altUrl, lastmod: today, priority: '0.9' });
}

// 5. 英文首页（与中文首页互为 hreflang）
{
  const t = UI.en;
  const enHomeBody = `
  <section class="card"><h2>What you can do with a JM second number</h2><div class="grid">
    <div class="tile"><strong>${esc(t.feat1[0])}</strong><span>${esc(t.feat1[1])}</span></div>
    <div class="tile"><strong>${esc(t.feat2[0])}</strong><span>${esc(t.feat2[1])}</span></div>
    <div class="tile"><strong>${esc(t.feat3[0])}</strong><span>${esc(t.feat3[1])}</span></div>
  </div></section>
  <section class="card"><h2>Explore JM resources</h2><div class="links">
    <a class="pill" href="/en/guides/">SMS verification guides (${PLATFORMS.length})</a>
    <a class="pill" href="/en/numbers/">Virtual numbers by country (${COUNTRIES.length})</a>
    <a class="pill" href="/en/solutions/">Second number use cases (${SOLUTIONS.length})</a>
    ${PLATFORMS.slice(0, 8).map(p => `<a class="pill" href="/en/guides/${p.slug}.html">${esc(p.en.name)} verification code</a>`).join('')}
    ${COUNTRIES.map(c => `<a class="pill" href="/en/numbers/${c.slug}.html">${esc(c.en.name)} virtual number</a>`).join('')}
  </div></section>` + commonBody(t);
  write('en/index.html', renderPage({
    lang: 'en', url: '/en/', altUrl: '/',
    title: 'JM: Online SMS Verification & International Calling Platform',
    desc: 'JM provides US, Canadian, UK, Australian and Hong Kong, China virtual phone numbers to receive SMS verification codes and make international calls. Starting at USD 1.99/month, no charge for failed verifications.',
    keywords: 'online SMS verification, virtual phone number, second phone number, receive SMS online, OTP, international calling, JM',
    lead: 'Receive OTP and SMS verification codes, make affordable international calls and protect your primary mobile number with a JM second phone number.',
    body: enHomeBody, faq: t.commonFaq,
    related: [['中文首页', '/'], ['Guides', '/en/guides/'], ['Numbers', '/en/numbers/'], ['Use Cases', '/en/solutions/']],
    crumbs: [['Home', '/en/']]
  }));
}

// 6. sitemap.xml（含语言交替链接）
const baseUrls = [
  { url: '/', altUrl: '/en/', lastmod: today, priority: '1.0' },
  { url: '/en/', altUrl: '/', lastmod: today, priority: '0.95' },
  { url: '/privacy.html', lastmod: today, priority: '0.4' },
  { url: '/terms.html', lastmod: today, priority: '0.4' },
  ...pages
];
const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
  baseUrls.map(p => {
    let alts = '';
    if (p.altUrl) {
      const isEn = p.url.startsWith('/en/');
      const zhUrl = isEn ? p.altUrl : p.url;
      const enUrl = isEn ? p.url : p.altUrl;
      alts = `\n    <xhtml:link rel="alternate" hreflang="zh-CN" href="${BASE}${zhUrl}"/>\n    <xhtml:link rel="alternate" hreflang="en" href="${BASE}${enUrl}"/>\n    <xhtml:link rel="alternate" hreflang="x-default" href="${BASE}${zhUrl}"/>`;
    }
    return `  <url>\n    <loc>${BASE}${p.url}</loc>\n    <lastmod>${p.lastmod}</lastmod>\n    <priority>${p.priority}</priority>${alts}\n  </url>`;
  }).join('\n') + '\n</urlset>\n';
write('sitemap.xml', sitemap);

console.log(`Generated ${baseUrls.length} sitemap URLs (${pages.length + 1} new pages + 3 core pages).`);
