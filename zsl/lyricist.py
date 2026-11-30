"""作詞：把畫面組好的提示詞（與素材圖片）送給 Claude，回傳 JSON（歌名、曲風、歌詞）。

提示詞的組法（創作規則、素材、輸出要求）在畫面 app/js/studio.js，和線上版共用同一套；
這裡只負責用公司設定的 Anthropic API 金鑰呼叫 Claude Opus 5.5，金鑰不會送到畫面。
"""
import base64
import json
import re

MODEL = "claude-opus-5-5"


class LyricistError(Exception):
    pass


def _client(key):
    if not key:
        raise LyricistError("還沒有設定 Anthropic API 金鑰：請系統管理員到「👤 → 🏢 公司設定」填入（sk-ant- 開頭）")
    import anthropic
    return anthropic.Anthropic(api_key=key, timeout=600, max_retries=2)


def ask_json(key, prompt, images=None, heavy=True):
    """images：[base64 JPEG 字串]。回傳解析好的 dict。"""
    if not key:
        _client(key)
    import anthropic
    content = [{"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": b}}
               for b in images or []]
    content.append({"type": "text", "text": prompt})
    client = _client(key)
    try:
        with client.beta.messages.stream(
                model=MODEL, max_tokens=32000,
                output_config={"effort": "high" if heavy else "medium"},
                betas=["server-side-fallback-2026-07-01"], fallbacks="default",     # 被拒絕時自動改用備援模型
                messages=[{"role": "user", "content": content}]) as stream:
            msg = stream.get_final_message()
    except anthropic.AuthenticationError:
        raise LyricistError("Anthropic API 金鑰不正確或已停用，請到「公司設定」重新填入")
    except anthropic.PermissionDeniedError:
        raise LyricistError("這把 API 金鑰沒有使用 Claude Opus 5.5 的權限")
    except anthropic.RateLimitError:
        raise LyricistError("Anthropic API 目前太忙或已達用量上限，請稍等再試（或到 console.anthropic.com 檢查額度）")
    except anthropic.BadRequestError as e:
        m = str(getattr(e, "message", e))
        if "credit" in m.lower() or "balance" in m.lower():
            raise LyricistError("Anthropic 帳戶餘額不足，請到 console.anthropic.com 的 Billing 儲值")
        raise LyricistError("Claude 不接受這次的請求：" + m[:300])
    except anthropic.APIStatusError as e:
        raise LyricistError("Claude 伺服器錯誤（%s），請稍後再試" % e.status_code)
    except anthropic.APIConnectionError:
        raise LyricistError("連不上 Anthropic（請確認網路）")
    if msg.stop_reason == "refusal":
        raise LyricistError("這次的素材被 Claude 拒絕處理，請換個素材或改寫內容再試。")
    text = "".join(b.text for b in msg.content if b.type == "text")
    return parse_json(text)


def preload():
    """程式啟動後在背景先載入 anthropic 套件（第一次載入要好幾秒）。"""
    try:
        import anthropic  # noqa: F401
    except Exception:
        pass


def parse_json(text):
    t = re.sub(r"^```(?:json)?\s*|\s*```$", "", (text or "").strip())
    a, b = t.find("{"), t.rfind("}")
    if a < 0 or b <= a:
        raise LyricistError("Claude 回傳的格式不正確，請再試一次。")
    try:
        return json.loads(t[a:b + 1])
    except ValueError:
        raise LyricistError("Claude 回傳的格式不正確，請再試一次。")


def check_key(key):
    """公司設定按「測試金鑰」：用最便宜的方式確認金鑰可用（列出模型，不產生文字）。"""
    client = _client(key)
    import anthropic
    try:
        client.models.retrieve(MODEL)
        return True
    except anthropic.AuthenticationError:
        raise LyricistError("金鑰不正確或已停用（請確認從 console.anthropic.com 複製完整的 sk-ant- 金鑰）")
    except anthropic.APIConnectionError:
        raise LyricistError("連不上 Anthropic（請確認網路）")
    except Exception as e:
        raise LyricistError("金鑰無法使用：%s" % getattr(e, "message", e))


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode()
