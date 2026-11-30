/* 與本機伺服器溝通、電腦功能（選檔、選資料夾）、小工具。 */
(function () {
  const LY = (window.LY = window.LY || {});
  const qs = new URLSearchParams(location.search);
  const K = qs.get('k') || sessionStorage.getItem('ly_k') || '';
  if (K) sessionStorage.setItem('ly_k', K);
  LY.key = K;
  LY.sid = sessionStorage.getItem('ly_sid') || '';
  LY.setSession = (s) => { LY.sid = s || ''; if (s) sessionStorage.setItem('ly_sid', s); else sessionStorage.removeItem('ly_sid'); };

  async function req(name, opts, q) {
    const url = '/api/' + name + '?k=' + encodeURIComponent(K) + (q || '');
    let r;
    try {
      r = await fetch(url, Object.assign({ headers: { 'X-Session': LY.sid } }, opts));
    } catch (e) {
      throw new Error('無法連到程式核心（可能已關閉），請重新開啟程式');
    }
    let j = null;
    try { j = await r.json(); } catch (e) { /* 非 JSON */ }
    if (!r.ok || !j || j.ok === false) {
      const msg = (j && j.error) || ('錯誤 ' + r.status);
      if (r.status === 401 && LY.onLoggedOut) LY.onLoggedOut();
      throw new Error(msg);
    }
    return j.data;
  }
  LY.api = (name, body) => req(name, { method: 'POST', body: JSON.stringify(body || {}), headers: { 'X-Session': LY.sid, 'Content-Type': 'application/json' } });
  LY.get = (name, params) => req(name, { method: 'GET' }, params ? '&' + new URLSearchParams(params).toString() : '');
  LY.raw = (name, bytes, params) => req(name, { method: 'POST', body: bytes, headers: { 'X-Session': LY.sid, 'Content-Type': 'application/octet-stream' } }, params ? '&' + new URLSearchParams(params).toString() : '');
  LY.mediaURL = (id) => '/media/' + id + '?k=' + encodeURIComponent(K) + '&s=' + encodeURIComponent(LY.sid);
  LY.upload = (file, kind) => LY.raw('upload', file, { name: file.name || 'file', kind: kind || '' });

  // 電腦功能（pywebview）；網頁版沒有時回傳 null
  LY.native = null;
  LY.nativeReady = new Promise((res) => {
    const ok = () => { LY.native = window.pywebview && window.pywebview.api ? window.pywebview.api : null; res(LY.native); };
    if (window.pywebview && window.pywebview.api) ok();
    else { window.addEventListener('pywebviewready', ok); setTimeout(ok, 2500); }
  });

  // ------------------------------------------------------------ 小工具
  LY.$ = (s, el) => (el || document).querySelector(s);
  LY.$$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  LY.h = function (tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'html') el.innerHTML = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
    return el;
  };
  LY.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // 畫面自動縮放（html 的 CSS zoom）時，滑鼠座標與 getBoundingClientRect 是螢幕像素，style 的 px 卻會再乘上縮放
  // → 一律換算成縮放後的座標再用
  LY.Z = () => parseFloat(document.documentElement.style.zoom) || 1;
  LY.rect = (el) => { const r = el.getBoundingClientRect(), z = LY.Z(); return { left: r.left / z, top: r.top / z, right: r.right / z, bottom: r.bottom / z, width: r.width / z, height: r.height / z }; };
  LY.cx = (e) => e.clientX / LY.Z();
  LY.cy = (e) => e.clientY / LY.Z();
  LY.fmtTime = (t, ms) => {
    t = Math.max(0, t || 0);
    const m = Math.floor(t / 60), s = Math.floor(t % 60), f = Math.floor((t % 1) * 10);
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + (ms ? '.' + f : '');
  };
  LY.fmtSize = (n) => (n > 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.round(n / 1e3) + ' KB');

  // 提示訊息
  LY.toast = function (msg, kind) {
    let box = LY.$('#toasts');
    if (!box) { box = LY.h('div', { id: 'toasts' }); document.body.append(box); }
    const t = LY.h('div', { class: 'toast ' + (kind || '') }, msg);
    box.append(t);
    setTimeout(() => t.classList.add('out'), kind === 'err' ? 6000 : 3000);
    setTimeout(() => t.remove(), kind === 'err' ? 6600 : 3600);
  };
  LY.err = (e) => { console.error(e); LY.toast(e && e.message ? e.message : String(e), 'err'); };

  // 對話框：LY.dialog({title, body(元素), buttons:[{label, primary, value, onClick}]}) → Promise(value)
  LY.dialog = function (o) {
    return new Promise((resolve) => {
      const close = (v) => { wrap.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape' && o.esc !== false) close(null); };
      const btns = (o.buttons || [{ label: '確定', primary: true, value: true }]).map((b) =>
        LY.h('button', { class: 'btn ' + (b.primary ? 'primary' : '') + (b.danger ? ' danger' : ''), onclick: async () => {
          if (b.onClick) { try { const r = await b.onClick(); if (r === false) return; if (r !== undefined) return close(r); } catch (e) { return LY.err(e); } }
          close(b.value !== undefined ? b.value : b.label);
        } }, b.label));
      const box = LY.h('div', { class: 'dlg ' + (o.cls || ''), style: o.width ? { width: o.width } : null },
        LY.h('div', { class: 'dlg-head' }, LY.h('span', {}, o.title || ''), LY.h('button', { class: 'x', title: '關閉', onclick: () => close(null) }, '✕')),
        LY.h('div', { class: 'dlg-body' }, o.body || ''),
        btns.length ? LY.h('div', { class: 'dlg-foot' }, btns) : null);
      const wrap = LY.h('div', { class: 'dlg-wrap' }, box);
      document.body.append(wrap);
      document.addEventListener('keydown', onKey);
      const f = box.querySelector('input,select,textarea');
      if (f) setTimeout(() => f.focus(), 30);
      if (o.onOpen) o.onOpen(box, close);
    });
  };
  LY.confirm = (msg, okLabel, danger) => LY.dialog({ title: '請確認', body: LY.h('p', {}, msg), buttons: [{ label: '取消', value: false }, { label: okLabel || '確定', primary: true, danger, value: true }] });
  LY.prompt = (title, value, label) => {
    const inp = LY.h('input', { class: 'inp', value: value || '' });
    return LY.dialog({ title, body: LY.h('label', { class: 'fld' }, label || '', inp), buttons: [{ label: '取消', value: null }, { label: '確定', primary: true, onClick: () => inp.value.trim() || false }],
      onOpen: () => inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.closest('.dlg').querySelector('.btn.primary').click(); }) });
  };
  LY.busy = function (msg) {
    const el = LY.h('div', { class: 'busy' }, LY.h('div', { class: 'busy-box' }, LY.h('div', { class: 'spinner' }), LY.h('div', { class: 'busy-msg' }, msg || '處理中…')));
    document.body.append(el);
    return { set: (m) => (el.querySelector('.busy-msg').textContent = m), close: () => el.remove() };
  };

  // 下拉選單：LY.selectEl([值, 文字], …, 目前值, onchange)
  LY.selectEl = function (...args) {
    const onchange = args.pop(), value = args.pop();
    const s = LY.h('select', { class: 'inp' }, args.map(([v, t]) => LY.h('option', { value: v }, t)));
    s.value = value;
    s.addEventListener('change', () => onchange(s.value));
    return s;
  };

  // 簡單事件
  const L = {};
  LY.on = (n, f) => (L[n] = L[n] || []).push(f);
  LY.emit = (n, d) => (L[n] || []).forEach((f) => { try { f(d); } catch (e) { console.error(e); } });
})();
