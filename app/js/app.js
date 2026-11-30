/* 主程式：啟動、登入、上方分頁、使用者選單。作詞畫面在 studio.js，Suno 相關在 sunoui.js。 */
(function () {
  const LY = window.LY;
  const { $, $$, h } = LY;
  const S = (LY.S = { state: null, user: null, pref: {}, view: 'studio' });

  // ================================================================ 啟動
  LY.boot = async function () {
    if (!LY.key) { $('#splash-msg').textContent = '請從程式開啟（缺少連線金鑰）'; return; }
    for (let i = 0; i < 240; i++) {
      try {
        const st = await LY.get('state');
        S.state = st;
        $('#credit').textContent = st.credit + '　版本 ' + st.version;
        if (st.error) { $('#splash-msg').textContent = st.error; return; }
        if (st.ready) break;
      } catch (e) { $('#splash-msg').textContent = e.message; }
      await new Promise((r) => setTimeout(r, 500));
    }
    if (S.state.user) { S.user = S.state.user; await afterLogin(); return LY.gotoHome(); }
    LY.showLogin();
  };
  async function afterLogin() {
    try { S.pref = await LY.get('pref'); } catch (e) { S.pref = {}; }
    LY.emit('login');
  }
  LY.savePref = (p) => { Object.assign(S.pref, p); return LY.api('pref', p).catch(() => 0); };
  LY.screen = (id) => { $$('.screen').forEach((s) => s.classList.toggle('show', s.id === id)); LY.emit('screen', id); };
  LY.onLoggedOut = () => { LY.setSession(''); S.user = null; LY.showLogin(); };
  LY.can = (f, lvl) => !!S.user && (S.user.is_admin || (S.user.perms[f] || 0) >= (lvl || 1));

  // ================================================================ 登入
  LY.showLogin = async function () {
    LY.screen('login');
    const f = $('#login-form');
    f.innerHTML = '';
    const first = !S.state.has_users;
    $('#login-sub').textContent = first ? '第一次使用：請建立系統管理員帳號' : '請登入';
    const uid = h('input', { class: 'inp', id: 'lg-uid', autocomplete: 'username' });
    const name = h('input', { class: 'inp', id: 'lg-name' });
    const pw = h('input', { class: 'inp', type: 'password', id: 'lg-pw', autocomplete: first ? 'new-password' : 'current-password' });
    const pw2 = h('input', { class: 'inp', type: 'password', id: 'lg-pw2' });
    const go = async () => {
      try {
        let r;
        if (first) {
          if (pw.value !== pw2.value) throw new Error('兩次輸入的密碼不一樣');
          r = await LY.api('setup', { uid: uid.value.trim(), name: name.value.trim() || uid.value.trim(), pw: pw.value });
        } else r = await LY.api('login', { uid: uid.value.trim(), pw: pw.value });
        LY.setSession(r.session);
        S.state = await LY.get('state');
        S.user = S.state.user;
        await afterLogin();
        LY.gotoHome(true);
      } catch (e) { LY.err(e); }
    };
    [uid, name, pw, pw2].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }));
    f.append(h('label', { class: 'fld' }, '帳號', uid));
    if (first) f.append(h('label', { class: 'fld' }, '姓名', name));
    f.append(h('label', { class: 'fld' }, '密碼' + (first ? '（至少 6 個字）' : ''), pw));
    if (first) f.append(h('label', { class: 'fld' }, '再輸入一次密碼', pw2));
    f.append(h('button', { class: 'btn primary', id: 'lg-go', onclick: go }, first ? '建立並開始使用' : '登入'));
    try { const lu = await LY.get('last_user'); if (lu.uid && !first) { uid.value = lu.uid; pw.focus(); } else uid.focus(); } catch (e) { uid.focus(); }
  };

  // ================================================================ 使用者選單
  function userMenu(btn) {
    const items = [['🔊 語音動態教學', () => LY.Guide.menu()], ['🔑 變更密碼', changePw]];
    if (LY.can('SYS', 1)) items.push(null, ['🏢 公司設定（Claude 金鑰、存放資料夾）', () => LY.Admin.company()], ['👥 使用者與權限', () => LY.Admin.users()], ['📜 操作紀錄', () => LY.Admin.audit()]);
    if (LY.can('SYS', 2)) items.push(['💾 備份與還原', () => LY.Admin.backup()]);
    items.push(null, ['🎵 Suno 帳號', () => LY.Suno.accountDialog()], ['⬆ 檢查更新', () => LY.Admin.update()], ['🖥 建立桌面捷徑', () => LY.Admin.shortcut()], ['ℹ 關於', () => LY.Admin.about()], null, ['🚪 登出', logout]);
    LY.menu(btn, items);
  }
  // LY.menu(錨點, [[文字, 動作] | null]) → 下拉選單
  LY.menu = function (anchor, items) {
    $$('.menu').forEach((m) => m.remove());
    const m = h('div', { class: 'menu' }, items.map((it) => !it ? h('hr') : h('button', { onclick: () => { m.remove(); it[1](); } }, it[0])));
    document.body.append(m);
    const r = anchor.getBoundingClientRect();
    m.style.top = Math.min(r.bottom + 2, window.innerHeight - m.offsetHeight - 6) + 'px';
    m.style.left = Math.max(4, Math.min(window.innerWidth - m.offsetWidth - 8, r.left)) + 'px';
    setTimeout(() => document.addEventListener('mousedown', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off); } }), 0);
    return m;
  };
  async function changePw() {
    const o = h('input', { class: 'inp', type: 'password' }), n = h('input', { class: 'inp', type: 'password' }), n2 = h('input', { class: 'inp', type: 'password' });
    await LY.dialog({ title: '變更密碼', body: h('div', {}, h('label', { class: 'fld' }, '舊密碼', o), h('label', { class: 'fld' }, '新密碼（至少 6 個字）', n), h('label', { class: 'fld' }, '再輸入一次', n2)),
      buttons: [{ label: '取消', value: null }, { label: '變更', primary: true, onClick: async () => { if (n.value !== n2.value) throw new Error('兩次新密碼不一樣'); await LY.api('password', { old: o.value, new: n.value }); LY.toast('密碼已變更', 'ok'); } }] });
  }
  async function logout() {
    await LY.api('logout').catch(() => 0);
    LY.setSession(''); S.user = null;
    S.state = await LY.get('state');
    LY.showLogin();
  }
  $('#btn-user').addEventListener('click', (e) => userMenu(e.currentTarget));
  $('#btn-guide').addEventListener('click', () => LY.Guide.menu());

  // ================================================================ 主畫面與分頁
  LY.view = function (v) {
    S.view = v;
    $$('#top-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
    $$('.view').forEach((x) => x.classList.toggle('on', x.id === 'view-' + v));
    LY.emit('view', v);
  };
  $('#top-tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-view]'); if (b) LY.view(b.dataset.view); });
  LY.gotoHome = async function (fromLogin) {
    LY.screen('home');
    $$('.uname').forEach((e) => (e.textContent = S.user.name));
    LY.emit('home');
    LY.view(S.view || 'studio');
    if (fromLogin) LY.Guide.autoStart();
  };
})();
