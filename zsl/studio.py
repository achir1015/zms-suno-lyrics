"""服務層：公司設定、個人偏好、作品（歌詞→Suno 歌曲→下載之一、之二→上字幕）、背景工作。

所有規則都在這裡檢查（畫面只負責顯示）。花 Suno 點數或下載次數的動作一定要畫面先問過使用者
（產生歌曲：按鈕確認；下載要扣次數：confirm=True 才會送出）。
"""
import datetime
import json
import os
import re
import threading
import time
import traceback
import urllib.request
import uuid

from . import bridge, subtitle
from .core import Base, BizError
from .suno import Suno, SunoError

JOBS = {}                 # 工作代號 → {kind, song, uid, state, step, msg, need, error, at}
LOCK = threading.Lock()
LIMITS = dict(title=256, style=1000, lyrics=5000)


def _json(s, d):
    try:
        return json.loads(s) if s else d
    except ValueError:
        return d


def safe_name(v, fallback="Untitled"):
    n = re.sub(r"[\r\n\t]+", " ", str(v or ""))
    n = re.sub(r"[<>:\"/\\|?*\x00-\x1f]", "_", n)
    n = re.sub(r"\s+", " ", n).strip().rstrip(". ")
    if re.match(r"^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$", n, re.I):
        n = "_" + n
    return n[:120].rstrip(". ") or fallback


ORDINAL = ["之一", "之二", "之三", "之四", "之五", "之六", "之七", "之八"]


class Studio(Base):
    # ================================================================ 公司設定
    def default_out_dir(self):
        return os.path.join(os.path.expanduser("~"), "Documents", "Suno歌詞產生器")

    def out_dir(self):
        return (self.company().get("out_dir") or "").strip() or self.default_out_dir()

    def claude_key(self):
        return os.environ.get("ZSL_ANTHROPIC_KEY") or (self.company().get("claude_key") or "").strip()

    def company_view(self):
        c = self.company()
        k = c.get("claude_key") or ""
        return dict(name=c.get("name", ""), out_dir=c.get("out_dir", ""), default_out=self.default_out_dir(),
                    has_key=bool(k or os.environ.get("ZSL_ANTHROPIC_KEY")),
                    key_hint=(k[:10] + "…" + k[-4:]) if len(k) > 16 else ("已設定" if k else ""),
                    rules=_json(c.get("rules"), None))

    def save_company2(self, body):
        self.need("SYS")
        vals = {}
        if "name" in body:
            vals["name"] = (body.get("name") or "").strip()[:120]
        if "out_dir" in body:
            vals["out_dir"] = (body.get("out_dir") or "").strip()[:400]
        if body.get("claude_key") is not None and body.get("claude_key") != "":
            k = body["claude_key"].strip()
            if k == "-":
                k = ""
            elif not k.startswith("sk-ant-"):
                raise BizError("Anthropic API 金鑰應該是 sk-ant- 開頭")
            vals["claude_key"] = k[:400]
        if "rules" in body:
            vals["rules"] = json.dumps(body["rules"], ensure_ascii=False) if body["rules"] else None
        if vals:
            self.db.exec("UPDATE sys_company SET %s WHERE id=1" % ", ".join("%s=%%s" % k for k in vals),
                         tuple(vals.values()))
        self.log("company", "", json.dumps({k: ("***" if k == "claude_key" else v) for k, v in vals.items()},
                                           ensure_ascii=False)[:900])

    # ================================================================ 個人偏好
    def pref(self):
        return _json(self.db.value("SELECT data FROM sl_pref WHERE uid=%s", (self.uid,)), {})

    def save_pref(self, p):
        cur = self.pref()
        cur.update(p or {})
        self.db.exec("REPLACE INTO sl_pref (uid, data) VALUES (%s, %s)", (self.uid, json.dumps(cur, ensure_ascii=False)))
        return cur

    # ================================================================ 作品
    def _song_row(self, sid, write=False):
        r = self.db.row("SELECT * FROM sl_song WHERE id=%s", (int(sid),))
        if not r:
            raise BizError("找不到這個作品")
        mine = r["owner"] == self.uid
        if not mine:
            if not r["shared"] or not self.can("SHARE", 2 if write else 1):
                if not self.user["is_admin"]:
                    raise BizError("這是別人的作品，沒有分享給您")
        return r

    def _out(self, r):
        d = {k: r[k] for k in ("id", "owner", "title", "style", "lyrics", "lyricist", "material_kind", "status",
                               "suno_model", "folder", "note")}
        d["shared"] = bool(r["shared"])
        d["mine"] = r["owner"] == self.uid
        d["clips"] = _json(r["clips"], [])
        d["rules"] = _json(r["rules"], None)
        d["material"] = r["material"] or ""
        d["created_at"] = r["created_at"].strftime("%Y-%m-%d %H:%M") if r["created_at"] else ""
        d["updated_at"] = r["updated_at"].strftime("%Y-%m-%d %H:%M") if r["updated_at"] else ""
        for c in d["clips"]:
            for k in ("mp3", "srt", "lrc", "ass"):
                if c.get(k) and not os.path.isfile(c[k]):
                    c[k + "_missing"] = True
        if r["folder"] and os.path.isdir(r["folder"]):
            d["folder_ok"] = True
        return d

    def songs(self):
        self.need("LYR", 1)
        rows = self.db.rows("SELECT s.*, u.name owner_name FROM sl_song s LEFT JOIN sys_user u ON u.uid=s.owner "
                            "WHERE s.owner=%s OR (s.shared=1 AND %s) ORDER BY s.updated_at DESC LIMIT 300",
                            (self.uid, 1 if self.can("SHARE", 1) else 0))
        out = []
        for r in rows:
            d = self._out(r)
            d["owner_name"] = r.get("owner_name") or r["owner"]
            d.pop("material", None)
            d["lyrics"] = (d["lyrics"] or "")[:300]
            out.append(d)
        return out

    def song(self, sid):
        self.need("LYR", 1)
        return self._out(self._song_row(sid))

    def save_song(self, body):
        """新增或修改作品（歌名、曲風、歌詞）。"""
        self.need("LYR", 2)
        title = (body.get("title") or "").strip()
        style = (body.get("style") or "").strip()
        lyrics = (body.get("lyrics") or "").strip()
        if not title or not lyrics:
            raise BizError("歌名與歌詞都要有")
        for k, v in (("title", title), ("style", style), ("lyrics", lyrics)):
            if len(v) > LIMITS[k]:
                raise BizError("%s 超過 Suno 的上限 %d 字元（目前 %d）" % ({"title": "歌名", "style": "曲風",
                                                                    "lyrics": "歌詞"}[k], LIMITS[k], len(v)))
        rules = json.dumps(body["rules"], ensure_ascii=False) if body.get("rules") else None
        if body.get("id"):
            r = self._song_row(body["id"], write=True)
            self.db.exec("UPDATE sl_song SET title=%s, style=%s, lyrics=%s, lyricist=%s WHERE id=%s",
                         (title, style, lyrics, (body.get("lyricist") or r["lyricist"] or "")[:60], r["id"]))
            sid = r["id"]
        else:
            sid = self.db.exec("INSERT INTO sl_song (owner, title, style, lyrics, lyricist, material_kind, material, rules) "
                               "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
                               (self.uid, title, style, lyrics, (body.get("lyricist") or "")[:60],
                                (body.get("material_kind") or "")[:10], (body.get("material") or "")[:200000], rules))
            self.log("song_new", sid, title)
        return self.song(sid)

    def song_meta(self, sid, shared=None):
        r = self._song_row(sid, write=True)
        if r["owner"] != self.uid and not self.user["is_admin"]:
            raise BizError("只有建立人可以改分享設定")
        if shared is not None:
            self.db.exec("UPDATE sl_song SET shared=%s WHERE id=%s", (int(bool(shared)), r["id"]))
        return {}

    def delete_song(self, sid):
        self.need("LYR", 2)
        r = self._song_row(sid, write=True)
        if r["owner"] != self.uid and not self.user["is_admin"]:
            raise BizError("只有建立人可以刪除")
        self.db.exec("DELETE FROM sl_song WHERE id=%s", (r["id"],))
        self.log("song_delete", r["id"], r["title"])
        return {}

    def _update_song(self, sid, **kw):
        if "clips" in kw:
            kw["clips"] = json.dumps(kw["clips"], ensure_ascii=False)
        self.db.exec("UPDATE sl_song SET %s WHERE id=%%s" % ", ".join("%s=%%s" % k for k in kw),
                     tuple(kw.values()) + (int(sid),))

    # ================================================================ 背景工作
    def _start(self, kind, sid, fn):
        with LOCK:
            for j in JOBS.values():
                if j["song"] == sid and j["state"] in ("running",):
                    return j["id"]
            jid = uuid.uuid4().hex[:10]
            JOBS[jid] = dict(id=jid, kind=kind, song=sid, uid=self.uid, state="running", step="", msg="準備中…",
                             need=None, error="", at=time.time(), cancel=False)
        db, user, perms = self.db, self.user, self.perms

        def run():
            me = Studio(db)
            me.user, me.perms = user, perms
            j = JOBS[jid]
            try:
                fn(me, j)
                if j["state"] == "running":
                    j["state"] = "done"
            except (SunoError, BizError, bridge.BridgeError) as e:
                j["state"], j["error"] = "error", str(e)
                if isinstance(e, SunoError) and e.code == "not_signed_in":
                    j["need"] = "suno_login"
            except Exception as e:
                traceback.print_exc()
                j["state"], j["error"] = "error", "程式錯誤：%s" % e
            finally:
                try:
                    db.close()
                except Exception:
                    pass
                if j["state"] == "error":
                    try:
                        me._update_song(sid, note=j["error"][:1000])
                    except Exception:
                        pass
        threading.Thread(target=run, daemon=True).start()
        return jid

    @staticmethod
    def job(jid):
        j = JOBS.get(jid or "")
        return {k: v for k, v in (j or {"state": "none"}).items() if k != "cancel"}

    @staticmethod
    def cancel_all():
        for j in JOBS.values():
            j["cancel"] = True

    # ---------------------------------------------------------------- 1. 送 Suno 產生歌曲（之一、之二）
    def create_song(self, sid, model="", auto_download=True):
        self.need("SUNO", 2)
        r = self._song_row(sid, write=True)
        if any(j["song"] == r["id"] and j["state"] == "running" for j in JOBS.values()):
            raise BizError("這首歌正在 Suno 產生或下載中，請等它完成")
        if _json(r["clips"], []):
            # 已經產生過：另存一筆新作品（新的之一、之二放在新資料夾），舊的歌不會被覆蓋
            nid = self.db.exec("INSERT INTO sl_song (owner, title, style, lyrics, lyricist, material_kind, material, rules) "
                               "SELECT %s, title, style, lyrics, lyricist, material_kind, material, rules FROM sl_song WHERE id=%s",
                               (self.uid, r["id"]))
            r = self._song_row(nid)
        return dict(job=self._start("create", r["id"], lambda me, j: me._create_job(j, r, model, auto_download)), song=r["id"])

    def _create_job(self, j, r, model, auto_download):
        sn = Suno(self.db, self.uid)
        j["step"], j["msg"] = "create", "送到 Suno：歌名、曲風、歌詞…"
        args = dict(title=r["title"][:256], lyrics=r["lyrics"][:5000],
                    idempotency_key="zsl-%d-%s" % (r["id"], uuid.uuid4().hex[:8]))
        if (r["style"] or "").strip():
            args["style"] = r["style"][:1000]
        if model:
            args["model"] = model
        res = sn.call("audio-create", args, timeout=180)
        ids = res.get("clip_ids") or [c.get("id") for c in res.get("clips") or [] if c.get("id")] or \
            ([res["id"]] if res.get("id") else []) or \
            list(dict.fromkeys(re.findall(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}",
                                          json.dumps(res))))[:2]          # 萬一格式又變：從回應文字裡找歌曲代號
        if not ids:
            raise SunoError("Suno 沒有回傳歌曲代號：%s" % json.dumps(res, ensure_ascii=False)[:300])
        self.log("suno_create", r["id"], "%s（%d 首）" % (r["title"], len(ids)))
        self._wait_job(j, r, ids, model, auto_download)

    def _wait_job(self, j, r, ids, model, auto_download):
        """等 Suno 做完（之一、之二），再自動下載。新產生與「接回已產生的歌」共用。"""
        sn = Suno(self.db, self.uid)
        clips = [dict(id=i, n=k + 1, status="queued") for k, i in enumerate(ids)]
        self._update_song(r["id"], status="creating", clips=clips, suno_model=model or "", note="")
        j["msg"] = "Suno 正在作曲（%d 首），通常 1～3 分鐘…" % len(ids)
        j["step"] = "wait"
        t0 = time.time()
        while not j["cancel"]:
            w = sn.call("audio-wait", {"ids": ids, "until": "complete"}, timeout=120)
            items = w.get("clips") or [w]
            byid = {c.get("id"): c for c in items if isinstance(c, dict)}
            done = 0
            for c in clips:
                x = byid.get(c["id"])
                if not x:
                    continue
                c["status"] = x.get("status") or c["status"]
                meta = x.get("metadata") or {}
                c["duration"] = meta.get("duration") or x.get("duration") or c.get("duration")
                c["song_url"] = x.get("song_url") or c.get("song_url")
                c["image"] = x.get("cover_image_url") or x.get("image_url") or c.get("image")
                c["title"] = x.get("title") or r["title"]
                if x.get("error"):
                    c["error"] = str(x.get("error"))[:300]
                if c["status"] in ("complete", "error"):
                    done += 1
            playable = sum(1 for c in clips if c["status"] in ("streaming", "complete"))
            j["msg"] = "Suno 正在作曲… 完成 %d／%d 首%s（已經過 %d 秒）" % (
                sum(1 for c in clips if c["status"] == "complete"), len(clips),
                "，可以先試聽" if playable else "", time.time() - t0)
            j["clips"] = clips
            self._update_song(r["id"], clips=clips)
            if done >= len(clips):
                break
            if time.time() - t0 > 20 * 60:
                raise SunoError("Suno 超過 20 分鐘還沒做完，請稍後在作品清單按「重新整理」")
        if j["cancel"]:
            return
        ok = [c for c in clips if c["status"] == "complete"]
        if not ok:
            raise SunoError("Suno 產生失敗：%s" % "；".join(c.get("error") or c["status"] for c in clips))
        self._update_song(r["id"], status="ready", clips=clips)
        j["msg"] = "Suno 已完成 %d 首歌" % len(ok)
        if auto_download:
            self._download_job(j, self._song_row(r["id"]), confirm=False)

    # ---------------------------------------------------------------- 1b. 接回 Suno 上已經產生的歌（不再花點數）
    def find_existing(self, sid):
        """Suno 歌曲庫裡和這個作品同歌名、還沒接到任何作品的歌（例如上次產生後程式沒收到回應）。"""
        self.need("SUNO", 1)
        r = self._song_row(sid)
        if _json(r["clips"], []):
            return []
        res = Suno(self.db, self.uid).call("library-search", {"query": r["title"][:100]})
        items = [c for c in res.get("items") or res.get("clips") or [] if (c.get("title") or "").strip() == r["title"].strip()]
        linked = set()
        for x in self.db.rows("SELECT clips FROM sl_song WHERE clips IS NOT NULL AND clips<>'[]'"):
            linked.update(c.get("id") for c in _json(x["clips"], []))
        since = r["created_at"] - datetime.timedelta(hours=14) if r["created_at"] else None     # 資料庫是本地時間、Suno 是 UTC
        out = []
        for c in items:
            if c.get("id") in linked:
                continue
            try:
                made = datetime.datetime.strptime((c.get("created_at") or "")[:19], "%Y-%m-%dT%H:%M:%S")
            except ValueError:
                made = None
            if since and made and made < since:
                continue
            meta = c.get("metadata") or {}
            out.append(dict(id=c["id"], title=c.get("title"), created_at=c.get("created_at"), status=c.get("status"),
                            duration=meta.get("duration"), image=c.get("cover_image_url")))
        out.sort(key=lambda c: c.get("created_at") or "")
        return out[:8]

    def attach_clips(self, sid, ids, auto_download=True):
        self.need("SUNO", 2)
        r = self._song_row(sid, write=True)
        ids = [i for i in ids or [] if re.match(r"^[0-9a-f-]{36}$", i or "")][:8]
        if not ids:
            raise BizError("沒有要接回的歌")
        if _json(r["clips"], []):
            raise BizError("這個作品已經有 Suno 歌曲了")
        self.log("suno_attach", r["id"], "%s（%d 首）" % (r["title"], len(ids)))
        return dict(job=self._start("create", r["id"], lambda me, j: me._wait_job(j, r, ids, r["suno_model"] or "", auto_download)),
                    song=r["id"])

    # ---------------------------------------------------------------- 2. 下載 MP3＋歌詞 txt＋字幕（SRT／LRC／ASS）
    def download_song(self, sid, confirm=False):
        self.need("SUNO", 2 if confirm else 1)
        r = self._song_row(sid, write=True)
        if not _json(r["clips"], []):
            raise BizError("這首歌還沒有送到 Suno 產生")
        return self._start("download", r["id"], lambda me, j: me._download_job(j, r, confirm))

    def _folder(self, r):
        d = r["folder"] if r["folder"] and os.path.isdir(r["folder"]) else ""
        if not d:
            base = os.path.join(self.out_dir(), safe_name(r["title"]))
            d = base
            k = 2
            used = {os.path.normcase(os.path.normpath(x["folder"])) for x in
                    self.db.rows("SELECT folder FROM sl_song WHERE folder<>'' AND id<>%s", (r["id"],))}
            # 同名的另一個作品（例如同一首歌詞再產生一次）用自己的資料夾：歌名 (2)、歌名 (3)…，不會互相覆蓋
            while (os.path.exists(d) and os.listdir(d)) or os.path.normcase(os.path.normpath(d)) in used:
                d = "%s (%d)" % (base, k)
                k += 1
        os.makedirs(d, exist_ok=True)
        return d

    def _download_job(self, j, r, confirm, only=None):
        """only：只下載這幾首（歌曲代號），其他首不動，避免多花下載次數。"""
        sn = Suno(self.db, self.uid)
        clips = _json(r["clips"], [])
        folder = self._folder(r)
        name = safe_name(r["title"])
        self._update_song(r["id"], folder=folder)
        # 歌詞文字檔（和線上版「下載 .txt」相同格式）
        txt = os.path.join(folder, name + ".txt")
        with open(txt, "w", encoding="utf-8-sig", newline="\r\n") as f:
            f.write("歌曲名稱：%s\n詞：%s　產生日期：%s\n\n【Style of Music】\n%s\n\n【Lyrics】\n%s\n" % (
                r["title"], r["lyricist"] or "", r["created_at"].strftime("%Y年%m月%d日 %H:%M") if r["created_at"] else "",
                r["style"] or "", r["lyrics"] or ""))
        need = []
        j["step"] = "download"
        for c in clips:
            if j["cancel"]:
                return
            if c.get("status") != "complete" or (only and c["id"] not in only):
                continue
            label = ORDINAL[c["n"] - 1] if c["n"] <= len(ORDINAL) else "之%d" % c["n"]
            base = os.path.join(folder, "%s %s" % (name, label))
            c["label"] = label
            if not (c.get("mp3") and os.path.isfile(c["mp3"])):
                j["msg"] = "下載 MP3（%s）…" % label
                res = None
                for _ in range(6):
                    res = sn.call("audio-download", {"id": c["id"], "format": "mp3", "confirm": bool(confirm)}, timeout=120)
                    if res.get("status") != "processing":
                        break
                    time.sleep(2)
                url = res.get("url") or res.get("download_url")
                if url:
                    self._fetch(url, base + ".mp3", j)
                    c["mp3"] = base + ".mp3"
                elif res.get("status") == "requires_credit":
                    need.append(label)
                    c["credits_remaining"] = res.get("credits_remaining")
                else:
                    c["download_note"] = res.get("message") or res.get("status") or ""
            # 字幕（Suno 逐字對時，免費）
            if not (c.get("srt") and os.path.isfile(c["srt"])):
                j["msg"] = "取得逐字對時、做字幕（%s）…" % label
                al = self._alignment(sn, c["id"], j)
                if al:
                    lines = subtitle.timed_lines(al, c.get("duration"))
                    if lines:
                        for ext, text in (("srt", subtitle.to_srt(lines)), ("lrc", subtitle.to_lrc(lines, r["title"], r["lyricist"] or "")),
                                          ("ass", subtitle.to_ass(lines, "%s %s" % (r["title"], label)))):
                            with open(base + "." + ext, "w", encoding="utf-8-sig", newline="") as f:
                                f.write(text)
                            c[ext] = base + "." + ext
                        c["lines"] = len(lines)
                else:
                    c["align_note"] = "Suno 還沒有提供逐字對時（剛做好的歌約 10 分鐘內），送到歌詞字幕編輯時會改用語音辨識對時"
            self._update_song(r["id"], clips=clips)
        got = sum(1 for c in clips if c.get("mp3") and os.path.isfile(c["mp3"]))
        status = "saved" if got and got >= sum(1 for c in clips if c.get("status") == "complete") else "ready"
        self._update_song(r["id"], clips=clips, status=status, note="")
        self.log("download", r["id"], "%s：MP3 %d 首" % (r["title"], got))
        j["folder"] = folder
        if need:
            credits = None
            try:
                credits = (sn.call("account-usage").get("suno_account") or {}).get("download_credits_remaining")
            except Exception:
                credits = next((c.get("credits_remaining") for c in clips if c.get("credits_remaining") is not None), None)
            j["state"] = "need_confirm"
            j["need"] = dict(labels=need, credits=credits)
            j["msg"] = "%s 的 MP3 要用 Suno 下載次數（每首 1 次）" % "、".join(need)
            return
        j["msg"] = "已存到 %s" % folder

    def _alignment(self, sn, cid, j, wait=240):
        t0 = time.time()
        while not j["cancel"]:
            a = sn.call("audio-lyrics-alignment", {"id": cid}, timeout=60)
            st = a.get("status")
            if st == "complete":
                return a.get("words") or []
            if st == "unavailable" or time.time() - t0 > wait:
                return None
            time.sleep(10)
        return None

    @staticmethod
    def _fetch(url, path, j):
        req = urllib.request.Request(url, headers={"User-Agent": "ZMSSunoLyrics"})
        tmp = path + ".part"
        with urllib.request.urlopen(req, timeout=60) as resp, open(tmp, "wb") as f:
            while True:
                b = resp.read(256 * 1024)
                if not b:
                    break
                f.write(b)
                if j.get("cancel"):
                    break
        if j.get("cancel"):
            os.remove(tmp)
            return
        if os.path.getsize(tmp) < 10000:
            os.remove(tmp)
            raise SunoError("下載的 MP3 檔案不完整，請再試一次")
        os.replace(tmp, path)

    # ---------------------------------------------------------------- 3. 送到歌詞字幕編輯（之一、之二）
    def send_to_editor(self, sid):
        self.need("SUB", 2)
        r = self._song_row(sid)
        clips = [c for c in _json(r["clips"], []) if c.get("mp3") and os.path.isfile(c["mp3"])]
        if not clips:
            raise BizError("還沒有下載好的 MP3，請先下載")
        return self._start("editor", r["id"], lambda me, j: me._editor_job(j, r, clips))

    def _editor_job(self, j, r, clips):
        j["step"] = "editor"
        j["msg"] = "打開「資料助秘歌詞字幕編輯」…"
        info = bridge.connect()
        headless = bridge.can_import_headless(info)
        if not headless:                       # 舊版（1.0.4 以前）：要等使用者在它的視窗登入
            j["msg"] = "等歌詞字幕編輯登入（舊版需要登入；更新到 1.0.5 以後就不用）…"
            bridge.wait_ready(timeout=180)
        plain = subtitle.lyrics_plain(r["lyrics"])
        out, owner, opened = [], "", False
        for c in clips:
            if j["cancel"]:
                return
            label = c.get("label") or ORDINAL[c["n"] - 1]
            j["msg"] = "建立「%s %s」並放入卡拉OK字幕…" % (r["title"], label)
            ass = ""
            if c.get("ass") and os.path.isfile(c["ass"]):
                with open(c["ass"], encoding="utf-8-sig") as f:
                    ass = f.read()
            name = "%s %s" % (r["title"], label)
            if headless:
                res = bridge.import_song(c["mp3"], name, r["lyricist"] or "", ass=ass, lyrics="" if ass else plain)
                c["editor"] = "ass" if res.get("subtitle") == "karaoke" else "lyrics"
                c["editor_id"] = res.get("id")
                owner = res.get("owner_name") or owner
                opened = opened or bool(res.get("opened"))
                out.append("%s：%s" % (label, "已放入 Suno 逐字字幕（%d 句）" % res.get("lines", 0) if ass else "已放入歌詞，請在歌詞字幕編輯用語音轉字幕對時"))
            else:
                res = bridge.send_song(c["mp3"], name, r["lyricist"] or "", ass=ass, lyrics=plain)
                c["editor"] = res.get("mode")
                out.append("%s：%s" % (label, "已放入 Suno 逐字字幕" if res.get("mode") == "ass" else "語音辨識對時中"))
        all_clips = _json(r["clips"], [])
        for c in all_clips:
            for x in clips:
                if x["id"] == c["id"]:
                    c["editor"] = x.get("editor")
                    c["editor_id"] = x.get("editor_id")
        self._update_song(r["id"], clips=all_clips)
        self.log("to_editor", r["id"], "；".join(out))
        j["msg"] = "已送到歌詞字幕編輯：" + "；".join(out) +             ("。已在歌詞字幕編輯畫面打開，可以挑特效了" if opened else
             "。歌曲在「%s」帳號的歌曲清單裡（還沒登入的話，登入後就看得到）" % owner if headless and owner else "")

    # ================================================================ Suno 歌曲庫（整合小柯SUNO工具：任一首歌下載 MP3＋字幕）
    def library(self, cursor=None, query=""):
        self.need("SUNO", 1)
        sn = Suno(self.db, self.uid)
        args = {}
        if cursor:
            args["cursor"] = cursor
        if query:
            args["query"] = query
            return sn.call("library-search", args)
        return sn.call("library-list", args)

    def import_clip(self, clip_id, title, confirm=False):
        """把 Suno 歌曲庫的一首歌建立成作品並下載（MP3＋字幕），之後一樣可以送到歌詞字幕編輯。"""
        self.need("SUNO", 2 if confirm else 1)
        sn = Suno(self.db, self.uid)
        x = sn.call("audio-retrieve", {"id": clip_id})
        meta = x.get("metadata") or {}
        lyrics = meta.get("prompt") or x.get("lyrics") or meta.get("lyrics") or "（Suno 沒有提供歌詞）"
        ex = self.db.row("SELECT id FROM sl_song WHERE owner=%s AND clips LIKE %s", (self.uid, '%' + clip_id + '%'))
        if ex:
            sid = ex["id"]
        else:
            sid = self.db.exec("INSERT INTO sl_song (owner, title, style, lyrics, material_kind, status, suno_model, clips) "
                               "VALUES (%s, %s, %s, %s, 'suno', 'ready', %s, %s)",
                               (self.uid, (x.get("title") or title or "Untitled")[:256], (meta.get("style") or meta.get("tags") or "")[:1000],
                                lyrics[:5000], (meta.get("model") or "")[:30],
                                json.dumps([dict(id=clip_id, n=1, status=x.get("status") or "complete",
                                                 duration=meta.get("duration"), song_url=x.get("song_url"),
                                                 image=x.get("cover_image_url"))], ensure_ascii=False)))
        return dict(song=sid, job=self.download_song(sid, confirm))

    # ---------------------------------------------------------------- 4. 選過去的 Suno 歌（1～2 首）→ 下載 → 送到歌詞字幕編輯
    def pick_to_editor(self, ids, confirm=False, lyricist=""):
        """取用每首歌的歌名、曲風、歌詞與 MP3：已經是某個作品的歌就沿用那個作品（已下載的 MP3 不再花次數），
        其他的依歌名建立新作品（同歌名的兩首＝之一、之二）。只下載選的這幾首，下載好就送到歌詞字幕編輯。"""
        self.need("SUNO", 2 if confirm else 1)
        self.need("SUB", 2)
        ids = list(dict.fromkeys(i for i in ids or [] if re.match(r"^[0-9a-f-]{36}$", i or "")))[:2]
        if not ids:
            raise BizError("請先勾選 1～2 首歌")
        sn = Suno(self.db, self.uid)
        works, fresh = {}, {}          # 作品代號 → 選的歌；歌名 → 還沒有作品的歌
        for cid in ids:
            ex = None
            for x in self.db.rows("SELECT id, owner, shared, clips FROM sl_song WHERE clips LIKE %s ORDER BY id", ('%' + cid + '%',)):
                if (x["owner"] == self.uid or x["shared"]) and any(c.get("id") == cid for c in _json(x["clips"], [])):
                    ex = x["id"]
                    break
            if ex:
                works.setdefault(ex, []).append(cid)
                continue
            x = sn.call("audio-retrieve", {"id": cid})
            if (x.get("status") or "complete") != "complete":
                raise BizError("「%s」在 Suno 還沒做完，請等它完成再選" % (x.get("title") or cid))
            fresh.setdefault((x.get("title") or "Untitled").strip()[:256], []).append(x)
        for title, xs in fresh.items():
            meta = xs[0].get("metadata") or {}
            lyrics = meta.get("prompt") or xs[0].get("lyrics") or meta.get("lyrics") or "（Suno 沒有提供歌詞）"
            clips = [dict(id=x["id"], n=k + 1, status="complete", title=title,
                          duration=(x.get("metadata") or {}).get("duration"), song_url=x.get("song_url"),
                          image=x.get("cover_image_url")) for k, x in enumerate(xs)]          # 照畫面傳來的順序（先產生的是之一）
            sid = self.db.exec("INSERT INTO sl_song (owner, title, style, lyrics, lyricist, material_kind, status, suno_model, clips) "
                               "VALUES (%s, %s, %s, %s, %s, 'suno', 'ready', %s, %s)",
                               (self.uid, title, (meta.get("style") or meta.get("tags") or "")[:1000], lyrics[:5000],
                                (lyricist or "")[:60], (meta.get("model") or "")[:30], json.dumps(clips, ensure_ascii=False)))
            self.log("song_new", sid, "%s（從 Suno 歌曲庫選取）" % title)
            works[sid] = [x["id"] for x in xs]
        order = list(works.items())
        first = order[0][0]
        if any(j["song"] in works and j["state"] == "running" for j in JOBS.values()):
            raise BizError("這首歌正在下載或送到歌詞字幕編輯，請等它完成")
        return dict(song=first, songs=[s for s, _ in order],
                    job=self._start("pick", first, lambda me, j: me._pick_job(j, order, confirm)))

    def _pick_job(self, j, order, confirm):
        msgs = []
        for sid, ids in order:
            if j["cancel"]:
                return
            r = self._song_row(sid)
            want = set(ids)
            have = [c for c in _json(r["clips"], []) if c["id"] in want and c.get("mp3") and os.path.isfile(c["mp3"])]
            if len(have) < len(want):
                self._download_job(j, r, confirm, only=want)
                if j["state"] == "need_confirm":
                    return
            r = self._song_row(sid)
            clips = [c for c in _json(r["clips"], []) if c["id"] in want and c.get("mp3") and os.path.isfile(c["mp3"])]
            if not clips:
                raise BizError("「%s」沒有下載到 MP3" % r["title"])
            self._editor_job(j, r, clips)
            msgs.append(j["msg"].replace("已送到歌詞字幕編輯：", "「%s」" % r["title"], 1))
        j["msg"] = "已送到歌詞字幕編輯：" + "；".join(msgs)

    def usage(self):
        sn = Suno(self.db, self.uid)
        u = sn.call("account-usage")
        a = u.get("suno_account") or {}
        return dict(credits=a.get("credits_remaining"), downloads=a.get("download_credits_remaining"),
                    plan=(a.get("plan") or {}).get("name"), renews=a.get("renews_on"), models=u.get("allowed_models") or [])


def now_text():
    return datetime.datetime.now().strftime("%Y年%m月%d日 %H:%M")
