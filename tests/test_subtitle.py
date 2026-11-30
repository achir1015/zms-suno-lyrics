"""字幕轉換測試（Suno 逐字對時 → SRT／LRC／卡拉OK ASS）。python tests/test_subtitle.py"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from zsl import subtitle as S  # noqa: E402


def W(word, s, e):
    return dict(word=word, start_s=s, end_s=e, success=True, p_align=1)


# 模擬 Suno 的格式：換行可能在字前、字後、字中間；整行括號說明與角色標記要拿掉
WORDS = [
    W("(竹笛悠揚起音，古箏輕撥)(女童音)\n春", 8.1, 8.6), W("風", 8.6, 9.0), W("吹過", 9.0, 9.8), W("竹籬", 9.8, 10.6), W("邊，\n青", 10.6, 11.7),
    W("青", 11.7, 12.0), W("石板", 12.0, 12.9), W("鳶。(男童音", 12.9, 14.0), W(")\n阿", 15.2, 15.6), W("娘", 15.6, 16.0),
    W("灶前", 16.0, 17.0), W("\n\n小", 20.0, 20.4), W("手", 20.4, 20.9), W("牽", 20.9, 21.5), W("著", 21.5, 22.0),
    W("山。(古箏餘音收束，笛音淡出)", 22.0, 23.5),
]


def test():
    L = S.timed_lines(WORDS, duration=30)
    texts = [l["text"] for l in L]
    assert texts == ["春風吹過竹籬邊，", "青青石板鳶。", "阿娘灶前", "小手牽著山。"], texts
    assert all(L[i]["end"] <= L[i + 1]["start"] + 1e-6 for i in range(len(L) - 1)), "字幕不可重疊"
    assert abs(L[0]["start"] - 8.0) < 0.01, L[0]["start"]                  # 提前 0.1 秒
    srt = S.to_srt(L)
    assert srt.startswith("1\r\n00:00:08,000 --> ") and "(" not in srt, srt
    ass = S.to_ass(L, "測試")
    ev = [x for x in ass.splitlines() if x.startswith("Dialogue:")]
    assert len(ev) == 4 and r"{\k" in ev[0] and "(" not in "".join(ev), ev
    assert ev[3].endswith("山。"), ev[3]
    lrc = S.to_lrc(L, "測試")
    assert "[00:08.00]春風吹過竹籬邊，" in lrc, lrc
    assert S.lyrics_plain("[Verse 1: Boy]\n(男童音)春風吹過\n(竹笛淡出)\n\n青青石板") == "春風吹過\n青青石板"
    print("字幕測試通過：%d 句" % len(L))


if __name__ == "__main__":
    test()
