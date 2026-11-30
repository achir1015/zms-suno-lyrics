"""Suno 官方 MCP（https://api.suno.com/mcp）用戶端：OAuth 登入（PKCE＋動態註冊）、權杖自動更新、呼叫工具。

* 登入：程式向 Suno 註冊一個用戶端（回呼網址＝本機伺服器的 /oauth/suno），開瀏覽器讓使用者登入 Suno 並按「允許」，
  回到本機後用授權碼換權杖。權杖存在資料庫 sl_suno_auth（每位使用者自己的 Suno 帳號）。
* 存取權杖約 15 分鐘到期，快到期時用更新權杖自動換新的，使用者不必重登。
* 工具呼叫走 MCP 的 Streamable HTTP（JSON-RPC 2.0），回應可能是 JSON 或 SSE（text/event-stream）。
只用 Python 標準函式庫。
"""
import base64
import hashlib
import json
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from . import APP_NAME, APP_VERSION

MCP_URL = "https://api.suno.com/mcp"
AUTH = "https://studio-api-prod.suno.com/api/v2/external/oauth"
SCOPE = "api:v0 credits:spend download library:read library:search library:write offline_access profile:read"
PROTOCOL = "2025-06-18"
UA = "ZMSSunoLyrics/" + APP_VERSION


class SunoError(Exception):
    """可以直接顯示給使用者看的 Suno 錯誤。code：not_signed_in、quota、rate_limited、http、tool…"""

    def __init__(self, msg, code="tool", data=None):
        super().__init__(msg)
        self.code = code
        self.data = data


def _post(url, data, form=False, headers=None, timeout=90):
    body = urllib.parse.urlencode(data).encode() if form else json.dumps(data).encode()
    h = {"Content-Type": "application/x-www-form-urlencoded" if form else "application/json", "User-Agent": UA}
    h.update(headers or {})
    req = urllib.request.Request(url, body, h, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in (e.headers or {}).items()}, e.read().decode("utf-8", "replace")


# ==================================================================== 登入（OAuth）
PENDING = {}            # state → {uid, client_id, verifier, redirect, at}


def login_url(uid, redirect_uri):
    """回傳要在瀏覽器打開的 Suno 授權網址。"""
    st, _, t = _post(AUTH + "/register/", {
        "client_name": APP_NAME, "redirect_uris": [redirect_uri], "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"], "token_endpoint_auth_method": "none", "scope": SCOPE})
    if st not in (200, 201):
        raise SunoError("無法向 Suno 註冊（%s）：%s" % (st, t[:200]), "http")
    cid = json.loads(t)["client_id"]
    ver = secrets.token_urlsafe(48)
    chal = base64.urlsafe_b64encode(hashlib.sha256(ver.encode()).digest()).rstrip(b"=").decode()
    state = secrets.token_urlsafe(18)
    for k in [k for k, v in PENDING.items() if time.time() - v["at"] > 1800]:
        PENDING.pop(k, None)
    PENDING[state] = dict(uid=uid, client_id=cid, verifier=ver, redirect=redirect_uri, at=time.time())
    return AUTH + "/authorize/?" + urllib.parse.urlencode(dict(
        response_type="code", client_id=cid, redirect_uri=redirect_uri, scope=SCOPE, state=state,
        code_challenge=chal, code_challenge_method="S256", resource=MCP_URL))


def finish_login(db, state, code):
    """瀏覽器回到 /oauth/suno?code=&state= 時呼叫；成功回傳 uid。"""
    p = PENDING.pop(state or "", None)
    if not p:
        raise SunoError("登入已逾時或來源不正確，請回到程式再按一次「連接 Suno」", "auth")
    st, _, t = _post(AUTH + "/token/", dict(grant_type="authorization_code", code=code, redirect_uri=p["redirect"],
                                            client_id=p["client_id"], code_verifier=p["verifier"], resource=MCP_URL),
                     form=True)
    if st != 200:
        raise SunoError("Suno 沒有核發權杖（%s）：%s" % (st, t[:200]), "auth")
    tok = json.loads(t)
    _save(db, p["uid"], p["client_id"], tok)
    try:
        me = Suno(db, p["uid"]).call("account-me")
        handle = me.get("handle") or me.get("display_name") or ""
        db.exec("UPDATE sl_suno_auth SET handle=%s WHERE uid=%s", (str(handle)[:80], p["uid"]))
    except Exception:
        pass
    return p["uid"]


def _save(db, uid, client_id, tok):
    handle = db.value("SELECT handle FROM sl_suno_auth WHERE uid=%s", (uid,)) or ""
    db.exec("REPLACE INTO sl_suno_auth (uid, client_id, access_token, refresh_token, expires_at, scope, handle) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s)",
            (uid, client_id, tok["access_token"], tok.get("refresh_token") or "",
             time.time() + float(tok.get("expires_in") or 900), tok.get("scope") or "", handle))


def logout(db, uid):
    row = db.row("SELECT * FROM sl_suno_auth WHERE uid=%s", (uid,))
    if row and row.get("refresh_token"):
        try:
            _post(AUTH + "/revoke_token/", dict(token=row["refresh_token"], client_id=row["client_id"],
                                                token_type_hint="refresh_token"), form=True, timeout=10)
        except Exception:
            pass
    db.exec("DELETE FROM sl_suno_auth WHERE uid=%s", (uid,))
    SESSIONS.pop(uid, None)


def status(db, uid):
    row = db.row("SELECT handle, scope, updated_at FROM sl_suno_auth WHERE uid=%s", (uid,))
    return dict(connected=bool(row), handle=(row or {}).get("handle") or "")


# ==================================================================== MCP 工具呼叫
SESSIONS = {}           # uid → MCP 工作階段代號
_LOCKS = {}


def _lock(uid):
    return _LOCKS.setdefault(uid, threading.Lock())


class Suno:
    def __init__(self, db, uid):
        self.db, self.uid = db, uid

    # ---------------------------------------------------------------- 權杖
    def _token(self, force=False):
        with _lock(self.uid):
            row = self.db.row("SELECT * FROM sl_suno_auth WHERE uid=%s", (self.uid,))
            if not row:
                raise SunoError("還沒有連接 Suno 帳號：請按右上角「🎵 連接 Suno」登入", "not_signed_in")
            if not force and row["expires_at"] - time.time() > 60:
                return row["access_token"]
            if not row.get("refresh_token"):
                raise SunoError("Suno 登入已過期，請重新「連接 Suno」", "not_signed_in")
            st, _, t = _post(AUTH + "/token/", dict(grant_type="refresh_token", refresh_token=row["refresh_token"],
                                                    client_id=row["client_id"], resource=MCP_URL), form=True, timeout=30)
            if st != 200:
                self.db.exec("DELETE FROM sl_suno_auth WHERE uid=%s", (self.uid,))
                raise SunoError("Suno 登入已過期，請重新「連接 Suno」", "not_signed_in")
            tok = json.loads(t)
            if not tok.get("refresh_token"):
                tok["refresh_token"] = row["refresh_token"]
            _save(self.db, self.uid, row["client_id"], tok)
            return tok["access_token"]

    # ---------------------------------------------------------------- JSON-RPC
    def _rpc(self, method, params, rid=1, timeout=120):
        tok = self._token()
        for attempt in range(3):
            h = {"Authorization": "Bearer " + tok, "Accept": "application/json, text/event-stream",
                 "MCP-Protocol-Version": PROTOCOL}
            sid = SESSIONS.get(self.uid)
            if sid and method != "initialize":
                h["Mcp-Session-Id"] = sid
            msg = {"jsonrpc": "2.0", "method": method, "params": params}
            if rid is not None:
                msg["id"] = rid
            st, hd, text = _post(MCP_URL, msg, headers=h, timeout=timeout)
            if st == 401 and attempt == 0:
                tok = self._token(force=True)
                continue
            if st == 404 and sid and method != "initialize":       # 工作階段過期 → 重新初始化
                SESSIONS.pop(self.uid, None)
                self._init()
                continue
            if st in (429,):
                raise SunoError("Suno 目前太忙（請求太頻繁），請稍等一分鐘再試", "rate_limited")
            if st >= 400:
                raise SunoError("Suno 回應錯誤 %s：%s" % (st, text[:200]), "http")
            if method == "initialize" and hd.get("mcp-session-id"):
                SESSIONS[self.uid] = hd["mcp-session-id"]
            if rid is None:
                return None
            return _parse(text)
        raise SunoError("無法連到 Suno", "http")

    def _init(self):
        self._rpc("initialize", {"protocolVersion": PROTOCOL, "capabilities": {},
                                 "clientInfo": {"name": "zms-suno-lyrics", "version": APP_VERSION}})
        self._rpc("notifications/initialized", {}, rid=None)

    def call(self, tool, args=None, timeout=120):
        """呼叫 Suno MCP 工具，回傳解析好的 JSON（dict/list）；工具回報錯誤時丟出 SunoError。"""
        if self.uid not in SESSIONS:
            self._init()
        res = self._rpc("tools/call", {"name": tool, "arguments": args or {}}, rid=int(time.time() * 1000) % 10 ** 9,
                        timeout=timeout)
        if "error" in res:
            raise SunoError("Suno 工具錯誤：%s" % (res["error"].get("message") or res["error"]), "tool")
        r = res.get("result") or {}
        data = r.get("structuredContent")
        if data is None:
            texts = [c.get("text", "") for c in r.get("content") or [] if c.get("type") == "text"]
            raw = "\n".join(texts).strip()
            data = leading_json(raw)
        if r.get("isError"):
            msg = data.get("error") if isinstance(data, dict) else None
            if isinstance(msg, dict):
                msg = msg.get("message") or json.dumps(msg, ensure_ascii=False)
            reason = (data.get("reason") or data.get("code") or "") if isinstance(data, dict) else ""
            if not msg:
                msg = data.get("text") if isinstance(data, dict) else str(data)
            raise SunoError(_friendly(reason, msg), reason or "tool", data)
        return data


def leading_json(raw):
    """Suno 的工具回應常是「JSON＋換行＋一段給 AI 看的說明」（例如 This made 2 songs…）：只取開頭的 JSON。"""
    if not raw:
        return {}
    a = min([i for i in (raw.find("{"), raw.find("[")) if i >= 0] or [-1])
    if a >= 0:
        try:
            data, end = json.JSONDecoder().raw_decode(raw[a:])
            note = raw[a + end:].strip()
            if isinstance(data, dict) and note:
                data.setdefault("_note", note[:2000])
            return data
        except ValueError:
            pass
    return {"text": raw}


def _parse(text):
    t = text.strip()
    if t.startswith("{"):
        return json.loads(t)
    # SSE：取最後一個 data: 的 JSON-RPC 回應
    out = None
    for block in t.split("\n\n"):
        data = "\n".join(l[5:].lstrip() for l in block.splitlines() if l.startswith("data:"))
        if data:
            try:
                j = json.loads(data)
                if "result" in j or "error" in j:
                    out = j
            except ValueError:
                pass
    if out is None:
        raise SunoError("看不懂 Suno 的回應：%s" % t[:200], "http")
    return out


def _friendly(reason, msg):
    m = {
        "quota_exhausted": "Suno 點數或下載次數不夠了",
        "insufficient_credits": "Suno 點數不夠了",
        "no_permission": "這個 Suno 帳號沒有權限做這件事",
        "plan_required": "需要 Suno 付費方案才能使用這個功能",
        "invalid_asset": "Suno 找不到這首歌",
        "rate_limited": "Suno 目前太忙，請稍等再試",
        "daily_limit_exceeded": "今天的 Suno 使用次數已用完，請明天再試",
    }.get(reason or "")
    return (m + "（" + str(msg)[:200] + "）") if m and msg else (m or ("Suno：" + str(msg or "發生錯誤")[:300]))
