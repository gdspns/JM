# -*- coding: utf-8 -*-
"""录屏 + 中文配音 + 字幕流水线。

用法：
  python videos/build_videos.py --fmt portrait --only 01
  python videos/build_videos.py --fmt both
输出：videos/output/<id>_<9x16|16x9>.mp4
"""
import argparse
import asyncio
import hashlib
import json
import math
import os
import shutil
import subprocess
import sys
import time
import urllib.request
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))

import specs  # noqa: E402
import edge_tts  # noqa: E402
import imageio_ffmpeg  # noqa: E402

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
PORT = 8899
BASE = f"http://127.0.0.1:{PORT}"
CACHE = ROOT / ".workbuddy" / "tmp" / "tts_cache"
WORK = HERE / "build"
OUT = HERE / "output"
FONTS_DIR = "C:/Windows/Fonts"

FORMATS = {
    "portrait": dict(name="9x16", w=720, h=1280, fs=40, maxc=15, maxlines=3, pad=10, ml=28, mr=28, mv=168,
                     drift_scale=1.0, wm_pos=("right", "bottom")),
    "landscape": dict(name="16x9", w=1280, h=720, fs=34, maxc=25, maxlines=2, pad=8, ml=50, mr=50, mv=24,
                      drift_scale=0.75, wm_pos=("right", "top")),
}


def log(msg):
    print(msg, flush=True)


# ---------------------------------------------------------------- server
def ensure_server():
    try:
        with urllib.request.urlopen(f"{BASE}/guides/chatgpt.html", timeout=3) as r:
            if r.status == 200:
                return None
    except Exception:
        pass
    proc = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"],
                            cwd=str(ROOT), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(30):
        time.sleep(0.3)
        try:
            with urllib.request.urlopen(f"{BASE}/guides/chatgpt.html", timeout=2) as r:
                if r.status == 200:
                    return proc
        except Exception:
            continue
    raise RuntimeError("local preview server did not start")


# ---------------------------------------------------------------- TTS
async def _tts_one(text, path):
    comm = edge_tts.Communicate(text, specs.VOICE, rate=specs.RATE)
    await comm.save(str(path))


def tts_cue(text):
    CACHE.mkdir(parents=True, exist_ok=True)
    key = hashlib.sha1(f"{specs.VOICE}|{specs.RATE}|{text}".encode("utf-8")).hexdigest()[:16]
    mp3 = CACHE / f"{key}.mp3"
    if not (mp3.exists() and mp3.stat().st_size > 800):
        for attempt in range(3):
            try:
                asyncio.run(_tts_one(text, mp3))
                if mp3.exists() and mp3.stat().st_size > 800:
                    break
            except Exception as e:  # noqa: BLE001
                log(f"  TTS retry {attempt + 1}: {e}")
                time.sleep(1.2)
        else:
            raise RuntimeError(f"TTS failed: {text}")
    return mp3


def decode_pcm(mp3):
    sr = 44100
    raw = subprocess.run(
        [FFMPEG, "-v", "error", "-i", str(mp3), "-f", "s16le", "-ac", "1", "-ar", str(sr), "-"],
        check=True, stdout=subprocess.PIPE).stdout
    return np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0


# ---------------------------------------------------------------- subtitles
def wrap_cue(text, maxc, maxlines):
    t = text.strip()
    if len(t) <= maxc:
        return [t]
    # 按标点切成分句，再贪心拼进各行
    clauses, buf = [], ""
    for ch in t:
        buf += ch
        if ch in "，。？！、；：":
            clauses.append(buf)
            buf = ""
    if buf:
        clauses.append(buf)
    lines, cur = [], ""
    for c in clauses:
        if len(cur) + len(c) <= maxc:
            cur += c
            continue
        if cur:
            lines.append(cur)
            cur = ""
        while len(c) > maxc:
            cut = maxc
            # 尽量在逗号处断开
            for i in range(maxc, max(3, maxc // 2), -1):
                if c[i - 1] in "，。？！、；：":
                    cut = i
                    break
            lines.append(c[:cut])
            c = c[cut:]
        cur = c
    if cur:
        lines.append(cur)
    if len(lines) > maxlines:
        # 合并成 maxlines 行（均分）
        total = sum(len(x) for x in lines)
        per = math.ceil(total / maxlines)
        merged, cur = [], ""
        for x in lines:
            if cur and len(cur) + len(x) > per and len(merged) < maxlines - 1:
                merged.append(cur)
                cur = x
            else:
                cur += x
        if cur:
            merged.append(cur)
        lines = merged
    return lines


def ass_ts(t):
    t = max(0.0, t)
    h = int(t // 3600)
    m = int((t % 3600) // 60)
    s = t % 60
    return f"{h}:{m:02d}:{s:05.2f}"


def build_ass(fmt, cues, total):
    w, h = fmt["w"], fmt["h"]
    head = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {w}
PlayResY: {h}
WrapStyle: 2
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.601

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,Microsoft YaHei,{fmt['fs']},&H00FFFFFF,&H00FFFFFF,&H8C000000,&H8C000000,-1,0,0,0,100,100,0.5,0,3,{fmt['pad']},0,2,{fmt['ml']},{fmt['mr']},{fmt['mv']},1
Style: WM,Microsoft YaHei,{20 if fmt['w'] < 1000 else 18},&H8CFFFFFF,&H8CFFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,9,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    ev = []
    if fmt["wm_pos"][1] == "top":
        pos = f"{w - 20},16"
    else:
        pos = f"{w - 20},{h - 22}"
    ev.append(f"Dialogue: 1,{ass_ts(0)},{ass_ts(total)},WM,,0,0,0,,{{\\an9\\pos({pos})}}www.911f.top")
    for c in cues:
        lines = wrap_cue(c["text"], fmt["maxc"], fmt["maxlines"])
        txt = "\\N".join(lines)
        ev.append(f"Dialogue: 0,{ass_ts(c['start'])},{ass_ts(c['end'])},Cap,,0,0,0,,{txt}")
    return head + "\n".join(ev) + "\n"


# ---------------------------------------------------------------- timeline
def build_timeline(video):
    scenes = specs.get_scenes(video)
    cue_files, cue_texts = [], []
    for sc in scenes:
        for text in sc["cues"]:
            cue_files.append(tts_cue(text))
            cue_texts.append(text)
    pcm = [decode_pcm(f) for f in cue_files]
    lead, gap, sgap, tail = 0.28, 0.16, 0.36, 0.45
    cursor = lead
    cues, s_idx = [], 0
    scene_ranges = []
    for sc, n in zip(scenes, [len(s["cues"]) for s in scenes]):
        first = cursor
        for k in range(n):
            dur = len(pcm[s_idx]) / 44100.0
            cues.append({"text": cue_texts[s_idx], "start": cursor, "end": cursor + dur, "pcm": pcm[s_idx]})
            cursor += dur + gap
            s_idx += 1
        cursor += sgap
        scene_ranges.append((first, cursor))
    total = cursor + tail
    # 混合音频
    sr = 44100
    mix = np.zeros(int(total * sr) + 1024, dtype=np.float32)
    for c in cues:
        st = int(c["start"] * sr)
        mix[st:st + len(c["pcm"])] += c["pcm"]
    peak = float(np.max(np.abs(mix))) or 1.0
    if peak > 0.98:
        mix *= 0.98 / peak
    return scenes, cues, scene_ranges, mix, total, sr


# ---------------------------------------------------------------- page helpers
JS_HELPERS = r"""
() => {
  window.__jmRaf = 0;
  window.__jmY = (target, padTop) => {
    if (target[0] === 'top') return 0;
    let el = null;
    if (target[0] === 'card') el = document.querySelectorAll('section.card')[target[1]];
    else if (target[0] === 'cta') el = document.querySelector('.cta-box');
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    const y = window.scrollY + r.top - padTop;
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    return Math.max(0, Math.min(y, max));
  };
  window.__jmScroll = (y, dur, ease) => {
    if (window.__jmRaf) cancelAnimationFrame(window.__jmRaf);
    y = Math.max(0, Math.min(y, Math.max(0, document.documentElement.scrollHeight - window.innerHeight)));
    const from = window.scrollY, d = y - from, t0 = performance.now();
    if (dur <= 0 || Math.abs(d) < 1) { window.scrollTo(0, y); return; }
    const ef = ease === 'linear' ? (t) => t : (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const step = (now) => {
      const t = Math.min(1, (now - t0) / dur);
      window.scrollTo(0, from + d * ef(t));
      if (t < 1) window.__jmRaf = requestAnimationFrame(step); else window.__jmRaf = 0;
    };
    window.__jmRaf = requestAnimationFrame(step);
  };
}
"""


def record(video, fmt, scenes, scene_ranges, total, wd):
    from playwright.sync_api import sync_playwright
    w, h = fmt["w"], fmt["h"]
    vid_dir = wd / "raw"
    if vid_dir.exists():
        shutil.rmtree(vid_dir)
    vid_dir.mkdir(parents=True)
    url = f"{BASE}/{video['file']}"
    log(f"  recording {url} @ {w}x{h}, audio {total:.1f}s")
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True,
                                    args=["--disable-gpu", "--hide-scrollbars"])
        ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1,
                                  record_video_dir=str(vid_dir), record_video_size={"width": w, "height": h})
        ctx.add_init_script(
            "document.addEventListener('DOMContentLoaded',function(){"
            "var s=document.createElement('style');"
            "s.textContent='.cf-widget{display:none!important} html{scroll-behavior:auto!important}"
            " body{-webkit-font-smoothing:antialiased}';"
            "document.head.appendChild(s);});")
        page = ctx.new_page()
        t0 = time.monotonic()
        page.goto(url, wait_until="load", timeout=40000)
        page.wait_for_timeout(200)
        page.evaluate(JS_HELPERS)
        t_loaded = time.monotonic() - t0
        audio0 = t_loaded + 0.12
        # 构建滚动事件（绝对时间）
        events = []
        pad_top = 92 if w > 1000 else 26
        drift_scale = fmt["drift_scale"]
        for sc, (s0, s1) in zip(scenes, scene_ranges):
            act = t0 + audio0 + max(0.0, s0 - 0.44)
            drift_dur = max(0.6, (audio0 + s1) - (max(0.0, s0 - 0.44) + 0.98))
            drift_px = sc["drift"] * h * drift_scale
            events.append((act, sc["target"], pad_top, 0.85))
            events.append((act + 0.95, sc["target"], pad_top, drift_dur, drift_px))
        events.sort(key=lambda e: e[0])
        end_abs = t0 + audio0 + total + 0.35
        for e in events:
            # 等待到事件时间
            while True:
                now = time.monotonic()
                if now >= e[0]:
                    break
                time.sleep(min(0.02, max(0.001, e[0] - now)))
            if len(e) == 4:
                _, target, padt, dur = e
                page.evaluate("([t,p,d]) => { const y = window.__jmY(t,p); window.__jmScroll(y, d*1000, 'ease'); }",
                              [list(target), padt, dur])
            else:
                _, target, padt, dur, extra = e
                page.evaluate("([t,p,d,ex]) => { const y = window.__jmY(t,p) + ex; window.__jmScroll(y, d*1000, 'linear'); }",
                              [list(target), padt, dur, extra])
        while time.monotonic() < end_abs:
            time.sleep(min(0.05, max(0.005, end_abs - time.monotonic())))
        page.wait_for_timeout(120)
        vid_path = page.video.path() if hasattr(page, "video") and page.video else None
        ctx.close()
        if not vid_path:
            files = sorted(vid_dir.glob("*.webm"), key=lambda x: x.stat().st_mtime)
            vid_path = str(files[-1]) if files else None
        browser.close()
    if not vid_path or not os.path.exists(vid_path):
        raise RuntimeError("no webm produced")
    log(f"  raw video {os.path.getsize(vid_path) // 1024} KB, page load {t_loaded:.2f}s")
    return vid_path, audio0


def compose(video, fmt, wd, webm, cues, mix, total, audio0, sr):
    wav = wd / "voice.wav"
    pcm16 = np.clip(mix * 32767.0, -32768, 32767).astype("<i2")
    with wave.open(str(wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm16.tobytes())
    (wd / "subs.ass").write_text(build_ass(fmt, cues, total), encoding="utf-8")
    shutil.copyfile(webm, wd / "rec.webm")
    delay_ms = int(round(audio0 * 1000))
    w, h = fmt["w"], fmt["h"]
    fc = (f"[0:v]fps=30,tpad=stop_mode=clone:stop_duration=2,scale={w}:{h}:flags=lanczos,"
          f"ass=subs.ass[v];"
          f"[1:a]adelay={delay_ms}:all=1,apad,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[a]")
    out = wd / "out.mp4"
    cmd = [FFMPEG, "-y", "-v", "error", "-i", "rec.webm", "-i", "voice.wav",
           "-filter_complex", fc, "-map", "[v]", "-map", "[a]",
           "-t", f"{audio0 + total:.3f}",
           "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-pix_fmt", "yuv420p",
           "-r", "30", "-movflags", "+faststart",
           "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2", "out.mp4"]
    r = subprocess.run(cmd, cwd=str(wd), stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if r.returncode != 0 or not out.exists():
        raise RuntimeError("ffmpeg failed:\n" + r.stderr[-1500:])
    return out


def probe_duration(path):
    r = subprocess.run([FFMPEG, "-hide_banner", "-i", str(path)], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    for line in r.stderr.splitlines():
        if "Duration:" in line:
            return line.split("Duration:")[1].split(",")[0].strip()
    return "?"


def process(video, fmt_key):
    fmt = FORMATS[fmt_key]
    wd = WORK / video["id"] / fmt_key
    if wd.exists():
        shutil.rmtree(wd)
    wd.mkdir(parents=True)
    t_start = time.time()
    log(f"[{video['id']}] {video['title']} ({fmt['name']})")
    scenes, cues, ranges, mix, total, sr = build_timeline(video)
    webm, audio0 = record(video, fmt, scenes, ranges, total, wd)
    out = compose(video, fmt, wd, webm, cues, mix, total, audio0, sr)
    OUT.mkdir(parents=True, exist_ok=True)
    final = OUT / f"{video['id']}_{fmt['name']}.mp4"
    shutil.copyfile(out, final)
    dur = probe_duration(final)
    log(f"  done -> {final.name}  ({final.stat().st_size // 1024} KB, {dur}, {time.time() - t_start:.0f}s)")
    return {"id": video["id"], "fmt": fmt["name"], "file": str(final), "size": final.stat().st_size,
            "duration": dur, "cues": len(cues), "title": video["title"]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fmt", default="portrait", choices=["portrait", "landscape", "both"])
    ap.add_argument("--only", default="")
    args = ap.parse_args()
    fmts = ["portrait", "landscape"] if args.fmt == "both" else [args.fmt]
    vids = [v for v in specs.VIDEOS if not args.only or v["id"].startswith(args.only)]
    srv = ensure_server()
    results = []
    try:
        for v in vids:
            for f in fmts:
                try:
                    results.append(process(v, f))
                except Exception as e:  # noqa: BLE001
                    log(f"  FAILED {v['id']} {f}: {e}")
                    results.append({"id": v["id"], "fmt": f, "error": str(e)})
        (HERE / "build-report.json").write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    finally:
        if srv is not None:
            srv.terminate()
    log("ALL DONE: " + str(len([r for r in results if 'file' in r])) + " ok, " +
        str(len([r for r in results if 'error' in r])) + " failed")


if __name__ == "__main__":
    main()
