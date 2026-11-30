"""串接「資料助秘歌詞字幕編輯」（achir1015/zms-lyrics）：把下載的歌（之一、之二）變成歌曲專案並放好卡拉OK字幕。

歌詞字幕編輯開著時會把本機連線資訊寫在資料夾的 mcp.json（連接埠、金鑰、MCP 權杖），
這裡和它內建的 MCP 程式一樣，POST /mcp/call {tool, args} 請它的畫面執行：
new_song_from_file（建立歌曲並打開）→ set_ass（放入 Suno 逐字對時做成的卡拉OK字幕）；
沒有逐字對時就改用 set_lyrics＋transcribe（它的本機語音辨識，依正確歌詞對時）。
程式沒開會自動打開（安裝版在 %LOCALAPPDATA%\\Programs\\ZMSLyrics）。
"""
import json
import os
import subprocess
import sys
import time
import urllib.request

APP = "資料助秘歌詞字幕編輯"


class BridgeError(Exception):
    pass


def _data_dirs():
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
        yield os.path.join(base, "ZMSLyrics")
    elif sys.platform == "darwin":
        yield os.path.expanduser("~/Library/Application Support/ZMSLyrics")
    env = os.environ.get("ZSL_LYRICS_DATA")              # 開發測試：指到 zms-lyrics 專案的 data/
    if env:
        yield env


def _info():
    best = None
    for d in _data_dirs():
        try:
            with open(os.path.join(d, "mcp.json"), encoding="utf-8") as f:
                j = json.load(f)
            if not best or j.get("at", 0) > best.get("at", 0):
                best = j
        except (OSError, ValueError):
            pass
    return best


def _alive(info):
    try:
        r = urllib.request.urlopen("http://127.0.0.1:%d/api/state?k=%s" % (info["port"], info["key"]), timeout=3)
        return r.status == 200
    except Exception:
        return False


def find_exe():
    cands = []
    if os.name == "nt":
        la = os.environ.get("LOCALAPPDATA", "")
        cands += [os.path.join(la, "Programs", "ZMSLyrics", "ZMSLyrics.exe"),
                  os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), "ZMSLyrics", "ZMSLyrics.exe")]
    elif sys.platform == "darwin":
        for d in ("/Applications", os.path.expanduser("~/Applications")):
            cands += [os.path.join(d, "資料助秘歌詞字幕編輯.app"), os.path.join(d, "ZMSLyrics.app")]
    return next((c for c in cands if os.path.exists(c)), "")


def installed():
    return bool(find_exe()) or bool(_info())


def _launch():
    exe = find_exe()
    if not exe:
        raise BridgeError("這台電腦還沒有安裝「%s」。請到 https://github.com/achir1015/zms-lyrics/releases 下載安裝後再試。" % APP)
    if sys.platform == "darwin":
        subprocess.Popen(["open", exe])
    else:
        subprocess.Popen([exe], cwd=os.path.dirname(exe), creationflags=0x00000008 | 0x00000200,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True)


def connect(wait=60, launch=True):
    info = _info()
    if info and _alive(info):
        return info
    if not launch:
        return None
    _launch()
    t = time.time()
    while time.time() - t < wait:
        time.sleep(1)
        info = _info()
        if info and _alive(info):
            return info
    raise BridgeError("無法打開「%s」，請手動打開後再試一次" % APP)


def call(tool, args=None, timeout=240):
    info = connect()
    req = urllib.request.Request("http://127.0.0.1:%d/mcp/call" % info["port"],
                                 data=json.dumps({"tool": tool, "args": args or {}}).encode("utf-8"),
                                 headers={"Content-Type": "application/json", "X-MCP-Token": info["token"]})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        j = json.loads(r.read().decode("utf-8"))
    if not j.get("ok"):
        raise BridgeError(j.get("error") or "歌詞字幕編輯回報失敗")
    return j.get("data")


def status():
    info = _info()
    up = bool(info and _alive(info))
    st = dict(installed=installed(), running=up, logged_in=False, screen=False,
              headless=can_import_headless(info), version=(info or {}).get("version"))
    if up:
        try:
            s = call("app_status", timeout=10)
            st.update(logged_in=bool(s.get("logged_in_user")), screen=bool(s.get("screen_connected")),
                      user=s.get("logged_in_user"), version=s.get("version"), note=s.get("note"))
        except Exception as e:
            st["note"] = str(e)
    return st


def wait_ready(timeout=120):
    """等歌詞字幕編輯有人登入、畫面連上（剛打開時要使用者登入）。"""
    connect()
    t = time.time()
    last = None
    while time.time() - t < timeout:
        try:
            s = call("app_status", timeout=10)
            if s.get("logged_in_user") and s.get("screen_connected"):
                return s
            last = s.get("note")
        except Exception as e:
            last = str(e)
        time.sleep(2)
    raise BridgeError(last or "請在「%s」視窗登入後，再按一次「送到歌詞字幕編輯」" % APP)


def _ver(v):
    try:
        return tuple(int(x) for x in str(v or "0").split(".")[:3])
    except ValueError:
        return (0,)


def can_import_headless(info=None):
    """歌詞字幕編輯 1.0.5 起有 import_song：不需要登入、不需要畫面。"""
    info = info or _info()
    return bool(info) and _ver(info.get("version")) >= (1, 0, 5)


def import_song(mp3, name, artist="", ass="", lyrics=""):
    """免登入匯入（1.0.5 起）：回傳 {id, name, owner_name, lines, subtitle, opened}。"""
    return call("import_song", {"path": mp3, "name": name, "artist": artist, "ass": ass, "lyrics": lyrics,
                                "source": "Suno歌詞產生器"}, timeout=300)


def send_song(mp3, name, artist="", ass="", lyrics=""):
    """舊版歌詞字幕編輯（1.0.4 以前）：要有人登入、畫面開著。建立一首歌曲專案並放好字幕；回傳 {mode: 'ass'|'transcribe', ...}。"""
    call("new_song_from_file", {"path": mp3, "name": name, "artist": artist})
    if ass:
        r = call("set_ass", {"ass": ass})
        return dict(mode="ass", lines=r.get("lines") if isinstance(r, dict) else None)
    if lyrics:
        call("set_lyrics", {"text": lyrics})
    r = call("transcribe", {"model": "small", "lyrics": lyrics or ""})
    return dict(mode="transcribe", job=(r or {}).get("job"))
