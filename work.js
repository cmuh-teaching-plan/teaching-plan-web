/* =====================================================================
   單一計畫管理工作台（取代原本的計畫詳情對話框）
   網址：staff.html#work?c=計畫編號&t=分頁，可直接分享給同事、重新整理後回到同一頁
   ===================================================================== */
let WK = { code: null, tab: 'sum', from: 'proj' };
const WK_TABS = [['sum', '概況'], ['app', '申請與審查'], ['fin', '經費'], ['files', '報告・展延・結案'], ['pub', '成果與投稿'], ['chat', '留言'], ['mail', '通知紀錄'], ['log', '操作紀錄'], ['data', '計畫資料與期限']];
const wkRoc = (iso) => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? String(iso) : `${d.getFullYear() - 1911}/${d.getMonth() + 1}/${d.getDate()}`; };
const wkDate = (s) => { if (!s) return null; const r = rocDate(String(s)); if (r) return r; const d = new Date(s); return isNaN(d) ? null : d; };

function openWork(code, tab) {
  const cur = (location.hash || '').slice(1).split('?')[0];
  if (cur && cur !== 'work') WK.from = cur;
  WK.code = code; WK.tab = tab || 'sum';
  show('work');
}
function wkHash() { history.replaceState(null, '', `#work?c=${encodeURIComponent(WK.code)}&t=${WK.tab}`); }

async function loadWork() {
  const v = $('#v-work');
  if (!WK.code) { const q = new URLSearchParams((location.hash.split('?')[1]) || ''); WK.code = q.get('c'); WK.tab = q.get('t') || 'sum'; }
  if (!WK.code) return show('proj');
  wkHash();
  v.innerHTML = '<div class="loading">載入計畫…</div>';
  await Promise.all([ensureProj(), loadOverviewData()]);
  let p = PROJ.find(x => x.code === WK.code);
  if (!p) p = await reloadProject(WK.code);
  if (!p) { v.innerHTML = `<div class="card empty">找不到計畫 ${esc(WK.code)}</div>`; return; }
  const code = p.code;
  const [{ data: tl }, { data: adm }, { data: ups }] = await Promise.all([
    sb.rpc('project_timeline', { p_code: code }),
    sb.from('project_admin').select('contact,note,updated_at').eq('code', code).maybeSingle(),
    sb.from('uploads').select('id,kind,file_name,size_bytes,storage_path,uploaded_at,received_at,returned_at').eq('project_code', code).neq('kind', 'chat').is('deleted_at', null).order('uploaded_at', { ascending: false })
  ]);
  const o = OV[code] || {}, h = health(p), f = finCalc(p), U = ups || [];
  const pend = U.filter(u => !u.received_at && !u.returned_at);
  const closed = o.closed || done(p.final_done);
  const status = closed ? ['已結案', 'mute'] : p.ext ? ['展延中', 'warn'] : ['執行中', 'ok'];

  // 報告狀態：已繳／待收件／逾期／未繳
  const rep = (kind, due, isDone) => {
    const up = pend.find(u => u.kind === kind), n = daysLeft(due);
    if (isDone || closed) return { v: '已繳', c: 'green', s: due ? `期限 ${due}` : '' };
    if (up) return { v: '待收件', c: 'orange', s: `${wkRoc(up.uploaded_at)} 上傳` };
    if (n != null && n < 0) return { v: `逾期 ${-n} 天`, c: 'red', s: `期限 ${due}` };
    return { v: '未繳', c: n != null && n <= 30 ? 'orange' : 'slate', s: due ? `${due} 到期${n != null && n <= 30 ? `（剩 ${n} 天）` : ''}` : '依作業要點' };
  };
  const ri = rep('interim', o.interim_due, o.interim_done), rf = rep('final', o.final_due, o.final_sent);
  const pubs = p.detail?.pubs || [];
  const KC = { blue: ['#E6F0FA', '#B9D3EC', '#1F6FB0'], teal: ['#E5F5F7', '#B5DFE3', '#0E7C86'], green: ['#E3F3EC', '#B4DCC9', '#1E7A55'], orange: ['#FFF1E0', '#F0C9A0', '#C25E00'], red: ['#FCE4E4', '#F2C4BE', '#B42318'], purple: ['#F4F0FB', '#D6C8EF', '#7E57C2'], slate: ['#F1F3F6', '#D9E2EC', '#52606D'] };
  const kpi = (icon, label, value, sub, c) => `<div class="wkk" style="background:${KC[c][0]};border-color:${KC[c][1]}"><span class="wki" style="background:${KC[c][2]}">${icon}</span><span><span class="wkl" style="color:${KC[c][2]}">${label}</span><b>${esc(value)}</b><small>${esc(sub)}</small></span></div>`;

  // 下一步：健康度異常時用淡紅
  const nx = projNext(p);
  const goTab = pend.length || (p.ext_request && p.ext_request.status === 'pending') ? 'files' : UNREAD[code] ? 'chat' : !STAFF.some(x => x.user_id === p.case_officer && x.active) ? 'data' : o.final_sent && !closed ? 'files' : null;

  const fromName = { proj: '計畫總覽', dash: '交接儀表板', fin: '經費管理', score: '審查分數', pub: '投稿追蹤', apps: '申請案', rev: '審查分派與進度', roster: '主持人名冊' }[WK.from] || '計畫總覽';
  const badge = { files: pend.length + (p.ext_request && p.ext_request.status === 'pending' ? 1 : 0), chat: UNREAD[code] || 0 };
  v.innerHTML = `
    <button type="button" class="linkbtn" id="wkBack" style="font-weight:700;margin-bottom:12px">← 回到${fromName}</button>
    <div class="card wkhead">
      <div class="wktop">
        <div style="flex:1;min-width:320px">
          <p class="muted" style="margin:0">${esc(p.code)}｜${esc(p.year || '')} 年度${p.category ? '｜' + esc(p.category) : ''}${p.theme ? '｜' + esc(p.theme) : ''}</p>
          <h2 style="margin:4px 0 10px;font-size:24px;line-height:1.4">${esc(p.name)}</h2>
          <div class="row" style="gap:8px">${healthPill(h)}<span class="pill ${status[1]}">${status[0]}</span>${p.detail?.score?.avg != null ? `<span class="pill">審查 ${esc(p.detail.score.avg)} 分</span>` : ''}${p.award ? `<span class="pill ok">競賽 ${esc(p.award)}</span>` : ''}</div>
        </div>
        <dl class="kv wkdl">
          <dt>主持人</dt><dd><b>${esc(p.pi_name || '')}</b>（${esc(p.pi_emp || '')}）・${esc(p.unit || '')}${p.pi_emp && canManage() ? ` <a class="linkbtn" href="pi.html?as=${encodeURIComponent(p.pi_emp)}" target="_blank" rel="noopener">檢視主持人畫面</a>` : ''}</dd>
          ${(p.co_pi_emps || []).length ? `<dt>共同主持人</dt><dd>${p.co_pi_emps.map(esc).join('、')}</dd>` : ''}
          <dt>承辦人</dt><dd>${esc(staffName(p.case_officer))}</dd>
          <dt>執行期間</dt><dd>${esc(p.start_roc || '')} ～ ${esc(p.end_roc || '')}${p.ext ? `<br><span class="muted">展延 ${esc(p.ext)}</span>` : ''}</dd>
        </dl>
      </div>
      <div class="wkks">
        ${kpi('$', '核定經費', `${money(f.grant)} 元`, `已核銷 ${money(f.paid)} 元`, 'blue')}
        ${kpi('%', '經費執行率', f.use == null ? '—' : Math.round(f.use * 100) + '%', f.time == null ? f.st[0] : `時間進度 ${Math.round(f.time * 100)}%`, f.st[1] === 'red' ? 'red' : 'teal')}
        ${kpi('中', '期中報告', ri.v, ri.s, ri.c)}
        ${kpi('果', '成果報告', rf.v, rf.s, rf.c)}
        ${kpi('投', '投稿與發表', `${pubs.length} 篇`, pubs.length ? `已刊登或發表 ${pubs.filter(x => /已刊登|已發表/.test(x.status)).length} 篇` : '尚無紀錄', 'purple')}
      </div>
      <div class="wknext">${nx}${goTab ? `<button type="button" class="btn small ghost" data-wtab="${goTab}">去處理 →</button>` : ''}</div>
    </div>
    ${wkTimeline(p, o, tl, U, closed)}
    <div class="card wktabs">
      <nav class="wknav" role="tablist" aria-label="計畫管理分頁">${WK_TABS.map(([k, t]) => `<button type="button" role="tab" aria-selected="${WK.tab === k}" data-wtab="${k}">${t}${badge[k] ? ` <span class="badge">${badge[k]}</span>` : ''}</button>`).join('')}</nav>
      <div id="wkBody" role="tabpanel"></div>
    </div>`;
  $('#wkBack').onclick = () => { WK.code = null; show(WK.from in LOADERS && WK.from !== 'work' ? WK.from : 'proj'); };
  v.onclick = (e) => { const b = e.target.closest('[data-wtab]'); if (b) wkTab(p, b.dataset.wtab, { adm, U, pend, o }); };
  wkTab(p, WK.tab, { adm, U, pend, o });
}

function wkTimeline(p, o, tl, U, closed) {
  tl = tl || {};
  const cyc = tl.cycle || {}, sameYear = String(cyc.year || '') === String(p.year || '');
  const old = !tl.app;
  const D = (k, plan, real, label2) => ({ k, plan, real, label2 });
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const node = (label, plan, real, extra) => {
    const pd = wkDate(plan), rd = wkDate(real);
    let st = 'todo', txt = '—';
    if (extra === 'old') { st = 'old'; txt = '舊系統未記錄'; }
    else if (extra === 'wait') { st = 'now'; txt = '待收件'; }
    else if (rd) { st = pd && rd > new Date(pd.getTime() + 864e5) ? 'late' : 'done'; txt = rocDate(String(real)) ? String(real) : (wkRoc(real) || String(real)); }
    else if (extra === 'done') { st = 'done'; txt = '已登記'; }
    else if (pd && pd < today) { st = 'over'; txt = '已逾期'; }
    return { label, plan: plan ? (rocDate(String(plan)) ? plan : wkRoc(plan)) : '—', txt, st };
  };
  const intUp = U.find(u => u.kind === 'interim' && !u.received_at && !u.returned_at), finUp = U.find(u => u.kind === 'final' && !u.received_at && !u.returned_at);
  const N = [
    node('送出申請', sameYear ? cyc.apply_to : null, tl.submitted, old ? 'old' : null),
    node('教學部受理', null, tl.accepted, old ? 'old' : null),
    node('繳交計畫書', sameYear ? cyc.proposal_to : null, tl.proposal, old ? 'old' : null),
    node('行政審查', null, tl.admin_result === 'pass' ? tl.admin : null, old ? 'old' : null),
    node('委員審查', null, tl.review_done, old ? 'old' : null),
    node('核定', null, tl.decided, old ? 'old' : null),
    node('開始執行', p.start_roc, wkDate(p.start_roc) && wkDate(p.start_roc) <= today ? p.start_roc : null),
    node('期中報告', o.interim_due, tl.interim_received, (o.interim_done || closed) && !tl.interim_received ? 'done' : intUp ? 'wait' : null),
    node('成果報告', o.final_due, tl.final_received, (o.final_sent || closed) && !tl.final_received ? 'done' : finUp ? 'wait' : null),
    node('結案', null, tl.closed, closed && !tl.closed ? 'done' : null)
  ];
  const reached = N.reduce((a, n, i) => ['done', 'late'].includes(n.st) ? i : a, -1);
  return `<div class="card wktl">
    <div class="row" style="align-items:baseline;gap:12px;margin-bottom:12px"><h3 style="margin:0;font-size:17px">計畫進度時間軸</h3><span class="hint" style="margin:0">上排＝預定日期　下排＝實際完成日期</span>
      <span class="wklegend"><span><i class="done"></i>如期完成</span><span><i class="late"></i>延後或進行中</span><span><i class="over"></i>已逾期</span><span><i class="todo"></i>尚未到</span></span></div>
    <div class="wkline" style="--reach:${reached < 0 ? 0 : (reached / (N.length - 1)) * 90}%">
      ${N.map(n => `<div class="wkn ${n.st}"><span class="wkp">預定<br>${esc(n.plan)}</span><span class="wkd" aria-hidden="true">${n.st === 'done' ? '✓' : n.st === 'late' || n.st === 'over' ? '!' : ''}</span><b>${esc(n.label)}</b><span class="wkr">${esc(n.txt)}</span></div>`).join('')}
    </div>
    ${old ? '<p class="hint" style="margin:8px 0 0">這件計畫在新系統上線前核定，申請到核定的日期沒有紀錄。</p>' : ''}
  </div>`;
}

async function wkTab(p, tab, ctx) {
  WK.tab = tab; wkHash();
  $$('#v-work .wknav [data-wtab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.wtab === tab)));
  const box = $('#wkBody'); box.innerHTML = '<div class="loading">載入中…</div>';
  const code = p.code, ro = !canManage();
  if (tab === 'sum') {
    const [{ data: msgs }, { data: mails }, { data: logs }] = await Promise.all([
      sb.from('messages').select('author_name,author_role,body,attachments,created_at').eq('project_code', code).order('id', { ascending: false }).limit(2),
      sb.rpc('mail_log_ref', { p_ref: 'projects:' + code }),
      sb.from('audit_log').select('at,actor_name,action,detail').ilike('target', `%${code}%`).order('id', { ascending: false }).limit(5)
    ]);
    const f = finCalc(p), A = ctx.adm || {};
    const upSt = u => u.returned_at ? '<span class="pill bad">已退回</span>' : u.received_at ? '<span class="pill ok">已收件</span>' : '<span class="pill warn">待收件</span>';
    box.innerHTML = `<div class="wkgrid">
      <div class="wkcol">
        <section class="wkcard"><div class="wkch"><h4>報告與檔案</h4><button class="linkbtn" data-wtab="files">${ctx.pend.length ? `處理 ${ctx.pend.length} 個待收件 →` : '全部檔案 →'}</button></div>
          ${ctx.U.length ? `<ul class="files">${ctx.U.slice(0, 4).map(u => `<li>${upSt(u)}<span class="pill mute">${KIND_NAME[u.kind]}</span><button class="linkbtn fn" data-dl="${esc(u.storage_path)}" data-name="${esc(u.file_name)}">${esc(u.file_name)}</button><span class="fm">${fileSize(u.size_bytes)}・${wkRoc(u.uploaded_at)}</span></li>`).join('')}</ul>` : '<p class="muted" style="margin:0">主持人尚未在新系統上傳報告。</p>'}</section>
        <section class="wkcard"><div class="wkch"><h4>經費</h4><span class="pill ${({ red: 'bad', orange: 'warn', green: 'ok', blue: '', grey: 'mute' })[f.st[1]] || ''}">${f.st[0]}</span><button class="linkbtn" data-wtab="fin">經費明細 →</button></div>
          <p style="margin:0;font-size:14px"><b style="font-size:20px">${f.use == null ? '—' : Math.round(f.use * 100) + '%'}</b>　已核銷 ${money(f.paid)}／核定 ${money(f.grant)} 元</p>
          <div class="wkbar"><i style="width:${Math.min(100, (f.use || 0) * 100)}%"></i>${f.time != null ? `<s style="left:${f.time * 100}%"></s>` : ''}</div>
          <p class="hint" style="margin:0">${f.time != null ? `黑線＝時間進度 ${Math.round(f.time * 100)}%。` : ''}${f.orphan ? `<b style="color:#B42318">有 ${money(f.orphan)} 元核銷未對應編列項目。</b>` : '核銷都有對應的編列項目。'}</p></section>
        <section class="wkcard"><div class="wkch"><h4>行政備註</h4><span class="hint" style="margin:0">交接用，只有教學部看得到</span></div>
          <form id="wkAdm" class="wkadm"><label for="wkC">待聯繫對象</label><input id="wkC" maxlength="300" value="${esc(A.contact || '')}" placeholder="例如：計畫助理 ○○○，分機 1234" ${ro ? 'disabled' : ''}>
          <label for="wkN">重要備註</label><textarea id="wkN" rows="3" maxlength="3000" placeholder="例如：主持人 2 月出國，期中報告由共同主持人代為上傳" ${ro ? 'disabled' : ''}>${esc(A.note || '')}</textarea>
          ${ro ? '' : `<div class="row" style="justify-content:flex-end;gap:10px"><span class="hint" style="margin:0">${A.updated_at ? '最後更新 ' + when(A.updated_at) : ''}</span><button class="btn small">儲存備註</button></div>`}</form></section>
      </div>
      <div class="wkcol">
        <section class="wkcard"><div class="wkch"><h4>最近留言</h4>${UNREAD[code] ? `<span class="badge">${UNREAD[code]} 未讀</span>` : ''}<button class="linkbtn" data-wtab="chat">開啟留言 →</button></div>
          ${(msgs || []).length ? msgs.map(m => `<div class="msg ${m.author_role === 'staff' ? 'mine' : m.author_role === 'system' ? 'sys' : ''}" style="max-width:100%;margin-bottom:8px"><div class="mh"><b>${esc(m.author_role === 'system' ? '系統通知' : m.author_name || '')}</b><time>${when(m.created_at)}</time></div><div class="mb">${esc(String(m.body || '').replace(/\*\*/g, '').slice(0, 120))}${(m.attachments || []).length ? `（附件 ${m.attachments.length} 個）` : ''}</div></div>`).join('') : '<p class="muted" style="margin:0">還沒有留言。</p>'}</section>
        <section class="wkcard"><div class="wkch"><h4>通知紀錄</h4><button class="linkbtn" data-wtab="mail">全部 →</button></div>${wkMailList((mails || []).slice(0, 4))}</section>
        <section class="wkcard"><div class="wkch"><h4>操作紀錄</h4><button class="linkbtn" data-wtab="log">全部 →</button></div>${wkLogList(logs || [])}</section>
      </div></div>`;
    box.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => downloadFile(b.dataset.dl, b.dataset.name));
    const fm = $('#wkAdm');
    if (fm && !ro) fm.onsubmit = async (e) => {
      e.preventDefault();
      const row = { code, contact: $('#wkC').value.trim() || null, note: $('#wkN').value.trim() || null };
      const { error } = await sb.from('project_admin').upsert(row, { onConflict: 'code' });
      if (error) return toast(errText(error));
      ctx.adm = Object.assign({}, ctx.adm, row, { updated_at: new Date().toISOString() }); toast('已儲存行政備註');
    };
    return;
  }
  if (tab === 'app') {
    const { data: apps } = await sb.from('applications').select('*').eq('project_code', code).order('id', { ascending: false }).limit(1);
    const a = (apps || [])[0];
    if (!a) { box.innerHTML = `<p class="muted">這件計畫在新系統上線前核定，沒有線上申請紀錄。</p><dl class="kv"><dt>審查分數</dt><dd>${scoreText(p)}</dd></dl>`; return; }
    const { data: fs } = await sb.from('app_files').select('id,application_id,storage_path,file_name,size_bytes,uploaded_at,received_at,returned_at,return_note,deleted_at').eq('application_id', a.id).is('deleted_at', null).order('uploaded_at', { ascending: false });
    APPFILES = (APPFILES || []).filter(x => x.application_id !== a.id).concat(fs || []);
    const ar = a.admin_review || {};
    box.innerHTML = `<dl class="kv">
      <dt>申請案</dt><dd>#${a.id}・${esc(a.title)}</dd>
      <dt>送出</dt><dd>${when(a.submitted_at || a.created_at)}</dd>
      <dt>受理</dt><dd>${a.accepted_at ? when(a.accepted_at) : '—'}</dd>
      <dt>計畫書</dt><dd>${(fs || []).length ? fs.map(x => `<button class="linkbtn" data-dl="${esc(x.storage_path)}" data-name="${esc(x.file_name)}">${esc(x.file_name)}</button>`).join('、') : '—'}</dd>
      <dt>行政審查</dt><dd>${ar.result === 'pass' ? '<span class="pill ok">通過</span>' : ar.result === 'fix' ? '<span class="pill warn">補件</span>' : ar.result === 'fail' ? '<span class="pill bad">未通過</span>' : '—'}${ar.at ? '　' + when(ar.at) : ''}${ar.note ? `<br><span class="muted">${esc(ar.note)}</span>` : ''}</dd>
      <dt>審查分數</dt><dd>${scoreText(p)}</dd>
      <dt>核定</dt><dd>${a.decided_at ? when(a.decided_at) : '—'}${a.decision_note ? `<br><span class="muted">${esc(a.decision_note)}</span>` : ''}</dd>
    </dl><div class="row" style="margin-top:12px"><button class="btn small ghost" id="wkApp">開啟完整申請案</button><button class="btn small ghost" data-go-rev>查看委員分派與評分</button></div>`;
    box.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => downloadFile(b.dataset.dl, b.dataset.name));
    $('#wkApp').onclick = () => appDlg(a);
    box.querySelector('[data-go-rev]').onclick = () => show('rev');
    return;
  }
  if (tab === 'fin') {
    const f = finCalc(p);
    box.innerHTML = `<div class="wkks" style="margin:0 0 14px">
        <div class="wkk" style="background:#E6F0FA;border-color:#B9D3EC"><span><span class="wkl" style="color:#1F6FB0">核定</span><b>${money(f.grant)} 元</b></span></div>
        <div class="wkk" style="background:#F1F3F6;border-color:#D9E2EC"><span><span class="wkl" style="color:#52606D">編列合計</span><b>${money(f.plan)} 元</b><small>${f.items.length} 個項目</small></span></div>
        <div class="wkk" style="background:#E5F5F7;border-color:#B5DFE3"><span><span class="wkl" style="color:#0E7C86">已核銷</span><b>${money(f.paid)} 元</b><small>${f.claims.length} 筆</small></span></div>
        <div class="wkk" style="background:${f.remain < 0 ? '#FCE4E4' : '#E3F3EC'};border-color:${f.remain < 0 ? '#F2C4BE' : '#B4DCC9'}"><span><span class="wkl" style="color:${f.remain < 0 ? '#B42318' : '#1E7A55'}">剩餘</span><b>${money(f.remain)} 元</b><small>${f.st[0]}</small></span></div></div>
      ${f.orphan ? `<div class="banner warn">有 ${money(f.orphan)} 元的核銷，項目名稱不在編列中。請修正核銷項目，或在編列新增該項目。</div>` : ''}
      <div class="row"><button class="btn small" id="wkFin">${ro ? '查看編列與核銷明細' : '編列與核銷（新增、修改）'}</button></div>`;
    $('#wkFin').onclick = () => finDlg(code);
    return;
  }
  if (tab === 'files') { box.innerHTML = '<div id="flow"></div>'; return loadFlow(box, p, { only: 'files' }); }
  if (tab === 'pub') { box.innerHTML = '<div id="wkPub"></div>'; return pubEditor($('#wkPub'), code, p.detail?.pubs || [], canManage(), pubs => { p.detail = Object.assign({}, p.detail, { pubs }); }); }
  if (tab === 'chat') {
    box.innerHTML = '<div id="wkTh"></div>';
    return messageThread($('#wkTh'), code, { canPost: ME.role !== 'supervisor', onRead: () => { UNREAD[code] = 0; $$('#v-work .wknav [data-wtab="chat"] .badge').forEach(x => x.remove()); } });
  }
  if (tab === 'mail') { const { data } = await sb.rpc('mail_log_ref', { p_ref: 'projects:' + code }); box.innerHTML = wkMailList(data || [], true); return; }
  if (tab === 'log') {
    const { data } = await sb.from('audit_log').select('at,actor_name,action,detail').ilike('target', `%${code}%`).order('id', { ascending: false }).limit(200);
    box.innerHTML = wkLogList(data || [], true); return;
  }
  if (tab === 'data') {
    const o = ctx.o;
    box.innerHTML = `<dl class="kv">
      <dt>計畫名稱</dt><dd>${esc(p.name)}</dd><dt>主持人</dt><dd>${esc(p.pi_name || '')}（${esc(p.pi_emp || '')}）</dd>
      <dt>共同主持人</dt><dd>${(p.co_pi_emps || []).map(esc).join('、') || '—'}</dd><dt>執行單位</dt><dd>${esc(p.unit || '')}</dd>
      <dt>類別・主題</dt><dd>${esc(p.category || '—')}・${esc(p.theme || '—')}</dd><dt>核定金額</dt><dd>${money(p.budget)} 元</dd>
      <dt>執行期間</dt><dd>${esc(p.start_roc || '')} ～ ${esc(p.end_roc || '')}${p.ext ? `（展延 ${esc(p.ext)}）` : ''}</dd>
      <dt>目前期限</dt><dd>期中 ${esc(o.interim_due || '—')}・展延申請 ${esc(o.ext_due || '—')}・成果 ${esc(o.final_due || '—')}</dd>
      <dt>承辦人</dt><dd>${esc(staffName(p.case_officer))}</dd><dt>最後更新</dt><dd>${new Date(p.updated_at).toLocaleString('zh-TW')}</dd></dl>
      ${ro ? '' : '<div class="row" style="margin-top:12px"><button class="btn small" id="wkEdit">修改計畫資料、期限或承辦人</button><span class="hint" style="margin:0">修改期限需填原因，系統會在留言區通知主持人</span></div>'}`;
    if (!ro) $('#wkEdit').onclick = () => projDetail(code);
  }
}
function wkMailList(list, full) {
  if (!list.length) return '<p class="muted" style="margin:0">這個計畫還沒有寄過通知信。</p>';
  const ST = { sent: ['已寄出', 'ok'], queued: ['排隊中', ''], sending: ['寄送中', ''], held: ['暫存（未連結信箱）', 'warn'], failed: ['失敗', 'bad'], cancelled: ['已取消', 'mute'] };
  return `<ul class="wklist">${list.map(m => `<li><span class="pill ${(ST[m.status] || ['', ''])[1]}">${(ST[m.status] || [m.status])[0]}</span><span style="flex:1">${esc(m.subject || m.name || '')}${full ? `<br><span class="muted" style="font-size:12.5px">寄給 ${esc(m.to_name || '')} ${esc(m.to || '')}</span>` : ''}</span><span class="muted" style="font-size:12.5px;white-space:nowrap">${wkRoc(m.sent_at || m.at)}</span></li>`).join('')}</ul>`;
}
function wkLogList(list, full) {
  if (!list.length) return '<p class="muted" style="margin:0">沒有紀錄。</p>';
  const det = d => { if (!d) return ''; try { const s = typeof d === 'string' ? d : JSON.stringify(d); return s.length > 120 ? s.slice(0, 120) + '…' : s; } catch (_) { return ''; } };
  return `<ul class="wklist">${list.map(l => `<li><span class="muted" style="font-size:12.5px;white-space:nowrap;width:88px">${wkRoc(l.at)}</span><span style="flex:1"><b>${esc(l.actor_name || '系統')}</b>　${esc(l.action)}${full && l.detail ? `<br><span class="muted" style="font-size:12px;word-break:break-all">${esc(det(l.detail))}</span>` : ''}</span></li>`).join('')}</ul>`;
}
