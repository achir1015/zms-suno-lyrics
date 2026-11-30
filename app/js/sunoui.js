/* Suno：連接帳號（官方 Suno MCP，OAuth 登入）、送歌詞產生歌曲（之一、之二）、下載 MP3＋歌詞＋字幕、
 * 送到歌詞字幕編輯、我的作品、Suno 歌曲庫。花點數與下載次數之前一定先問使用者。 */
(function () {
  const LY = window.LY;
  const { $, h } = LY;
  const ST = LY.Studio;
  const byId = (id) => document.getElementById(id);
  const U = (LY.Suno = { status: null });
  const player = byId('player');

  // ================================================================ 帳號
  async function refresh(usage) {
    let st;
    try { st = await LY.get('suno_status', usage ? { usage: 1 } : null); } catch (e) { st = { connected: false, usage_error: e.message }; }
    U.status = st;
    const b = byId('btn-suno');
    b.classList.toggle('on', !!st.connected);
    b.textContent = st.connected ? '🎵 Suno：' + (st.handle || '已連接') : '🎵 連接 Suno';
    const box = byId('suno-acct');
    box.innerHTML = '';
    if (!st.connected) {
      box.append('尚未連接 Suno。', h('button', { class: 'btn sm', style: { marginLeft: '8px' }, onclick: login }, '連接 Suno 帳號'));
    } else {
      const u = st.usage || {};
      box.append('已連接 Suno 帳號 ', h('b', {}, st.handle || ''), st.usage ? `　方案 ${u.plan || ''}　歌曲點數 ${u.credits ?? '?'}　下載次數 ${u.downloads ?? '?'}` : '', st.usage_error ? '　（' + st.usage_error + '）' : '');
      const sel = byId('suno-model');
      if (u.models && u.models.length) {
        const cur = sel.value || LY.S.pref.sunoModel || '';
        sel.innerHTML = '';
        sel.append(h('option', { value: '' }, '帳號預設'), ...u.models.map((m) => h('option', { value: m }, m)));
        sel.value = u.models.includes(cur) ? cur : '';
      }
    }
    return st;
  }
  U.refresh = refresh;
  async function login() {
    try {
      const r = await LY.api('suno_login', {});
      await LY.nativeReady;
      if (!LY.native) window.open(r.url, '_blank');
      const d = LY.busy('已在瀏覽器打開 Suno：請登入 Suno 並按「允許」，完成後會自動回到這裡…');
      for (let i = 0; i < 300; i++) {
        await new Promise((res) => setTimeout(res, 2000));
        const st = await LY.get('suno_status').catch(() => ({}));
        if (st.connected) { d.close(); LY.toast('已連接 Suno：' + (st.handle || ''), 'ok'); return refresh(true); }
        if (!document.querySelector('.busy')) return;
      }
      d.close();
    } catch (e) { LY.err(e); }
  }
  U.login = login;
  U.accountDialog = async function () {
    const st = await refresh(true);
    if (!st.connected) return login();
    const u = st.usage || {};
    LY.dialog({ title: '🎵 Suno 帳號', width: '480px', body: h('div', {},
      h('p', {}, '已連接：', h('b', {}, st.handle || '')),
      h('p', {}, `方案：${u.plan || '—'}　續約：${(u.renews || '').slice(0, 10)}`),
      h('p', {}, `歌曲點數剩 ${u.credits ?? '?'}（每次產生 2 首會用掉點數）　下載次數剩 ${u.downloads ?? '?'}`),
      h('p', { class: 'hint', style: { padding: 0 } }, '透過 Suno 官方 MCP（api.suno.com/mcp）連線，權杖只存在這台電腦的資料庫；按「中斷連接」會向 Suno 撤銷授權。')),
    buttons: [{ label: '中斷連接', danger: true, onClick: async () => { await LY.api('suno_logout'); await refresh(); LY.toast('已中斷 Suno 連接'); return true; } }, { label: '關閉', primary: true, value: true }] });
  };
  byId('btn-suno').addEventListener('click', () => (U.status && U.status.connected ? U.accountDialog() : login()));
  byId('suno-model').addEventListener('change', (e) => LY.savePref({ sunoModel: e.target.value }));

  // ================================================================ 工作進度
  let polling = null;
  function showJob(j) {
    byId('sunoBtn').disabled = j.state === 'running' || !LY.can('SUNO', 2);     // 產生中不能再按（避免重複扣點數）
    const box = byId('job');
    box.hidden = false;
    box.className = 'job' + (j.state === 'error' ? ' err' : j.state === 'done' ? ' done' : '');
    box.innerHTML = '';
    if (j.state === 'running') box.append(h('span', { class: 'spinner' }));
    box.append(j.state === 'error' ? '⚠ ' + j.error : j.msg || '');
    if (j.need === 'suno_login') box.append(' ', h('button', { class: 'btn sm', onclick: login }, '重新連接 Suno'));
  }
  async function watch(jid, songId) {
    if (polling) clearTimeout(polling.t);
    const me = (polling = { jid });
    for (;;) {
      let j;
      try { j = await LY.get('job', { id: jid }); } catch (e) { j = { state: 'error', error: e.message }; }
      if (polling !== me) return;
      if (ST.song && ST.song.id === songId) { showJob(j); if (j.clips) renderClips(Object.assign({}, ST.song, { clips: j.clips })); }
      if (j.state !== 'running') {
        polling = null;
        await reloadSong(songId);
        if (j.state === 'need_confirm') return askCredit(songId, j.need);
        if (j.state === 'done') { LY.toast(j.msg, 'ok'); refresh(true); }
        return j;
      }
      await new Promise((r) => (me.t = setTimeout(r, 1500)));
    }
  }
  async function reloadSong(id) {
    try { const s = await LY.get('song', { id }); if (ST.song && ST.song.id === id) ST.show(s); } catch (e) { /* 被刪了 */ }
  }

  // ================================================================ 送 Suno 產生
  byId('sunoBtn').addEventListener('click', async () => {
    const btn = byId('sunoBtn');
    if (btn.disabled || U.busy) return;
    U.busy = true; btn.disabled = true;
    try {
      if (!LY.can('SUNO', 2)) throw new Error('您沒有「Suno 產生與下載」的權限');
      const st = await refresh(true);
      if (!st.connected) return login();
      const song = await ST.ensureSaved();
      if (!(song.clips || []).length) {
        // 先看 Suno 上是不是已經有這首歌（例如上次產生了，程式卻沒收到回應）：接回來就好，不再花點數
        const ex = await LY.api('suno_existing', { id: song.id }).catch(() => []);
        if (ex.length) {
          const boxes = ex.map((c) => h('input', { type: 'checkbox', checked: true }));
          const pick = await LY.dialog({ title: 'Suno 上已經有這首歌', width: '560px', body: h('div', {},
            h('p', {}, `Suno 歌曲庫裡已經有 ${ex.length} 首「${song.title}」還沒接到作品（之前產生了，程式卻沒收到回應）：`),
            h('div', {}, ex.map((c, i) => h('label', { class: 'inline', style: { display: 'flex', margin: '4px 0' } }, boxes[i],
              (c.created_at || '').replace('T', ' ').slice(0, 19) + '（UTC）　' + (c.duration ? LY.fmtTime(c.duration) : c.status)))),
            h('p', {}, '勾選的歌會依時間排成「之一、之二…」直接接回來，不會再用 Suno 點數。')),
          buttons: [{ label: '取消', value: null }, { label: '不要，重新產生 2 首（花點數）', value: 'new' }, { label: '✅ 接回勾選的歌', primary: true, value: 'attach' }] });
          if (!pick) return;
          if (pick === 'attach') {
            const ids = ex.filter((c, i) => boxes[i].checked).map((c) => c.id);
            if (!ids.length) throw new Error('請至少勾選一首');
            const r = await LY.api('suno_attach', { id: song.id, ids, auto_download: byId('auto-dl').checked });
            showJob({ state: 'running', msg: '接回 Suno 的歌…' });
            return watch(r.job, r.song);
          }
        }
      }
      if ((song.clips || []).length && !(await LY.confirm('這首歌已經在 Suno 產生過（' + song.clips.length + ' 首）。要再產生新的 2 首嗎？會另存成一個新作品（舊的歌與檔案不受影響），並再用一次 Suno 點數。', '再產生 2 首'))) return;
      const u = st.usage || {};
      const model = byId('suno-model').value;
      const ok = await LY.dialog({ title: '送到 Suno 產生歌曲', width: '520px', body: h('div', {},
        h('p', {}, '會把下面的內容直接放進 Suno「創作」的對應欄位，一次產生 2 首（之一、之二）：'),
        h('table', { class: 'grid' }, h('tbody', {},
          h('tr', {}, h('th', {}, '歌名 Title'), h('td', {}, song.title)),
          h('tr', {}, h('th', {}, '風格 Style'), h('td', {}, (song.style || '').slice(0, 160) + ((song.style || '').length > 160 ? '…' : ''))),
          h('tr', {}, h('th', {}, '歌詞 Lyrics'), h('td', {}, (song.lyrics || '').length + ' 字元')),
          h('tr', {}, h('th', {}, '模型'), h('td', {}, model || '帳號預設')))),
        h('p', { class: 'hint', style: { padding: '8px 0 0' } }, `會用掉您 Suno 帳號的歌曲點數（目前剩 ${u.credits ?? '?'}）。`)),
      buttons: [{ label: '取消', value: false }, { label: '🎵 確定產生', primary: true, value: true }] });
      if (!ok) return;
      const r = await LY.api('suno_create', { id: song.id, model, auto_download: byId('auto-dl').checked });
      if (r.song !== song.id) ST.show(await LY.get('song', { id: r.song }), true);      // 再產生一次＝新作品
      showJob({ state: 'running', msg: '送出中…' });
      watch(r.job, r.song);
    } catch (e) { LY.err(e); } finally { U.busy = false; if (!polling) btn.disabled = !LY.can('SUNO', 2); }
  });

  async function askCredit(songId, need) {
    const ok = await LY.confirm(`${need.labels.join('、')} 的 MP3 需要用 Suno 下載次數，每首 1 次（共 ${need.labels.length} 次，目前剩 ${need.credits ?? '?'} 次）。歌詞 txt 與字幕已經存好了，不花次數。要下載 MP3 嗎？`, '下載 MP3');
    if (!ok) { showJob({ state: 'done', msg: '沒有下載 MP3（之後可以按「⬇ 下載」）。歌詞與字幕已存好。' }); return; }
    const r = await LY.api('suno_download', { id: songId, confirm: true });
    return watch(r.job, songId);
  }
  byId('dlBtn').addEventListener('click', async () => {
    try { const r = await LY.api('suno_download', { id: ST.song.id, confirm: false }); showJob({ state: 'running', msg: '下載中…' }); watch(r.job, ST.song.id); } catch (e) { LY.err(e); }
  });
  byId('folderBtn').addEventListener('click', () => { if (ST.song && ST.song.folder) LY.api('reveal', { path: ST.song.folder }).catch(LY.err); });
  byId('editorBtn').addEventListener('click', async () => {
    try {
      const es = await LY.get('editor_status');
      if (!es.installed) throw new Error('這台電腦還沒有安裝「資料助秘歌詞字幕編輯」，請到 github.com/achir1015/zms-lyrics/releases 下載安裝。');
      if (es.running && !es.headless && !es.logged_in) LY.toast('您的歌詞字幕編輯是舊版，請在它的視窗登入，登入後會自動繼續（更新到 1.0.5 以後就不用登入）…');
      else if (!es.running) LY.toast('正在打開歌詞字幕編輯…');
      const r = await LY.api('to_editor', { id: ST.song.id });
      showJob({ state: 'running', msg: '送到歌詞字幕編輯…' });
      watch(r.job, ST.song.id);
    } catch (e) { LY.err(e); }
  });

  // ================================================================ 之一、之二
  const fileURL = (p) => '/file?k=' + encodeURIComponent(LY.key) + '&s=' + encodeURIComponent(LY.sid) + '&p=' + encodeURIComponent(p);
  function renderClips(song) {
    const box = byId('clips');
    box.innerHTML = '';
    const clips = song.clips || [];
    for (const c of clips) {
      const label = c.label || ['之一', '之二', '之三', '之四'][c.n - 1] || '之' + c.n;
      const tags = [];
      if (c.mp3 && !c.mp3_missing) tags.push(h('span', { class: 'tag ok' }, 'MP3'));
      if (c.srt && !c.srt_missing) tags.push(h('span', { class: 'tag ok' }, '字幕 ' + (c.lines || '') + ' 句'));
      if (c.editor) tags.push(h('span', { class: 'tag ok' }, c.editor === 'ass' ? '已上字幕' : c.editor === 'lyrics' ? '已放歌詞' : '辨識對時中'));
      const st = { queued: '排隊中', submitted: '排隊中', streaming: '作曲中（可試聽）', complete: '完成', error: '失敗' }[c.status] || c.status;
      box.append(h('div', { class: 'clip' }, h('img', { src: c.image || 'assets/icon.png', alt: '' }),
        h('div', { style: { flex: 1, minWidth: 0 } },
          h('div', { class: 't' }, (c.title || song.title) + ' ' + label),
          h('div', { class: 'm' }, st + (c.duration ? '　' + LY.fmtTime(c.duration) : '') + (c.error ? '　' + c.error : '')), h('div', {}, tags),
          c.align_note ? h('div', { class: 'm' }, c.align_note) : null,
          h('div', { class: 'acts' },
            c.mp3 && !c.mp3_missing ? h('button', { class: 'mini', onclick: (e) => play(c.mp3, e.currentTarget) }, '▶ 試聽') : null,
            c.mp3 && !c.mp3_missing ? h('button', { class: 'mini', onclick: () => LY.api('reveal', { path: c.mp3 }).catch(LY.err) }, '📂 檔案') : null,
            c.song_url ? h('button', { class: 'mini', onclick: () => openUrl(c.song_url) }, '在 Suno 開啟') : null))));
    }
    const done = clips.some((c) => c.status === 'complete');
    byId('after-acts').hidden = !done;
    byId('folderBtn').hidden = !song.folder;
    byId('editorBtn').disabled = !clips.some((c) => c.mp3 && !c.mp3_missing) || !LY.can('SUB', 2);
    byId('dlBtn').textContent = clips.some((c) => c.mp3) ? '⬇ 重新整理下載（補缺的檔案）' : '⬇ 下載 MP3＋歌詞 txt＋字幕';
  }
  function play(p, btn) {
    if (player.dataset.p === p && !player.paused) { player.pause(); btn.textContent = '▶ 試聽'; return; }
    document.querySelectorAll('.clip .acts .mini').forEach((b) => { if (b.textContent.startsWith('⏸')) b.textContent = '▶ 試聽'; });
    player.src = fileURL(p); player.dataset.p = p; player.play().catch(LY.err); btn.textContent = '⏸ 暫停';
    player.onended = () => (btn.textContent = '▶ 試聽');
  }
  async function openUrl(u) { await LY.nativeReady; if (LY.native) LY.native.open_url(u); else window.open(u, '_blank'); }
  LY.on('song', (song) => {
    renderClips(song);
    if (!polling || !polling.jid) { byId('job').hidden = !song.note; if (song.note) showJob({ state: 'error', error: song.note }); }
  });

  // ================================================================ 我的作品
  const STATUS = { draft: '歌詞', creating: 'Suno 產生中', ready: 'Suno 已完成', saved: '已下載', error: '失敗' };
  async function works() {
    const box = byId('works');
    box.innerHTML = '';
    let rows = [];
    try { rows = await LY.get('songs'); } catch (e) { return LY.err(e); }
    const q = byId('works-q').value.trim();
    if (q) rows = rows.filter((r) => r.title.includes(q));
    if (!rows.length) return box.append(h('div', { class: 'empty' }, '還沒有作品。到「✍ 作詞與產生歌曲」貼上故事，按「產生歌詞、曲風、歌名」。'));
    for (const r of rows) {
      const img = (r.clips || []).map((c) => c.image).find(Boolean);
      box.append(h('div', { class: 'work', onclick: () => open(r.id) }, h('img', { src: img || 'assets/icon.png', alt: '' }),
        h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'name' }, r.title),
          h('div', { class: 'meta2' }, h('span', { class: 'st ' + r.status }, STATUS[r.status] || r.status), h('span', {}, r.updated_at), r.clips.length ? h('span', {}, r.clips.length + ' 首') : null,
            !r.mine ? h('span', {}, '👤 ' + r.owner_name) : r.shared ? h('span', {}, '已分享') : null),
          h('div', { class: 'lyr' }, (r.lyrics || '').replace(/^\[.*\]$/gm, '').trim().split('\n').slice(0, 2).join('\n')),
          h('div', { class: 'acts' },
            r.folder ? h('button', { class: 'mini', onclick: (e) => { e.stopPropagation(); LY.api('reveal', { path: r.folder }).catch(LY.err); } }, '📂 資料夾') : null,
            r.mine ? h('button', { class: 'mini', onclick: async (e) => { e.stopPropagation(); await LY.api('song_meta', { id: r.id, shared: !r.shared }).catch(LY.err); works(); } }, r.shared ? '🔒 取消分享' : '👥 分享') : null,
            r.mine ? h('button', { class: 'mini', onclick: async (e) => { e.stopPropagation(); if (await LY.confirm('刪除作品「' + r.title + '」的紀錄？（已下載到資料夾的 MP3 與字幕不會刪除）', '刪除', true)) { await LY.api('song_delete', { id: r.id }).catch(LY.err); works(); } } }, '🗑 刪除') : null))));
    }
  }
  async function open(id) {
    try { const s = await LY.get('song', { id }); LY.view('studio'); ST.show(s, true); ST.setStatus('打開作品「' + s.title + '」'); resume(s); } catch (e) { LY.err(e); }
  }
  U.open = open;
  async function resume(s) {
    const jobs = await LY.get('jobs').catch(() => []);
    const j = jobs.find((x) => x.song === s.id);
    if (j) watch(j.id, s.id);
  }
  byId('works-q').addEventListener('input', () => works());

  // ================================================================ Suno 歌曲庫
  let libCursor = null;
  async function library(more) {
    const box = byId('library');
    if (!more) { box.innerHTML = ''; libCursor = null; }
    const st = U.status || (await refresh());
    if (!st.connected) { box.innerHTML = ''; box.append(h('div', { class: 'empty' }, '請先連接 Suno 帳號。', h('br'), h('br'), h('button', { class: 'btn', onclick: login }, '連接 Suno'))); return; }
    const b = LY.busy('讀取 Suno 歌曲庫…');
    let r;
    try { r = await LY.get('library', Object.assign({}, libCursor ? { cursor: libCursor } : {}, byId('lib-q').value.trim() ? { query: byId('lib-q').value.trim() } : {})); } catch (e) { b.close(); return LY.err(e); }
    b.close();
    const items = r.items || r.clips || [];
    libCursor = r.next_cursor || null;
    byId('lib-more').hidden = !libCursor;
    if (!items.length && !more) box.append(h('div', { class: 'empty' }, '沒有找到歌曲。'));
    for (const c of items) {
      const meta = c.metadata || {};
      box.append(h('div', { class: 'work' }, h('img', { src: c.cover_image_url || 'assets/icon.png', alt: '' }),
        h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'name' }, c.title || '(無標題)'),
          h('div', { class: 'meta2' }, h('span', {}, (c.created_at || '').slice(0, 10)), meta.duration ? h('span', {}, LY.fmtTime(meta.duration)) : null, meta.model ? h('span', {}, meta.model) : null),
          h('div', { class: 'lyr' }, (meta.style || meta.tags || '').slice(0, 120)),
          h('div', { class: 'acts' },
            h('button', { class: 'mini', onclick: () => importClip(c) }, '⬇ 建立作品並下載 MP3＋字幕'),
            c.song_url ? h('button', { class: 'mini', onclick: () => openUrl(c.song_url) }, '在 Suno 開啟') : null))));
    }
  }
  async function importClip(c) {
    try {
      if (!LY.can('SUNO', 1)) throw new Error('您沒有 Suno 的權限');
      const r = await LY.api('import_clip', { id: c.id, title: c.title });
      LY.view('studio');
      const s = await LY.get('song', { id: r.song });
      ST.show(s, true);
      showJob({ state: 'running', msg: '下載中…' });
      watch(r.job, r.song);
    } catch (e) { LY.err(e); }
  }
  byId('lib-go').addEventListener('click', () => library());
  byId('lib-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') library(); });
  byId('lib-more').addEventListener('click', () => library(true));

  LY.on('view', (v) => { if (v === 'works') works(); if (v === 'library') library(); });
  LY.on('home', () => {
    refresh(true);
    byId('sunoBtn').disabled = !LY.can('SUNO', 2);
    if (LY.S.pref.sunoModel) byId('suno-model').value = LY.S.pref.sunoModel;
  });
  U.works = works;
})();
