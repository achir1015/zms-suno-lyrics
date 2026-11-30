/* Suno 逐字對時（audio-lyrics-alignment 的 words）→ 字幕行 → SRT／LRC／卡拉OK ASS。
 * 和電腦版 zsl/subtitle.py 同一套規則（沿用小柯機器人SUNO工具，改寫自 cityedge/suno_srt_downloader，MIT）：
 * 開始提前 0.1 秒、結束留 1.5 秒餘韻、離下一句很近就接到下一句、字與字之間異常長的空白縮回來；
 * 整行括號的編曲說明與行首尾的「(男童音)」這類角色標記不算歌詞。手機版用。 */
(function () {
  const START_OFFSET = -0.1, END_PADDING = 1.5, MAX_EXTENSION = 0.4, MIN_DURATION = 0.1, GAP_THRESHOLD = 3.0, GAP_RETAIN = 1.5;
  const ROLE_TAG = /^(?:男|女|童|合|和|獨|領|伴|旁|口)[^()（）]{0,5}(?:音|聲|唱|白)$/;
  const DIRECTION = /笛|箏|鼓|琴|弦|吉他|貝斯|伴奏|間奏|前奏|尾奏|淡出|淡入|漸強|漸弱|漸進|收束|起音|餘音|音效|節奏|鋪墊|instrumental|interlude|fade/i;
  const ONLY_PAREN = /^(?:\s*(?:\([^()]*\)|（[^（）]*）)\s*)+$/;
  const isTag = (x) => ROLE_TAG.test(x) || DIRECTION.test(x);

  function stripRoleTags(text) {
    let t = text, prev;
    do {
      prev = t;
      t = t.replace(/^\s*[(（]([^()（）]{1,40})[)）]\s*/, (m, x) => (isTag(x.trim()) ? '' : m));
      t = t.replace(/\s*[(（]([^()（）]{1,40})[)）]\s*$/, (m, x) => (isTag(x.trim()) ? '' : m));
    } while (t !== prev);
    return t.trim();
  }

  function trimWords(ws, clean) {
    const joined = ws.map((w) => w.t).join('');
    const head = joined.indexOf(clean);
    if (head < 0) return ws;
    const tail = head + clean.length;
    let pos = 0; const keep = [];
    for (const w of ws) {
      const a = pos, b = pos + w.t.length;
      pos = b;
      if (b > head && a < tail) keep.push(Object.assign({}, w, { t: joined.slice(Math.max(a, head), Math.min(b, tail)) }));
    }
    return keep.length ? keep : ws;
  }

  function groupLines(words) {
    const lines = []; let cur = [];
    for (const w of words || []) {
      const raw = String(w.word || '').replace(/\r/g, '');
      let s = Number(w.start_s), e = Number(w.end_s);
      if (!Number.isFinite(s) || !Number.isFinite(e)) { s = null; e = null; }
      // 換行可能在字的前面、後面，甚至中間（例如「鳶。(男童音」「)\n阿」）
      raw.split('\n').forEach((txt, k) => {
        if (k > 0 && cur.length) { lines.push(cur); cur = []; }
        if (!txt.trim() && !cur.length) return;
        if (txt) cur.push({ t: txt, s, e });
      });
    }
    if (cur.length) lines.push(cur);
    const out = [];
    lines.forEach((ws0, i) => {
      let ws = ws0;
      let text = ws.map((x) => x.t).join('').trim().replace(/^\s*\[[^\]]*\]\s*/, '');
      if (!text) return;
      const timed = (list) => list.filter((x) => x.s !== null && x.e !== null && x.e > x.s);
      let tm = timed(ws);
      let start = tm.length ? Math.min(...tm.map((x) => x.s)) : null, end = tm.length ? Math.max(...tm.map((x) => x.e)) : null;
      const next = lines[i + 1] ? (lines[i + 1].find((y) => y.s !== null) || {}).s : null;
      if (ONLY_PAREN.test(text)) {
        const dur = start !== null && end !== null ? end - start : null;
        if ((next != null && start !== null && Math.abs(next - start) < 0.05) || (dur !== null && dur < 1) || ws.length <= 1 || DIRECTION.test(text)) return;
      }
      const clean = stripRoleTags(text);
      if (!clean) return;
      if (clean !== text) {
        ws = trimWords(ws, clean); tm = timed(ws);
        if (tm.length) { start = Math.min(...tm.map((x) => x.s)); end = Math.max(...tm.map((x) => x.e)); }
      }
      out.push({ text: clean, words: ws, start, end });
    });
    return out;
  }

  function repairGap(line) {
    const t = line.words.filter((w) => w.s !== null);
    if (t.length < 2 || line.start === null) return line;
    let big = null;
    for (let i = 0; i < t.length - 1; i++) {
      const iv = Math.max(t[i + 1].s - t[i].s, (t[i + 1].e || 0) - (t[i].e || 0));
      if (iv > GAP_THRESHOLD && (!big || iv > big[1])) big = [i, iv];
    }
    if (big) return Object.assign({}, line, { end: Math.max(line.start + 0.02, line.end - (big[1] - GAP_RETAIN)) });
    return line;
  }
  const r3 = (v) => Math.round(v * 1000) / 1000;

  function timedLines(words, duration) {
    const lines = groupLines(words).map(repairGap);
    if (!lines.length) return [];
    const durs = lines.filter((l) => l.start !== null && l.end !== null && l.end - l.start > 0 && l.end - l.start < 30).map((l) => l.end - l.start).sort((a, b) => a - b);
    const fallback = Math.min(8, Math.max(0.5, durs.length ? durs[Math.floor(durs.length / 2)] : 2));
    const starts = []; let prev = -0.001;
    for (const l of lines) {
      let st = l.start === null ? prev + 0.5 : l.start + START_OFFSET;
      st = Math.max(0, st);
      if (st < prev) st = prev + 0.001;
      starts.push(r3(st)); prev = st;
    }
    return lines.map((l, i) => {
      const start = starts[i], nxt = i + 1 < starts.length ? starts[i + 1] : null;
      let base = l.end;
      if (base === null || base <= start) base = nxt !== null && nxt > start ? nxt : start + fallback;
      let end = base + END_PADDING;
      if (nxt !== null) { const remain = nxt - end; if (end > nxt || (remain >= 0 && remain <= MAX_EXTENSION)) end = nxt; }
      end = Math.max(end, start + MIN_DURATION);
      if (nxt !== null && end > nxt) end = nxt;
      if (end <= start) end = start + 0.02;
      if (duration && i === lines.length - 1) end = Math.max(start + 0.02, Math.min(end, Number(duration)));
      return { text: l.text, start, end: r3(end), words: l.words };
    });
  }

  const pad = (n, w = 2) => String(n).padStart(w, '0');
  function srtTime(sec) { const t = Math.max(0, Math.round(sec * 1000)); return `${pad(Math.floor(t / 3600000))}:${pad(Math.floor(t % 3600000 / 60000))}:${pad(Math.floor(t % 60000 / 1000))},${pad(t % 1000, 3)}`; }
  function lrcTime(sec) { const cs = Math.max(0, Math.round(sec * 100)); return `[${pad(Math.floor(cs / 6000))}:${pad(Math.floor(cs % 6000 / 100))}.${pad(cs % 100)}]`; }
  function assTime(sec) { const cs = Math.max(0, Math.round(sec * 100)); return `${Math.floor(cs / 360000)}:${pad(Math.floor(cs % 360000 / 6000))}:${pad(Math.floor(cs % 6000 / 100))}.${pad(cs % 100)}`; }

  function toSrt(lines) { return lines.map((l, i) => `${i + 1}\r\n${srtTime(l.start)} --> ${srtTime(l.end)}\r\n${l.text}\r\n`).join('\r\n'); }
  function toLrc(lines, title, artist) {
    const head = [title && `[ti:${title}]`, artist && `[ar:${artist}]`, '[by:資料助秘Suno歌詞產生器]'].filter(Boolean);
    return head.concat(lines.map((l) => lrcTime(l.start) + l.text)).join('\r\n') + '\r\n';
  }
  const ASS_HEAD = (title) => `[Script Info]
; 資料助秘Suno歌詞產生器：Suno 逐字對時產生的卡拉OK字幕
Title: ${String(title || '').replace(/\n/g, ' ')}
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Noto Sans TC,72,&H0000D7FF,&H00FFFFFF,&H00402000,&H80000000,-1,0,0,0,100,100,2,0,1,4,2,2,60,60,70,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  function toAss(lines, title) {
    const rows = lines.map((l) => {
      const ws = l.words.filter((w) => w.t);
      const parts = []; let cursor = l.start;
      ws.forEach((w, j) => {
        const s = w.s !== null ? w.s : cursor;
        if (s > cursor + 0.01) { if (parts.length) parts[parts.length - 1][1] += s - cursor; else parts.push(['', s - cursor]); }
        const nx = ws.slice(j + 1).find((x) => x.s !== null);
        let e = w.e !== null ? w.e : (nx ? nx.s : s + 0.3);
        if (nx && e > nx.s) e = nx.s;
        const d = Math.max(0.01, e - s);
        parts.push([w.t.replace(/\{/g, '｛').replace(/\}/g, '｝'), d]);
        cursor = s + d;
      });
      const text = parts.map(([t, d]) => `{\\k${Math.max(1, Math.round(d * 100))}}${t}`).join('');
      return `Dialogue: 0,${assTime(l.start)},${assTime(l.end)},Default,,0,0,0,karaoke,${text}`;
    });
    return ASS_HEAD(title) + rows.join('\n') + '\n';
  }
  function lyricsPlain(lyrics) {
    return String(lyrics || '').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !/^\[.*\]$/.test(s) && !ONLY_PAREN.test(s)).map(stripRoleTags).filter(Boolean).join('\n');
  }
  const api = { timedLines, toSrt, toLrc, toAss, lyricsPlain, stripRoleTags };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else window.ZslSubtitle = api;
})();
