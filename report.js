/* =====================================================================
   年度管理報表：一鍵產出 Excel（6 個工作表）與一頁式摘要（可列印或存 PDF）
   全部在瀏覽器計算，資料來源：計畫、經費、申請案、總覽狀態
   ===================================================================== */
const rIsDemo = (p) => /^TEST-/i.test(p.code || '');
const rPct = (a, b) => (b ? Math.round(a / b * 1000) / 10 : null);
const rPctT = (v) => (v == null ? '—' : v + '%');
const rSum = (arr, f) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
const rDoneSt = (s) => /已刊登|已發表/.test(s || '');

async function reportData(year) {
  await Promise.all([ensureProj(true), loadOverviewData()]);
  const { data: apps } = await sb.from('applications').select('id,year,status,unit,category').neq('status', 'draft');
  const all = PROJ.filter(p => !rIsDemo(p));
  const fin = (p) => FIN[p.code] || {};
  const grant = (p) => Number(fin(p).grant_amount) || Number(p.budget) || 0;
  const paid = (p) => Number(fin(p).paid) || 0;
  const st = (p) => OV[p.code] || {};
  const pubs = (p) => (p.detail && Array.isArray(p.detail.pubs)) ? p.detail.pubs : [];
  const yearStats = (y) => {
    const P = all.filter(p => p.year === y), A = (apps || []).filter(a => String(a.year) === String(y));
    const appr = A.filter(a => a.status === 'approved').length, dec = A.filter(a => a.status !== 'submitted').length;
    const g = rSum(P, grant), pd = rSum(P, paid), closed = P.filter(p => st(p).closed).length;
    const mid = P.filter(p => st(p).interim_done || st(p).closed).length;
    const pb = P.flatMap(pubs);
    const scores = P.map(p => p.detail?.score?.avg).filter(v => v != null && !isNaN(v)).map(Number);
    const H = P.map(health);
    return {
      year: y, P, apps: A.length, approvedApps: appr, decided: dec, apprRate: A.length ? rPct(appr, dec || A.length) : null,
      n: P.length, grant: g, paid: pd, exec: rPct(pd, g), closed, closeRate: rPct(closed, P.length), mid, midRate: rPct(mid, P.length),
      ext: P.filter(p => p.ext).length, award: P.filter(p => p.award).length,
      pubs: pb.length, pubsDone: pb.filter(x => rDoneSt(x.status)).length,
      score: scores.length ? Math.round(rSum(scores, x => x) / scores.length * 10) / 10 : null,
      red: H.filter(h => h.k === 'red').length, yellow: H.filter(h => h.k === 'yellow').length, green: H.filter(h => h.k === 'green').length
    };
  };
  const years = [...new Set(all.map(p => p.year).concat((apps || []).map(a => a.year != null ? String(a.year) : null)).filter(Boolean))].sort();
  const Y = yearStats(year);
  const group = (key) => {
    const m = {};
    Y.P.forEach(p => { const k = (key(p) || '（未填）').trim() || '（未填）'; (m[k] = m[k] || []).push(p); });
    return Object.entries(m).map(([k, P]) => ({ k, n: P.length, grant: rSum(P, grant), paid: rSum(P, paid), closed: P.filter(p => st(p).closed).length, award: P.filter(p => p.award).length }))
      .sort((a, b) => b.n - a.n || b.grant - a.grant);
  };
  const appsByUnit = {};
  (apps || []).filter(a => String(a.year) === String(year)).forEach(a => { const k = a.unit || '（未填）'; appsByUnit[k] = (appsByUnit[k] || 0) + 1; });
  return { year, years, Y, hist: years.map(yearStats), byUnit: group(p => p.unit), byCat: group(p => p.category), byTheme: group(p => p.theme), appsByUnit, grant, paid, st, pubs };
}

async function reportExcel(year, btn) {
  const old = btn.textContent; btn.disabled = true; btn.textContent = '產生中…';
  try {
    await loadXLSX();
    const R = await reportData(year), Y = R.Y, wb = XLSX.utils.book_new();
    const add = (name, rows, widths) => { const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ '（無資料）': '' }]); if (widths) ws['!cols'] = widths.map(w => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, name); };
    add('摘要', [
      ['報表年度', `${year} 年度`], ['產出時間', new Date().toLocaleString('zh-TW')], ['產出人', ME.name],
      ['申請件數', Y.apps || '舊系統未匯入申請資料'], ['核定件數', Y.n], ['核定率', Y.apps ? rPctT(Y.apprRate) : '—'],
      ['核定經費（元）', Y.grant], ['已核銷（元）', Y.paid], ['經費執行率', rPctT(Y.exec)],
      ['期中報告已繳', `${Y.mid}／${Y.n}（${rPctT(Y.midRate)}）`], ['已結案', `${Y.closed}／${Y.n}（${rPctT(Y.closeRate)}）`], ['展延件數', Y.ext],
      ['健康度：異常／注意／正常', `${Y.red}／${Y.yellow}／${Y.green}`], ['投稿與發表（已刊登或發表）', `${Y.pubs}（${Y.pubsDone}）`],
      ['教學創新競賽獲獎', Y.award], ['平均審查分數', Y.score ?? '—'], ['說明', '本報表為教學部內部資料，含審查分數，請勿對外提供。']
    ].map(([a, b]) => ({ 項目: a, 內容: b })), [26, 48]);
    add('歷年比較', R.hist.map(h => ({ 年度: h.year, 申請件數: h.apps || '', 核定件數: h.n, 核定率: h.apps ? rPctT(h.apprRate) : '', '核定經費（元）': h.grant, '已核銷（元）': h.paid, 經費執行率: rPctT(h.exec),
      期中已繳率: rPctT(h.midRate), 結案率: rPctT(h.closeRate), 展延: h.ext, 投稿與發表: h.pubs, 已刊登或發表: h.pubsDone, 競賽獲獎: h.award, 平均審查分數: h.score ?? '' })), [8, 10, 10, 10, 14, 14, 12, 12, 10, 8, 12, 14, 10, 14]);
    add('依單位', R.byUnit.map(g => ({ 單位: g.k, 申請件數: R.appsByUnit[g.k] || '', 核定件數: g.n, '核定經費（元）': g.grant, '已核銷（元）': g.paid, 經費執行率: rPctT(rPct(g.paid, g.grant)), 已結案: g.closed, 競賽獲獎: g.award })), [24, 10, 10, 14, 14, 12, 8, 10]);
    add('依類別與主題', [...R.byCat.map(g => ({ 分類方式: '計畫類別', 名稱: g.k, 件數: g.n, '核定經費（元）': g.grant, '已核銷（元）': g.paid, 經費執行率: rPctT(rPct(g.paid, g.grant)) })),
      ...R.byTheme.map(g => ({ 分類方式: '教學主題', 名稱: g.k, 件數: g.n, '核定經費（元）': g.grant, '已核銷（元）': g.paid, 經費執行率: rPctT(rPct(g.paid, g.grant)) }))], [12, 26, 8, 14, 14, 12]);
    add('計畫明細', Y.P.map(p => { const o = R.st(p), h = health(p), g = R.grant(p), pd = R.paid(p); return {
      計畫編號: p.code, 計畫名稱: p.name, 主持人: p.pi_name, 單位: p.unit, 類別: p.category || '', 主題: p.theme || '', 執行期間: `${p.start_roc || ''}～${p.end_roc || ''}`, 展延: p.ext || '',
      '核定經費（元）': g, '已核銷（元）': pd, 經費執行率: rPctT(rPct(pd, g)), 期中報告: o.closed || o.interim_done ? '已繳' : '未繳', 成果報告: o.closed ? '已結案' : o.final_sent ? '已繳' : '未繳',
      健康度: HEALTH[h.k][0], 健康度原因: h.why.join('、'), 投稿與發表: R.pubs(p).length, 競賽獎項: p.award || '', 審查分數: p.detail?.score?.avg ?? '', 承辦人: staffName(p.case_officer) }; }),
      [16, 40, 10, 18, 12, 18, 22, 12, 12, 12, 10, 8, 8, 8, 30, 10, 8, 8, 10]);
    add('成果發表', Y.P.flatMap(p => R.pubs(p).map(x => ({ 計畫編號: p.code, 主持人: p.pi_name, 類型: x.kind || '', 題目: x.title || '', 期刊或研討會: x.venue || '', 狀態: x.status || '', 日期: x.date || '', 連結: x.link || '' }))), [16, 10, 8, 40, 24, 8, 10, 30]);
    XLSX.writeFile(wb, `${year}年度教學改進計畫_年度管理報表_${stamp()}.xlsx`);
    toast('已下載年度管理報表');
  } catch (x) { toast(x.message, 5000); }
  btn.disabled = false; btn.textContent = old;
}

// 一頁式摘要：開新視窗，可直接列印或另存 PDF 給主管
async function reportPrint(year) {
  const w = window.open('', '_blank');
  if (!w) return toast('瀏覽器擋住了新視窗，請允許此網站開啟彈出視窗');
  w.document.write('<p style="font-family:sans-serif;padding:24px">報表產生中…</p>');
  try {
    const R = await reportData(year), Y = R.Y;
    const bars = (list, max = 8) => { const top = list.slice(0, max), m = Math.max(1, ...top.map(g => g.n)); return top.map(g => `<div class="bar"><span class="bl">${esc(g.k)}</span><span class="bt"><i style="width:${g.n / m * 100}%"></i></span><b>${g.n} 件</b><em>${money(g.grant)} 元</em></div>`).join('') + (list.length > max ? `<p class="more">另有 ${list.length - max} 個單位，詳見 Excel 報表</p>` : ''); };
    const kpi = (v, t, sub, c = '') => `<div class="k ${c}"><b>${v}</b><span>${t}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;
    const hist = R.hist.slice(-5);
    w.document.open();
    w.document.write(`<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${esc(year)} 年度教學改進計畫 年度管理報表</title><style>
      @page{size:A4;margin:14mm}*{box-sizing:border-box}body{font-family:'Microsoft JhengHei','PingFang TC','Noto Sans TC',sans-serif;color:#243B53;margin:0;padding:24px;max-width:860px;margin:auto;font-size:13px}
      h1{font-size:22px;margin:0;color:#102A43}h2{font-size:15px;margin:22px 0 8px;color:#102A43;border-left:4px solid #1F6FB0;padding-left:8px}
      .meta{color:#627D98;font-size:12px;margin:4px 0 14px}.acts{margin:0 0 14px}.acts button{font:inherit;padding:6px 16px;border-radius:8px;border:1px solid #1B2F4A;background:#1B2F4A;color:#fff;cursor:pointer}
      .ks{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.k{border:1px solid #E4E9EE;border-radius:10px;padding:10px 12px;background:#F7F9FB}.k b{display:block;font-size:22px;color:#102A43}.k span{font-size:12px;color:#486581}.k small{display:block;font-size:11px;color:#829AB1;margin-top:2px}
      .k.blue{background:#E6F0FA}.k.green{background:#E3F3EC}.k.orange{background:#FFF1E0}.k.purple{background:#F4F0FB}
      .hl{display:flex;gap:8px}.hl div{flex:1;border-radius:10px;padding:8px 12px;font-size:12px}.hl b{font-size:18px;display:block}
      .r{background:#FCE4E4;color:#B42318}.y{background:#FFF1D6;color:#9A5B00}.g{background:#DCEFE4;color:#1E7A55}.d{background:#EEF1F4;color:#52606D}
      .bar{display:grid;grid-template-columns:150px 1fr 52px 96px;gap:8px;align-items:center;margin:4px 0;font-size:12px}.bl{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.bt{height:12px;background:#EEF1F4;border-radius:6px;overflow:hidden}.bt i{display:block;height:100%;background:#1F6FB0;border-radius:6px}.bar em{font-style:normal;color:#627D98;text-align:right}
      .two{display:grid;grid-template-columns:1fr 1fr;gap:16px}.two .bar{grid-template-columns:110px 1fr 44px 0}.two .bar em{display:none}.two .bt i{background:#0E7C86}
      table{width:100%;border-collapse:collapse;font-size:12px}th,td{border-bottom:1px solid #E4E9EE;padding:6px 8px;text-align:right}th:first-child,td:first-child{text-align:left}th{background:#F5F8FB;color:#486581;font-weight:700}
      .more,.note{font-size:11px;color:#829AB1;margin:4px 0 0}.foot{margin-top:18px;padding-top:8px;border-top:1px solid #E4E9EE;font-size:11px;color:#829AB1}
      @media print{.acts{display:none}body{padding:0}}
    </style></head><body>
      <div class="acts"><button onclick="print()">列印／另存 PDF</button></div>
      <h1>${esc(year)} 年度教學改進計畫　年度管理報表</h1>
      <div class="meta">中國醫藥大學附設醫院 教學部｜產出時間 ${esc(new Date().toLocaleString('zh-TW'))}｜產出人 ${esc(ME.name)}</div>
      <h2>重點指標</h2>
      <div class="ks">
        ${kpi(Y.apps || '—', '申請件數', Y.apps ? '' : '舊系統未匯入申請資料', 'blue')}
        ${kpi(Y.n, '核定件數', Y.apps ? `核定率 ${rPctT(Y.apprRate)}` : '', 'blue')}
        ${kpi(money(Y.grant), '核定經費（元）', '', 'green')}
        ${kpi(rPctT(Y.exec), '經費執行率', `已核銷 ${money(Y.paid)} 元`, 'green')}
        ${kpi(rPctT(Y.midRate), '期中報告已繳', `${Y.mid}／${Y.n} 件`, 'orange')}
        ${kpi(rPctT(Y.closeRate), '結案率', `${Y.closed}／${Y.n} 件；展延 ${Y.ext} 件`, 'orange')}
        ${kpi(Y.pubs, '投稿與發表', `已刊登或發表 ${Y.pubsDone} 件`, 'purple')}
        ${kpi(Y.award, '教學創新競賽獲獎', Y.score != null ? `平均審查分數 ${Y.score}` : '', 'purple')}
      </div>
      <h2>計畫健康度（未結案計畫）</h2>
      <div class="hl"><div class="r"><b>${Y.red}</b>異常：逾期、超支或無承辦人</div><div class="y"><b>${Y.yellow}</b>注意：即將到期或待處理</div><div class="g"><b>${Y.green}</b>正常</div><div class="d"><b>${Y.closed}</b>已結案</div></div>
      <h2>各單位核定件數與經費</h2>${bars(R.byUnit) || '<p class="note">無資料</p>'}
      <div class="two"><div><h2>計畫類別</h2>${bars(R.byCat, 6)}</div><div><h2>教學主題</h2>${bars(R.byTheme, 6)}</div></div>
      <h2>歷年比較${hist.length < R.hist.length ? `（近 ${hist.length} 年）` : ''}</h2>
      <table><thead><tr><th>年度</th><th>申請</th><th>核定</th><th>核定經費</th><th>執行率</th><th>期中已繳</th><th>結案率</th><th>投稿發表</th><th>獲獎</th></tr></thead><tbody>
        ${hist.map(h => `<tr${h.year === year ? ' style="background:#F5F8FB;font-weight:700"' : ''}><td>${esc(h.year)}</td><td>${h.apps || '—'}</td><td>${h.n}</td><td>${money(h.grant)}</td><td>${rPctT(h.exec)}</td><td>${rPctT(h.midRate)}</td><td>${rPctT(h.closeRate)}</td><td>${h.pubs}</td><td>${h.award}</td></tr>`).join('')}
      </tbody></table>
      <p class="note">申請件數自 116 年度起由本系統統計；先前年度僅有核定後的計畫資料。經費執行率＝已核銷÷核定經費。</p>
      <div class="foot">本報表為教學部內部資料，請勿對外提供。逐案明細、依單位與類別統計及成果發表清單，請下載 Excel 報表。</div>
    </body></html>`);
    w.document.close();
  } catch (x) { w.document.body.innerHTML = `<p style="font-family:sans-serif;padding:24px;color:#B42318">${esc(x.message)}</p>`; }
}
