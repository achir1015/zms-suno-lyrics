/* 語音動態教學內容（畫面與 tools/make_voice.py 共用；文字裡不要用半形引號）。
 * sel＝要框起來的畫面元素；do＝先切到哪個畫面（view:studio 作詞、view:works 我的作品、view:library 歌曲庫、rules 展開創作規則） */
window.LY_LESSONS = [
  { id: 'intro', title: '認識畫面', desc: '從故事到歌曲、字幕的四個步驟', steps: [
    { sel: '#top-tabs', do: 'view:studio', say: '嗨，我是小柯！Suno 歌詞產生器可以把一段故事，變成歌名、曲風和歌詞，直接在 Suno 做成兩首歌，再下載下來上卡拉OK字幕。' },
    { sel: '#card-material', do: 'view:studio', say: '第一步，在左邊選擇素材。可以貼文章故事、YouTube 的字幕、網路文章，也可以上傳影片或圖片。' },
    { sel: '#card-rules', do: 'view:studio', say: '第二步是創作規則，像作詞人、每句幾個字、樂器、人聲和禁用字詞，都可以自己調整。' },
    { sel: '#sheet', do: 'view:studio', say: '右邊這張歌詞箋，會顯示產生出來的歌名、曲風提示詞和分段歌詞，全部都可以直接修改。' },
    { sel: '#card-suno', do: 'view:studio', say: '第三步，按送到 Suno，一次產生之一和之二兩首歌，做好會自動下載 MP3、歌詞和字幕，最後送到歌詞字幕編輯上字幕。' },
    { sel: '#card-pick', do: 'view:studio', say: '第四步在左邊：以前在 Suno 做過的歌，也可以勾一到兩首，程式會取用歌名、曲風、歌詞和 MP3，連同卡拉OK字幕一起送到歌詞字幕編輯。' },
  ] },
  { id: 'lyrics', title: '產生歌詞', desc: '貼素材、按一下，Claude 幫您作詞', steps: [
    { sel: '#mat-tabs', do: 'view:studio', say: '先選素材的種類。YouTube 和文章網址，因為程式不能自己去讀別的網站，請把字幕或文章內容一起貼進來。' },
    { sel: '#storyText', do: 'view:studio', say: '把故事貼在這裡，至少二十個字。故事越具體，寫出來的歌越動人。' },
    { sel: '#style-pick', do: 'view:studio', say: '曲風選擇有九種，例如史詩國風仙俠、台灣廟會節慶、溫馨童謠、禪意心靈祈福。選好之後，下面會用中文說明這個曲風的樂器和氣氛，英文提示詞會送進 Suno 的風格欄位。' },
    { sel: '#genBtn', do: 'view:studio', say: '按產生歌詞、曲風、歌名，大約三十秒到一分半鐘。寫完會自動檢查字數和禁用字，有問題會再請 Claude 修正一次。' },
    { sel: '#checkBlock', do: 'view:studio', say: '規則檢查會列出每一句的字數、結構標籤數量，還有有沒有超過 Suno 的長度上限。' },
    { sel: '#againBtn', do: 'view:studio', say: '不滿意的話，可以按同素材再寫一首，會換一個角度寫，歌名也不會重複。' },
  ] },
  { id: 'rules', title: '創作規則', desc: '作詞人、字數、樂器、人聲、禁用字', steps: [
    { sel: '#rulesBox', do: 'rules', say: '展開創作規則就能修改。例如每句最少七個字、最多九個字，每段四句。' },
    { sel: '#r_style', do: 'rules', say: '曲風提示詞基底是英文，會依照故事的情緒微調，再放進 Suno 的風格欄位。' },
    { sel: '#saveRules', do: 'rules', say: '按儲存規則，就會記在您的帳號。按恢復預設，可以回到公司設定的預設規則。' },
  ] },
  { id: 'suno', title: '在 Suno 產生歌曲', desc: '連接 Suno、產生之一和之二', steps: [
    { sel: '#btn-suno', do: 'view:studio', say: '第一次使用，先按右上角的連接 Suno。瀏覽器會打開 Suno 的官方授權頁，登入後按允許就好，程式不會看到您的密碼。' },
    { sel: '#suno-acct', do: 'view:studio', say: '連接好之後，這裡會顯示您的方案、剩下的歌曲點數和下載次數。' },
    { sel: '#sunoBtn', do: 'view:studio', say: '按送到 Suno 產生歌曲，程式會把歌名、風格、歌詞直接放進 Suno 的創作，按確定之前會先告訴您要用掉點數。' },
    { sel: '#card-suno', do: 'view:studio', say: 'Suno 大約一到三分鐘做好兩首歌，就是之一和之二。如果勾選自動下載，做好就會自動存 MP3、歌詞文字檔和字幕。' },
    { sel: '#clips', do: 'view:studio', say: 'MP3 如果要用 Suno 的下載次數，程式會先問您。字幕是用 Suno 每個字的對時資料做的，不用花次數。' },
  ] },
  { id: 'editor', title: '上字幕', desc: '送到歌詞字幕編輯做卡拉OK字幕', steps: [
    { sel: '#editorBtn', do: 'view:studio', say: '下載好之後，按送到歌詞字幕編輯。程式會自動打開歌詞字幕編輯，建立之一和之二兩首歌，並且放好每個字都有時間的卡拉OK字幕。' },
    { sel: '#folderBtn', do: 'view:studio', say: '按打開資料夾，可以看到 MP3、歌詞文字檔，還有 SRT、LRC 和 ASS 三種字幕檔。' },
    { sel: '#editorBtn', do: 'view:studio', say: '到了歌詞字幕編輯，就可以挑選卡拉OK特效，最後輸出成 KTV 影片。' },
  ] },
  { id: 'works', title: '我的作品與歌曲庫', desc: '找回以前的歌、下載 Suno 上的任何一首', steps: [
    { sel: '#top-tabs [data-view=works]', do: 'view:works', say: '我的作品會保存每一首寫過的歌，點一下就能打開，繼續修改、下載或上字幕。也可以分享給同事。' },
    { sel: '#top-tabs [data-view=library]', do: 'view:library', say: 'Suno 歌曲庫會列出您 Suno 帳號裡所有的歌，任何一首都可以建立成作品，下載 MP3 和字幕。' },
    { sel: '#btn-guide', do: 'view:studio', say: '教學就到這裡！隨時可以按這個按鈕再聽一次。祝您寫出好聽的歌！' },
  ] },
];
