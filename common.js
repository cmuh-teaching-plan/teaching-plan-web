/* 全院教學改進計畫系統（新版）共用程式
   連線設定：Supabase 專案網址與「可公開金鑰」（publishable key，本來就設計成放在網頁上，資料安全由資料庫權限規則保護） */
const TPQ = {
  url: 'https://tgjbjadctjxbqqttxizr.supabase.co',
  key: 'sb_publishable_AHEQc0G1aX_zECBJjERLfg_mroDQRWp',
  domain: { staff: 'staff.tpq.local', pi: 'pi.tpq.local' },
};
const sb = supabase.createClient(TPQ.url, TPQ.key, { auth: { persistSession: true, storageKey: 'tpq-auth' } });

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const loginEmail = (kind, emp) => `${String(emp).trim().toLowerCase()}@${TPQ.domain[kind]}`;
const ROLE_NAME = { sysadmin: '系統管理者', officer: '承辦人', supervisor: '主管' };

function toast(msg, ms = 3200) {
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
}

// 把資料庫或登入服務的錯誤轉成看得懂的中文
function errText(e) {
  const m = (e && (e.message || e.error_description || e.error)) || String(e || '');
  if (/Invalid login credentials/i.test(m)) return '員工代號或密碼錯誤';
  if (/Email not confirmed/i.test(m)) return '帳號尚未啟用，請洽教學部';
  if (/rate limit|too many/i.test(m)) return '嘗試次數過多，請稍後再試';
  if (/row-level security|permission denied/i.test(m)) return '權限不足';
  if (/Failed to fetch|NetworkError/i.test(m)) return '無法連線，請確認網路後再試';
  if (/check constraint.*start_before_end/i.test(m)) return '執行起日不可晚於執行迄日';
  if (/check constraint/i.test(m)) return '日期格式錯誤，請用 民國年/月/日（例：115/2/1），且必須是真實存在的日期';
  return m.replace(/^.*?ERROR:\s*/, '') || '發生錯誤，請稍後再試';
}

// 目前登入者：{ kind: 'staff'|'pi', emp, name, role? } 或 null
async function whoAmI() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;
  const { data: staff } = await sb.from('staff').select('emp,name,role,active').eq('user_id', session.user.id).maybeSingle();
  if (staff && staff.active) return { kind: 'staff', emp: staff.emp, name: staff.name, role: staff.role, user: session.user };
  const { data: pi } = await sb.from('pi_roster').select('emp,name,active,notify_mail').eq('user_id', session.user.id).maybeSingle();
  if (pi && pi.active) return { kind: 'pi', emp: pi.emp, name: pi.name, notify_mail: pi.notify_mail, user: session.user };
  return { kind: 'none', user: session.user };
}

async function logout() { await sb.auth.signOut(); location.href = 'login.html'; }

function openDialog(html, { wide = false } = {}) {
  const d = document.createElement('div');
  d.className = 'dlg';
  d.innerHTML = `<div class="box${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  const prev = document.activeElement;
  d.close = () => { d.remove(); prev && prev.focus && prev.focus(); };
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('keydown', (e) => { if (e.key === 'Escape') d.close(); });
  document.body.appendChild(d);
  const f = d.querySelector('input,select,textarea,button'); f && f.focus();
  return d;
}

// 民國日期 → Date；計算剩餘天數
function rocDate(s) {
  const m = /^(\d{2,3})\/(\d{1,2})\/(\d{1,2})$/.exec(s || ''); if (!m) return null;
  return new Date(+m[1] + 1911, +m[2] - 1, +m[3]);
}
function daysLeft(s) {
  const d = rocDate(s); if (!d) return null;
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.round((d - t) / 86400000);
}
const done = (v) => v === true || (v && typeof v === 'object');
const money = (n) => (n == null ? '—' : Number(n).toLocaleString('zh-TW'));
