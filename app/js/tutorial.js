/* 語音動態教學：小柯（資料助秘）一邊說明、一邊切換畫面並用聚光框指出按鈕。
 * 語音一律用預先錄好的 assets/voice/<課程>-<第幾句>.mp3（微軟臺灣神經語音，接近真人），
 * 不用電腦內建的機器人聲；萬一檔案讀不到，就只顯示文字並依字數停留。 */
(function () {
  const LY = window.LY;
  const { $, h } = LY;
  const S = LY.S;
  const G = (LY.Guide = {});
  let cur = null;

  G.menu = function () {
    let close;
    const box = h('div', {}, h('p', { class: 'hint' }, '選一個主題，小柯會一邊說明一邊示範，講完會自動接下一課。教學中可以按「下一句」、「上一句」或「結束」。'),
      (window.LY_LESSONS || []).map((L, i) => h('div', { class: 'lesson', onclick: () => { close(); G.playFrom(i); } }, h('div', { class: 'n' }, String(i + 1)), h('div', {}, h('b', {}, L.title), h('small', {}, L.desc)))),
      h('div', { class: 'lesson', onclick: () => { close(); G.playFrom(0); } }, h('div', { class: 'n' }, '▶'), h('div', {}, h('b', {}, '全部從頭播放'), h('small', {}, '約 5 分鐘'))));
    LY.dialog({ title: '🔊 語音動態教學', width: '480px', body: box, buttons: [], onOpen: (b, c) => (close = c) });
  };
  G.autoStart = async function () {
    if (S.pref.guideSeen) return;
    LY.savePref({ guideSeen: true });
    const ok = await LY.confirm('第一次使用嗎？要不要聽小柯用語音一步一步示範：怎麼產生歌詞、在 Suno 做成歌曲（之一、之二）、下載 MP3 與字幕、送到歌詞字幕編輯上字幕？（之後可以按右上角「語音教學」再看）', '好，開始教學');
    if (ok) G.playFrom(0);
  };
  let chain = 0;
  G.playFrom = async function (i) {
    const my = ++chain;
    const ls = window.LY_LESSONS || [];
    for (let k = Math.max(0, i); k < ls.length; k++) {
      const r = await G.play(ls[k].id, true);
      if (r === 'stop' || my !== chain) break;
      if (k + 1 < ls.length) {
        LY.toast('下一課：' + ls[k + 1].title, 'ok');
        await new Promise((res) => setTimeout(res, 1200));
        if (my !== chain) break;
      }
    }
  };

  async function doAction(a) {
    if (!a) return true;
    const [k, v] = a.split(':');
    if (k === 'view') LY.view(v);
    if (k === 'rules') { LY.view('studio'); document.getElementById('rulesBox').open = true; }
    await new Promise((r) => setTimeout(r, 300));
    return true;
  }

  G.play = async function (id, inChain) {
    if (!inChain) chain++;
    G.stop();
    const L = (window.LY_LESSONS || []).find((x) => x.id === id);
    if (!L) return;
    const me = (cur = { stop: false, idx: 0, audio: null, wake: null });
    const hole = h('div', { class: 'guide-hole' });
    const bubble = h('div', { class: 'guide-bubble' });
    document.body.append(hole, bubble);
    let res = 'done';
    while (me.idx < L.steps.length && !me.stop) {
      const st = L.steps[me.idx];
      if (!(await doAction(st.do))) { me.stop = true; res = 'stop'; break; }
      const el = $(st.sel);
      if (el && el.scrollIntoView) { el.scrollIntoView({ block: "center" }); await new Promise((r) => setTimeout(r, 250)); }
      place(hole, bubble, el);
      const nav = { next: false, prev: false };
      bubble.innerHTML = '';
      bubble.append(h('div', { class: 'who' }, h('img', { src: 'assets/icon.png' }), '小柯（' + L.title + '　' + (me.idx + 1) + '／' + L.steps.length + '）'),
        h('div', {}, st.say),
        h('div', { class: 'acts' },
          h('button', { class: 'ghost', onclick: () => { me.stop = true; res = 'stop'; wake(); } }, '結束'),
          me.idx > 0 ? h('button', { class: 'ghost', onclick: () => { nav.prev = true; wake(); } }, '上一句') : null,
          h('button', { onclick: () => { nav.next = true; wake(); } }, '下一句 ▶')));
      place(hole, bubble, el);
      await speak(me, L.id + '-' + (me.idx + 1), st.say);
      if (me.stop) break;
      if (nav.prev) { me.idx--; continue; }
      if (!nav.next) await new Promise((r) => { me.wake = r; setTimeout(r, 900); });
      me.idx++;
    }
    function wake() { stopVoice(me); if (me.wake) me.wake(); }
    hole.remove(); bubble.remove();
    if (cur === me) cur = null;
    return me.stop ? 'stop' : res;
  };
  G.stop = function () { if (cur) { cur.stop = true; stopVoice(cur); if (cur.wake) cur.wake(); } };

  function place(hole, bubble, el) {
    const z = parseFloat(document.documentElement.style.zoom) || 1;
    const iw = window.innerWidth / z, ih = window.innerHeight / z;
    const b0 = el && el.offsetParent !== null ? el.getBoundingClientRect() : null;
    const r = b0 ? { left: b0.left / z, top: b0.top / z, width: b0.width / z, height: b0.height / z } : { left: iw / 2 - 100, top: ih / 2 - 50, width: 200, height: 100 };
    const pad = 6;
    Object.assign(hole.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
    const bw = 360, bh = bubble.offsetHeight || 140;
    let x = r.left + r.width + 16, y = r.top;
    if (x + bw > iw - 10) x = r.left - bw - 16;
    if (x < 10) { x = Math.min(iw - bw - 10, Math.max(10, r.left)); y = r.top + r.height + 14; if (y + bh > ih - 10) y = r.top - bh - 14; }
    y = Math.max(10, Math.min(ih - bh - 10, y));
    Object.assign(bubble.style, { left: x + 'px', top: y + 'px' });
  }

  // ------------------------------------------------------------ 語音（只用預錄的自然人聲）
  function stopVoice(me) {
    if (me.audio) { me.audio.pause(); if (me.audio.onended) me.audio.onended(); me.audio = null; }
    if (me.done) me.done();
  }
  function speak(me, key, text) {
    return new Promise((resolve) => {
      let finished = false;
      const done = (me.done = () => { if (!finished) { finished = true; me.done = null; resolve(); } });
      const silent = () => { me.audio = null; setTimeout(done, Math.max(3000, text.length * 230)); };
      const a = new Audio('assets/voice/' + key + '.mp3');
      me.audio = a;
      a.onended = done;
      a.onerror = silent;
      a.play().catch(silent);
    });
  }
})();
