# Suno 歌詞產生器 https://achir1015.github.io/zms-suno-lyrics/

<img width="385" height="431" alt="image" src="https://github.com/user-attachments/assets/e5a6e54c-aa58-4ebc-8a5f-739b156ef509" />
<img width="865" height="736" alt="image" src="https://github.com/user-attachments/assets/98679959-fe6c-4193-bcc3-10e941ffb6b3" />


https://github.com/user-attachments/assets/cfecc45d-2747-4fb0-8d7a-b40db7822199


把一段故事、YouTube 影片、網路文章，或影片和圖片，轉成可以直接貼進 [Suno](https://suno.com) 的**歌名**、**曲風提示詞（Style of Music）**和**分段歌詞**（含 `[Verse]`、`[Chorus]` 等結構標籤）。

## 線上版

👉 **https://achir1015.github.io/zms-suno-lyrics/**

打開網址就能用，不用安裝。要產生歌詞，需要填入你自己的 Anthropic API 金鑰（見下方說明）。

## 各平台下載

| 平台 | 安裝 |
|---|---|
| Windows 11 | [Releases](https://github.com/achir1015/zms-suno-lyrics/releases/latest) 的 `ZMSSunoLyrics-Setup-版本.exe` |
| macOS（Intel／Apple 晶片） | `ZMSSunoLyrics-版本-mac.dmg`，打開後把 App 拖到「應用程式」 |
| iPhone／iPad | 用 Safari 開 **https://achir1015.github.io/zms-suno-lyrics/ios/** 按「安裝」（限開發者登記過的裝置） |
| Android | `ZMSSunoLyrics-版本-android.apk`，下載後點開安裝 |
| 線上版 | **https://achir1015.github.io/zms-suno-lyrics/**（作詞、九種曲風；Suno 不允許一般網頁直接連線，所以要自己複製貼到 Suno） |

**手機版（iPhone／iPad／Android）**：畫面和線上版一樣（作詞、九種曲風），多了「三、在 Suno 產生歌曲」：按「連接 Suno 帳號」用手機瀏覽器登入 Suno（官方授權頁，支援 Google 登入），之後一樣一次產生之一、之二，自動下載 MP3、歌詞 txt 與 SRT／LRC／卡拉OK ASS 字幕。
檔案位置：Android 在「下載/Suno歌詞產生器/歌名/」；iPhone／iPad 在「檔案」App →「我的 iPhone／iPad」→「Suno歌詞產生器」。按「分享」可以傳給「資料助秘歌詞字幕編輯」App 上字幕。作品紀錄存在手機裡（不需要資料庫）。

## 電腦版（Windows 11／macOS）— 從歌詞一路做到卡拉OK字幕

👉 下載：[Releases](https://github.com/achir1015/zms-suno-lyrics/releases/latest) 的 `ZMSSunoLyrics-Setup-版本.exe`（雙擊安裝，會建立桌面與開始選單捷徑）

電腦版把線上版的作詞，和 [小柯機器人SUNO工具](https://github.com/achir1015/xiaoke-suno)（下載 MP3＋SRT）、[資料助秘歌詞字幕編輯](https://github.com/achir1015/zms-lyrics)（卡拉OK字幕）串成一條龍：

1. **作詞**：貼故事／YouTube 字幕／文章，或上傳影片圖片 → Claude 產生歌名、曲風、歌詞（可直接修改）。
2. **曲風選擇**：九種曲風提示詞（英文送 Suno，附中文說明），也可以自訂。
3. **在 Suno 產生歌曲**：透過 [Suno 官方 MCP](https://suno.com/mcp)（`https://api.suno.com/mcp`），把 **風格 Style、歌詞 Lyrics、歌名 Title** 直接放進 Suno 的創作，一次產生兩首（**之一、之二**）。按確定前會顯示剩下的點數。
4. **下載**：每首存成 `歌名 之一.mp3`、`歌名 之二.mp3`、`歌名.txt`（歌名＋曲風＋歌詞），以及 Suno 逐字對時做成的 `.srt`、`.lrc`、卡拉OK `.ass` 字幕。MP3 若要用 Suno 下載次數，會先問您。
5. **上字幕**：按「送到歌詞字幕編輯」→ 自動打開歌詞字幕編輯，建立「歌名 之一」「歌名 之二」兩首歌並放好每個字都有時間的卡拉OK字幕，接著挑特效、輸出 KTV 影片。

其他功能：

| 功能 | 說明 |
|---|---|
| 連接 Suno | 右上角「🎵 連接 Suno」→ 瀏覽器打開 Suno 官方授權頁 → 登入並按「允許」。不需要 API 金鑰，程式看不到您的 Suno 密碼；權杖會自動更新。 |
| 我的作品 | 每首寫過的歌都存在資料庫，可再修改、下載、上字幕、分享給同事。 |
| Suno 歌曲庫 | 列出 Suno 帳號裡的所有歌，任何一首都能建立成作品並下載 MP3＋字幕。 |
| 選過去的 Suno 歌（四） | 電腦版與手機版都有，在「三、在 Suno 產生歌曲」左邊（手機在下方）：勾 1～2 首以前在 Suno 做過的歌，取用歌名、曲風、歌詞與 MP3（含卡拉OK字幕），一鍵送到歌詞字幕編輯。已下載過的不花下載次數。 |
| 使用者與權限 | 作詞、Suno 產生與下載（花點數）、上字幕、共用作品、系統管理，各分 無／查詢／維護。 |
| 資料庫 | 內建 MariaDB（連接埠 3618），打開程式自動啟動、關閉自動停止；可備份還原。 |
| 版本更新 | 「👤 → ⬆ 檢查更新」會從 GitHub Releases 下載新版並自動安裝、重新開啟。 |
| 語音動態教學 | 「🔊 語音教學」：小柯一邊講解一邊用聚光框指出按鈕；語音是預先錄好的微軟臺灣神經語音（曉臻，自然人聲），不使用電腦內建的機器人聲。 |

第一次使用：系統管理員到「👤 → 🏢 公司設定」填入 Anthropic API 金鑰（作詞用，全公司共用），每位使用者再各自「連接 Suno」。
資料位置：作品資料庫在 `%LOCALAPPDATA%\ZMSSunoLyrics`，下載的歌在「文件\Suno歌詞產生器\歌名\」（可在公司設定改）。

### 開發（電腦版）

```
py -3.12 -m venv .venv
.venv\Scripts\pip install pywebview pymysql anthropic certifi edge-tts pyinstaller pillow
.venv\Scripts\python main.py              # 視窗版
.venv\Scripts\python main.py --web 8760   # 網頁測試：http://127.0.0.1:8760/?k=dev
.venv\Scripts\python tools\build_windows.py   # 建置安裝檔（需要 packaging/mariadb 與 Inno Setup 6）
```

| 資料夾 | 用途 |
|---|---|
| `zsl/` | 後端：`suno.py`（Suno MCP 用戶端與 OAuth）、`lyricist.py`（Claude 作詞）、`subtitle.py`（逐字對時→SRT/LRC/ASS）、`bridge.py`（串接歌詞字幕編輯）、`studio.py`（作品與背景工作）、`server.py`（本機 API） |
| `app/` | 電腦版畫面（`js/studio.js` 作詞、`js/sunoui.js` Suno 與作品、`js/lessons.js` 語音教學內容） |
| `tools/` | `make_icon.py` 圖示、`make_voice.py` 教學語音、`build_windows.py`／`build_macos.sh` 建置 |
| `js/` | 手機版共用：`sunomobile.js`（在 Suno 產生歌曲，呼叫 App 原生的 window.ZSLNative）、`subtitle.js`（逐字對時→字幕，和 zsl/subtitle.py 同規則） |
| `android/` | Android 外殼（WebView＋`Suno.java` Suno MCP／OAuth＋`Bridge.java` 存檔分享；`python android/build.py`，金鑰 zmssunolyrics.jks 不進 git） |
| `ios-app/` | iPhone／iPad 外殼（WKWebView＋`Suno.swift`＋`LocalServer.swift`；在 Mac 執行 `bash ios-app/build-ipa.sh`） |
| `ios/` | iPhone／iPad 線上安裝頁（GitHub Pages） |
| 根目錄 `index.html` 等 | 線上版（GitHub Pages） |

## 線上版使用步驟

1. **選擇素材**（四選一）
   | 素材 | 怎麼放 |
   |---|---|
   | 文章故事 | 直接貼上文字 |
   | YouTube | 貼網址，**並貼上影片的轉錄稿**：在 YouTube 影片下方按「…更多」→「顯示轉錄稿」，全選複製 |
   | 文章網址 | 貼網址，**並貼上文章全文**（打開文章，Ctrl+A 全選複製） |
   | 影片／圖片 | 上傳 1 支影片，或最多 8 張圖片；可加補充說明 |
2. **填入 API 金鑰**（第一次使用時）。勾選「記住」後，下次在同一台電腦就不用再填。
3. 按 **「產生歌詞、曲風、歌名」**，等候約 30～60 秒。
4. 按「複製」把曲風和歌詞分別貼到 Suno 的 **Custom** 模式，或按「複製全部」存起來。

### 為什麼 YouTube 和文章網址要貼內容？

瀏覽器的安全規則不允許網頁自己去讀取別的網站，所以工具沒辦法直接打開 YouTube 或文章網址。把文字貼進來是最穩定的方式。網址會一起附上，作為參考。

### 影片怎麼分析？

影片不會整支上傳。工具會在你的瀏覽器裡，從影片中平均擷取 6 張畫面送去分析。聲音和對白讀不到，如果有重要的對白，請寫在「補充說明」裡。

## 線上版加到手機主畫面（PWA）

這個工具可以像 App 一樣裝在主畫面，打開時是全螢幕、沒有網址列。

1. 用 **Safari** 打開 https://achir1015.github.io/zms-suno-lyrics/ （iPhone／iPad 上一定要用 Safari）。
2. 按畫面下方（iPad 是右上方）的 **「分享」** 按鈕（方框加向上箭頭）。
3. 往下滑，選 **「加入主畫面」**。
4. 名稱會自動填「Suno 歌詞」，按右上角 **「新增」**。

主畫面就會出現藍色音符圖示。Android 手機用 Chrome 打開後，選單裡會有「安裝應用程式」；電腦版 Chrome／Edge 則是網址列右邊的安裝圖示。

> 小提醒：在主畫面版本裡，API 金鑰和規則要再填一次（iPhone 把主畫面 App 和 Safari 的資料分開保存）。

## 版本更新

- 頁面最下方會顯示目前的 **版本編號**（例如「版本 1.1.0」）。
- 有新版本時，畫面下方會跳出藍色橫幅「新版本 x.x.x 已準備好」，按 **「立即更新」** 就會換成新版並自動重新整理。按「稍後」則下次再提醒。
- 每次從背景切回這個 App 時都會自動檢查一次；也可以按頁尾的 **「檢查更新」** 手動檢查。
- 已下載的版本可以離線打開，但產生歌詞仍需要網路。

### 發佈新版（維護者）

1. 修改 `index.html` 等檔案。
2. 打開 `sw.js`，把第一行的 `APP_VERSION` 加一（例如 `1.1.0` → `1.1.1`）。**沒改版本編號，使用者就收不到更新。**
3. 推上 GitHub，約 1～2 分鐘後 GitHub Pages 更新，使用者就會看到更新橫幅。

### 版本紀錄

| 版本 | 內容 |
|---|---|
| 1.2.6 | **iPhone／iPad／Android 也有「四、選過去的 Suno 歌」**：勾 1～2 首以前在 Suno 做過的歌，取用歌名、曲風、歌詞與 MP3，下載後送到歌詞字幕編輯（手機一次叫起一首：之一先送，回到 App 自動送之二） |
| 1.2.5 | **電腦版新增「四、選過去的 Suno 歌」**：在「三」的左邊勾 1～2 首以前在 Suno 做過的歌，取用歌名、曲風、歌詞與 MP3，下載後直接送到歌詞字幕編輯上字幕（同歌名兩首依產生先後成為之一、之二） |
| 1.2.4 | **Android 也能一鍵送到歌詞字幕編輯**（Android 10 以上，需歌詞字幕編輯 1.0.7 以上） |
| 1.2.3 | **iPhone／iPad 一鍵送到歌詞字幕編輯**：下載好的歌曲卡多了「送到歌詞字幕編輯」，會自動打開歌詞字幕編輯 App 並建成新歌曲（MP3＋卡拉OK字幕，需歌詞字幕編輯 1.0.6 以上） |
| 1.2.2 | 新增 **macOS、iPhone／iPad、Android** 版（手機原生連 Suno MCP 產生之一、之二並下載 MP3＋字幕）；電腦版送到歌詞字幕編輯**不必先登入**（需歌詞字幕編輯 1.0.5 以上）；線上版加「開啟 Suno 創作頁」、字型不再擋住畫面 |
| 1.2.1 | 電腦版：修正 Suno 回應後面帶說明文字時誤判失敗；Suno 上已有同名歌時可勾選「接回」（不再花點數）；產生中按鈕停用，避免重複扣點數 |
| 1.2.0 | 新增 Windows 電腦版：Suno 官方 MCP 直接產生歌曲（之一、之二）、下載 MP3＋歌詞＋字幕、送到歌詞字幕編輯上字幕、使用者權限、語音動態教學、程式內更新；線上版與電腦版都加入九種曲風選擇（附中文說明） |
| 1.1.0 | 新增網址小圖示、主畫面圖示；可安裝到 iPhone／iPad；版本更新提示與離線開啟 |
| 1.0.0 | 第一版：四種素材、預設創作規則、API 金鑰模式 |

## 申請 Anthropic API 金鑰

1. 到 [console.anthropic.com](https://console.anthropic.com) 註冊並登入。
2. 在 **Billing** 頁面儲值（API 採預付制）。
3. 到 **Settings → API Keys**，按 **Create Key**，複製 `sk-ant-` 開頭的金鑰。
4. 貼到工具的「API 金鑰」欄位。

### 費用

- API 費用是**另外計算**的，由你的 Anthropic 帳戶依用量扣款，跟 Claude.ai 的訂閱方案無關。
- 工具使用 Claude Opus 5.5 模型，價格請以 [Anthropic 官方價格頁](https://www.anthropic.com/pricing) 為準。產生一首歌大約是一般文字對話幾次的用量，上傳圖片會多一些。
- 可以在 Console 的 **Limits** 設定每月上限，避免意外花費。

### 金鑰安全

- 金鑰只存在你的瀏覽器裡，直接送到 Anthropic，不會經過其他伺服器。
- 在公用電腦上**不要勾選「記住」**。
- 金鑰外洩時，到 Console 把它刪除，再建立一把新的。

## 預設創作規則（可在頁面上修改）

| 項目 | 預設值 |
|---|---|
| 作詞 | 吳玉柱 |
| 長度 | 約四分多鐘 |
| 格式 | 仿古七言絕句結構，每句七至九字，四句一段 |
| 語氣 | 正向、純真、歡樂，兒歌般的童趣（赤子之心） |
| 情感轉折 | 迷惘 → 轉念 → 付出 → 知足 |
| 精神基調 | 凡人從平凡到蛻變、歷經殘酷仍堅韌的成長精神（只取精神，不引用原著） |
| 生活主題 | 生活哲學、宗教信仰、節慶祭典、傳統禮俗 |
| 主要樂器 | 古箏、小鼓、竹笛 |
| 人聲 | 男童音、女童音、年輕男女對唱、合唱 |
| 禁用字詞 | 仙、修仙、哈哈、呵呵、嘻嘻、虛無、虛空、空虛 |

產生日期會自動填入你電腦當下的西元年月日和時間。改過的規則會記在你的瀏覽器裡，按「恢復預設」可以還原。

產生完成後，工具會自動檢查每句字數、禁用字、結構標籤數量，以及是否超過 Suno 的長度上限（歌詞 3000 字元、曲風 1000 字元）。如果有問題，會自動請 Claude 修正一次。

## 程式結構

| 檔案 | 用途 |
|---|---|
| `index.html` | 整個工具的畫面與程式 |
| `sw.js` | Service Worker：離線快取與版本更新（版本編號在這裡） |
| `manifest.webmanifest` | 安裝設定：App 名稱、圖示、主題色 |
| `favicon.ico`、`icons/` | 網址列小圖示、主畫面圖示 |

`index.html` 裡的程式碼依照領域來拆分，可以想像成一間「作詞工作室」：

| 類別 | 比喻 | 負責 |
|---|---|---|
| `Material` 素材 | 客人帶來的食材 | 四種素材的內容與檢查 |
| `CreationRules` 創作規則 | 食譜 | 字數、樂器、人聲等規則，可儲存與還原 |
| `ArtifactGateway` / `ApiKeyGateway` | 進廚房的兩扇門 | 在 claude.ai 內用內建通道；在 GitHub Pages 用 API 金鑰 |
| `LyricistAdvisor` 作詞顧問 | 主廚 | 組合提示詞、請 Claude 寫歌、修正違規句子 |
| `Song` 歌曲 | 端出來的菜 | 歌名、曲風、歌詞、作詞人與日期 |
| `RuleInspector` 規則檢查員 | 上菜前的品管 | 字數、禁用字、長度檢查 |
| `MediaKit` 媒體工具 | 備料刀具 | 縮小圖片、從影片擷取畫面 |
| `Updater` 更新員 ＋ `sw.js` | 店面與倉庫管理員 | 倉庫（快取）備好新版時，店面跳出橫幅問要不要換新版 |

## 自己架設

這是純前端網頁，不需要伺服器。把整個資料夾放到任何 HTTPS 靜態網站空間（例如 GitHub Pages）就能使用。

---
系統開發：吳玉柱 先生 與 Claude AI Opus 5.5
