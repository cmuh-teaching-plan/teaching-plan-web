/* =====================================================================
   後台表格：點標題排序（再點一次反向），排序方式在這個分頁中保留
   - 只處理後台各分頁（section#v-*）裡、單層標題的表格；對話框內不處理
   - 數字、金額、百分比、民國／西元日期會依數值排序；其餘依中文筆畫順序
   - 表格內容重畫（篩選、重新整理）後自動套用原本的排序
   ===================================================================== */
(function () {
  const KEY = 'tpq-sort';
  let S = {};
  try { S = JSON.parse(sessionStorage.getItem(KEY) || '{}'); } catch (_) {}
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(S)); } catch (_) {} };
  const heads = (t) => [...t.tHead.rows[0].cells];
  const tkey = (t) => (t.closest('section[id]') || {}).id + ':' + heads(t).map(c => c.textContent.trim()).join('|');
  function val(s) {
    s = String(s || '').trim();
    if (!s || s === '—') return null;
    let m = /^(\d{2,3})\/(\d{1,2})\/(\d{1,2})/.exec(s);
    if (m) return (+m[1] + 1911) * 10000 + +m[2] * 100 + +m[3];
    m = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/.exec(s);
    if (m) return +m[1] * 10000 + +m[2] * 100 + +m[3];
    const n = s.split('\n')[0].replace(/[,\s元分%件天＋+]/g, '');
    if (/^-?\d+(\.\d+)?$/.test(n)) return +n;
    return s;
  }
  function sortT(t, col, dir) {
    const tb = t.tBodies[0]; if (!tb) return;
    const rows = [...tb.rows];
    if (rows.length < 2 || rows.some(r => r.cells.length === 1)) return;
    const key = (r) => { const c = r.cells[col]; return !c ? null : c.dataset.sort != null ? val(c.dataset.sort) : val(c.innerText); };
    const ks = new Map(rows.map(r => [r, key(r)]));
    rows.sort((a, b) => {
      const x = ks.get(a), y = ks.get(b);
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return dir * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'zh-Hant', { numeric: true }));
    });
    t.__sorting = true; rows.forEach(r => tb.appendChild(r));
    Promise.resolve().then(() => { t.__sorting = false; });
    heads(t).forEach((c, i) => { if (c.classList.contains('sth')) c.setAttribute('aria-sort', i === col ? (dir > 0 ? 'ascending' : 'descending') : 'none'); });
  }
  function enhance(t) {
    if (t.__sortReady || t.classList.contains('nosort') || !t.tHead || t.tHead.rows.length !== 1 || !t.closest('section[id^="v-"]')) return;
    t.__sortReady = true;
    const k = tkey(t);
    heads(t).forEach((th, i) => {
      if (th.querySelector('input,button,select') || !th.textContent.trim()) return;
      th.classList.add('sth'); th.tabIndex = 0; th.title = '點一下排序，再點一次反向'; th.setAttribute('aria-sort', 'none');
      const go = () => { const cur = S[k]; const dir = cur && cur.c === i ? -cur.d : 1; S[k] = { c: i, d: dir }; save(); sortT(t, i, dir); };
      th.addEventListener('click', go);
      th.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
    if (S[k]) sortT(t, S[k].c, S[k].d);
    if (t.tBodies[0]) new MutationObserver(() => { if (!t.__sorting && S[k]) sortT(t, S[k].c, S[k].d); }).observe(t.tBodies[0], { childList: true });
  }
  const scan = () => document.querySelectorAll('section[id^="v-"] .tw table').forEach(enhance);
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('DOMContentLoaded', scan);
})();
