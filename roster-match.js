/* 主持人名冊：從全院名單比對（身分證後四碼＋院內信箱）
   全院名單只在這台電腦的瀏覽器裡讀取；依員工代號挑出系統需要的人，只把「後四碼」與「信箱」送進系統。
   完整身分證字號、其他同仁的資料都不會上傳，比對完就從記憶體清掉。 */
const RM_KEYS = {
  emp: ['員工代號', '員工編號', '員編', '工號', '職編', '人員代號', '代號'],
  name: ['姓名', '中文姓名', '名字'],
  id: ['身分證', '身份證', '證號', '身分證字號', '統一證號', 'ID'],
  mail: ['院內信箱', '公務信箱', 'E-mail', 'Email', 'email', 'mail', 'Mail', '信箱', '電子郵件', '郵件'],
};
const rmNorm = (s) => String(s ?? '').replace(/\s/g, '');
// 名單姓名可能寫成「鍾佩真:Pei-Chen Chung」「黃美珠（HUANG MEI-CHU）」：只取中文姓名部分來核對
const rmCname = (s) => String(s ?? '').split(/[:：(（\/｜|,，]/)[0].replace(/[A-Za-z.\-]/g, '').trim();
const rmEmpKey = (s) => { const e = String(s ?? '').trim().toUpperCase(); const m = e.match(/^([A-Z]?)0*(\d+)$/); return m ? m[1] + m[2] : e; };

function rmFindHeader(aoa) {
  for (let i = 0; i < Math.min(aoa.length, 15); i++) {
    const row = (aoa[i] || []).map(rmNorm);
    if (row.some(c => RM_KEYS.emp.some(k => c.includes(k))) && row.some(c => RM_KEYS.name.some(k => c.includes(k)) || RM_KEYS.id.some(k => c.includes(k)))) return i;
  }
  return 0;
}
function rmGuess(hd, keys, prefer) {
  const idx = hd.map((h, i) => [h, i]).filter(([h]) => keys.some(k => h.toLowerCase().includes(k.toLowerCase())));
  if (!idx.length) return -1;
  const p = prefer && idx.find(([h]) => prefer.some(k => h.includes(k)));
  return (p || idx[0])[1];
}

async function rosterMatchDlg() {
  let aoa = null, hdr = 0, matched = [], missing = [];
  const d = openDialog(`<h3>從全院名單比對（後四碼＋院內信箱）</h3>
    <div class="banner info" style="margin:8px 0 12px">
      <b>個資保護</b>：檔案<b>只在這台電腦的瀏覽器裡讀取，不會上傳</b>。系統依員工代號挑出名冊、計畫與申請案需要的人，
      只把「身分證最後 4 碼」與「院內信箱」送進系統，後四碼一樣只存加密後的值。完整身分證字號和其他同仁的資料都不會離開這台電腦。
    </div>
    <div id="rmStep"></div>
    <div class="err" id="rmE" role="alert"></div>
    <div class="acts" id="rmActs"><button class="btn ghost" id="rmX">取消</button></div>`, { wide: true });
  const step = $('#rmStep', d), acts = $('#rmActs', d), err = (m) => { $('#rmE', d).textContent = m || ''; };
  const close = () => { aoa = null; matched = []; missing = []; d.close(); };
  $('#rmX', d).onclick = close;

  // ① 選檔
  step.innerHTML = `<label for="rmF">全院名單（Excel 或 CSV）</label><input type="file" id="rmF" accept=".xlsx,.xls,.csv,.txt">
    <p class="hint">需要的欄位：員工代號、姓名、身分證字號（完整或後四碼皆可）、院內信箱。其他欄位會直接略過。</p>`;
  $('#rmF', d).onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; err('');
    if (!f) return;
    try { aoa = await readFile(f); } catch (x) { return err(x.message || '無法讀取檔案'); }
    aoa = (aoa || []).filter(r => r && r.some(c => String(c ?? '').trim() !== ''));
    if (aoa.length < 2) return err('檔案裡沒有資料');
    hdr = rmFindHeader(aoa);
    mapStep(f.name);
  };

  // ② 對應欄位
  function mapStep(fname) {
    const hd = (aoa[hdr] || []).map(rmNorm);
    const g = { emp: rmGuess(hd, RM_KEYS.emp), name: rmGuess(hd, RM_KEYS.name), id: rmGuess(hd, RM_KEYS.id), mail: rmGuess(hd, RM_KEYS.mail, ['院內', '公務']) };
    const opt = (k, must) => `<select id="rm_${k}">${must ? '' : '<option value="-1">（不使用）</option>'}${hd.map((h, i) => `<option value="${i}" ${g[k] === i ? 'selected' : ''}>${esc(h || '第 ' + (i + 1) + ' 欄')}</option>`).join('')}</select>`;
    step.innerHTML = `<p style="margin:0 0 8px">已讀取 <b>${esc(fname)}</b>：共 ${aoa.length - hdr - 1} 筆資料。請確認欄位對應：</p>
      <div class="rmmap">
        <label><span>員工代號 <span class="req">*</span></span>${opt('emp', true)}</label>
        <label><span>姓名（用來核對）</span>${opt('name')}</label>
        <label><span>身分證字號</span>${opt('id')}</label>
        <label><span>院內信箱</span>${opt('mail')}</label>
      </div>
      <p class="hint">系統已依欄位名稱自動帶入，名稱不同可自行改選。</p>`;
    acts.innerHTML = '<button class="btn ghost" id="rmX">取消</button><button class="btn" id="rmGo">開始比對</button>';
    $('#rmX', d).onclick = close;
    $('#rmGo', d).onclick = runMatch;
  }

  // ③ 比對
  async function runMatch() {
    err('');
    const c = Object.fromEntries(['emp', 'name', 'id', 'mail'].map(k => [k, +$('#rm_' + k, d).value]));
    if (c.id < 0 && c.mail < 0) return err('身分證字號與院內信箱至少要選一個');
    const { data: need, error } = await sb.rpc('roster_needed');
    if (error) return err(errText(error));
    const want = new Map((need || []).map(n => [rmEmpKey(n.emp), n]));
    // 名單的代號少了開頭英文字母時（例如 22222 對 D22222），只在數字部分唯一時才配對，並標示請確認
    const dig = (s) => String(s).replace(/^[A-Z]/, '');
    const byDig = new Map(); (need || []).forEach(n => { const k = dig(rmEmpKey(n.emp)); byDig.set(k, byDig.has(k) ? null : n); });
    const seen = new Map();
    for (const r of aoa.slice(hdr + 1)) {
      const k = rmEmpKey(r[c.emp]);
      let n = want.get(k), loose = false;
      if (!n && /^\d+$/.test(k) && byDig.get(k)) { n = byDig.get(k); loose = true; }
      if (!n || seen.has(n.emp)) continue;       // 不是系統需要的人：直接略過，不保留
      const l = c.id >= 0 ? toLast4(r[c.id]) : { v: '' };
      const mail = c.mail >= 0 ? String(r[c.mail] ?? '').trim().toLowerCase() : '';
      const nm = c.name >= 0 ? rmCname(r[c.name]) : '';
      seen.set(n.emp, { emp: n.emp, sys: n.name, name: nm, last4: l.v || '', l4err: l.err || '', mail: /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(mail) ? mail : '',
        badMail: !!mail && !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(mail), n, loose, code: String(r[c.emp] ?? '').trim(), diff: !!nm && !!n.name && rmNorm(nm) !== rmNorm(n.name) });
    }
    aoa = null;                                  // 全院名單用完就丟掉
    matched = [...seen.values()];
    missing = (need || []).filter(n => !seen.has(n.emp));
    resultStep();
  }

  // ④ 預覽與確認
  function resultStep() {
    const cnt = (f) => matched.filter(f).length;
    step.innerHTML = `
      <div class="stiles" style="margin-bottom:10px">
        <div class="stile"><b>${matched.length}</b><span>比對到</span></div>
        <div class="stile"><b>${cnt(x => x.last4)}</b><span>取得後四碼</span></div>
        <div class="stile"><b>${cnt(x => x.mail && !x.n.has_mail)}</b><span>可補上信箱</span></div>
        <div class="stile ${missing.length ? 'orange' : ''}"><b>${missing.length}</b><span>名單找不到</span></div>
        ${cnt(x => x.diff) ? `<div class="stile red"><b>${cnt(x => x.diff)}</b><span>姓名不一致</span></div>` : ''}
      </div>
      <div class="tw" style="max-height:320px;overflow:auto"><table><thead><tr><th style="width:36px"></th><th>員工代號</th><th>系統姓名</th><th>後四碼</th><th>院內信箱</th><th>帳號</th></tr></thead><tbody>
      ${matched.map((x, i) => `<tr><td><input type="checkbox" data-i="${i}" ${x.diff || x.loose ? '' : 'checked'} aria-label="匯入 ${esc(x.emp)}"></td>
        <td>${esc(x.emp)}${x.loose ? `<br><small style="color:#8A4100">名單代號 ${esc(x.code)}（少了英文字母，請確認）</small>` : ''}</td><td>${esc(x.sys)}${x.diff ? `<br><small style="color:#B42318">名單姓名：${esc(x.name)}（請確認是否同一人）</small>` : ''}${x.n.in_roster ? '' : '<br><small class="muted">新加入名冊</small>'}</td>
        <td>${x.last4 ? `<span class="pill ok">已取得</span>${x.n.has_last4 ? ' <small class="muted">更新</small>' : ''}` : x.l4err ? '<span class="pill bad">格式不明</span>' : '<span class="pill mute">名單沒有</span>'}</td>
        <td>${x.mail ? `${esc(x.mail)}${x.n.has_mail ? ' <small class="muted">（已有信箱）</small>' : ''}` : x.badMail ? '<span class="pill bad">格式不對</span>' : '<span class="muted">—</span>'}</td>
        <td>${x.n.activated ? '<span class="pill ok">已開通</span>' : '<span class="pill mute">未開通</span>'}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">名單裡沒有比對到任何人，請確認員工代號欄位</td></tr>'}
      </tbody></table></div>
      ${missing.length ? `<details style="margin-top:10px"><summary>名單裡找不到的 ${missing.length} 人（可能已離職或員工代號不同，需另外處理）</summary>
        <p class="hint" style="margin:6px 0 0">${missing.map(n => esc(n.emp + ' ' + (n.name || ''))).join('、')}</p></details>` : ''}
      <label class="chk" style="margin-top:10px"><input type="checkbox" id="rmOw"><span>已有信箱的人也改成名單上的院內信箱（預設只補空白的）</span></label>
      <p class="hint">姓名不一致、或代號少了英文字母的列預設不勾選，請確認是同一人再勾。已開通帳號的人更新後四碼不影響登入。</p>`;
    acts.innerHTML = '<button class="btn ghost" id="rmX">取消</button><button class="btn" id="rmOk">確認匯入</button>';
    $('#rmX', d).onclick = close;
    $('#rmOk', d).onclick = async () => {
      const rows = $$('#rmStep input[data-i]:checked', d).map(c => matched[+c.dataset.i])
        .map(x => ({ emp: x.emp, name: x.sys || x.name, last4: x.last4, mail: x.mail })).filter(x => x.last4 || x.mail);
      if (!rows.length) return err('沒有勾選可匯入的資料');
      if (!confirm(`確定匯入 ${rows.length} 位的後四碼／院內信箱？`)) return;
      $('#rmOk', d).disabled = true;
      const { data, error } = await sb.rpc('roster_match_import', { p_rows: rows, p_overwrite_mail: $('#rmOw', d).checked });
      $('#rmOk', d).disabled = false;
      if (error) return err(errText(error));
      matched = []; missing = [];
      step.innerHTML = `<div class="banner ok" style="margin:0 0 10px"><b>匯入完成</b>：設定後四碼 ${data.last4} 位、補上信箱 ${data.mail} 位${data.added ? `、新加入名冊 ${data.added} 位` : ''}${data.skipped ? `（${data.skipped} 筆略過）` : ''}。</div>
        <div class="banner warn" style="margin:0">請記得把全院名單檔案從電腦<b>刪除</b>（含資源回收筒），不要放在共用資料夾、雲端或寄給他人。</div>`;
      acts.innerHTML = '<button class="btn" id="rmDone">完成</button>';
      $('#rmDone', d).onclick = () => { d.close(); loadRoster(); };
    };
  }
}
