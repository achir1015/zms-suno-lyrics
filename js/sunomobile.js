/* 手機版（iPhone／iPad／Android App 外殼）專用：在 Suno 產生歌曲（之一、之二）、下載 MP3＋歌詞＋字幕。
 * 一般網頁連不到 Suno（Suno 不允許跨網站呼叫），所以 Suno 登入、MCP 呼叫、存檔都交給 App 的原生程式（window.ZSLNative）；
 * 流程和電腦版 zsl/studio.py 相同。線上版（沒有 ZSLNative）這段不會出現。 */
(function () {
  const N = window.ZSLNative;
  if (!N) return;
  const $ = (id) => document.getElementById(id);
  const ORD = ['之一', '之二', '之三', '之四', '之五', '之六', '之七', '之八'];
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 空間不足 */ } }
  };

  // ------------------------------------------------------------ 原生橋接：call(method, args) → Promise
  let seq = 0; const waits = {};
  window.__zslRes = (id, ok, data) => {
    const w = waits[id]; if (!w) return; delete waits[id];
    let v = data; try { v = typeof data === 'string' ? JSON.parse(data) : data; } catch (e) { /* 純文字 */ }
    ok ? w.ok(v) : w.bad(new Error((v && v.error) || v || '失敗'));
  };
  const call = (method, args) => new Promise((ok, bad) => { const id = 'c' + (++seq); waits[id] = { ok, bad }; N.call(id, method, JSON.stringify(args || {})); });
  const mcp = (tool, args) => call('mcp', { tool, args: args || {} });

  // ------------------------------------------------------------ 畫面
  const card = $('sunoCard');
  card.hidden = false;
  const acct = $('sunoAcct'), job = $('sunoJob'), clipsBox = $('sunoClips'), btn = $('sunoBtn');
  function show(msg, kind) { job.hidden = !msg; job.className = 'sjob ' + (kind || ''); job.textContent = msg || ''; }
  const safe = (v) => String(v || '').replace(/[\r\n\t]+/g, ' ').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 120) || 'Untitled';
  const fmt = (s) => { s = Math.round(s || 0); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

  let status = { connected: false };
  async function refresh(withUsage) {
    try { status = await call('status'); } catch (e) { status = { connected: false }; }
    acct.innerHTML = '';
    if (!status.connected) {
      acct.append('尚未連接 Suno。');
      const b = document.createElement('button'); b.className = 'copy'; b.textContent = '連接 Suno 帳號'; b.onclick = login; acct.append(' ', b);
      return status;
    }
    acct.append('已連接 Suno：', Object.assign(document.createElement('b'), { textContent: status.handle || '' }));
    if (withUsage) {
      try {
        const u = await mcp('account-usage');
        const a = u.suno_account || {};
        status.usage = { credits: a.credits_remaining, downloads: a.download_credits_remaining, models: u.allowed_models || [] };
        acct.append(`　歌曲點數 ${a.credits_remaining ?? '?'}　下載次數 ${a.download_credits_remaining ?? '?'}`);
        const sel = $('sunoModel'), cur = store.get('suno.model', '');
        sel.innerHTML = '<option value="">帳號預設</option>' + status.usage.models.map((m) => `<option>${m}</option>`).join('');
        sel.value = status.usage.models.includes(cur) ? cur : '';
      } catch (e) { acct.append('（' + e.message + '）'); }
    }
    const out = document.createElement('button'); out.className = 'copy'; out.textContent = '中斷連接';
    out.onclick = async () => { if (confirm('中斷 Suno 連接？')) { await call('logout').catch(() => 0); refresh(); } };
    acct.append(' ', out);
    return status;
  }
  async function login() {
    show('已打開 Suno 授權頁：請登入 Suno 並按「允許」，完成後會自動回到這裡…');
    try { await call('login'); show(''); } catch (e) { show('連接 Suno 沒有成功：' + e.message, 'err'); }
    return refresh(true);
  }
  $('sunoModel').addEventListener('change', (e) => store.set('suno.model', e.target.value));

  // ------------------------------------------------------------ 作品（存在這台手機）
  const works = () => store.get('suno.works', []);
  function saveWork(w) { const list = works().filter((x) => x.key !== w.key); list.unshift(w); store.set('suno.works', list.slice(0, 50)); renderClips(w); }
  function currentSong() {
    const meta = $('outMeta').textContent || '';
    return { title: $('outTitle').textContent.trim(), style: $('outStyle').textContent.trim(), lyrics: $('outLyrics').textContent.trim(),
      lyricist: (meta.match(/詞：(\S+)/) || [])[1] || '' };
  }
  const keyOf = (s) => s.title + '|' + s.lyrics.length + '|' + s.lyrics.slice(0, 40);
  let cur = null;
  function renderClips(w) {
    cur = w; clipsBox.innerHTML = '';
    for (const c of (w && w.clips) || []) {
      const d = document.createElement('div'); d.className = 'sclip';
      const tags = [c.mp3 ? 'MP3 ✓' : '', c.srt ? `字幕 ${c.lines || ''} 句 ✓` : '', c.status !== 'complete' ? ({ queued: '排隊中', submitted: '排隊中', streaming: '作曲中', error: '失敗' }[c.status] || c.status) : ''].filter(Boolean).join('　');
      d.innerHTML = `<img src="${c.image || 'icons/icon-192.png'}" alt=""><div><b></b><div class="hint"></div><div class="row"></div></div>`;
      d.querySelector('b').textContent = `${w.title} ${c.label || ORD[c.n - 1]}`;
      d.querySelector('.hint').textContent = (c.duration ? fmt(c.duration) + '　' : '') + tags;
      const row = d.querySelector('.row');
      const add = (t, f) => { const b = document.createElement('button'); b.className = 'copy'; b.textContent = t; b.onclick = f; row.append(b); };
      if (c.song_url) add('在 Suno 開啟', () => call('open_url', { url: c.song_url }));
      if (c.mp3) add('分享 MP3', () => call('share', { path: c.mp3 }).catch((e) => show(e.message, 'err')));
      if (c.ass) add('分享卡拉OK字幕', () => call('share', { path: c.ass }).catch((e) => show(e.message, 'err')));
      if (c.mp3 && platform === 'ios') add('送到歌詞字幕編輯', () => toEditor(w, c));
      clipsBox.append(d);
    }
    $('sunoDl').hidden = !(w && (w.clips || []).some((c) => c.status === 'complete'));
    if (w && w.folder) show('檔案在：' + w.folder, 'ok');
  }

  // 送到歌詞字幕編輯（iPhone／iPad：叫起「資料助秘歌詞字幕編輯」App，它會自動匯入 MP3＋卡拉OK字幕成新歌曲並打開）
  let platform = '';
  async function toEditor(w, c) {
    show(`送到歌詞字幕編輯：${w.title} ${c.label}…`);
    try {
      const r = await call('to_editor', { name: `${w.title} ${c.label}`, artist: w.lyricist || '', mp3: c.mp3, ass: c.ass || '',
        lyrics: window.ZslSubtitle ? window.ZslSubtitle.lyricsPlain(w.lyrics) : w.lyrics });
      show(r.subtitle ? `已送出「${w.title} ${c.label}」（MP3＋卡拉OK字幕）` : `已送出「${w.title} ${c.label}」（只有 MP3 與歌詞，Suno 還沒有逐字對時）`, 'ok');
    } catch (e) { show(e.message, 'err'); }
  }

  // ------------------------------------------------------------ 產生（之一、之二）
  async function existing(song) {
    const linked = new Set(works().flatMap((w) => (w.clips || []).map((c) => c.id)));
    const r = await mcp('library-search', { query: song.title.slice(0, 100) });
    const since = Date.now() - 24 * 3600e3;
    return (r.items || r.clips || []).filter((c) => (c.title || '').trim() === song.title && !linked.has(c.id) && Date.parse(c.created_at || 0) > since)
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  }
  btn.addEventListener('click', async () => {
    if (btn.disabled) return;
    if (!$('sampleNote').hidden) return show('請先按「產生歌詞、曲風、歌名」寫好一首歌，再送到 Suno。', 'err');
    btn.disabled = true;
    try {
      let st = await refresh(true);
      if (!st.connected) st = await login();
      if (!st.connected) return;
      const song = currentSong();
      if (song.style.length > 1000 || song.lyrics.length > 5000) throw new Error('曲風超過 1000 字或歌詞超過 5000 字，Suno 不接受');
      let ids = null;
      const ex = await existing(song).catch(() => []);
      if (ex.length && confirm(`Suno 上已經有 ${ex.length} 首「${song.title}」（最近 24 小時內產生、還沒接回）。\n\n按「確定」直接接回來當作之一、之二…（不花點數）；按「取消」重新產生 2 首。`)) ids = ex.map((c) => c.id);
      if (!ids) {
        const model = $('sunoModel').value;
        if (!confirm(`送到 Suno 產生 2 首（之一、之二）：\n歌名：${song.title}\n模型：${model || '帳號預設'}\n\n會用掉 Suno 歌曲點數（目前剩 ${(st.usage || {}).credits ?? '?'}）。確定嗎？`)) return;
        show('送到 Suno：歌名、曲風、歌詞…');
        const args = { title: song.title.slice(0, 256), lyrics: song.lyrics, idempotency_key: 'zslm-' + Date.now() };
        if (song.style) args.style = song.style;
        if (model) args.model = model;
        const res = await mcp('audio-create', args);
        ids = res.clip_ids || (res.clips || []).map((c) => c.id).filter(Boolean);
        if (!ids || !ids.length) ids = res.id ? [res.id] : [...new Set(JSON.stringify(res).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) || [])].slice(0, 2);
        if (!ids.length) throw new Error('Suno 沒有回傳歌曲代號');
      }
      const w = { key: keyOf(song) + '|' + Date.now(), ...song, created: Date.now(), clips: ids.map((id, k) => ({ id, n: k + 1, label: ORD[k], status: 'queued' })) };
      saveWork(w);
      await waitClips(w);
      if ($('sunoAuto').checked) await download(w, false);
    } catch (e) { show(e.message, 'err'); } finally { btn.disabled = false; }
  });

  async function waitClips(w) {
    const t0 = Date.now();
    for (;;) {
      const r = await mcp('audio-wait', { ids: w.clips.map((c) => c.id), until: 'complete' });
      const items = r.clips || [r];
      for (const c of w.clips) {
        const x = items.find((i) => i && i.id === c.id); if (!x) continue;
        const meta = x.metadata || {};
        Object.assign(c, { status: x.status || c.status, duration: meta.duration || c.duration, song_url: x.song_url || c.song_url, image: x.cover_image_url || c.image });
      }
      saveWork(w);
      const done = w.clips.filter((c) => c.status === 'complete' || c.status === 'error').length;
      show(`Suno 正在作曲… 完成 ${w.clips.filter((c) => c.status === 'complete').length}／${w.clips.length} 首（已經過 ${Math.round((Date.now() - t0) / 1000)} 秒）`);
      if (done >= w.clips.length) break;
      if (Date.now() - t0 > 20 * 60e3) throw new Error('Suno 超過 20 分鐘還沒做完，請稍後再按「下載」');
    }
    if (!w.clips.some((c) => c.status === 'complete')) throw new Error('Suno 產生失敗');
    show(`Suno 已完成 ${w.clips.filter((c) => c.status === 'complete').length} 首歌`, 'ok');
  }

  // ------------------------------------------------------------ 下載 MP3＋歌詞 txt＋字幕
  async function alignment(id) {
    const t0 = Date.now();
    for (;;) {
      const a = await mcp('audio-lyrics-alignment', { id });
      if (a.status === 'complete') return a.words || [];
      if (a.status === 'unavailable' || Date.now() - t0 > 240e3) return null;
      await new Promise((r) => setTimeout(r, 10000));
    }
  }
  async function download(w, confirmCredit) {
    const S = window.ZslSubtitle, folder = safe(w.title), name = safe(w.title);
    const txt = `歌曲名稱：${w.title}\n詞：${w.lyricist}\n\n【Style of Music】\n${w.style}\n\n【Lyrics】\n${w.lyrics}\n`;
    const t = await call('save_text', { folder, name: name + '.txt', text: txt });
    w.folder = t.folder || w.folder;
    const need = [];
    for (const c of w.clips) {
      if (c.status !== 'complete') continue;
      const base = `${name} ${c.label}`;
      if (!c.mp3) {
        show(`下載 MP3（${c.label}）…`);
        let r;
        for (let i = 0; i < 6; i++) { r = await mcp('audio-download', { id: c.id, format: 'mp3', confirm: !!confirmCredit }); if (r.status !== 'processing') break; }
        const url = r.url || r.download_url;
        if (url) c.mp3 = (await call('save_url', { folder, name: base + '.mp3', url })).path;
        else if (r.status === 'requires_credit') need.push(c.label);
      }
      if (!c.srt) {
        show(`取得逐字對時、做字幕（${c.label}）…`);
        const words = await alignment(c.id);
        if (words) {
          const L = S.timedLines(words, c.duration);
          if (L.length) {
            c.srt = (await call('save_text', { folder, name: base + '.srt', text: '﻿' + S.toSrt(L) })).path;
            c.lrc = (await call('save_text', { folder, name: base + '.lrc', text: '﻿' + S.toLrc(L, w.title, w.lyricist) })).path;
            c.ass = (await call('save_text', { folder, name: base + '.ass', text: '﻿' + S.toAss(L, base) })).path;
            c.lines = L.length;
          }
        }
      }
      saveWork(w);
    }
    if (need.length && !confirmCredit) {
      let left = '?'; try { left = ((await mcp('account-usage')).suno_account || {}).download_credits_remaining; } catch (e) { /* 略過 */ }
      if (confirm(`${need.join('、')} 的 MP3 需要用 Suno 下載次數，每首 1 次（共 ${need.length} 次，目前剩 ${left} 次）。歌詞與字幕已經存好了。要下載 MP3 嗎？`)) return download(w, true);
      return show('沒有下載 MP3（之後可以按「下載」）。歌詞與字幕已存好：' + (w.folder || ''), 'ok');
    }
    show('已存好：' + (w.folder || ''), 'ok');
  }
  $('sunoDl').addEventListener('click', async (e) => {
    if (!cur) return;
    e.target.disabled = true;
    try { await download(cur, false); } catch (err) { show(err.message, 'err'); } finally { e.target.disabled = false; }
  });

  // 換歌（產生新歌、點歷史紀錄）時，顯示這首歌之前在 Suno 做過的之一、之二
  new MutationObserver(() => { const s = currentSong(); const w = works().find((x) => x.key.startsWith(keyOf(s))); renderClips(w || null); if (!w) show(''); })
    .observe($('outLyrics'), { childList: true, characterData: true, subtree: true });
  // ------------------------------------------------------------ App 版本與更新（GitHub Releases）
  (async () => {
    const box = $('appVer');
    let v = {};
    try { v = await call('version'); } catch (e) { return; }
    platform = v.platform || '';
    if (cur) renderClips(cur);
    box.textContent = `App 版本 ${v.version}（${v.platform === 'ios' ? 'iPhone／iPad' : 'Android'}）　`;
    const b = document.createElement('button'); b.className = 'copy'; b.textContent = '檢查更新'; box.append(b);
    const newer = (a, c) => { const x = a.split('.').map(Number), y = c.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
    async function check(manual) {
      try {
        const r = await (await fetch('https://api.github.com/repos/achir1015/zms-suno-lyrics/releases/latest', { cache: 'no-store' })).json();
        const tag = String(r.tag_name || '').replace(/^v/, '');
        if (!tag || !newer(tag, v.version)) { if (manual) alert('目前已經是最新版（' + v.version + '）。'); return; }
        const url = v.platform === 'ios' ? 'https://achir1015.github.io/zms-suno-lyrics/ios/'
          : `https://github.com/achir1015/zms-suno-lyrics/releases/download/${r.tag_name}/ZMSSunoLyrics-${tag}-android.apk`;
        if (confirm(`有新版本 ${tag}（目前 ${v.version}）。要下載安裝嗎？`)) call('open_url', { url });
      } catch (e) { if (manual) alert('無法連到更新伺服器：' + e.message); }
    }
    b.onclick = () => check(true);
    check(false);
  })();
  refresh(true);
})();
