/* 作詞工作室（和線上版 index.html 同一套領域模型）：
 * 素材 Material → 創作規則 CreationRules → 作詞顧問 LyricistAdvisor（呼叫 Claude）→ 歌曲 Song → 規則檢查員 RuleInspector。
 * 差別只在「進廚房的門」：電腦版走本機伺服器 /api/compose，API 金鑰放在公司設定，不經過畫面。 */
(function () {
  const LY = window.LY;
  const { $, $$, h } = LY;
  const S = LY.S;
  const byId = (id) => document.getElementById(id);

  /* ---------- 九種曲風提示詞（英文給 Suno，中文給人看） ---------- */
  const STYLE_PRESETS = [
    { id: 'epic', name: '一、史詩國風仙俠', zh: '四分鐘史詩級中國國風、仙俠電影感，層層推進的結構；竹笛抒情、古箏靈動、小鼓律動；童聲合唱開場，男女童聲與男女對唱，副歌昂揚有力。',
      en: '4-minute epic Chinese Guofeng, Xianxia cinematic, progressive structure, emotional bamboo flute, dynamic guzheng, snare drum groove, children choir intro, boy and girl child vocals, male and female vocal duet, uplifting and powerful chorus' },
    { id: 'temple', name: '二、台灣廟會節慶', zh: '熱鬧的台灣廟會、迎神遶境氣氛；嗩吶與鑼鼓開路，竹笛旋律、古箏撥奏；童聲喊唱、男女童聲、男女對唱，副歌歡騰慶祝，適合節慶祭典、傳統禮俗。',
      en: 'Taiwanese temple festival folk pop, joyful procession atmosphere, suona and gongs, festive drums and cymbals, bamboo flute melody, bright guzheng plucks, children choir chants, boy and girl child vocals, warm male and female duet, upbeat celebratory chorus' },
    { id: 'nursery', name: '三、溫馨童謠兒歌', zh: '溫暖的華語兒歌、童謠般好記的旋律；輕柔古箏與竹笛，小鼓與拍手聲，鐵琴點綴；天真的男女童聲，童聲合唱大家一起唱，活潑、充滿希望又暖心。',
      en: 'Warm Mandarin children\'s song, catchy nursery rhyme melody, gentle guzheng and bamboo flute, light snare and hand claps, glockenspiel sparkle, innocent boy and girl child vocals, children choir sing-along chorus, playful, hopeful and heartwarming' },
    { id: 'ballad', name: '四、抒情古風民謠', zh: '溫柔的中國古風抒情歌；鋼琴與古箏對話，竹笛深情，輕柔弦樂，慢板；女聲細膩主唱、年輕男聲和聲，最後一段副歌加入童聲合唱，懷舊、療癒、帶著希望。',
      en: 'Gentle Chinese ancient-style ballad, soft piano and guzheng duet, emotional bamboo flute, light strings, slow tempo, tender female lead with young male harmony, children choir joins the final chorus, nostalgic, healing and hopeful' },
    { id: 'orchestra', name: '五、東方電影交響', zh: '壯闊的東方電影配樂交響；弦樂與銅管鋪陳，太鼓與戰鼓推進，二胡與竹笛獨奏，古箏琶音；大型合唱、男女對唱，慢慢堆疊到凱旋式的結尾，激勵人心、氣勢磅礴。',
      en: 'Grand Oriental cinematic orchestra, sweeping strings and brass, taiko and war drums, erhu and bamboo flute solos, guzheng arpeggios, epic choir, male and female duet, slow build to a triumphant finale, inspiring and majestic' },
    { id: 'rock', name: '六、國風流行搖滾', zh: '中國風流行搖滾；電吉他配古箏即興樂句，鼓與貝斯有力，竹笛記憶點旋律，節奏明快；男聲有力主唱搭配女聲對唱，童聲合唱齊聲應和，副歌像頌歌一樣振奮。',
      en: 'Chinese Guofeng pop rock, driving electric guitar with guzheng riffs, punchy drums and bass, bamboo flute hook, energetic tempo, powerful male lead with female duet, children choir gang vocals, anthemic uplifting chorus' },
    { id: 'zen', name: '七、禪意心靈祈福', zh: '寧靜的禪意心靈音樂；古琴與古箏冥想般的音色，柔和竹笛，寺廟鐘聲與木魚，輕拍手鼓；合唱輕聲哼唱，男女聲溫柔演唱，平和、虔誠、溫暖而感恩，適合宗教信仰主題。',
      en: 'Serene Zen spiritual song, meditative guqin and guzheng, soft bamboo flute, temple bells and wooden fish, gentle hand drums, calm choir humming, soft female and male vocals, peaceful, devotional, warm and grateful' },
    { id: 'folk', name: '八、台灣鄉土民謠', zh: '台灣鄉間民謠；木吉他與古箏，竹笛與口琴，鼓刷輕打，像稻田清晨的感覺；溫暖說故事的男聲搭配女聲和聲，童聲合唱副歌，簡單、真誠又懷舊，適合生活哲學主題。',
      en: 'Taiwanese countryside folk, acoustic guitar and guzheng, bamboo flute and harmonica, soft brushed snare, rice field morning feeling, warm storytelling male vocal with female harmony, kids choir chorus, simple, sincere and nostalgic' },
    { id: 'newyear', name: '九、新春賀歲歡樂', zh: '喜氣洋洋的新春賀歲流行歌；明亮的嗩吶與笛子，古箏刮奏，舞獅鑼鼓與鈸，鞭炮般的熱鬧能量；開心的童聲合唱、男女童聲、男女對唱，副歌充滿祝福。',
      en: 'Festive Chinese New Year pop, bright suona and dizi, guzheng glissandos, lion dance drums and cymbals, firecracker energy, cheerful children choir, boy and girl child vocals, male and female duet, joyful blessing chorus' },
  ];

  /* ---------- 創作規則：預設值（和線上版相同） ---------- */
  const DEFAULT_RULES = {
    lyricist: '吳玉柱',
    duration: '約四分多鐘',
    minChars: 7, maxChars: 9, linesPerStanza: 4,
    form: '仿古七言絕句結構，每句七至九字，四句一段',
    mood: '正向、純真、歡樂，富有兒歌般天真歡笑的童趣（赤子之心）',
    arc: '迷惘、轉念、付出、知足',
    base: '以一個凡人從平凡到蛻變、歷經殘酷仍堅韌不放棄的成長精神為基調（參考《凡人修仙傳》韓立的心路，但只取精神，不引用原著情節、人名、詞句），對比真實生活。',
    life: '生活哲學、宗教信仰、節慶祭典、傳統禮俗',
    instruments: '古箏、小鼓、竹笛',
    voices: '男童音、女童音、年輕男女對唱、合唱（童聲合唱開場）',
    structure: '[Intro] → [Verse 1] → [Pre-Chorus] → [Chorus] → [Verse 2] → [Pre-Chorus] → [Chorus] → [Bridge] → [Instrumental Break] → [Verse 3] → [Final Chorus] → [Outro]',
    styleBase: STYLE_PRESETS[0].en,
    stylePreset: 'epic',
    banned: '仙、修仙、哈哈、呵呵、嘻嘻、虛無、虛空、空虛',
    extra: '完全避開原著版權（意譯與重組，不抄原句）；歌詞避免無意義的笑聲狀聲詞與虛無字眼。'
  };
  const RULE_FIELDS = { lyricist: 'r_lyricist', duration: 'r_duration', minChars: 'r_min', maxChars: 'r_max', linesPerStanza: 'r_per',
    form: 'r_form', mood: 'r_mood', arc: 'r_arc', base: 'r_base', life: 'r_life', instruments: 'r_inst', voices: 'r_voice',
    structure: 'r_struct', styleBase: 'r_style', banned: 'r_ban', extra: 'r_extra' };

  class CreationRules {
    constructor(data) { Object.assign(this, DEFAULT_RULES, data || {}); }
    get bannedList() { return String(this.banned).split(/[、,，\s]+/).map((s) => s.trim()).filter(Boolean); }
    toBrief() {
      return [
        `作詞：${this.lyricist}`,
        `長度：${this.duration}（歌詞份量需足以撐起這個長度，約 10～12 個段落）`,
        `格式：${this.form}；每句 ${this.minChars}～${this.maxChars} 個中文字；每段 ${this.linesPerStanza} 句`,
        `語氣：${this.mood}`,
        `情感轉折：依序融入「${this.arc}」`,
        `精神基調：${this.base}`,
        `生活主題：自然融入「${this.life}」的真實生活對比`,
        `主要樂器：${this.instruments}`,
        `人聲配置：${this.voices}`,
        `結構：${this.structure}`,
        `禁用字詞（歌名與歌詞都絕對不可出現）：${this.bannedList.join('、')}`,
        `其他：${this.extra}`
      ].join('\n');
    }
  }

  /* ---------- 素材 ---------- */
  class Material {
    constructor(kind, { text = '', url = '', images = [] } = {}) { Object.assign(this, { kind, text: text.trim(), url: url.trim(), images }); }
    validate() {
      if (this.kind === 'media') return this.images.length ? '' : '請先上傳影片或圖片。';
      if (this.text.length < 20) return this.kind === 'story' ? '請貼上至少 20 個字的故事。' : '請貼上影片字幕或文章內容（至少 20 字）。';
      return '';
    }
    toPromptBlock() {
      const head = `素材類型：${Material.LABEL[this.kind]}` + (this.url ? `\n來源網址（僅供參考）：${this.url}` : '');
      const body = this.kind === 'media'
        ? `附上 ${this.images.length} 張圖片（若是影片則為依時間順序擷取的畫面）。請從畫面中的人物、場景、動作、節慶或禮俗線索推想故事。` + (this.text ? `\n使用者補充：${this.text}` : '')
        : `內容：\n"""\n${this.text.slice(0, 12000)}\n"""`;
      return head + '\n' + body;
    }
    get summary() { return (this.url ? this.url + '\n' : '') + this.text; }
  }
  Material.LABEL = { story: '文章故事', youtube: 'YouTube 影片字幕', url: '網路文章', media: '影片畫面／圖片' };

  /* ---------- 規則檢查員 ---------- */
  const RuleInspector = {
    lyricLines(lyrics) { return lyrics.split('\n').map((s) => s.trim()).filter((s) => s && !/^\[.*\]$/.test(s) && !/^\(.*\)$|^（.*）$/.test(s)); },
    hanCount(s) { return (s.replace(/[（(][^）)]*[）)]/g, '').match(/[㐀-鿿]/g) || []).length; },
    inspect(song, rules) {
      const lines = this.lyricLines(song.lyrics);
      const off = lines.filter((l) => { const n = this.hanCount(l); return n < rules.minChars || n > rules.maxChars; });
      const all = song.title + '\n' + song.lyrics;
      const hits = rules.bannedList.filter((w) => all.includes(w));
      const tags = (song.lyrics.match(/^\[[^\]]+\]/gm) || []).length;
      return { lines, off, hits, tags, chars: song.lyrics.length };
    }
  };

  /* ---------- 作詞顧問 ---------- */
  const Gateway = { askJson: (prompt, { images = [], heavy = true } = {}) => LY.api('compose', { prompt, images, heavy }) };
  const LyricistAdvisor = {
    buildPrompt(material, rules, previousTitle) {
      return `你是一位精通古典詩詞與現代音樂編排的 AI 音樂顧問，專長是設計 Suno AI 的歌詞與提示詞。
請把使用者提供的素材，轉化為一首「在故事中找到人生價值」的歌。全部歌詞使用繁體中文。

【創作規則】
${rules.toBrief()}

【素材】
${material.toPromptBlock()}

【輸出要求】
1. 歌名：2～8 個字，有詩意、正向。${previousTitle ? `不要與上一首「${previousTitle}」重複，請換一個角度寫。` : ''}
2. 曲風 style：英文，以下面的基底為主，依故事情緒微調並加入主要樂器（guzheng, snare drum, bamboo flute）與人聲配置（boy and girl child vocals, young male and female duet, children choir），總長不超過 900 個字元：
${rules.styleBase}
3. 歌詞 lyrics：每個段落前放一行 Suno 結構標籤，標籤內用英文標註人聲與樂器，例如 [Verse 1: Boy Vocal, guzheng]、[Chorus: Duet + Children Choir, snare drum]、[Instrumental Break: bamboo flute solo]。純樂器段落可只有標籤或一行括號提示。每段 ${rules.linesPerStanza} 句、每句 ${rules.minChars}～${rules.maxChars} 字，一句一行，句中不要加標點。
4. 歌詞中不可出現禁用字詞，也不可出現作詞人或日期。

只回傳 JSON，不要其他文字：{"title":"…","style":"…","lyrics":"…"}`;
    },
    async compose(material, rules, previousTitle) {
      const v = await Gateway.askJson(this.buildPrompt(material, rules, previousTitle), { images: material.images, heavy: true });
      return this.toSong(v, rules);
    },
    async repair(song, report, rules) {
      const prompt = `下面是一首 Suno 歌詞，請只修改有問題的句子，其他保持不變。
問題：${report.hits.length ? `出現禁用字詞「${report.hits.join('、')}」，請改用其他意思相近的字。` : ''}${report.off.length ? `以下句子字數不在 ${rules.minChars}～${rules.maxChars} 字之間，請調整：${report.off.join('／')}` : ''}
禁用字詞：${rules.bannedList.join('、')}
歌名：${song.title}
歌詞：
${song.lyrics}

只回傳 JSON：{"title":"…","style":${JSON.stringify(song.style)},"lyrics":"…"}`;
      const v = await Gateway.askJson(prompt, { heavy: false });
      return this.toSong(Object.assign({}, v, { style: song.style }), rules);
    },
    toSong(v, rules) {
      if (!v || typeof v.lyrics !== 'string' || !v.lyrics.trim()) throw new Error('Claude 沒有回傳歌詞，請再試一次。');
      return { title: String(v.title || '無題').trim(), style: String(v.style || rules.styleBase).trim(), lyrics: v.lyrics.trim(), lyricist: rules.lyricist };
    }
  };

  /* ---------- 媒體：縮圖、影片擷取畫面（回傳 base64 JPEG） ---------- */
  const MediaKit = {
    MAX_SIDE: 1024,
    toB64(c) { return c.toDataURL('image/jpeg', 0.85).split(',')[1]; },
    drawScaled(src, w, hh) {
      const k = Math.min(1, this.MAX_SIDE / Math.max(w, hh)); const c = document.createElement('canvas');
      c.width = Math.round(w * k); c.height = Math.round(hh * k); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c;
    },
    async image(file) {
      const url = URL.createObjectURL(file);
      try { const img = new Image(); img.src = url; await img.decode(); return this.toB64(this.drawScaled(img, img.naturalWidth, img.naturalHeight)); }
      finally { URL.revokeObjectURL(url); }
    },
    async videoFrames(file, count = 6) {
      const url = URL.createObjectURL(file); const v = document.createElement('video');
      v.muted = true; v.preload = 'auto'; v.src = url;
      try {
        await new Promise((ok, bad) => { v.onloadeddata = ok; v.onerror = () => bad(new Error('這個影片格式讀不了，請改用 mp4，或改傳截圖。')); });
        const out = [];
        for (let i = 0; i < count; i++) {
          v.currentTime = v.duration * (i + 0.5) / count;
          await new Promise((ok) => { v.onseeked = ok; });
          out.push(this.toB64(this.drawScaled(v, v.videoWidth, v.videoHeight)));
        }
        return out;
      } finally { URL.revokeObjectURL(url); }
    }
  };

  // ================================================================ 畫面
  let kind = 'story', media = [], rules = new CreationRules(), lastMaterial = null;
  const ST = (LY.Studio = { song: null });     // 目前的作品（存在資料庫的那一筆）
  const fmtDate = (d) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}年${p(d.getMonth() + 1)}月${p(d.getDate())}日 ${p(d.getHours())}:${p(d.getMinutes())}`; };
  function setStatus(msg, err) { const s = byId('status'); s.textContent = msg; s.className = 'status' + (err ? ' err' : ''); }
  ST.setStatus = setStatus;

  byId('mat-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-kind]'); if (!b) return;
    kind = b.dataset.kind;
    for (const t of byId('mat-tabs').children) t.classList.toggle('on', t === b);
    for (const p of $$('.panel')) p.hidden = p.dataset.panel !== kind;
  });

  function fillRules() {
    for (const [k, id] of Object.entries(RULE_FIELDS)) byId(id).value = rules[k];
    showPreset();
    const s = byId('sealText'); s.innerHTML = ''; s.append('詞', document.createElement('br'), String(rules.lyricist).slice(0, 4));
  }
  function readRules() {
    const d = {}; for (const [k, id] of Object.entries(RULE_FIELDS)) d[k] = byId(id).type === 'number' ? Number(byId(id).value) || DEFAULT_RULES[k] : byId(id).value;
    d.stylePreset = (STYLE_PRESETS.find((p) => p.en === d.styleBase.trim()) || {}).id || 'custom';
    return new CreationRules(d);
  }
  /* 曲風選擇：選一種就把英文提示詞放進「曲風提示詞基底」，下面顯示中文說明 */
  const presetSel = byId('stylePreset');
  presetSel.append(...STYLE_PRESETS.map((p) => h('option', { value: p.id }, p.name)), h('option', { value: 'custom' }, '自訂（自己修改過的曲風）'));
  function showPreset() {
    const p = STYLE_PRESETS.find((x) => x.en === String(byId('r_style').value).trim());
    presetSel.value = p ? p.id : 'custom';
    byId('styleZh').textContent = p ? p.zh : '這是自訂的曲風提示詞（可以展開下方「創作規則」查看與修改）。';
    byId('styleEn').textContent = String(byId('r_style').value).trim();
  }
  presetSel.addEventListener('change', () => {
    const p = STYLE_PRESETS.find((x) => x.id === presetSel.value);
    if (p) { byId('r_style').value = p.en; rules = readRules(); LY.savePref({ rules: Object.assign({}, rules) }); }
    showPreset();
  });
  byId('r_style').addEventListener('input', showPreset);
  ST.STYLE_PRESETS = STYLE_PRESETS;
  byId('saveRules').addEventListener('click', async () => { rules = readRules(); await LY.savePref({ rules: Object.assign({}, rules) }); fillRules(); setStatus('規則已儲存到您的帳號。'); });
  byId('resetRules').addEventListener('click', async () => {
    let c = null; try { c = (await LY.get('company')).rules; } catch (e) { /* 沒有公司預設 */ }
    rules = new CreationRules(c || {}); await LY.savePref({ rules: null }); fillRules(); setStatus(c ? '已恢復公司預設規則。' : '已恢復預設規則。');
  });

  byId('mediaFiles').addEventListener('change', async (e) => {
    const files = [...e.target.files]; media = []; byId('thumbs').innerHTML = '';
    if (!files.length) return;
    setStatus('正在處理檔案…');
    try {
      const video = files.find((f) => f.type.startsWith('video/'));
      if (video) media = await MediaKit.videoFrames(video);
      else for (const f of files.filter((f) => f.type.startsWith('image/')).slice(0, 8)) media.push(await MediaKit.image(f));
      for (const b of media) byId('thumbs').append(h('img', { src: 'data:image/jpeg;base64,' + b, alt: '素材畫面' }));
      setStatus(video ? `已從影片擷取 ${media.length} 張畫面。` : `已載入 ${media.length} 張圖片${files.length > 8 ? '（只取前 8 張）' : ''}。`);
    } catch (err) { setStatus(err.message || '檔案處理失敗。', true); }
  });

  function collectMaterial() {
    if (kind === 'story') return new Material('story', { text: byId('storyText').value });
    if (kind === 'youtube') return new Material('youtube', { text: byId('ytText').value, url: byId('ytUrl').value });
    if (kind === 'url') return new Material('url', { text: byId('pageText').value, url: byId('pageUrl').value });
    return new Material('media', { text: byId('mediaNote').value, images: media });
  }

  // ---------------------------------------------------------------- 歌詞箋
  const sheetSong = () => ({ title: byId('outTitle').value.trim(), style: byId('outStyle').value.trim(), lyrics: byId('outLyrics').value.trim() });
  function renderChecks() {
    const song = sheetSong();
    const r = RuleInspector.inspect(song, rules);
    byId('outCount').textContent = `${r.chars} 字元（Suno 上限 5000）`;
    byId('styleCount').textContent = `${song.style.length} 字元（上限 1000）`;
    if (!ST.song) return;
    const items = [
      [r.hits.length === 0, r.hits.length ? `出現禁用字詞：${r.hits.join('、')}` : '沒有禁用字詞'],
      [r.off.length === 0, r.off.length ? `${r.off.length} 句不在 ${rules.minChars}～${rules.maxChars} 字：${r.off.slice(0, 3).join('／')}${r.off.length > 3 ? '…' : ''}` : `${r.lines.length} 句都在 ${rules.minChars}～${rules.maxChars} 字之間`],
      [r.tags >= 8, `${r.tags} 個結構標籤${r.tags < 8 ? '（偏少，可能不到四分鐘）' : ''}`],
      [r.chars <= 5000, r.chars <= 5000 ? '歌詞長度在 Suno 上限內' : '歌詞超過 Suno 上限 5000 字元'],
      [song.style.length <= 1000, `曲風提示詞 ${song.style.length} 字元${song.style.length > 1000 ? '，超過 Suno 上限 1000' : ''}`]
    ];
    const ul = byId('checks'); ul.innerHTML = '';
    for (const [ok, text] of items) ul.append(h('li', { class: ok ? 'ok' : 'bad' }, text));
    byId('checkBlock').hidden = false;
  }
  ST.show = function (song, fresh) {
    ST.song = song;
    byId('outTitle').value = song.title; byId('outStyle').value = song.style || ''; byId('outLyrics').value = song.lyrics || '';
    byId('outMeta').textContent = `詞：${song.lyricist || rules.lyricist}　產生日期：${song.created_at ? song.created_at.replace(/^(\d+)-(\d+)-(\d+)/, '$1年$2月$3日') : fmtDate(new Date())}`;
    const s = byId('sealText'); s.innerHTML = ''; s.append('詞', document.createElement('br'), String(song.lyricist || rules.lyricist).slice(0, 4));
    byId('sampleNote').hidden = true; byId('againBtn').hidden = !lastMaterial; byId('saveBtn').hidden = true;
    renderChecks();
    if (fresh) { const el = byId('sheet'); el.classList.remove('fresh'); void el.offsetWidth; el.classList.add('fresh'); }
    LY.emit('song', song);
  };
  ['outTitle', 'outStyle', 'outLyrics'].forEach((id) => byId(id).addEventListener('input', () => { if (ST.song) byId('saveBtn').hidden = false; renderChecks(); }));
  /* 送 Suno 前先把畫面上的修改存起來（沒有作品就新建一筆） */
  ST.ensureSaved = async function () {
    const cur = sheetSong();
    if (!cur.title || !cur.lyrics) throw new Error('歌名與歌詞都要有');
    if (ST.song && ST.song.title === cur.title && ST.song.style === cur.style && ST.song.lyrics === cur.lyrics) return ST.song;
    const body = Object.assign({ id: null, lyricist: (ST.song && ST.song.lyricist) || rules.lyricist }, cur);
    if (ST.song && !(ST.song.clips || []).length) body.id = ST.song.id;          // 還沒送 Suno：直接改這一筆
    else if (ST.song) body.material_kind = ST.song.material_kind;               // 已經做成歌了：另存新作品，原本的歌不受影響
    const saved = await LY.api('song_save', body);
    ST.show(saved);
    return saved;
  };
  byId('saveBtn').addEventListener('click', async () => { try { await ST.ensureSaved(); LY.toast('已儲存', 'ok'); } catch (e) { LY.err(e); } });

  async function generate(material, previousTitle) {
    const problem = material.validate(); if (problem) return setStatus(problem, true);
    if (!LY.can('LYR', 2)) return setStatus('您沒有作詞的權限', true);
    rules = readRules();
    const btns = [byId('genBtn'), byId('againBtn')]; btns.forEach((b) => (b.disabled = true));
    try {
      setStatus('作詞中，約需 30～90 秒…');
      let song = await LyricistAdvisor.compose(material, rules, previousTitle);
      const report = RuleInspector.inspect(song, rules);
      if (report.hits.length || report.off.length > 2) { setStatus('正在修正不符合規則的句子…'); try { song = await LyricistAdvisor.repair(song, report, rules); } catch (e) { /* 修不好就用原本的 */ } }
      lastMaterial = material;
      const saved = await LY.api('song_save', Object.assign({}, song, { material_kind: material.kind, material: material.summary, rules: Object.assign({}, rules) }));
      ST.show(saved, true);
      setStatus('完成！可以直接修改，再按下方「送到 Suno 產生歌曲」。');
    } catch (err) {
      setStatus((err && err.message) || '產生失敗，請再試一次。', true);
    } finally { btns.forEach((b) => (b.disabled = false)); }
  }
  byId('genBtn').addEventListener('click', () => generate(collectMaterial()));
  byId('againBtn').addEventListener('click', () => generate(lastMaterial || collectMaterial(), ST.song && ST.song.title));

  async function copyText(text, btn) {
    try { await navigator.clipboard.writeText(text); const o = btn.textContent; btn.textContent = '已複製'; setTimeout(() => (btn.textContent = o), 1500); }
    catch (e) { setStatus('無法複製，請手動選取文字複製。', true); }
  }
  for (const b of $$('[data-copy]')) b.addEventListener('click', () => copyText(byId(b.dataset.copy).value, b));
  byId('copyAll').addEventListener('click', (e) => { const s = sheetSong(); copyText(`歌曲名稱：${s.title}\n${byId('outMeta').textContent}\n\n【Style of Music】\n${s.style}\n\n【Lyrics】\n${s.lyrics}\n`, e.currentTarget); });

  LY.on('login', async () => {
    let c = null;
    if (!S.pref.rules) { try { c = (await LY.get('company')).rules; } catch (e) { /* 一般使用者也讀得到 */ } }
    rules = new CreationRules(S.pref.rules || c || {});
    fillRules();
    byId('outMeta').textContent = `詞：${rules.lyricist}　產生日期：${fmtDate(new Date())}`;
    byId('genBtn').disabled = !LY.can('LYR', 2);
    renderChecks();
  });
  ST.Rules = CreationRules; ST.DEFAULT_RULES = DEFAULT_RULES;
})();
