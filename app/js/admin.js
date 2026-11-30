/* 系統管理：使用者與權限、公司設定、操作紀錄、備份還原、版本更新、桌面捷徑、關於。 */
(function () {
  const LY = window.LY;
  const { h } = LY;
  const LV = ['無', '查詢', '維護'];

  async function users() {
    let rows;
    try { rows = await LY.get('users'); } catch (e) { return LY.err(e); }
    const st = LY.S.state;
    const tbody = h('tbody');
    for (const u of rows) {
      tbody.append(h('tr', {}, h('td', {}, u.uid), h('td', {}, u.name), h('td', {}, u.role), h('td', {}, u.is_admin ? '✔' : ''), h('td', {}, u.active ? '啟用' : '停用'), h('td', {}, u.last_login || ''),
        h('td', {}, h('button', { class: 'mini', onclick: () => edit(u).then((ok) => ok && reopen()) }, '修改'), ' ',
          h('button', { class: 'mini', onclick: async () => { if (await LY.confirm('刪除帳號 ' + u.uid + '？', '刪除', true)) { await LY.api('user_delete', { uid: u.uid }).catch(LY.err); reopen(); } } }, '刪除'))));
    }
    let closeFn;
    const reopen = () => { closeFn && closeFn(null); users(); };
    LY.dialog({ title: '使用者與權限', width: '820px', body: h('div', {},
      h('p', { class: 'hint' }, '權限：作詞（1 看、2 用 Claude 作詞）、Suno 產生與下載（2 才能花點數與下載次數）、上字幕、共用作品、系統管理。角色只是快速範本，可以再個別調整。'),
      h('table', { class: 'grid' }, h('thead', {}, h('tr', {}, ['帳號', '姓名', '角色', '管理員', '狀態', '最近登入', ''].map((t) => h('th', {}, t)))), tbody)),
    buttons: [{ label: '＋ 新增使用者', onClick: async () => { if (await edit(null)) reopen(); return false; } }, { label: '關閉', primary: true, value: true }],
    onOpen: (box, close) => (closeFn = close) });
    void st;
  }
  async function edit(u) {
    const st = LY.S.state;
    const isNew = !u;
    u = u || { uid: '', name: '', role: '作詞作曲', is_admin: 0, active: 1, perms: Object.assign({}, st.roles['作詞作曲']), dept: '' };
    const uid = h('input', { class: 'inp', value: u.uid, disabled: !isNew }), name = h('input', { class: 'inp', value: u.name }), dept = h('input', { class: 'inp', value: u.dept || '', placeholder: '例如：行銷部、教會詩班' });
    const pw = h('input', { class: 'inp', type: 'password', placeholder: isNew ? '至少 6 個字' : '不改請留空白' });
    const admin = h('input', { type: 'checkbox', checked: !!u.is_admin }), active = h('input', { type: 'checkbox', checked: !!u.active });
    const perms = Object.assign({}, u.perms);
    const ptab = h('table', { class: 'grid' });
    const drawPerms = () => {
      ptab.innerHTML = '';
      for (const f of st.funcs) {
        ptab.append(h('tr', {}, h('td', {}, h('b', {}, f.name), h('div', { class: 'hint', style: { padding: 0 } }, f.desc)),
          h('td', {}, LY.selectEl(...LV.map((t, i) => [String(i), t]), String(perms[f.id] || 0), (v) => (perms[f.id] = +v)))));
      }
    };
    const role = LY.selectEl(...Object.keys(st.roles).map((r) => [r, r]), u.role || '作詞作曲', (v) => { Object.assign(perms, st.roles[v]); admin.checked = v === '系統管理員'; drawPerms(); });
    drawPerms();
    return LY.dialog({ title: isNew ? '新增使用者' : '修改使用者 ' + u.uid, width: '560px', body: h('div', {},
      h('div', { class: 'row' }, h('label', { class: 'fld' }, '帳號', uid), h('label', { class: 'fld' }, '姓名', name)),
      h('div', { class: 'row' }, h('label', { class: 'fld' }, '關係／部門', dept), h('label', { class: 'fld' }, '密碼', pw)),
      h('div', { class: 'row' }, h('label', { class: 'fld' }, '角色範本', role), h('label', { class: 'inline' }, admin, '系統管理員'), h('label', { class: 'inline' }, active, '啟用')),
      ptab),
    buttons: [{ label: '取消', value: false }, { label: '儲存', primary: true, onClick: async () => {
      await LY.api('user_save', { uid: uid.value.trim(), name: name.value.trim(), role: role.value, dept: dept.value.trim(), is_admin: admin.checked, active: active.checked, perms, pw: pw.value, is_new: isNew });
      LY.toast('已儲存', 'ok');
      return true;
    } }] });
  }

  const RULE_IDS = { lyricist: 'r_lyricist', duration: 'r_duration', minChars: 'r_min', maxChars: 'r_max', linesPerStanza: 'r_per', form: 'r_form', mood: 'r_mood', arc: 'r_arc', base: 'r_base', life: 'r_life', instruments: 'r_inst', voices: 'r_voice', structure: 'r_struct', styleBase: 'r_style', banned: 'r_ban', extra: 'r_extra' };
  async function company() {
    let c;
    try { c = await LY.get('company'); } catch (e) { return LY.err(e); }
    const name = h('input', { class: 'inp', value: c.name || '' });
    const out = h('input', { class: 'inp', value: c.out_dir || '', placeholder: c.default_out });
    const key = h('input', { class: 'inp', type: 'password', autocomplete: 'off', id: 'co-key', placeholder: c.has_key ? '已設定（' + c.key_hint + '），要換新的才填' : 'sk-ant-api03-…' });
    const sbtn = (label, fn, cls) => h('span', { style: { flex: 'none' } }, h('button', { class: 'btn sm ' + (cls || ''), onclick: fn }, label));
    await LY.nativeReady;
    LY.dialog({ title: '公司設定', width: '620px', body: h('div', {},
      h('label', { class: 'fld' }, '公司名稱', name),
      h('label', { class: 'fld' }, 'Anthropic API 金鑰（Claude 作詞用，全公司共用；只存在這台電腦的資料庫）', key),
      h('p', { class: 'hint', style: { padding: '0 0 6px' } }, '申請：console.anthropic.com → Settings → API Keys → Create Key。費用依用量由 Anthropic 帳戶扣款，可在 Limits 設每月上限。'),
      h('div', { class: 'row', style: { justifyContent: 'flex-start' } },
        sbtn('測試金鑰', async () => { const b = LY.busy('測試金鑰…'); try { await LY.api('test_key', { key: key.value.trim() }); LY.toast('金鑰可以使用 ✓', 'ok'); } catch (e) { LY.err(e); } finally { b.close(); } }),
        c.has_key ? sbtn('清除金鑰', async () => { if (await LY.confirm('清除已設定的 API 金鑰？', '清除', true)) { await LY.api('company', { claude_key: '-' }); LY.toast('已清除'); } }, 'danger') : null),
      h('label', { class: 'fld' }, '歌曲存放資料夾（空白＝「文件」裡的「Suno歌詞產生器」，每首歌一個資料夾）', h('div', { class: 'row' }, out, LY.native ? sbtn('選擇…', async () => { const f = await LY.native.pick_folder(out.value); if (f) out.value = f; }) : null)),
      h('label', { class: 'fld' }, '公司預設創作規則（新使用者與「恢復預設」用這套）'),
      h('div', { class: 'row', style: { justifyContent: 'flex-start' } },
        sbtn('把目前畫面上的創作規則設為公司預設', async () => {
          const vals = {};
          for (const [k, id] of Object.entries(RULE_IDS)) { const el = document.getElementById(id); vals[k] = el.type === 'number' ? Number(el.value) : el.value; }
          await LY.api('company', { rules: vals }); LY.toast('已設為公司預設規則', 'ok');
        }),
        c.rules ? sbtn('改回內建預設', async () => { await LY.api('company', { rules: null }); LY.toast('已改回內建預設規則'); }) : null)),
    buttons: [{ label: '取消', value: false }, { label: '儲存', primary: true, onClick: async () => { await LY.api('company', { name: name.value, out_dir: out.value, claude_key: key.value.trim() }); LY.S.state.company = name.value; LY.toast('已儲存', 'ok'); return true; } }] });
  }

  async function audit() {
    let rows;
    try { rows = await LY.get('audit'); } catch (e) { return LY.err(e); }
    const NAMES = { login: '登入', logout: '登出', login_fail: '登入失敗', user_save: '修改使用者', user_delete: '刪除使用者', password: '變更密碼', song_new: '新作品', song_delete: '刪除作品', suno_create: 'Suno 產生歌曲', download: '下載', to_editor: '送到歌詞字幕編輯', suno_logout: '中斷 Suno', backup: '備份', restore: '還原', company: '修改設定' };
    LY.dialog({ title: '操作紀錄（最近 300 筆）', width: '820px', body: h('table', { class: 'grid' }, h('thead', {}, h('tr', {}, ['時間', '帳號', '動作', '對象', '內容'].map((t) => h('th', {}, t)))),
      h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, r.at), h('td', {}, r.uid), h('td', {}, NAMES[r.action] || r.action), h('td', {}, r.target), h('td', { style: { wordBreak: 'break-all', maxWidth: '300px' } }, (r.detail || '').slice(0, 160)))))) });
  }

  async function backup() {
    await LY.nativeReady;
    LY.dialog({ title: '備份與還原', width: '520px', body: h('div', {},
      h('p', {}, '備份會把資料庫（使用者、作品的歌詞與曲風、設定）存成一個 .sql.gz 檔。下載的 MP3、歌詞與字幕在「公司設定」的歌曲存放資料夾，請一併用隨身碟或雲端硬碟備份。'),
      h('p', { class: 'hint' }, '還原會把目前的資料庫換成備份檔的內容，請小心使用。')),
    buttons: [
      { label: '還原…', danger: true, onClick: async () => {
        if (!LY.native) return LY.toast('網頁版不能還原');
        const [p] = await LY.native.pick_files('backup');
        if (!p) return false;
        if (!(await LY.confirm('確定要用「' + p + '」還原？目前的資料會被覆蓋。', '還原', true))) return false;
        const b = LY.busy('還原中…');
        try { await LY.api('restore', { path: p }); LY.toast('還原完成，請重新登入', 'ok'); setTimeout(() => location.reload(), 1500); } finally { b.close(); }
        return true;
      } },
      { label: '立即備份', primary: true, onClick: async () => {
        let folder = '';
        if (LY.native) folder = await LY.native.pick_folder('');
        if (LY.native && !folder) return false;
        const b = LY.busy('備份中…');
        try { const r = await LY.api('backup', { folder }); LY.toast('已備份到 ' + r.path + '（' + LY.fmtSize(r.size) + '）', 'ok'); if (LY.native) LY.native.reveal(r.path); } finally { b.close(); }
        return true;
      } }] });
  }

  async function update() {
    const b = LY.busy('檢查新版本…');
    let r;
    try { r = await LY.get('update_check'); } catch (e) { b.close(); return LY.err(e); }
    b.close();
    if (r.latest) return LY.dialog({ title: '版本更新', body: h('p', {}, r.note ? r.note + '（版本 ' + r.current + '）' : '目前已經是最新版（' + r.current + '）。') });
    const info = r.info;
    LY.dialog({ title: '有新版本 ' + info.version, width: '560px', body: h('div', {}, h('p', {}, '目前版本 ' + r.current + '，最新版本 ' + info.version + (info.size ? '（' + LY.fmtSize(info.size) + '）' : '') + '。'),
      h('pre', { style: { whiteSpace: 'pre-wrap', maxHeight: '240px', overflow: 'auto', background: '#151b23', padding: '8px', borderRadius: '6px' } }, info.notes || '')),
    buttons: [{ label: '前往發佈頁', onClick: () => { LY.native ? LY.native.open_url(info.page) : window.open(info.page); return false; } },
      { label: '稍後', value: false },
      LY.can('SYS', 2) && info.name ? { label: '下載並安裝', primary: true, onClick: async () => {
        const bb = LY.busy('下載新版中，完成後程式會自動關閉並安裝新版…');
        try { await LY.api('update_install'); } catch (e) { bb.close(); throw e; }
        return true;
      } } : null].filter(Boolean) });
  }

  async function shortcut() {
    try { await LY.api('shortcut'); LY.toast('已在桌面建立捷徑', 'ok'); } catch (e) { LY.err(e); }
  }
  function about() {
    const st = LY.S.state;
    LY.dialog({ title: '關於', body: h('div', { style: { textAlign: 'center' } }, h('img', { src: 'assets/icon.png', style: { width: '96px', borderRadius: '20px' } }),
      h('h2', {}, st.app), h('p', {}, '版本 ' + st.version), h('p', {}, st.credit),
      h('p', { class: 'hint' }, '作詞：Claude Opus 5.5（Anthropic API）・作曲：Suno 官方 MCP（api.suno.com/mcp）・字幕時間規則：小柯機器人SUNO工具（改寫自 cityedge/suno_srt_downloader，MIT）・資料庫：MariaDB（GPL）'),
      h('p', { class: 'hint' }, '上字幕：資料助秘歌詞字幕編輯（achir1015/zms-lyrics）；教學語音：Microsoft Edge 臺灣神經語音（自然人聲）')) });
  }
  LY.Admin = { users, company, audit, backup, update, shortcut, about };
})();
