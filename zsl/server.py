"""本機網頁伺服器：程式畫面（app/）、JSON API、Suno 登入回呼、本機音檔播放（支援 Range）。

只聽 127.0.0.1；每次開程式產生一組金鑰（KEY），API 與音檔都要帶（網址 ?k= 或標頭 X-Key），
避免電腦上其他網頁偷連。登入後另有工作階段代號（X-Session／?s=）。
Suno 登入回呼 /oauth/suno 不需要金鑰（瀏覽器從 Suno 轉回來），但要對上程式產生的 state。
"""
import json
import mimetypes
import os
import secrets
import threading
import traceback
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from . import APP_NAME, APP_VERSION, CREDIT, bridge, lyricist, maintenance, suno
from .core import BizError
from .seed import FUNCS, ROLES
from .settings import resource_dir
from .studio import JOBS, Studio
from .suno import SunoError

KEY = os.environ.get("ZSL_KEY") or secrets.token_urlsafe(18)
WEB = os.path.join(resource_dir(), "app")
STATE = {"db": None, "st": None, "ready": False, "error": "", "native": None, "port": 0}
SESSIONS = {}
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("audio/mpeg", ".mp3")
mimetypes.add_type("font/woff2", ".woff2")


class ApiError(Exception):
    def __init__(self, msg, code=400):
        super().__init__(msg)
        self.code = code


def _sess(h, q):
    sid = h.headers.get("X-Session") or q.get("s", "")
    a = SESSIONS.get(sid)
    if not a or not a.user:
        raise ApiError("請先登入", 401)
    return a


# ==================================================================== API：系統、登入
def api_state(h, q, body):
    a = SESSIONS.get(h.headers.get("X-Session") or "")
    out = dict(ready=STATE["ready"], error=STATE["error"], app=APP_NAME, version=APP_VERSION, credit=CREDIT,
               native=bool(STATE["native"]), funcs=[dict(id=f[0], name=f[1], desc=f[2]) for f in FUNCS],
               roles=ROLES, desktop=True)
    if STATE["ready"]:
        b = Studio(STATE["db"])
        out["has_users"] = b.has_users()
        out["company"] = b.company().get("name", "")
    if a and a.user:
        out["user"] = dict(uid=a.uid, name=a.user["name"], is_admin=bool(a.user["is_admin"]),
                           perms={f[0]: a.level(f[0]) for f in FUNCS})
    return out


def _need_ready():
    if not STATE["ready"]:
        raise ApiError(STATE["error"] or "資料庫啟動中，請稍候…", 503)


def api_setup(h, q, body):
    _need_ready()
    Studio(STATE["db"]).create_first_admin(body.get("uid"), body.get("name"), body.get("pw"))
    return api_login(h, q, body)


def api_login(h, q, body):
    _need_ready()
    a = Studio(STATE["db"])
    a.login(body.get("uid"), body.get("pw"))
    sid = secrets.token_urlsafe(18)
    SESSIONS[sid] = a
    st = STATE["st"]
    if st:
        st.last_user = a.uid
        st.save()
    return dict(session=sid, uid=a.uid, name=a.user["name"])


def api_logout(h, q, body):
    a = SESSIONS.pop(h.headers.get("X-Session") or "", None)
    if a:
        a.logout()
    return {}


def api_last_user(h, q, body):
    return dict(uid=(STATE["st"].last_user if STATE["st"] else ""))


def api_password(h, q, body):
    _sess(h, q).change_password(body.get("old"), body.get("new"))
    return {}


def api_users(h, q, body):
    a = _sess(h, q)
    a.need("SYS", 1)
    rows = a.users()
    for r in rows:
        r["last_login"] = r["last_login"].strftime("%Y-%m-%d %H:%M") if r["last_login"] else ""
    return rows


def api_user_save(h, q, body):
    _sess(h, q).save_user(body.get("uid"), body.get("name"), body.get("role", ""), body.get("is_admin"),
                          body.get("active", 1), body.get("perms") or {}, pw=body.get("pw") or None,
                          is_new=body.get("is_new"), dept=body.get("dept", ""))
    return {}


def api_user_delete(h, q, body):
    _sess(h, q).delete_user(body.get("uid"))
    return {}


def api_audit(h, q, body):
    a = _sess(h, q)
    a.need("SYS", 1)
    rows = a.audit(300)
    for r in rows:
        r["at"] = r["at"].strftime("%Y-%m-%d %H:%M:%S")
    return rows


def api_company(h, q, body):
    a = _sess(h, q)
    if body:
        a.save_company2(body)
    return a.company_view()


def api_test_key(h, q, body):
    a = _sess(h, q)
    a.need("SYS")
    try:
        lyricist.check_key((body.get("key") or "").strip() or a.claude_key())
    except lyricist.LyricistError as e:
        raise BizError(str(e))
    return dict(ok=True)


def api_pref(h, q, body):
    a = _sess(h, q)
    return a.save_pref(body) if body else a.pref()


# ==================================================================== 作詞（Claude）
def api_compose(h, q, body):
    """body: prompt, images（base64 JPEG 陣列）, heavy。提示詞由畫面組好（和線上版同一套規則）。"""
    a = _sess(h, q)
    a.need("LYR", 2)
    try:
        return lyricist.ask_json(a.claude_key(), body.get("prompt") or "", body.get("images") or [],
                                 heavy=body.get("heavy", True))
    except lyricist.LyricistError as e:
        raise BizError(str(e))


# ==================================================================== 作品
def api_songs(h, q, body):
    return _sess(h, q).songs()


def api_song(h, q, body):
    return _sess(h, q).song(int(q.get("id") or body.get("id")))


def api_song_save(h, q, body):
    return _sess(h, q).save_song(body)


def api_song_meta(h, q, body):
    return _sess(h, q).song_meta(int(body["id"]), body.get("shared"))


def api_song_delete(h, q, body):
    return _sess(h, q).delete_song(int(body["id"]))


def api_suno_create(h, q, body):
    return _sess(h, q).create_song(int(body["id"]), body.get("model") or "", body.get("auto_download", True))


def api_suno_existing(h, q, body):
    return _sess(h, q).find_existing(int(body["id"]))


def api_suno_attach(h, q, body):
    return _sess(h, q).attach_clips(int(body["id"]), body.get("ids") or [], body.get("auto_download", True))


def api_suno_download(h, q, body):
    return dict(job=_sess(h, q).download_song(int(body["id"]), bool(body.get("confirm"))))


def api_to_editor(h, q, body):
    return dict(job=_sess(h, q).send_to_editor(int(body["id"])))


def api_job(h, q, body):
    a = _sess(h, q)
    j = Studio.job(q.get("id") or body.get("id"))
    if j.get("uid") and j["uid"] != a.uid and not a.user["is_admin"]:
        return {"state": "none"}
    return j


def api_jobs(h, q, body):
    a = _sess(h, q)
    return [Studio.job(k) for k, j in JOBS.items() if j["uid"] == a.uid and j["state"] in ("running", "need_confirm")]


# ==================================================================== Suno 帳號、歌曲庫
def api_suno_status(h, q, body):
    a = _sess(h, q)
    st = suno.status(a.db, a.uid)
    if st["connected"] and q.get("usage"):
        try:
            st["usage"] = a.usage()
        except SunoError as e:
            st["usage_error"] = str(e)
            if e.code == "not_signed_in":
                st["connected"] = False
    return st


def api_suno_login(h, q, body):
    a = _sess(h, q)
    url = suno.login_url(a.uid, "http://127.0.0.1:%d/oauth/suno" % STATE["port"])
    nat = STATE.get("native")
    if nat and not body.get("no_open"):
        nat.open_url(url)
    return dict(url=url)


def api_suno_logout(h, q, body):
    a = _sess(h, q)
    suno.logout(a.db, a.uid)
    a.log("suno_logout", a.uid)
    return {}


def api_library(h, q, body):
    return _sess(h, q).library(q.get("cursor") or body.get("cursor"), q.get("query") or body.get("query") or "")


def api_import_clip(h, q, body):
    return _sess(h, q).import_clip(body["id"], body.get("title") or "", bool(body.get("confirm")))


def api_pick_to_editor(h, q, body):
    return _sess(h, q).pick_to_editor(body.get("ids") or [], bool(body.get("confirm")), body.get("lyricist") or "")


def api_editor_status(h, q, body):
    _sess(h, q)
    return bridge.status()


# ==================================================================== 電腦功能
def _check_path(a, p):
    """只允許打開作品資料夾裡的檔案（避免畫面被利用去開任意檔案）。"""
    p = os.path.normpath(p or "")
    roots = [os.path.normpath(a.out_dir())] + [os.path.normpath(r["folder"]) for r in
                                              a.db.rows("SELECT folder FROM sl_song WHERE folder<>''")]
    if not any(p == r or p.startswith(r + os.sep) for r in roots):
        raise BizError("不能打開這個位置")
    return p


def api_reveal(h, q, body):
    a = _sess(h, q)
    p = _check_path(a, body.get("path"))
    if STATE["native"]:
        STATE["native"].reveal(p)
    return {}


def api_open_path(h, q, body):
    a = _sess(h, q)
    p = _check_path(a, body.get("path"))
    if STATE["native"]:
        STATE["native"].open_file(p)
    return {}


# ==================================================================== 系統
def api_update_check(h, q, body):
    import urllib.error
    try:
        info = maintenance.check_update()
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return dict(latest=True, info=None, current=APP_VERSION,
                        note="目前還沒有發佈到網路上的新版本，您使用的就是最新版。")
        raise ApiError("無法連到更新伺服器：%s" % e)
    except Exception as e:
        raise ApiError("無法連到更新伺服器：%s" % e)
    return dict(latest=info is None, info=info, current=APP_VERSION)


def api_update_install(h, q, body):
    a = _sess(h, q)
    a.need("SYS")
    info = maintenance.check_update()
    if not info or not info.get("name"):
        raise ApiError("找不到可以自動安裝的新版本，請到發佈頁下載")
    path = maintenance.download(info["url"])
    maintenance.launch_installer(path)
    threading.Timer(1.5, lambda: STATE.get("quit") and STATE["quit"]()).start()
    return dict(ok=True)


def api_backup(h, q, body):
    a = _sess(h, q)
    a.need("SYS")
    folder = body.get("folder") or a.out_dir()
    os.makedirs(folder, exist_ok=True)
    import datetime
    path = os.path.join(folder, "Suno歌詞產生器資料庫備份-%s.sql.gz" % datetime.datetime.now().strftime("%Y%m%d-%H%M"))
    size = maintenance.backup(STATE["st"], path)
    a.log("backup", "", path)
    return dict(path=path, size=size)


def api_restore(h, q, body):
    a = _sess(h, q)
    a.need("SYS")
    p = body.get("path") or ""
    if not os.path.isfile(p):
        raise BizError("找不到備份檔")
    maintenance.restore(STATE["st"], p)
    a.log("restore", "", p)
    return {}


def api_shortcut(h, q, body):
    maintenance.create_desktop_shortcut()
    return {}


ROUTES = {n[4:]: f for n, f in globals().items() if n.startswith("api_") and callable(f)}
GET_OK = {"state", "users", "audit", "last_user", "pref", "company", "update_check", "songs", "song", "job", "jobs",
          "suno_status", "library", "editor_status"}

OAUTH_PAGE = """<!DOCTYPE html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><title>Suno 連接</title>
<style>body{font-family:"Microsoft JhengHei",sans-serif;background:#10161f;color:#e8eef5;display:flex;align-items:center;
justify-content:center;height:100vh;margin:0}.c{background:#18212d;padding:40px 48px;border-radius:16px;text-align:center;
max-width:520px}h1{font-size:26px;margin:0 0 12px}p{color:#9fb0c3;line-height:1.7}</style></head>
<body><div class="c"><h1>%s</h1><p>%s</p></div></body></html>"""


# ==================================================================== HTTP
class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "ZMSSunoLyrics"

    def log_message(self, *a):
        pass

    def _q(self):
        u = urllib.parse.urlsplit(self.path)
        return u.path, {k: v[-1] for k, v in urllib.parse.parse_qs(u.query).items()}

    def _send(self, code, data, ctype="application/json; charset=utf-8", extra=None):
        if not isinstance(data, (bytes, bytearray)):
            data = json.dumps(data, ensure_ascii=False, default=str).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def _key_ok(self, q):
        return (self.headers.get("X-Key") or q.get("k")) == KEY

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        path, q = self._q()
        if path.startswith("/api/"):
            return self._api(path[5:], q, None)
        if path == "/oauth/suno":
            return self._oauth(q)
        if path == "/file":
            return self._localfile(q)
        return self._static(path)

    def do_POST(self):
        path, q = self._q()
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n) if n else b""
        if not path.startswith("/api/"):
            return self._send(404, {"error": "not found"})
        return self._api(path[5:], q, raw, post=True)

    def _oauth(self, q):
        try:
            if q.get("error"):
                raise SunoError("您沒有允許連接（%s）" % (q.get("error_description") or q.get("error")), "auth")
            suno.finish_login(STATE["db"], q.get("state"), q.get("code"))
            STATE["db"].close()
            title, msg = "✅ 已連接 Suno", "可以關掉這個分頁，回到「%s」繼續。" % APP_NAME
        except Exception as e:
            title, msg = "⚠ 連接 Suno 沒有成功", str(e)
        html = OAUTH_PAGE % (title, msg.replace("<", "&lt;"))
        self._send(200, html.encode("utf-8"), "text/html; charset=utf-8")
        nat = STATE.get("native")
        if nat:
            threading.Timer(0.5, nat.bring_front).start()

    def _api(self, name, q, raw, post=False):
        if not self._key_ok(q):
            return self._send(403, {"error": "金鑰不正確"})
        f = ROUTES.get(name)
        if not f or (not post and name not in GET_OK):
            return self._send(404, {"error": "沒有這個功能：" + name})
        try:
            body = json.loads(raw.decode("utf-8")) if raw else {}
            res = f(self, q, body)
            if STATE["db"]:
                STATE["db"].close()                # 每個請求結束就歸還連線（執行緒會被重複使用）
            return self._send(200, {"ok": True, "data": res})
        except ApiError as e:
            return self._send(e.code, {"ok": False, "error": str(e)})
        except (BizError, SunoError, bridge.BridgeError, lyricist.LyricistError) as e:
            return self._send(400, {"ok": False, "error": str(e), "code": getattr(e, "code", "")})
        except Exception as e:
            traceback.print_exc()
            return self._send(500, {"ok": False, "error": "程式錯誤：%s" % e})

    def _localfile(self, q):
        """試聽已下載的 MP3：/file?k=&s=&p=路徑（只限作品資料夾）"""
        if not self._key_ok(q):
            return self._send(403, {"error": "金鑰不正確"})
        try:
            a = _sess(self, q)
            fp = _check_path(a, q.get("p", ""))
            if STATE["db"]:
                STATE["db"].close()
        except Exception:
            fp = None
        if not fp or not os.path.isfile(fp):
            return self._send(404, {"error": "找不到檔案"})
        self._file(fp, cache=False)

    def _static(self, path):
        if path in ("", "/"):
            path = "/index.html"
        fp = os.path.normpath(os.path.join(WEB, urllib.parse.unquote(path).lstrip("/")))
        if not fp.startswith(os.path.normpath(WEB)) or not os.path.isfile(fp):
            return self._send(404, b"not found", "text/plain")
        self._file(fp, cache=fp.endswith((".woff2", ".mp3", ".png")))

    def _file(self, fp, cache):
        size = os.path.getsize(fp)
        ctype = mimetypes.guess_type(fp)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype == "application/javascript":
            ctype += "; charset=utf-8"
        rng = self.headers.get("Range")
        start, end = 0, size - 1
        code = 200
        if rng and rng.startswith("bytes="):
            a, _, b = rng[6:].split(",")[0].partition("-")
            try:
                if a:
                    start = int(a)
                    end = int(b) if b else size - 1
                else:
                    start = max(0, size - int(b))
                end = min(end, size - 1)
                code = 206
            except ValueError:
                pass
            if start > end:
                self.send_response(416)
                self.send_header("Content-Range", "bytes */%d" % size)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
        length = end - start + 1
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "private, max-age=86400" if cache else "no-cache")
        if code == 206:
            self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, size))
        self.end_headers()
        if self.command == "HEAD":
            return
        try:
            with open(fp, "rb") as f:
                f.seek(start)
                left = length
                while left > 0:
                    chunk = f.read(min(256 * 1024, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False


def serve(port=0):
    srv = Server(("127.0.0.1", port), Handler)
    STATE["port"] = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    threading.Thread(target=lyricist.preload, daemon=True).start()
    return srv


def start_database(st=None):
    """啟動內建資料庫並建表（在背景執行緒呼叫）。"""
    from .database import DB
    from .dbserver import LocalDatabaseServer
    from .settings import Settings
    try:
        st = st or Settings.load()
        STATE["st"] = st
        srv = None
        if st.mode == "embedded":
            srv = LocalDatabaseServer(st)
            srv.start()
            st.save()
        db = DB(st)
        db.prepare()
        db.close()
        STATE["db"], STATE["dbserver"], STATE["ready"] = db, srv, True
    except Exception as e:
        traceback.print_exc()
        STATE["error"] = "資料庫啟動失敗：%s" % e


def stop_database():
    srv = STATE.get("dbserver")
    if srv:
        srv.stop()
