/* 教學部後台：通知信（院內信箱寄出）
   ① 寄件信箱 ② 通知信清單（左 4）＋編輯器（右 6）③ 手動寄信 ④ 寄件紀錄 */
let MAIL = { ov: null, cur: null, tab: 'edit', dirty: false };
const MAIL_MODE = { auto: ['自動', 'ok'], sched: ['排程', 'blue'], manual: ['手動寄', 'warn'] };
const MAIL_STATUS = { held: ['暫存（信箱未連結）', 'mute'], queued: ['排隊中', 'blue'], sending: ['寄送中', 'blue'], sent: ['已寄出', 'ok'], failed: ['寄送失敗', 'bad'], cancelled: ['已取消', 'mute'] };
const APP_F = ['姓名', '計畫名稱', '申請編號', '員工代號', '計畫書截止', '系統網址', '年度'];
const PRJ_F = ['姓名', '計畫名稱', '計畫編號', '共同主持人', '開始日期', '結束日期', '系統網址'];
const MAIL_FIELDS = {
  edt: [...APP_F, '修改連結'], acc: APP_F, prop: APP_F, fix: [...APP_F, '補件說明', '補件期限'], afail: [...APP_F, '未通過原因'],
  inv: ['委員姓名', '件數', '截止日', '審查連結', '年度', '系統網址'], rem: ['委員姓名', '件數', '截止日', '年度', '系統網址'],
  res: [...APP_F, '計畫編號', '開始日期', '結束日期', '審查意見'], rej: [...APP_F, '審查意見'],
  ars: PRJ_F, bud: [...PRJ_F, '會計代號'], due: [...PRJ_F, '報告名稱', '到期日', '天數'], ovd: [...PRJ_F, '報告名稱', '到期日', '天數'],
  rcv: [...PRJ_F, '報告名稱', '檔案名稱'], msgpi: [...PRJ_F, '留言摘要'], msgstaff: [...PRJ_F, '留言者', '留言摘要'], wk: ['待收件', '待審展延', '逾期件數', '寄送失敗', '系統網址'], ann: ['姓名', '年度', '系統網址'],
};
const MANUAL_OK = ['acc', 'prop', 'fix', 'res', 'rej', 'rem', 'ars', 'bud', 'due', 'ovd', 'ann'];
const ANN_GROUPS = [['all', '歷年主持人與共同主持人'], ['applicants', '本年度申請人'], ['running', '執行中計畫主持人'], ['custom', '自行輸入信箱']];

/* ---------- 圖片：資料庫存 mail-img:路徑，編輯時換成暫時網址 ---------- */
async function mailSigned(paths) {
  if (!paths.length) return {};
  const { data } = await sb.storage.from('mail').createSignedUrls(paths, 3600);
  const m = {}; (data || []).forEach((x, i) => { if (x.signedUrl) m[paths[i]] = x.signedUrl; });
  return m;
}
async function mailToEditor(html) {
  const paths = [...new Set([...String(html).matchAll(/mail-img:((?:tpl|send)\/[A-Za-z0-9_./-]+)/g)].map(x => x[1]))];
  const urls = await mailSigned(paths);
  return String(html).replace(/<img([^>]*?)src="mail-img:([^"]+)"([^>]*)>/g, (m, a, p, b) => `<img${a}src="${esc(urls[p] || '')}" data-path="${esc(p)}"${b}>`);
}
const MAIL_TAGS = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'UL', 'OL', 'LI', 'A', 'IMG', 'SPAN', 'DIV', 'H3', 'H4', 'BLOCKQUOTE']);
function mailFromEditor(el) {
  const doc = new DOMParser().parseFromString('<div>' + el.innerHTML + '</div>', 'text/html');
  const walk = (n) => [...n.childNodes].forEach(c => {
    if (c.nodeType === 8) return c.remove();
    if (c.nodeType !== 1) return;
    if (!MAIL_TAGS.has(c.tagName)) { if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT'].includes(c.tagName)) return c.remove(); walk(c); c.replaceWith(...c.childNodes); return; }
    const keep = {};
    if (c.tagName === 'A' && /^(https?:|mailto:)/i.test(c.getAttribute('href') || '')) keep.href = c.getAttribute('href');
    if (c.tagName === 'IMG') { const p = c.getAttribute('data-path'); if (!p) return c.remove(); keep.src = 'mail-img:' + p; keep.alt = c.getAttribute('alt') || ''; keep.style = 'max-width:100%;border:1px solid #E4E9EE;border-radius:6px'; }
    [...c.attributes].forEach(a => c.removeAttribute(a.name));
    Object.entries(keep).forEach(([k, v]) => c.setAttribute(k, v));
    walk(c);
  });
  walk(doc.body.firstChild);
  return doc.body.firstChild.innerHTML.trim();
}
async function mailUpload(file, prefix) {
  if (!/^image\/(png|jpeg|gif)$|^application\/(pdf|msword|vnd\.)/.test(file.type)) throw new Error('只能上傳圖片（PNG、JPG）或 PDF、Word、Excel、PowerPoint 檔');
  if (file.size > 3 * 1024 * 1024) throw new Error('檔案超過 3 MB，請縮小後再上傳');
  const ext = (file.name.split('.').pop() || (file.type.split('/')[1] || 'png')).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'bin';
  const path = `${prefix}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await sb.storage.from('mail').upload(path, file, { contentType: file.type });
  if (error) throw new Error('上傳失敗：' + errText(error));
  return { path, name: file.name || ('截圖.' + ext), size: file.size };
}

/* ---------- 可重複使用的信件編輯器 ---------- */
function mailEditor(box, { subject, body, attachments, fields, prefix, onChange, onReady }) {
  box.innerHTML = `
    <label for="mSj">主旨</label><input id="mSj" class="msj" value="${esc(subject)}" maxlength="200">
    <div class="mtools" role="toolbar" aria-label="內文工具">
      <button type="button" data-cmd="bold" title="粗體"><b>B</b></button>
      <button type="button" data-cmd="insertUnorderedList" title="項目清單">・清單</button>
      <button type="button" data-cmd="link" title="加入連結">🔗 連結</button>
      <button type="button" data-cmd="img" title="插入圖片或截圖">🖼 圖片／截圖</button>
      <span class="hint" style="margin-left:auto">截圖可直接 Ctrl+V 貼進內文</span>
    </div>
    <div class="mbody" contenteditable="true" role="textbox" aria-multiline="true" aria-label="內文"></div>
    <div class="mfields"><span class="hint">插入欄位（寄出時自動換成每個人的資料）：</span>${fields.map(f => `<button type="button" class="chip" data-f="${esc(f)}">〔${esc(f)}〕</button>`).join('')}</div>
    <div class="matt"><b>附件</b> <span class="atts"></span> <label class="linkbtn" style="cursor:pointer">＋ 上傳檔案<input type="file" hidden accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg"></label></div>
    <input type="file" class="imgin" hidden accept="image/png,image/jpeg,image/gif">`;
  const sj = $('.msj', box), bd = $('.mbody', box), atts = [...(attachments || [])];
  let lastFocus = bd, range = null;
  mailToEditor(body).then(h => { bd.innerHTML = h; onReady && onReady(); });
  const changed = () => onChange && onChange();
  sj.oninput = changed; bd.oninput = changed;
  sj.onfocus = () => lastFocus = sj; bd.onfocus = () => lastFocus = bd;
  const saveRange = () => { const s = getSelection(); if (s.rangeCount && bd.contains(s.anchorNode)) range = s.getRangeAt(0).cloneRange(); };
  bd.addEventListener('keyup', saveRange); bd.addEventListener('mouseup', saveRange);
  const insertHtml = (h) => {
    bd.focus();
    if (range) { const s = getSelection(); s.removeAllRanges(); s.addRange(range); }
    document.execCommand('insertHTML', false, h); saveRange(); changed();
  };
  const addImg = async (file) => {
    try { const f = await mailUpload(file, prefix); const u = (await mailSigned([f.path]))[f.path]; insertHtml(`<img src="${esc(u)}" data-path="${esc(f.path)}" alt="${esc(f.name)}" style="max-width:100%">`); }
    catch (e) { toast(e.message); }
  };
  $$('.mtools button', box).forEach(b => b.onclick = () => {
    const c = b.dataset.cmd;
    if (c === 'img') return $('.imgin', box).click();
    if (c === 'link') { const u = prompt('連結網址（https://…）'); if (u && /^https?:\/\//.test(u)) { bd.focus(); if (range) { const s = getSelection(); s.removeAllRanges(); s.addRange(range); } document.execCommand('createLink', false, u); changed(); } return; }
    bd.focus(); document.execCommand(c); changed();
  });
  $('.imgin', box).onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) addImg(f); };
  bd.addEventListener('paste', (e) => {
    const img = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
    if (img) { e.preventDefault(); addImg(img.getAsFile()); return; }
    const t = e.clipboardData?.getData('text/plain');
    if (t != null) { e.preventDefault(); document.execCommand('insertText', false, t); }
  });
  $$('.chip', box).forEach(b => b.onclick = () => {
    const t = '〔' + b.dataset.f + '〕';
    if (lastFocus === sj) { const p = sj.selectionStart ?? sj.value.length; sj.value = sj.value.slice(0, p) + t + sj.value.slice(sj.selectionEnd ?? p); sj.focus(); changed(); }
    else insertHtml(esc(t));
  });
  const drawAtt = () => {
    $('.atts', box).innerHTML = atts.map((a, i) => `<span class="attf">📎 ${esc(a.name)} <small>${fileSize(a.size)}</small> <button type="button" class="linkbtn" data-rm="${i}" aria-label="移除 ${esc(a.name)}">移除</button></span>`).join('') || '<span class="muted">無</span>';
    $$('[data-rm]', box).forEach(b => b.onclick = () => { atts.splice(+b.dataset.rm, 1); drawAtt(); changed(); });
  };
  drawAtt();
  $('.matt input', box).onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { atts.push(await mailUpload(f, prefix)); drawAtt(); changed(); } catch (er) { toast(er.message); } };
  return {
    get: () => ({ subject: sj.value.trim(), body: mailFromEditor(bd), attachments: atts.map(a => ({ path: a.path, name: a.name, size: a.size })) }),
  };
}

// 寄出前檢查
function mailChecks(v, fields, extra = []) {
  const unknown = [...new Set([...(v.subject + v.body).matchAll(/〔([^〔〕]{1,20})〕/g)].map(m => m[1]).filter(f => !fields.includes(f) && !extra.includes(f)))];
  const att = v.attachments.reduce((n, a) => n + (a.size || 0), 0);
  const imgs = (v.body.match(/mail-img:/g) || []).length;
  return [
    [!!v.subject, v.subject ? '主旨已填寫' : '主旨還沒填'],
    [v.body.replace(/<[^>]+>/g, '').trim().length > 0 || imgs > 0, '內文已填寫'],
    [!unknown.length, unknown.length ? `有系統不認得的欄位：${unknown.map(f => '〔' + f + '〕').join('、')}（寄出時會原樣顯示）` : '欄位都能自動帶入'],
    [att <= 3 * 1024 * 1024, `附件 ${v.attachments.length} 個${att ? '・' + fileSize(att) : ''}${imgs ? `，內文圖片 ${imgs} 張` : ''}（合計需在 3 MB 內）`],
    [!!(MAIL.ov && MAIL.ov.linked), MAIL.ov && MAIL.ov.linked ? '院內信箱已連結' : '院內信箱尚未連結：信會先暫存，連結後再寄出'],
  ];
}

/* ---------- 分頁 ---------- */
async function loadMail() {
  const v = $('#v-mail');
  const q = new URLSearchParams((location.hash.split('?')[1] || ''));
  if (q.get('linked')) toast('院內信箱已連結，可以開始寄信了', 5000);
  if (q.get('error')) toast(q.get('error'), 8000);
  if (q.toString()) history.replaceState(null, '', '#mail');
  if (!MAIL.ov) v.innerHTML = '<div class="loading">載入中…</div>';
  const { data, error } = await sb.rpc('mail_overview');
  if (error) { v.innerHTML = `<div class="empty">${esc(errText(error))}</div>`; return; }
  MAIL.ov = data;
  const T = data.templates;
  if (!MAIL.cur || !T.find(t => t.key === MAIL.cur)) MAIL.cur = (T.find(t => t.key === 'ars') || T[0]).key;
  const groups = [...new Set(T.map(t => t.grp))];
  const st = data.linked ? (data.token_error ? ['bad', '授權有問題'] : ['ok', '已連結院內信箱']) : ['warn', '尚未連結'];
  v.innerHTML = `
    <section class="card mcard">
      <div class="mhead"><h2>① 寄件信箱</h2>
        <div class="msender"><b>${esc(data.sender || '103620@tool.caaumed.org.tw（尚未連結）')}</b> <span class="pill ${st[0]}">${st[1]}</span>
          <div class="hint">${data.linked ? `由 ${esc(data.linked_by)} 於 ${when(data.linked_at)} 連結。` : '請用 103620 院內帳號按「連結院內信箱」登入授權一次。'}換承辦人時，由新承辦人按「重新連結」用院內帳號登入即可。用戶端密碼約 2028 年底到期，到期前請到 Azure 重新建立並更新 Supabase 的 MS_CLIENT_SECRET。</div>
          ${data.token_error ? `<div class="banner bad" style="margin:8px 0 0">${esc(data.token_error)}</div>` : ''}</div>
        <div class="mstats">${[['今天已寄出', data.today, ''], ['排隊中', data.queued, ''], ['暫存未寄', data.held, data.held ? 'orange' : ''], ['寄送失敗', data.failed, data.failed ? 'red' : '']].map(([t, n, c]) => `<div class="stile ${c}"><b>${n}</b><span>${t}</span></div>`).join('')}</div>
        ${canManage() ? `<div class="macts">${data.held && data.linked ? `<button class="btn" id="mRel">寄出暫存的 ${data.held} 封</button>` : ''}
          <button class="btn ${data.linked ? 'ghost' : ''}" id="mLink">${data.linked ? '重新連結' : '連結院內信箱'}</button></div>` : ''}
      </div>
    </section>
    <div class="mgrid">
      <section class="card mlist"><div class="mhead2"><h2>② 通知信清單</h2><span class="hint">點一列，在右邊編輯</span></div>
        ${groups.map(g => `<div class="mgrp">${esc(g)}</div>${T.filter(t => t.grp === g).map(t => `
          <button class="mrow ${t.key === MAIL.cur ? 'on' : ''}" data-k="${t.key}" aria-current="${t.key === MAIL.cur}">
            <span class="l1"><b>${esc(t.name)}</b><span class="pill ${t.mode !== 'manual' && !t.auto_on ? 'mute' : MAIL_MODE[t.mode][1]}">${t.mode !== 'manual' && !t.auto_on ? '已關閉' : MAIL_MODE[t.mode][0]}</span>${t.edited ? '<span class="pill mute">已修改</span>' : ''}</span>
            <span class="l2">${esc(t.trigger)}・寄給 ${esc(t.to)}</span></button>`).join('')}`).join('')}
      </section>
      <section class="card medit" id="mEd"></section>
    </div>
    <section class="card mcard"><div class="mhead2"><h2>③ 手動寄信（公告）</h2></div>
      <p class="hint" style="margin:0 0 10px">例如 ${esc(data.sample['年度'])} 年度徵件公告。全院公告仍走院內正式管道，這裡寄給最可能申請的人。</p>
      ${canManage() ? '<button class="btn" id="mAnn">撰寫公告信</button>' : ''}</section>
    <section class="card mcard" id="mLog"></section>`;
  $$('.mrow', v).forEach(b => b.onclick = () => {
    if (MAIL.dirty && !confirm('這封信的修改還沒儲存，確定要切換嗎？')) return;
    MAIL.cur = b.dataset.k; MAIL.dirty = false; MAIL.tab = 'edit';
    $$('.mrow', v).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-current', String(x === b)); });
    drawMailEditor();
  });
  if ($('#mLink')) $('#mLink').onclick = mailLink;
  if ($('#mRel')) $('#mRel').onclick = async () => { const { data: n, error: e } = await sb.rpc('mail_release_held'); if (e) return toast(errText(e)); toast(`已排入 ${n} 封，會在 1 分鐘內寄出`); loadMail(); };
  if ($('#mAnn')) $('#mAnn').onclick = () => mailSendDlg(T.find(t => t.key === 'ann'));
  drawMailEditor();
  drawMailLog(false);
}

async function mailLink() {
  const { data, error } = await sb.functions.invoke('mail', { body: { action: 'auth_start' } });
  if (error || !data?.ok) {
    let m = data?.message; try { m = m || (await error.context.json()).message; } catch { /* 無 */ }
    return toast(m || '無法開始連結，請稍後再試', 6000);
  }
  location.href = data.url;
}

function drawMailEditor() {
  const t = MAIL.ov.templates.find(x => x.key === MAIL.cur), box = $('#mEd'), fields = MAIL_FIELDS[t.key] || [];
  const ro = !canManage();
  box.innerHTML = `
    <div class="mhead2"><h2>${esc(t.name)}</h2>
      <div class="seg" role="tablist"><button role="tab" data-tab="edit" aria-selected="${MAIL.tab === 'edit'}">編輯</button><button role="tab" data-tab="prev" aria-selected="${MAIL.tab === 'prev'}">預覽</button></div></div>
    <div class="mmeta"><span>寄件人</span><span>教學部 &lt;${esc(MAIL.ov.sender || '103620@tool.caaumed.org.tw')}&gt;</span>
      <span>收件人</span><span>${esc(t.to)}　<span class="muted">（${esc(t.trigger)}）</span></span>
      <span>設定</span><span class="row" style="gap:16px">
        ${t.mode !== 'manual' ? `<label class="chk"><input type="checkbox" id="mAuto" ${t.auto_on ? 'checked' : ''} ${ro ? 'disabled' : ''}><span>${t.mode === 'auto' ? '自動寄出' : '依排程自動寄出'}</span></label>` : ''}
        <label class="chk"><input type="checkbox" id="mCc" ${t.cc_staff ? 'checked' : ''} ${ro ? 'disabled' : ''}><span>副本給承辦人</span></label></span></div>
    <div id="mPane"></div>`;
  $$('.seg button', box).forEach(b => b.onclick = () => { if (MAIL.tab === b.dataset.tab) return; if (b.dataset.tab === 'prev') MAIL.draft = ED ? ED.get() : null; MAIL.tab = b.dataset.tab; drawMailEditor(); });
  let ED = null;
  const pane = $('#mPane', box);
  if (MAIL.tab === 'prev') {
    const d = MAIL.draft || t;
    pane.innerHTML = '<div class="loading">產生預覽…</div>';
    mailPreview(pane, d.subject, d.body, null, d.attachments, t.key);
    return;
  }
  const src = MAIL.draft || t; MAIL.draft = null;
  const wrap = document.createElement('div'); pane.appendChild(wrap);
  ED = mailEditor(wrap, { subject: src.subject, body: src.body, attachments: src.attachments, fields, prefix: 'tpl/' + t.key,
    onChange: () => { MAIL.dirty = true; drawChecks(); }, onReady: () => drawChecks() });
  const hint = document.createElement('p'); hint.className = 'hint'; hint.style.margin = '8px 0';
  hint.textContent = '這裡編輯的是「內文」。信件上方的狀態標籤與標題、資訊卡、按鈕和「接下來的流程」由系統依這封信的類型自動套用，按「預覽」可看到完整樣子。';
  pane.appendChild(hint);
  const chk = document.createElement('div'); chk.className = 'mchk'; pane.appendChild(chk);
  const drawChecks = () => { chk.innerHTML = '<b>寄出前檢查</b>' + mailChecks(ED.get(), fields).map(([ok, s]) => `<div class="${ok ? 'okc' : 'noc'}">${ok ? '✓' : '！'} ${esc(s)}</div>`).join(''); };
  const acts = document.createElement('div'); acts.className = 'acts'; pane.appendChild(acts);
  if (ro) { acts.innerHTML = '<span class="hint">主管為唯讀，無法修改或寄信。</span>'; $$('input,button', wrap).forEach(x => x.disabled = true); $('.mbody', wrap).contentEditable = 'false'; return; }
  acts.innerHTML = `<button class="btn ghost" id="mReset" style="margin-right:auto">還原預設文字</button>
    <button class="btn ghost" id="mTest">寄測試信給自己</button>
    ${MANUAL_OK.includes(t.key) ? '<button class="btn ghost" id="mSend">選收件人寄出…</button>' : ''}
    <button class="btn" id="mSave">儲存</button>`;
  const save = async (quiet) => {
    const g = ED.get();
    const { error } = await sb.rpc('mail_template_save', { p: { key: t.key, subject: g.subject, body: g.body, attachments: g.attachments,
      auto_on: $('#mAuto') ? $('#mAuto').checked : null, cc_staff: $('#mCc').checked } });
    if (error) { toast(errText(error)); return false; }
    Object.assign(t, g, { auto_on: $('#mAuto') ? $('#mAuto').checked : t.auto_on, cc_staff: $('#mCc').checked, edited: true });
    MAIL.dirty = false; if (!quiet) { toast('已儲存'); loadMail(); }
    return true;
  };
  $('#mSave').onclick = () => save(false);
  if ($('#mAuto')) $('#mAuto').onchange = () => save(false);
  $('#mCc').onchange = () => { MAIL.dirty = true; };
  $('#mReset').onclick = async () => { if (!confirm('還原成系統預設的主旨與內文？（附件會一併清除）')) return; const { error } = await sb.rpc('mail_template_reset', { p_key: t.key }); if (error) return toast(errText(error)); MAIL.dirty = false; toast('已還原'); loadMail(); };
  $('#mTest').onclick = async () => {
    const g = ED.get();
    const to = MAIL.ov.linked ? (prompt('測試信寄到哪個信箱？（以示意資料帶入欄位）', MAIL.ov.sender) || '').trim() : '';
    if (MAIL.ov.linked && !to) return;
    const { error } = await sb.rpc('mail_test', { p_key: t.key, p_subject: g.subject, p_body: g.body, p_to: to, p_attach: g.attachments });
    if (error) return toast(errText(error));
    toast('測試信已排入，約 1 分鐘內寄到 ' + to); setTimeout(() => drawMailLog(false), 4000);
  };
  if ($('#mSend')) $('#mSend').onclick = async () => { if (MAIL.dirty && !(await save(true))) return; mailSendDlg(Object.assign({}, t, ED.get())); };
}

// 預覽框：不執行任何程式（sandbox 不含 allow-scripts），只為了量高度讓整封信完整顯示
function mailFrame(f, html) {
  f.onload = () => { try { const h = f.contentDocument.documentElement.scrollHeight; f.style.height = Math.max(360, h + 8) + 'px'; } catch { f.style.height = '1200px'; } };
  f.srcdoc = html;
}
async function mailPreview(box, subject, body, vars, attachments, key) {
  const { data, error } = await sb.rpc('mail_preview', { p_subject: subject, p_body: body, p_vars: vars || null, p_key: key || null });
  if (error) { box.innerHTML = `<div class="empty">${esc(errText(error))}</div>`; return; }
  const html = await mailToEditor(data.html);
  box.innerHTML = `<div class="mprevh"><b>主旨：</b>${esc(data.subject)}${(attachments || []).length ? `<br><b>附件：</b>${attachments.map(a => '📎 ' + esc(a.name)).join('　')}` : ''}</div>
    <iframe class="mframe" sandbox="allow-same-origin allow-popups" title="信件預覽"></iframe><p class="hint">〔　〕欄位以示意資料帶入；實際寄出時換成每位收件人的資料。</p>`;
  mailFrame($('iframe', box), html);
}

/* ---------- 選收件人寄出 ---------- */
async function mailSendDlg(t) {
  const isAnn = t.key === 'ann', fields = MAIL_FIELDS[t.key] || [], perPerson = ['ars', 'bud'].includes(t.key);
  const d = openDialog(`<h3>寄出：${esc(t.name)}</h3>
    ${isAnn ? `<label for="sg">寄給</label><select id="sg">${ANN_GROUPS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select>` : ''}
    ${perPerson ? '<div class="banner info" style="margin:8px 0">每位主持人的系統畫面不同，建議<b>一次寄一位</b>：勾選這位主持人，再把內文裡的示意圖換成他的畫面截圖（點圖片按 Delete，再按 Ctrl+V 貼上）。</div>' : ''}
    <div id="sTo"><div class="loading">讀取收件人…</div></div>
    <details class="sedit"><summary>這次的主旨與內文（可直接修改、貼截圖，不影響模板）</summary><div id="sEd"></div></details>
    <div id="sEx"></div>
    <div id="sPrev"></div>
    <div class="err" id="sE" role="alert"></div>
    <div class="acts"><button class="btn ghost" id="sX">取消</button><button class="btn ghost" id="sPv">預覽第一位</button><button class="btn" id="sGo">寄出</button></div>`, { wide: true });
  $('#sX', d).onclick = d.close;
  const ED = mailEditor($('#sEd', d), { subject: t.subject, body: t.body, attachments: t.attachments, fields, prefix: 'send', onChange: () => drawExtra() });
  if (['ars', 'bud'].includes(t.key)) $('.sedit', d).open = true;
  let list = [];
  const drawExtra = () => {
    const g = ED.get();
    const need = [...new Set([...(g.subject + g.body).matchAll(/〔([^〔〕]{1,20})〕/g)].map(m => m[1]))]
      .filter(f => !(list[0] && list[0].vars && f in list[0].vars) && !(isAnn && ['姓名', '系統網址', '年度'].includes(f)));
    const old = Object.fromEntries($$('#sEx input', d).map(i => [i.dataset.f, i.value]));
    $('#sEx', d).innerHTML = need.length ? `<div class="sex"><b>本次要填的欄位</b>（每位收件人都會帶入同樣內容）${need.map(f => `<label>〔${esc(f)}〕<input data-f="${esc(f)}" value="${esc(old[f] || '')}"></label>`).join('')}</div>` : '';
  };
  const load = async () => {
    const grp = isAnn ? $('#sg', d).value : null;
    if (grp === 'custom') {
      list = [];
      $('#sTo', d).innerHTML = `<label for="sMails">收件信箱（一行一個，或用逗號分隔）</label><textarea id="sMails" rows="4" placeholder="ooo@tool.caaumed.org.tw"></textarea>`;
      drawExtra(); return;
    }
    $('#sTo', d).innerHTML = '<div class="loading">讀取收件人…</div>';
    const { data, error } = await sb.rpc('mail_targets', { p_key: t.key, p_group: grp });
    if (error) { $('#sTo', d).innerHTML = `<div class="empty">${esc(errText(error))}</div>`; return; }
    list = data || [];
    const noMail = list.filter(x => !x.to);
    $('#sTo', d).innerHTML = list.length ? `
      <div class="row" style="justify-content:space-between;margin:8px 0 4px"><b>收件人（${list.length - noMail.length} 位有信箱）</b>
        <span><button type="button" class="linkbtn" id="sAll">全選</button>　<button type="button" class="linkbtn" id="sNone">全不選</button>　<button type="button" class="linkbtn" id="sNew">只選沒寄過的</button></span></div>
      <div class="slist">${list.map((x, i) => `<label class="srow ${x.to ? '' : 'dis'}"><input type="checkbox" data-i="${i}" ${x.to && !x.sent && list.length <= 30 && !perPerson ? 'checked' : ''} ${x.to ? '' : 'disabled'}>
        <span><b>${esc(x.label)}</b><br><small>${x.to ? esc(x.name + '・' + x.to) : '沒有信箱，請另外通知'}${x.sent ? `・<span style="color:#8A4100">已寄過（${when(x.sent)}）</span>` : ''}</small></span></label>`).join('')}</div>
      ${noMail.length ? `<p class="hint">${noMail.length} 位沒有信箱，已列在清單中，方便您另外通知。</p>` : ''}`
      : '<div class="empty">目前沒有符合的收件人</div>';
    const set = (fn) => $$('.slist input:not([disabled])', d).forEach(c => c.checked = fn(list[+c.dataset.i]));
    if ($('#sAll', d)) { $('#sAll', d).onclick = () => set(() => true); $('#sNone', d).onclick = () => set(() => false); $('#sNew', d).onclick = () => set(x => !x.sent); }
    drawExtra();
  };
  if (isAnn) $('#sg', d).onchange = load;
  await load();
  const extra = () => Object.fromEntries($$('#sEx input', d).map(i => [i.dataset.f, i.value.trim()]));
  const picked = () => $$('.slist input:checked', d).map(c => list[+c.dataset.i]);
  $('#sPv', d).onclick = () => { const g = ED.get(), p = picked()[0]; mailPreview($('#sPrev', d), g.subject, g.body, Object.assign({}, p ? p.vars : {}, extra()), g.attachments, t.key); };
  $('#sGo', d).onclick = async () => {
    const g = ED.get(), ex = extra(), refs = picked().map(x => x.ref);
    const emails = $('#sMails', d) ? $('#sMails', d).value.split(/[\s,;，、]+/).map(s => s.trim()).filter(Boolean) : [];
    const bad = mailChecks(g, fields, Object.keys(ex)).filter(([ok]) => !ok).map(([, s]) => s).filter(s => !s.startsWith('院內信箱'));
    if (bad.length) { $('#sE', d).textContent = bad.join('；'); return; }
    if (Object.values(ex).some(x => !x)) { $('#sE', d).textContent = '請填寫「本次要填的欄位」'; return; }
    const n = refs.length + emails.length;
    if (!n) { $('#sE', d).textContent = '請至少選一位收件人'; return; }
    if (!confirm(`確定寄出 ${n} 封「${g.subject}」？`)) return;
    $('#sGo', d).disabled = true;
    const { data, error } = await sb.rpc('mail_send', { p_key: t.key, p_subject: g.subject, p_body: g.body, p_refs: refs, p_group: isAnn ? $('#sg', d).value : null,
      p_extra: ex, p_attach: g.attachments, p_emails: emails.length ? emails : null });
    $('#sGo', d).disabled = false;
    if (error) { $('#sE', d).textContent = errText(error); return; }
    d.close();
    toast(data.held ? `已暫存 ${data.queued} 封：院內信箱連結後會一次寄出` : `已排入 ${data.queued} 封，1 分鐘內陸續寄出${data.skipped ? `（${data.skipped} 封信箱有誤未寄）` : ''}`, 5000);
    loadMail();
  };
}

/* ---------- 寄件紀錄 ---------- */
async function drawMailLog(failedOnly) {
  const box = $('#mLog'); if (!box) return;
  const { data, error } = await sb.rpc('mail_log', { p_failed: failedOnly, p_limit: 200 });
  if (error) { box.innerHTML = `<div class="empty">${esc(errText(error))}</div>`; return; }
  const rows = data || [];
  box.innerHTML = `<div class="mhead2"><h2>④ 寄件紀錄</h2><span style="flex:1"></span>
      <label class="chk"><input type="checkbox" id="lgF" ${failedOnly ? 'checked' : ''}><span>只看失敗</span></label>
      <button class="btn small ghost" id="lgX">匯出</button></div>
    <div class="tw"><table><thead><tr><th style="width:130px">時間</th><th>收件人</th><th>主旨</th><th style="width:170px">狀態</th><th style="width:120px"></th></tr></thead><tbody>
    ${rows.map(r => `<tr><td class="muted">${when(r.sent_at || r.at)}</td><td>${esc(r.to_name ? r.to_name + '・' : '')}${esc(r.to)}</td>
      <td>${r.test ? '<span class="pill mute">測試</span> ' : ''}${esc(r.subject)}<br><small class="muted">${esc(r.name || r.tpl)}・${esc(r.by)}</small></td>
      <td><span class="pill ${MAIL_STATUS[r.status][1]}">${MAIL_STATUS[r.status][0]}</span>${r.error ? `<br><small style="color:#B42318">${esc(r.error)}</small>` : ''}</td>
      <td><button class="linkbtn" data-see="${r.id}">看信</button>${canManage() && ['failed', 'cancelled'].includes(r.status) ? ` <button class="linkbtn" data-re="${r.id}">重寄</button>` : ''}${canManage() && ['held', 'queued', 'failed'].includes(r.status) ? ` <button class="linkbtn" data-cx="${r.id}">取消</button>` : ''}</td></tr>`).join('')
      || '<tr><td colspan="5" class="empty">還沒有寄件紀錄</td></tr>'}</tbody></table></div>`;
  $('#lgF').onchange = (e) => drawMailLog(e.target.checked);
  $('#lgX').onclick = () => {
    const csv = [['時間', '收件人', '信箱', '主旨', '通知信', '狀態', '錯誤'], ...rows.map(r => [when(r.sent_at || r.at), r.to_name, r.to, r.subject, r.name, MAIL_STATUS[r.status][0], r.error])]
      .map(a => a.map(x => '"' + String(x ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
    saveBlob(new Blob(['\ufeff' + csv], { type: 'text/csv' }), `通知信寄件紀錄_${stamp()}.csv`);
  };
  $$('[data-re]', box).forEach(b => b.onclick = async () => { const { error: e } = await sb.rpc('mail_retry', { p_id: +b.dataset.re }); if (e) return toast(errText(e)); toast('已重新排入'); drawMailLog(failedOnly); });
  $$('[data-cx]', box).forEach(b => b.onclick = async () => { if (!confirm('取消寄出這封信？')) return; const { error: e } = await sb.rpc('mail_cancel', { p_id: +b.dataset.cx }); if (e) return toast(errText(e)); drawMailLog(failedOnly); });
  $$('[data-see]', box).forEach(b => b.onclick = async () => {
    const { data: h, error: e } = await sb.rpc('mail_log_html', { p_id: +b.dataset.see });
    if (e || !h) return toast(e ? errText(e) : '無法顯示');
    const d = openDialog(`<h3>寄出的信</h3><iframe class="mframe" sandbox="allow-same-origin allow-popups" title="寄出的信"></iframe><div class="acts"><button class="btn" id="x">關閉</button></div>`, { wide: true });
    mailFrame($('iframe', d), await mailToEditor(h)); $('#x', d).onclick = d.close;
  });
}
