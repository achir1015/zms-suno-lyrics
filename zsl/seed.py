"""第一次使用的預設資料：權限功能與角色。"""

# 權限功能：(代號, 名稱, 說明)；等級 0 無、1 查詢、2 維護
FUNCS = [
    ("LYR", "作詞", "等級 1 可看自己的作品；等級 2 可用 Claude 產生歌詞、曲風、歌名，修改、刪除作品"),
    ("SUNO", "Suno 產生與下載", "等級 1 可看 Suno 歌曲庫、下載已解鎖的歌；等級 2 可送 Suno 產生歌曲（會用 Suno 點數）、下載要扣次數的 MP3"),
    ("SUB", "上字幕", "把下載的歌（之一、之二）送到「歌詞字幕編輯」做卡拉OK字幕"),
    ("SHARE", "共用作品", "等級 1 可看別人分享的作品；等級 2 可修改別人分享的作品"),
    ("SYS", "系統管理", "使用者與權限、公司設定（Claude 金鑰、存放資料夾）、備份還原、版本更新、操作紀錄"),
]
FUNC_NAMES = {f[0]: f[1] for f in FUNCS}
LEVEL_NAMES = {0: "無", 1: "查詢", 2: "維護"}


def _r(**kw):
    return {f[0]: kw.get(f[0], 0) for f in FUNCS}


ROLES = {
    "系統管理員": {f[0]: 2 for f in FUNCS},
    "作詞作曲": _r(LYR=2, SUNO=2, SUB=2, SHARE=1),
    "作詞人員": _r(LYR=2, SUNO=1, SHARE=1),
    "觀看者": _r(LYR=1, SUNO=1, SHARE=1),
}


def seed_all(db, first=False):
    """每次開啟都會補上缺的參考資料（INSERT IGNORE，不覆蓋使用者修改過的內容）。"""
    db.exec("INSERT IGNORE INTO sys_company (id, name) VALUES (1, '')")
