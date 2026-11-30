"""Suno 逐字對時（audio-lyrics-alignment 的 words）→ 字幕行 → SRT／LRC／卡拉OK ASS。

時間校正規則沿用「小柯機器人SUNO工具」src/main/srt.js（改寫自 cityedge/suno_srt_downloader，MIT）：
開始提前 0.1 秒、結束留 1.5 秒餘韻、離下一句很近就接到下一句、字與字之間異常的長空白縮回來；
整行括號的編曲說明（例如「(竹笛淡出)」）與行首尾的「(男童音)」這類角色標記不算歌詞。
"""
import re

START_OFFSET = -0.1
END_PADDING = 1.5
MAX_EXTENSION = 0.4
MIN_DURATION = 0.1
GAP_THRESHOLD = 3.0
GAP_RETAIN = 1.5

ROLE_TAG = re.compile(r"^(?:男|女|童|合|和|獨|領|伴|旁|口)[^()（）]{0,5}(?:音|聲|唱|白)$")
DIRECTION = re.compile(r"笛|箏|鼓|琴|弦|吉他|貝斯|伴奏|間奏|前奏|尾奏|淡出|淡入|漸強|漸弱|漸進|收束|起音|餘音|音效|節奏|鋪墊|"
                       r"instrumental|interlude|fade", re.I)
ONLY_PAREN = re.compile(r"^(?:\s*(?:\([^()]*\)|（[^（）]*）)\s*)+$")


def _is_tag(x):
    return bool(ROLE_TAG.match(x) or DIRECTION.search(x))


def strip_role_tags(text):
    prev = None
    t = text
    while t != prev:
        prev = t
        t = re.sub(r"^\s*[(（]([^()（）]{1,40})[)）]\s*", lambda m: "" if _is_tag(m.group(1).strip()) else m.group(0), t)
        t = re.sub(r"\s*[(（]([^()（）]{1,40})[)）]\s*$", lambda m: "" if _is_tag(m.group(1).strip()) else m.group(0), t)
    return t.strip()


def group_lines(words):
    """words：[{word, start_s, end_s, success}] → [{text, words:[{t, s, e}]}]；字前面的 \\n 代表換行。"""
    lines, cur = [], []
    for w in words or []:
        raw = str(w.get("word") or "").replace("\r", "")
        s, e = w.get("start_s"), w.get("end_s")
        try:
            s, e = float(s), float(e)
        except (TypeError, ValueError):
            s = e = None
        # 換行可能在字的前面、後面，甚至中間（例如「鳶。(男童音」「)\n阿」）：遇到 \n 就斷句
        parts = raw.split("\n")
        for k, txt in enumerate(parts):
            if k > 0 and cur:
                lines.append(cur)
                cur = []
            if txt.strip() == "" and not cur:
                continue
            if txt:
                cur.append(dict(t=txt, s=s, e=e))
    if cur:
        lines.append(cur)
    out = []
    for i, ws in enumerate(lines):
        text = "".join(x["t"] for x in ws).strip()
        text = re.sub(r"^\s*\[[^\]]*\]\s*", "", text)
        if not text:
            continue
        times = [x for x in ws if x["s"] is not None and x["e"] is not None and x["e"] > x["s"]]
        start = min(x["s"] for x in times) if times else None
        end = max(x["e"] for x in times) if times else None
        nxt = next((y["s"] for y in (lines[i + 1] if i + 1 < len(lines) else []) if y["s"] is not None), None)
        if ONLY_PAREN.match(text):
            dur = (end - start) if start is not None and end is not None else None
            if (nxt is not None and start is not None and abs(nxt - start) < 0.05) or (dur is not None and dur < 1.0) \
                    or len(ws) <= 1 or DIRECTION.search(text):
                continue
        clean = strip_role_tags(text)
        if not clean:
            continue
        # 去掉被拿掉的角色標記所佔的字（只保留真正唱出的字的時間）
        if clean != text:
            ws = _trim_words(ws, text, clean)
            times = [x for x in ws if x["s"] is not None and x["e"] is not None and x["e"] > x["s"]]
            start = min(x["s"] for x in times) if times else start
            end = max(x["e"] for x in times) if times else end
        out.append(dict(text=clean, words=ws, start=start, end=end))
    return out


def _trim_words(ws, text, clean):
    joined = "".join(w["t"] for w in ws)
    head = joined.find(clean)
    if head < 0:
        return ws
    tail = head + len(clean)
    pos, keep = 0, []
    for w in ws:
        a, b = pos, pos + len(w["t"])
        pos = b
        if b > head and a < tail:
            keep.append(dict(w, t=joined[max(a, head):min(b, tail)]))      # 同一個字裡黏著的括號說明也切掉
    return keep or ws


def _repair_gap(line):
    t = [w for w in line["words"] if w["s"] is not None]
    if len(t) < 2 or line["start"] is None:
        return line
    big = None
    for i in range(len(t) - 1):
        iv = max(t[i + 1]["s"] - t[i]["s"], (t[i + 1]["e"] or 0) - (t[i]["e"] or 0))
        if iv > GAP_THRESHOLD and (not big or iv > big[1]):
            big = (i, iv)
    if big:
        shift = big[1] - GAP_RETAIN
        line = dict(line)
        line["end"] = max(line["start"] + 0.02, line["end"] - shift)
    return line


def timed_lines(words, duration=None):
    """回傳 [{text, start, end, words}]（秒）。"""
    lines = [_repair_gap(l) for l in group_lines(words)]
    if not lines:
        return []
    durs = sorted(l["end"] - l["start"] for l in lines if l["start"] is not None and l["end"] is not None
                  and 0 < l["end"] - l["start"] < 30)
    fallback = min(8, max(0.5, durs[len(durs) // 2] if durs else 2))
    starts, prev = [], -0.001
    for i, l in enumerate(lines):
        st = l["start"]
        if st is None:
            st = prev + 0.5
        else:
            st += START_OFFSET
        st = max(0, st)
        if st < prev:
            st = prev + 0.001
        starts.append(round(st, 3))
        prev = st
    out = []
    for i, l in enumerate(lines):
        start = starts[i]
        nxt = starts[i + 1] if i + 1 < len(starts) else None
        base = l["end"]
        if base is None or base <= start:
            base = nxt if nxt is not None and nxt > start else start + fallback
        end = base + END_PADDING
        if nxt is not None:
            remain = nxt - end
            if end > nxt or 0 <= remain <= MAX_EXTENSION:
                end = nxt
        end = max(end, start + MIN_DURATION)
        if nxt is not None and end > nxt:
            end = nxt
        if end <= start:
            end = start + 0.02
        if duration and i == len(lines) - 1:
            end = max(start + 0.02, min(end, float(duration)))
        out.append(dict(text=l["text"], start=start, end=round(end, 3), words=l["words"]))
    return out


# ==================================================================== 輸出格式
def _srt_time(sec):
    t = max(0, int(round(sec * 1000)))
    return "%02d:%02d:%02d,%03d" % (t // 3600000, t % 3600000 // 60000, t % 60000 // 1000, t % 1000)


def _lrc_time(sec):
    cs = max(0, int(round(sec * 100)))
    return "[%02d:%02d.%02d]" % (cs // 6000, cs % 6000 // 100, cs % 100)


def _ass_time(sec):
    cs = max(0, int(round(sec * 100)))
    return "%d:%02d:%02d.%02d" % (cs // 360000, cs % 360000 // 6000, cs % 6000 // 100, cs % 100)


def to_srt(lines):
    return "\r\n".join("%d\r\n%s --> %s\r\n%s\r\n" % (i + 1, _srt_time(l["start"]), _srt_time(l["end"]), l["text"])
                       for i, l in enumerate(lines))


def to_lrc(lines, title="", artist=""):
    head = [x for x in ("[ti:%s]" % title if title else "", "[ar:%s]" % artist if artist else "",
                        "[by:資料助秘Suno歌詞產生器]") if x]
    return "\r\n".join(head + [_lrc_time(l["start"]) + l["text"] for l in lines]) + "\r\n"


ASS_HEAD = """[Script Info]
; 資料助秘Suno歌詞產生器：Suno 逐字對時產生的卡拉OK字幕
Title: {title}
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Noto Sans TC,72,&H0000D7FF,&H00FFFFFF,&H00402000,&H80000000,-1,0,0,0,100,100,2,0,1,4,2,2,60,60,70,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""


def to_ass(lines, title=""):
    """每一句一行，每個字用 {\\kNN} 標出唱的長度（歌詞字幕編輯可以直接套卡拉OK特效）。"""
    rows = []
    for l in lines:
        ws = [w for w in l["words"] if w["t"]]
        parts, cursor = [], l["start"]
        for j, w in enumerate(ws):
            s = w["s"] if w["s"] is not None else cursor
            if s > cursor + 0.01 and parts:
                parts[-1][1] += s - cursor                      # 字與字之間的空白算進前一個字
            elif s > cursor + 0.01:
                parts.append(["", s - cursor])                  # 句首的空白
            nxt = next((x["s"] for x in ws[j + 1:] if x["s"] is not None), None)
            e = w["e"] if w["e"] is not None else (nxt if nxt is not None else s + 0.3)
            if nxt is not None and e > nxt:
                e = nxt
            parts.append([w["t"].replace("{", "｛").replace("}", "｝"), max(0.01, e - s)])
            cursor = s + max(0.01, e - s)
        text = "".join("{\\k%d}%s" % (max(1, int(round(d * 100))), t) for t, d in parts)
        rows.append("Dialogue: 0,%s,%s,Default,,0,0,0,karaoke,%s" % (_ass_time(l["start"]), _ass_time(l["end"]), text))
    return ASS_HEAD.format(title=title.replace("\n", " ")) + "\n".join(rows) + "\n"


def lyrics_plain(lyrics):
    """把 Suno 歌詞去掉結構標籤與純說明行，一句一行（給歌詞字幕編輯對齊用）。"""
    out = []
    for line in (lyrics or "").splitlines():
        s = line.strip()
        if not s or re.match(r"^\[.*\]$", s) or ONLY_PAREN.match(s):
            continue
        s = strip_role_tags(s)
        if s:
            out.append(s)
    return "\n".join(out)
