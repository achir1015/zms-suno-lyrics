"""資料表定義（唯一來源）：建表 SQL 與欄位中文說明。

表名前綴：sys_＝系統（使用者、權限、設定、紀錄）、sl_＝Suno 歌詞（作品、Suno 登入、個人偏好）。
"""

# (表名, 中文名稱, [(欄位, SQL 型別與屬性, 中文說明)], 其他限制)
TABLES = [
    ("sys_meta", "系統參數", [
        ("k", "VARCHAR(40) NOT NULL PRIMARY KEY", "參數代號"),
        ("v", "TEXT", "參數值")], []),
    ("sys_company", "單位設定（單一公司）", [
        ("id", "INT NOT NULL PRIMARY KEY", "固定 1"),
        ("name", "VARCHAR(120) NOT NULL DEFAULT ''", "公司名稱"),
        ("out_dir", "VARCHAR(400) NOT NULL DEFAULT ''", "歌曲存放資料夾（空白＝使用者的「文件／Suno歌詞產生器」）"),
        ("claude_key", "VARCHAR(400) NOT NULL DEFAULT ''", "Anthropic API 金鑰（作詞用，全公司共用）"),
        ("rules", "TEXT", "公司預設創作規則（JSON）")], []),
    ("sys_user", "使用者", [
        ("uid", "VARCHAR(30) NOT NULL PRIMARY KEY", "帳號"),
        ("name", "VARCHAR(60) NOT NULL", "姓名"),
        ("pw_hash", "VARCHAR(200) NOT NULL", "密碼雜湊（PBKDF2）"),
        ("role", "VARCHAR(30) NOT NULL DEFAULT ''", "角色範本"),
        ("dept", "VARCHAR(30) NOT NULL DEFAULT ''", "部門"),
        ("is_admin", "TINYINT NOT NULL DEFAULT 0", "系統管理員"),
        ("active", "TINYINT NOT NULL DEFAULT 1", "啟用"),
        ("last_login", "DATETIME NULL", "最近登入"),
        ("created_at", "DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP", "建立時間")], []),
    ("sys_user_perm", "使用者權限", [
        ("uid", "VARCHAR(30) NOT NULL", "帳號"),
        ("func", "VARCHAR(10) NOT NULL", "功能代號"),
        ("lvl", "TINYINT NOT NULL DEFAULT 0", "等級 0 無、1 查詢、2 維護")], ["PRIMARY KEY (uid, func)"]),
    ("sys_audit_log", "操作紀錄", [
        ("id", "BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY", "流水號"),
        ("at", "DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP", "時間"),
        ("uid", "VARCHAR(30) NOT NULL DEFAULT ''", "使用者"),
        ("action", "VARCHAR(30) NOT NULL", "動作"),
        ("target", "VARCHAR(80) NOT NULL DEFAULT ''", "對象"),
        ("detail", "TEXT", "內容")], ["KEY ix_at (at)"]),
    ("sl_song", "作品（一次作詞＝一首歌，送 Suno 後產生之一、之二）", [
        ("id", "INT NOT NULL AUTO_INCREMENT PRIMARY KEY", "流水號"),
        ("owner", "VARCHAR(30) NOT NULL", "建立人"),
        ("shared", "TINYINT NOT NULL DEFAULT 0", "分享給其他使用者"),
        ("title", "VARCHAR(256) NOT NULL", "歌名"),
        ("style", "TEXT", "曲風提示詞 Style of Music"),
        ("lyrics", "MEDIUMTEXT", "歌詞 Lyrics（含 [Verse] 等結構標籤）"),
        ("lyricist", "VARCHAR(60) NOT NULL DEFAULT ''", "作詞"),
        ("material_kind", "VARCHAR(10) NOT NULL DEFAULT ''", "素材類型：story、youtube、url、media"),
        ("material", "MEDIUMTEXT", "素材內容（文字、網址；圖片不存）"),
        ("rules", "TEXT", "當時的創作規則（JSON）"),
        ("status", "VARCHAR(12) NOT NULL DEFAULT 'draft'", "draft 歌詞、creating 產生中、ready 歌曲完成、saved 已下載、error 失敗"),
        ("suno_model", "VARCHAR(30) NOT NULL DEFAULT ''", "Suno 模型"),
        ("clips", "TEXT", "Suno 歌曲（JSON：之一、之二的 id、長度、狀態、下載檔案路徑）"),
        ("folder", "VARCHAR(400) NOT NULL DEFAULT ''", "存放資料夾"),
        ("note", "TEXT", "最後的訊息（錯誤原因等）"),
        ("created_at", "DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP", "建立時間"),
        ("updated_at", "DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP", "最後修改")],
     ["KEY ix_owner (owner)"]),
    ("sl_suno_auth", "Suno 登入（每位使用者自己的 Suno 帳號，OAuth 權杖）", [
        ("uid", "VARCHAR(30) NOT NULL PRIMARY KEY", "帳號"),
        ("client_id", "VARCHAR(120) NOT NULL", "向 Suno 註冊的用戶端代號"),
        ("access_token", "TEXT", "存取權杖（約 15 分鐘到期）"),
        ("refresh_token", "TEXT", "更新權杖"),
        ("expires_at", "DOUBLE NOT NULL DEFAULT 0", "存取權杖到期時間（Unix 秒）"),
        ("scope", "VARCHAR(400) NOT NULL DEFAULT ''", "授權範圍"),
        ("handle", "VARCHAR(80) NOT NULL DEFAULT ''", "Suno 使用者名稱"),
        ("updated_at", "DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP", "最後更新")], []),
    ("sl_pref", "個人偏好（創作規則、教學是否看過）", [
        ("uid", "VARCHAR(30) NOT NULL PRIMARY KEY", "帳號"),
        ("data", "TEXT", "設定（JSON）")], []),
]


def ddl():
    out = []
    for name, title, cols, extra in TABLES:
        body = ["  `%s` %s COMMENT '%s'" % (c, t, d.replace("'", "''").replace("\\", "\\\\")) for c, t, d in cols]
        body += ["  " + x for x in extra]
        out.append("CREATE TABLE IF NOT EXISTS `%s` (\n%s\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 "
                   "COLLATE=utf8mb4_unicode_ci COMMENT='%s'" % (name, ",\n".join(body), title))
    return out
