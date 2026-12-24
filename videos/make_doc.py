# -*- coding: utf-8 -*-
"""根据 specs.py 生成中文脚本与发布文案文档 videos/scripts-zh.md（时间点取自真实配音时长）。"""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import build_videos as bv  # noqa: E402
import specs  # noqa: E402

SCENE_LABEL = {
    ("top",): "首屏：文章标题 + 导语 + 三个卖点标签",
    ("card", 0): "滚动到第 1 张卡片（平台优势 / 适用场景 / 常见痛点）",
    ("card", 1): "滚动到第 2 张卡片（为什么选择 JM / 解决方案与步骤）",
    ("card", 2): "滚动到「操作步骤」卡片，缓慢下移展示 4 步",
    ("card", 3): "滚动到「费用说明」卡片",
    ("cta",): "停在底部「用一个第二号码，安心完成各类验证」+「立即获取号码」按钮",
}


def ts(t):
    return f"{int(t) // 60}:{t % 60:04.1f}"


def natural_scene_label(v, i, scene):
    kind = v["kind"]
    t = scene["target"]
    if t[0] == "top":
        return SCENE_LABEL[t]
    if t[0] == "card":
        idx = t[1]
        if kind == "platform":
            names = {0: "「使用 JM 验证 %s 的优势」卡片" % v["name"], 2: "「操作步骤」卡片（4 步）", 3: "「费用说明」卡片"}
        elif kind == "country":
            names = {0: "「号码区号与适用场景」卡片", 2: "「操作步骤」卡片（4 步）", 3: "「费用说明」卡片"}
        else:
            names = {0: "「常见痛点」卡片", 1: "「JM 解决方案与步骤」卡片", 2: "「费用说明」卡片"}
        return "缓慢滚动到 " + names[idx]
    return SCENE_LABEL[("cta",)]


def main():
    cache = {}
    for v in specs.VIDEOS:
        scenes, cues, ranges, mix, total, sr = bv.build_timeline(v)
        cache[v["id"]] = (scenes, cues, ranges, total)
    lines = []
    w = lines.append
    w("# JM 中文短视频脚本（10 条 · 录屏 + 中文配音 + 字幕）\n")
    w("> 口播与字幕为同一份文案；字幕逐句硬字幕烧录，无声播放也能看懂。配音为 AI 合成（zh-CN 女声，见 `specs.py` 中 `VOICE` / `RATE`），录屏取自 www.911f.top 对应页面真实画面。\n")
    w("**通用发布建议**\n")
    w("- 竖屏 `9x16` 发抖音 / 小红书 / 视频号 / TikTok / YouTube Shorts；横屏 `16x9` 发 B 站 / YouTube / Facebook。\n"
      "- 简介或置顶评论放对应页面链接；小红书、抖音对正文外链有限制时，用「主页简介 + 置顶评论 + 私信关键词」承接。\n"
      "- 发布后把后台访客记录按「只看真人」筛选，渠道链接加 `?ref=dy` / `?ref=xhs` / `?ref=shipinhao` 区分来源。\n"
      "- 口播避免「保证成功」「破解」「绕过验证」等表述；统一话术：收不到验证码不收费，能否送达取决于平台与号段。\n")
    w("| # | 视频主题 | 对应页面 | 时长 | 竖屏文件 | 横屏文件 |")
    w("|---|---|---|---|---|---|")
    for i, v in enumerate(specs.VIDEOS, 1):
        scenes, cues, ranges, total = cache[v["id"]]
        w(f"| {i:02d} | {v['title']} | https://{specs.SITE}/{v['file']} | {total + 0.5:.0f}s | `{v['id']}_9x16.mp4` | `{v['id']}_16x9.mp4` |")
    w("")
    for i, v in enumerate(specs.VIDEOS, 1):
        scenes, cues, ranges, total = cache[v["id"]]
        url = f"https://{specs.SITE}/{v['file']}"
        w(f"## {i:02d} · {v['title']}\n")
        w(f"- **对应页面**：{url}")
        w(f"- **口播 / 字幕语言**：中文 · 时长约 {total + 0.5:.0f} 秒（{len(cues)} 句口播）")
        w(f"- **封面大字建议**：{COVER.get(v['id'], v['name'])}")
        w("- **分镜与口播**：\n")
        w("| 镜头 | 画面 | 口播 / 字幕 |")
        w("|---|---|---|")
        ci = 0
        for si, (sc, (s0, s1)) in enumerate(zip(scenes, ranges)):
            word = "①②③④⑤"[si]
            w(f"| {word} | {natural_scene_label(v, si, sc)} | |")
            shift = 0.5 if sc is scenes[0] else 0
            for c in cues:
                if s0 - 0.01 <= c["start"] < s1:
                    w(f"| | `{ts(c['start'] + shift)} – {ts(c['end'] + shift)}` | {c['text']} |")
        w("")
        w(f"- **发布文案（抖音 / 小红书 / 视频号）**：{v['desc']}")
        w(f"- **话题标签**：{' '.join('#' + t for t in v['tags'])}")
        w(f"- **置顶评论**：完整图文教程看这里 → {url} （或：主页简介有入口，需要哪个平台的教程评论告诉我）\n")
    w("---\n")
    w("## 重新生成 / 修改\n")
    w("- 改文案：编辑 `videos/specs.py` 里对应视频的 `scenes`（按场景分组，每句一条字幕）和 `title` / `desc` / `tags`。\n")
    w("- 换声音：改 `specs.py` 顶部 `VOICE`（如 `zh-CN-YunxiNeural`）与 `RATE`，删掉 `.workbuddy/tmp/tts_cache` 后重跑。\n")
    w("- 重录：`python videos/build_videos.py --fmt both`（或 `--fmt portrait --only 01` 只重录第 1 条）；需要本机已装 Edge 及 `pip install edge-tts imageio-ffmpeg playwright`。\n")
    w("- 成片位于 `videos/output/`，中间素材在 `videos/build/<id>/<format>/`。\n")
    (HERE / "scripts-zh.md").write_text("\n".join(lines), encoding="utf-8")
    print("written", HERE / "scripts-zh.md", len(lines), "lines")


COVER = {
    "01-chatgpt": "ChatGPT 要手机验证？",
    "02-claude": "Claude 只认海外号？",
    "03-telegram": "Telegram 收不到码？",
    "04-whatsapp": "WhatsApp 注册验证",
    "05-google": "Google 两步验证",
    "06-discord": "Discord 手机验证",
    "07-tiktok": "TikTok 验证码收不到",
    "08-us-number": "只认美国号码？",
    "09-uk-number": "只认英国号码？",
    "10-privacy": "别再交出手机号",
}

if __name__ == "__main__":
    main()
