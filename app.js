'use strict';
/* Minhas Finanças — PWA offline-first. Banco local: IndexedDB. Sync: Supabase (REST). */

// ---------- utilitários ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = n => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n || 0);
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const lastDay = (y, m) => new Date(y, m, 0).getDate(); // m = 1..12
const sum = (arr, f = x => x) => arr.reduce((s, x) => s + (+f(x) || 0), 0);
function addMonths(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(y, m - 1 + n, 1);
  t.setDate(Math.min(d, new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()));
  return ymd(t);
}
function shiftMonth(k, n) { const [y, m] = k.split('-').map(Number); const t = new Date(y, m - 1 + n, 1); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}`; }
function monthLabel(k) { const [y, m] = k.split('-').map(Number); const s = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1); }
function monthName(k) { const [y, m] = k.split('-').map(Number); const s = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long' }); return s[0].toUpperCase() + s.slice(1); }
const MON = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const WEEK = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
function dayLabel(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' }); }
const dmy = s => s.split('-').reverse().slice(0, 2).join('/');
function diffDays(a, b) { const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number); return Math.round((Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / 86400000); }
function addPeriod(s, period, i) {
  if (!i) return s; const [y, m, d] = s.split('-').map(Number);
  switch (period) {
    case 'daily': return ymd(new Date(y, m - 1, d + i));
    case 'weekly': return ymd(new Date(y, m - 1, d + 7 * i));
    case 'biweekly': return ymd(new Date(y, m - 1, d + 14 * i));
    case 'bimonthly': return addMonths(s, 2 * i);
    case 'quarterly': return addMonths(s, 3 * i);
    case 'semiannual': return addMonths(s, 6 * i);
    case 'yearly': return addMonths(s, 12 * i);
    default: return addMonths(s, i);
  }
}
const PERIODS = { daily: 'Diário', weekly: 'Semanal', biweekly: 'Quinzenal', monthly: 'Mensal', bimonthly: 'Bimestral', quarterly: 'Trimestral', semiannual: 'Semestral', yearly: 'Anual' };

// dinheiro: aceita "1.234,56", "1234,56", "1.234" (= 1234) e "12.5"
function parseMoney(v) {
  let s = String(v || '').trim().replace(/[R$\s]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = parseFloat(s); return isNaN(n) ? 0 : Math.round(n * 100) / 100;
}
const fmtInput = n => (n ? Number(n).toLocaleString('pt-BR', { minimumFractionDigits: Number.isInteger(+n) ? 0 : 2, maximumFractionDigits: 2 }) : '');
const fmtK = n => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.', ',') + 'k' : String(Math.round(n)));
// máscara de milhar enquanto digita (mantém o cursor no lugar)
function maskMoney(el, typed) {
  let raw = el.value; if (typed === '.' && !raw.includes(',') && raw.endsWith('.')) raw = raw.slice(0, -1) + ',';
  const pos = el.selectionStart ?? raw.length;
  const before = raw.slice(0, pos).replace(/[^\d,]/g, '').length;
  let v = raw.replace(/[^\d,]/g, ''); const i = v.indexOf(',');
  let int = i < 0 ? v : v.slice(0, i); const dec = i < 0 ? null : v.slice(i + 1).replace(/,/g, '').slice(0, 2);
  int = int.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const out = dec === null ? int : int + ',' + dec; el.value = out;
  let n = 0, p = 0; while (p < out.length && n < before) { if (/[\d,]/.test(out[p])) n++; p++; }
  try { el.setSelectionRange(p, p); } catch { }
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 2800); }

// ---------- banco local (IndexedDB) ----------
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('financas', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('records', { keyPath: 'id' }); r.result.createObjectStore('meta', { keyPath: 'k' }); };
      r.onsuccess = () => { DB.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = DB.db.transaction(store, mode); const out = fn(t.objectStore(store));
      t.oncomplete = () => res(out && out.result !== undefined ? out.result : undefined); t.onerror = () => rej(t.error);
    });
  },
  all() { return DB.tx('records', 'readonly', s => s.getAll()); },
  put(rec) { return DB.tx('records', 'readwrite', s => s.put(rec)); },
  async getMeta(k) { const r = await DB.tx('meta', 'readonly', s => s.get(k)); return r ? r.v : undefined; },
  setMeta(k, v) { return DB.tx('meta', 'readwrite', s => s.put({ k, v })); },
  clear() { return Promise.all([DB.tx('records', 'readwrite', s => s.clear()), DB.tx('meta', 'readwrite', s => s.clear())]); },
};

// ---------- registros em memória (espelho do IndexedDB) ----------
const R = new Map(); // id -> {id, store, data, updated_at, deleted, dirty}
function save(store, data, id) {
  id = id || uid();
  const rec = { id, store, data, updated_at: new Date().toISOString(), deleted: false, dirty: 1 };
  R.set(id, rec); DB.put(rec); queueSync(); return id;
}
function del(id) {
  const r = R.get(id); if (!r) return;
  r.deleted = true; r.dirty = 1; r.updated_at = new Date().toISOString(); DB.put(r); queueSync();
}
const list = store => [...R.values()].filter(r => r.store === store && !r.deleted).map(r => ({ id: r.id, ...r.data }));
const getRec = id => { const r = R.get(id); return r && !r.deleted ? { id: r.id, ...r.data } : null; };
const strip = o => { const { id, ...d } = o; return d; };

// ---------- dados padrão (ids fixos + data epoch => nunca sobrescrevem dados reais) ----------
const PALETTE = ['#e8590c', '#2f9e44', '#1c7ed6', '#9c36b5', '#e03131', '#0c8599', '#f08c00', '#d6336c', '#5c7cfa', '#66a80f', '#868e96', '#099268'];
const DEFAULT_CATS = [
  ['alimentacao', 'Alimentação', '🍽️', 'expense'], ['mercado', 'Mercado', '🛒', 'expense'], ['transporte', 'Transporte', '🚗', 'expense'],
  ['moradia', 'Moradia', '🏠', 'expense'], ['saude', 'Saúde', '💊', 'expense'], ['educacao', 'Educação', '📚', 'expense'],
  ['lazer', 'Lazer', '🎮', 'expense'], ['compras', 'Compras', '🛍️', 'expense'], ['contas', 'Contas e serviços', '💡', 'expense'],
  ['assinaturas', 'Assinaturas', '📺', 'expense'], ['viagem', 'Viagem', '✈️', 'expense'], ['outros', 'Outros', '📦', 'expense'],
  ['salario', 'Salário', '💼', 'income'], ['freelance', 'Freelance', '💻', 'income'], ['investimentos', 'Investimentos', '📈', 'income'],
  ['presentes', 'Presentes', '🎁', 'income'], ['outras-receitas', 'Outras receitas', '💰', 'income'],
];
async function seedDefaults() {
  if (await DB.getMeta('seeded')) return;
  const epoch = '1970-01-01T00:00:00.000Z';
  DEFAULT_CATS.forEach(([slug, name, icon, kind], i) => {
    const rec = { id: 'cat-' + slug, store: 'categories', data: { name, icon, kind, color: PALETTE[i % PALETTE.length] }, updated_at: epoch, deleted: false, dirty: 1 };
    if (!R.has(rec.id)) { R.set(rec.id, rec); DB.put(rec); }
  });
  const acc = { id: 'acc-carteira', store: 'accounts', data: { name: 'Carteira', type: 'wallet', initial: 0, color: '#2f9e44', archived: false, inHome: true }, updated_at: epoch, deleted: false, dirty: 1 };
  if (!R.has(acc.id)) { R.set(acc.id, acc); DB.put(acc); }
  await DB.setMeta('seeded', 1);
}

// ---------- cálculos ----------
const ACC_TYPES = { wallet: 'Carteira', bank: 'Conta bancária', savings: 'Poupança / Investimento', card: 'Cartão de crédito' };
const BRANDS = ['Visa', 'Mastercard', 'Elo', 'American Express', 'Hipercard', 'Outra'];
const accounts = () => list('accounts').sort((a, b) => a.name.localeCompare(b.name));
const inHome = a => !a.archived && a.type !== 'card' && a.inHome !== false;
const cats = kind => list('categories').filter(c => !kind || c.kind === kind).sort((a, b) => a.name.localeCompare(b.name));
const txs = () => list('transactions');
function balances() {
  const b = {}; accounts().forEach(a => b[a.id] = Number(a.initial) || 0);
  txs().forEach(t => {
    if (!isDone(t)) return; const v = Number(t.amount) || 0;
    if (t.type === 'expense' && t.accountId in b) b[t.accountId] -= v;
    else if (t.type === 'income' && t.accountId in b) b[t.accountId] += v;
    else if (t.type === 'transfer') { if (t.accountId in b) b[t.accountId] -= v; if (t.toAccountId in b) b[t.toAccountId] += v; }
  });
  return b;
}
const totalHome = () => { const b = balances(); return sum(accounts().filter(inHome), a => b[a.id]); };
// saldo atual + tudo que está pendente até o fim do mês k (receitas somam, despesas subtraem)
function forecastEnd(k) {
  const end = k + '-31'; let v = totalHome();
  txs().forEach(t => {
    if (isDone(t) || t.date > end) return; const x = +t.amount; const a = getRec(t.accountId), bb = getRec(t.toAccountId);
    const ain = a && inHome(a), bin = bb && inHome(bb);
    if (t.type === 'income') { if (ain) v += x; } else if (t.type === 'expense') { if (ain) v -= x; }
    else if (t.type === 'transfer') { if (ain && !bin) v -= x; if (!ain && bin) v += x; }
  });
  cardAccounts().forEach(a => {
    const cur = invKeyOf(a, today());
    for (let i = -12; i <= 12; i++) { const inv = invoice(a, shiftMonth(cur, i)); if (inv.due && inv.due <= end && inv.remaining > 0.005) v -= inv.remaining; }
  });
  return v;
}
const prefs = () => getRec('set-main') || {};
const byInvoice = () => prefs().byInvoice === true;
// data "efetiva": com a opção ligada, compra no cartão conta no mês de vencimento da fatura
function effDate(t) {
  if (t.type !== 'expense' || !byInvoice()) return t.date;
  const a = getRec(t.accountId); if (!a || a.type !== 'card' || !a.closingDay) return t.date;
  const key = invKeyTx(a, t); return dueDate(a, key) || closeDate(a, key);
}
const monthTxs = k => txs().filter(t => t.date && effDate(t).startsWith(k));
function monthSums(k) {
  const m = monthTxs(k); const inc = m.filter(t => t.type === 'income'), exp = m.filter(t => t.type === 'expense');
  return { inc: sum(inc, t => t.amount), exp: sum(exp, t => t.amount), incPaid: sum(inc.filter(isDone), t => t.amount), expPaid: sum(exp.filter(isDone), t => t.amount), get bal() { return this.inc - this.exp; } };
}
function spentByCat(k) {
  const m = {}; monthTxs(k).filter(t => t.type === 'expense').forEach(t => { const c = t.categoryId || '_'; m[c] = (m[c] || 0) + +t.amount; }); return m;
}

// ---------- cartão de crédito: faturas ----------
const invKeyOf = (a, s) => { const cd = +a.closingDay || 31; const [y, m, d] = s.split('-').map(Number); return d > cd ? shiftMonth(`${y}-${pad(m)}`, 1) : `${y}-${pad(m)}`; };
function closeDate(a, key) { const [y, m] = key.split('-').map(Number); return `${key}-${pad(Math.min(+a.closingDay || 31, lastDay(y, m)))}`; }
function dueDate(a, key) {
  const dd = +a.dueDay || 0; if (!dd) return null; const k = dd <= (+a.closingDay || 31) ? shiftMonth(key, 1) : key; const [y, m] = k.split('-').map(Number);
  return `${k}-${pad(Math.min(dd, lastDay(y, m)))}`;
}
function invoice(a, key) {
  const all = txs(); const cl = closeDate(a, key), nx = closeDate(a, shiftMonth(key, 1));
  const total = sum(all.filter(t => t.accountId === a.id && t.type === 'expense' && invKeyTx(a, t) === key), t => t.amount)
    - sum(all.filter(t => t.accountId === a.id && t.type === 'income' && invKeyTx(a, t) === key), t => t.amount);
  const paid = sum(all.filter(t => t.type === 'transfer' && t.toAccountId === a.id && t.date > cl && t.date <= nx), t => t.amount);
  return { key, total, paid, remaining: Math.max(0, total - paid), close: cl, due: dueDate(a, key) };
}
// fatura é nomeada pelo mês em que vence (sem vencimento definido, pelo mês de fechamento)
const invDueKey = (a, key) => { const d = dueDate(a, key); return d ? d.slice(0, 7) : key; };
const invName = (a, key) => monthName(invDueKey(a, key));
const invMon = (a, key) => MON[+invDueKey(a, key).slice(5, 7) - 1];
// fatura mais urgente: a mais antiga já fechada e ainda não paga; senão a atual
function urgentKey(a) {
  const t0 = today(), cur = invKeyOf(a, t0);
  for (let i = -12; i < 0; i++) { const inv = invoice(a, shiftMonth(cur, i)); if (inv.close <= t0 && inv.total > 0.005 && inv.remaining > 0.005) return inv.key; }
  return cur;
}
const cardAccounts = () => accounts().filter(a => a.type === 'card' && !a.archived);
// compra no cartão não tem "pago/pendente": quem fica pendente é a fatura
function isCardExp(t) { if (t.type !== 'expense') return false; const a = getRec(t.accountId); return !!a && a.type === 'card'; }
// "realizado": compra no cartão conta quando a data chega; as demais dependem do marcador de pago
function isDone(t) { return isCardExp(t) ? t.date <= today() : !!t.paid; }
// fatura da compra: parcelas guardam a fatura exata (evita erro de fim de mês)
const invKeyTx = (a, t) => (t.invKey && t.accountId === a.id ? t.invKey : invKeyOf(a, t.date));

// ---------- alertas (só dentro do app) ----------
function alerts() {
  const t0 = today(), out = [];
  txs().filter(t => !t.paid && t.type !== 'transfer' && !isCardExp(t)).forEach(t => {
    const d = diffDays(t.date, t0); const rem = t.remind;
    if (d < 0) out.push({ kind: 'tx', t, d, label: `${t.type === 'income' ? 'Receita atrasada' : 'Atrasada'} há ${-d} dia${d === -1 ? '' : 's'}`, cls: 'exp' });
    else if (d === 0) out.push({ kind: 'tx', t, d, label: t.type === 'income' ? 'Recebe hoje' : 'Vence hoje', cls: 'warn' });
    else if (rem !== '' && rem != null && d <= Number(rem)) out.push({ kind: 'tx', t, d, label: `${t.type === 'income' ? 'Recebe' : 'Vence'} em ${d} dia${d === 1 ? '' : 's'}`, cls: 'warn' });
  });
  cardAccounts().forEach(a => {
    const cur = invKeyOf(a, t0);
    [shiftMonth(cur, -1), cur].forEach(key => {
      const inv = invoice(a, key); if (inv.close > t0 || !inv.due || inv.remaining < 0.005) return; const d = diffDays(inv.due, t0);
      if (d <= 7) out.push({ kind: 'card', a, inv, d, label: d < 0 ? `Fatura vencida há ${-d} dia${d === -1 ? '' : 's'}` : d === 0 ? 'Fatura vence hoje' : `Fatura vence em ${d} dia${d === 1 ? '' : 's'}`, cls: d < 0 ? 'exp' : 'warn' });
    });
  });
  return out.sort((x, y) => x.d - y.d);
}

// ---------- repetições fixas (ids determinísticos: dois aparelhos geram o mesmo registro) ----------
function extendFixed() {
  const groups = {}; txs().filter(t => t.fixed && t.group).forEach(t => (groups[t.group] ||= []).push(t));
  const horizon = addMonths(today(), 12);
  Object.entries(groups).forEach(([g, arr]) => {
    arr.sort((a, b) => a.gidx - b.gidx); const first = arr[0], last = arr[arr.length - 1]; let k = last.gidx;
    while (addPeriod(first.date, 'monthly', k) < horizon) {
      k++; const id = `${g}-${k}`; if (R.has(id)) continue;
      const { id: _i, ...d } = last; save('transactions', { ...d, date: addPeriod(first.date, 'monthly', k), gidx: k, paid: false }, id);
    }
  });
}

// ---------- estado de UI ----------
const S = { view: 'home', month: today().slice(0, 7), filter: 'all', q: '', sync: { state: 'off', msg: '' }, deferredInstall: null,
  gmode: 'bars', gyear: new Date().getFullYear(), gkind: 'both', gstatus: 'all', gcats: [] };
const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M10 20v-5.5h4V20"/>',
  list: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  chart: '<path d="M5 20v-8M12 20V4M19 20v-11"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
  wallet: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H18v3"/><path d="M3 7.5V18a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5.5A2.5 2.5 0 0 1 3 7.5z"/><circle cx="16.5" cy="14" r="1"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
};
const ic = k => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>`;
const NAV = [['home', 'home', 'Início'], ['tx', 'list', 'Extrato'], ['charts', 'chart', 'Gráficos'], ['budget', 'target', 'Orçamento'], ['acc', 'wallet', 'Contas'], ['more', 'sliders', 'Mais']];

// ---------- gráficos SVG ----------
function donut(items, label = 'Total') {
  const total = sum(items, i => i.value); if (!total) return '';
  const r = 54, C = 2 * Math.PI * r; let off = 0;
  const arcs = items.map(i => { const len = (i.value / total) * C; const a = `<circle r="${r}" cx="70" cy="70" fill="none" stroke="${i.color}" stroke-width="15" stroke-linecap="butt" stroke-dasharray="${Math.max(len - 2, 0.01)} ${C - Math.max(len - 2, 0.01)}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"/>`; off += len; return a; }).join('');
  return `<svg width="140" height="140" viewBox="0 0 140 140">${arcs}<text x="70" y="66" text-anchor="middle" font-size="11" fill="currentColor" opacity=".6">${label}</text><text x="70" y="83" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">${brl(total).replace(/ /g, ' ')}</text></svg>`;
}
function barChart(groups, kind = 'both', h = 230) {
  const W = Math.max(300, Math.min(900, ($('#main').clientWidth || 390) - 56)), H = h, L = 40, B = 24, T = 10, showA = kind !== 'expense', showB = kind !== 'income'; let max = 0;
  groups.forEach(g => { if (showA) max = Math.max(max, g.a); if (showB) max = Math.max(max, g.b); });
  if (!max) return '<div class="empty">Sem dados para este filtro.</div>';
  const ch = H - B - T, gw = (W - L) / groups.length, nb = showA && showB ? 2 : 1, bw = Math.min(22, gw * .8 / nb);
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img"><defs><linearGradient id="gi" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34d399"/><stop offset="1" stop-color="#059669" stop-opacity=".55"/></linearGradient><linearGradient id="ge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fb7185"/><stop offset="1" stop-color="#e11d48" stop-opacity=".55"/></linearGradient></defs>`;
  [0, .5, 1].forEach(f => { const y = T + ch * (1 - f); s += `<line x1="${L}" x2="${W}" y1="${y}" y2="${y}" stroke="currentColor" opacity=".12"/><text x="${L - 6}" y="${y + 4}" text-anchor="end" class="ax">${fmtK(max * f)}</text>`; });
  groups.forEach((g, i) => {
    const cx = L + gw * i + gw / 2; let x = cx - bw * nb / 2;
    [[showA, g.a, 'bi'], [showB, g.b, 'be']].forEach(([on, v, c]) => { if (!on) return; const hh = ch * v / max; s += `<rect class="${c}" x="${x.toFixed(1)}" y="${(T + ch - hh).toFixed(1)}" width="${bw.toFixed(1)}" height="${v > 0 ? Math.max(hh, 1).toFixed(1) : 0}" rx="3"/>`; x += bw; });
    if (g.l) s += `<text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" class="ax">${g.l}</text>`;
    if (g.m) s += `<rect x="${L + gw * i}" y="${T}" width="${gw}" height="${ch + B}" fill="transparent" data-a="gmonth" data-m="${g.m}" style="cursor:pointer"/>`;
  });
  return s + '</svg>';
}
function catBreakdown(items, type) {
  const m = {}; items.filter(t => t.type === type).forEach(t => { const k = t.categoryId || '_'; m[k] = (m[k] || 0) + +t.amount; });
  return Object.entries(m).map(([id, value]) => { const c = getRec(id); return { id, value, label: c ? c.name : 'Sem categoria', icon: c ? c.icon : '❓', color: c ? c.color : '#868e96' }; }).sort((a, b) => b.value - a.value);
}

// ---------- componentes de tela ----------
function monthBar() {
  return `<div class="monthbar"><button data-a="mprev" aria-label="Mês anterior">‹</button><b>${monthLabel(S.month)}</b><button data-a="mnext" aria-label="Próximo mês">›</button></div>`;
}
function txRow(t) {
  const c = getRec(t.categoryId), a = getRec(t.accountId), to = getRec(t.toAccountId);
  const isT = t.type === 'transfer';
  const icon = isT ? '🔁' : (c ? c.icon : '❓'), color = isT ? '#4263eb' : (c ? c.color : '#868e96');
  const sub = isT ? `${esc(a?.name || '?')} → ${esc(to?.name || '?')}` : `${esc(c?.name || 'Sem categoria')} · ${esc(a?.name || '?')}`;
  const sign = t.type === 'income' ? '+' : t.type === 'expense' ? '−' : '';
  const cls = t.type === 'income' ? 'inc' : t.type === 'expense' ? 'exp' : '';
  const cx = isCardExp(t), ca = cx ? getRec(t.accountId) : null;
  const late = !cx && !t.paid && t.date < today();
  const st = cx || t.paid ? '' : late ? ' · <span class="exp">atrasada</span>' : ' · <span class="warn">pendente</span>';
  const invTag = cx ? ` · fatura de ${invMon(ca, invKeyTx(ca, t))}` : (effDate(t) !== t.date ? ' · fatura de ' + MON[+effDate(t).slice(5, 7) - 1] : '');
  return `<div class="item ${cx || t.paid ? '' : 'pend'}" data-a="edit-tx" data-id="${t.id}">
    <div class="ico" style="background:${color}22">${icon}</div>
    <div class="mid"><b>${esc(t.desc || (c ? c.name : 'Lançamento'))}</b><small>${sub}</small></div>
    <div class="val ${cls}">${sign} ${brl(t.amount)}<small>${dmy(t.date)}${invTag}${st}</small></div>
    ${cx ? '' : `<button class="dot ${t.paid ? 'ok' : ''}" data-a="toggle-paid" data-id="${t.id}" title="${t.paid ? 'Pago/recebido' : 'Pendente: toque para marcar como pago'}">${t.paid ? '✓' : ''}</button>`}
  </div>`;
}
function budRow(b) {
  const pct = Math.min(100, Math.round(b.spent / b.limit * 100)), over = b.spent > b.limit;
  return `<div class="item" data-a="edit-bud" data-id="${b.categoryId}"><div class="ico" style="background:${b.c.color}22">${b.c.icon}</div>
    <div class="mid"><b>${esc(b.c.name)}</b><small>${brl(b.spent)} de ${brl(b.limit)}</small><div class="bar"><i style="width:${pct}%;background:${over ? 'var(--exp)' : pct > 80 ? 'var(--warn)' : 'var(--primary)'}"></i></div></div>
    <div class="val ${over ? 'exp' : ''}">${pct}%</div></div>`;
}
const pbar = (v, max, color) => `<div class="bar"><i style="width:${max > 0 ? Math.min(100, v / max * 100) : 0}%;${color ? 'background:' + color : ''}"></i></div>`;
const accIcon = a => a.type === 'card' ? '💳' : a.type === 'bank' ? '🏦' : a.type === 'savings' ? '🐷' : '👛';
const cardSub = a => [a.brand, a.closingDay ? `fecha dia ${a.closingDay}` : '', a.dueDay ? `vence dia ${a.dueDay}` : ''].filter(Boolean).join(' · ');

// ---------- cards da tela inicial ----------
const CARD_DEFS = {
  pendencias: ['Pendências e alertas', () => {
    const al = alerts();
    const row = x => x.kind === 'tx'
      ? `<div class="item" data-a="edit-tx" data-id="${x.t.id}"><div class="ico" style="background:var(--surface2)">${x.t.type === 'income' ? '💰' : '🧾'}</div><div class="mid"><b>${esc(x.t.desc)}</b><small class="${x.cls}">${x.label} · ${dmy(x.t.date)}</small></div><div class="val ${x.t.type === 'income' ? 'inc' : 'exp'}">${brl(x.t.amount)}</div><button class="dot" data-a="toggle-paid" data-id="${x.t.id}" title="Marcar como pago"></button></div>`
      : `<div class="item" data-a="pay-invoice" data-id="${x.a.id}" data-key="${x.inv.key}"><div class="ico" style="background:var(--surface2)">💳</div><div class="mid"><b>${esc(x.a.name)}</b><small class="${x.cls}">${x.label} · ${dmy(x.inv.due)}</small></div><div class="val exp">${brl(x.inv.remaining)}<small>pagar</small></div></div>`;
    return `<div class="card"><h3>Pendências e alertas <span class="chip ${al.length ? 'err' : 'ok'}">${al.length}</span></h3><div class="list">${al.length ? al.slice(0, 8).map(row).join('') + (al.length > 8 ? `<div class="empty">+ ${al.length - 8} no Extrato</div>` : '') : '<div class="empty">Nenhuma pendência 🎉</div>'}</div></div>`;
  }],
  contas: ['Contas', () => {
    const bal = balances(), accs = accounts().filter(a => a.type !== 'card' && !a.archived);
    return `<div class="card"><h3>Contas <a href="#" data-a="nav" data-v="acc" class="lnk">gerenciar</a></h3><div class="list">${accs.length ? accs.map(a => `<div class="item" data-a="edit-acc" data-id="${a.id}"><div class="ico" style="background:${a.color}22">${accIcon(a)}</div><div class="mid"><b>${esc(a.name)}</b><small>${a.inHome === false ? 'fora do saldo total' : ACC_TYPES[a.type]}</small></div><div class="val ${bal[a.id] < 0 ? 'exp' : ''}">${brl(bal[a.id])}</div></div>`).join('') : '<div class="empty">Nenhuma conta.</div>'}</div></div>`;
  }],
  cartoes: ['Cartões de crédito', () => {
    const cs = cardAccounts(), t0 = today();
    const row = a => {
      const cur = invKeyOf(a, t0), open = invoice(a, cur), prev = invoice(a, shiftMonth(cur, -1)); const closedDue = prev.close <= t0 && prev.remaining > 0.005;
      return `<div class="item" data-a="open-invoice" data-id="${a.id}"><div class="ico" style="background:${a.color}22">💳</div><div class="mid"><b>${esc(a.name)}</b><small>${esc(cardSub(a)) || 'Defina fechamento e vencimento'}</small><small>Fatura aberta (${invName(a, cur)}): <b>${brl(open.total)}</b>${open.due ? ` · vence ${dmy(open.due)}` : ''}</small>${closedDue ? `<small class="warn">Fechada: ${brl(prev.remaining)} a pagar${prev.due ? ' até ' + dmy(prev.due) : ''}</small>` : ''}</div>
        <button class="btn sm" data-a="pay-invoice" data-id="${a.id}" data-key="${closedDue ? prev.key : cur}">Pagar</button></div>`;
    };
    return `<div class="card"><h3>Cartões de crédito</h3><div class="list">${cs.length ? cs.map(row).join('') : '<div class="empty">Nenhum cartão. <a href="#" data-a="new-card" class="lnk">Adicionar cartão</a></div>'}</div></div>`;
  }],
  categorias: ['Despesas por categoria', () => {
    const items = catBreakdown(monthTxs(S.month), 'expense'), tot = sum(items, i => i.value);
    return `<div class="card"><h3>Despesas por categoria <a href="#" data-a="nav" data-v="charts" class="lnk">detalhar</a></h3>${items.length ? `<div class="donutwrap">${donut(items, 'Despesas')}<div class="legend">${items.slice(0, 6).map(i => `<div><i style="background:${i.color}"></i>${esc(i.label)}<span>${Math.round(i.value / tot * 100)}%</span></div>`).join('')}</div></div>` : '<div class="empty">Sem despesas neste mês.</div>'}</div>`;
  }],
  planejamento: ['Planejamento mensal', () => {
    const s = monthSums(S.month), fc = forecastEnd(S.month);
    return `<div class="card"><h3>Planejamento mensal</h3>
      <div class="plan"><div><small>Receitas: recebido ${brl(s.incPaid)} de ${brl(s.inc)}</small>${pbar(s.incPaid, s.inc, 'var(--inc)')}</div>
      <div><small>Despesas: pago ${brl(s.expPaid)} de ${brl(s.exp)}</small>${pbar(s.expPaid, s.exp, 'var(--exp)')}</div></div>
      <div class="row2" style="margin-top:12px"><div class="kpi"><small>Saldo atual (realizado)</small><b>${brl(totalHome())}</b></div><div class="kpi"><small>Previsto no fim do mês</small><b class="${fc >= 0 ? 'inc' : 'exp'}">${brl(fc)}</b></div></div></div>`;
  }],
  economia: ['Economia mensal', () => {
    const s = monthSums(S.month), rate = s.inc > 0 ? Math.round(s.bal / s.inc * 100) : 0;
    return `<div class="card"><h3>Economia mensal</h3><div class="kpi"><small>Economizado no mês (receitas − despesas)</small><b class="${s.bal >= 0 ? 'inc' : 'exp'}">${brl(s.bal)}</b></div>${pbar(Math.max(0, rate), 100)}<small class="muted">${s.inc > 0 ? `${rate}% das receitas do mês` : 'Sem receitas neste mês'}</small></div>`;
  }],
  frequencia: ['Frequência de gastos', () => {
    const ex = monthTxs(S.month).filter(t => t.type === 'expense'), byDay = Array(7).fill(0), cnt = Array(7).fill(0);
    ex.forEach(t => { const [y, m, d] = t.date.split('-').map(Number); const w = new Date(y, m - 1, d).getDay(); byDay[w] += +t.amount; cnt[w]++; });
    const top = catBreakdown(ex, 'expense'); const counts = {}; ex.forEach(t => { const k = t.categoryId || '_'; counts[k] = (counts[k] || 0) + 1; });
    const freq = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, n]) => `${getRec(id)?.name || 'Sem categoria'} (${n}x)`).join(', ');
    return `<div class="card"><h3>Frequência de gastos</h3>${ex.length ? `${barChart(WEEK.map((l, i) => ({ l, a: 0, b: byDay[i] })), 'expense', 170)}<small class="muted">${ex.length} despesas no mês · ticket médio ${brl(sum(ex, t => t.amount) / ex.length)}${freq ? '<br>Mais frequentes: ' + esc(freq) : ''}</small>` : '<div class="empty">Sem despesas neste mês.</div>'}</div>`;
  }],
  balanco: ['Balanço mensal', () => {
    const g = []; for (let i = 5; i >= 0; i--) { const k = shiftMonth(S.month, -i), s = monthSums(k); g.push({ l: MON[+k.slice(5) - 1], a: s.inc, b: s.exp, m: k }); }
    return `<div class="card"><h3>Balanço mensal <small class="muted">últimos 6 meses</small></h3>${barChart(g, 'both', 190)}<div class="legend2"><span><i class="bi"></i>Receitas</span><span><i class="be"></i>Despesas</span></div></div>`;
  }],
  favoritas: ['Transações favoritas', () => {
    const fs = list('favorites');
    return `<div class="card"><h3>Transações favoritas</h3>${fs.length ? `<div class="favs">${fs.map(f => `<span class="fav"><button class="btn sm" data-a="use-fav" data-id="${f.id}">${f.type === 'income' ? '💰' : f.type === 'transfer' ? '🔁' : '🧾'} ${esc(f.desc)} · ${brl(f.amount)}</button><button class="x" data-a="del-fav" data-id="${f.id}" title="Remover favorita">✕</button></span>`).join('')}</div>` : '<div class="empty">Ao criar um lançamento, marque “Salvar como favorita” para repeti-lo com um toque.</div>'}</div>`;
  }],
  objetivos: ['Objetivos', () => {
    const gs = list('goals');
    return `<div class="card"><h3>Objetivos <a href="#" data-a="new-goal" class="lnk">+ novo</a></h3><div class="list">${gs.length ? gs.map(g => { const pct = g.target > 0 ? Math.min(100, Math.round(g.saved / g.target * 100)) : 0; return `<div class="item" data-a="edit-goal" data-id="${g.id}"><div class="ico" style="background:var(--surface2)">🎯</div><div class="mid"><b>${esc(g.name)}</b><small>${brl(g.saved)} de ${brl(g.target)}${g.deadline ? ' · até ' + g.deadline.split('-').reverse().join('/') : ''}</small>${pbar(g.saved, g.target)}</div><div class="val">${pct}%</div></div>`; }).join('') : '<div class="empty">Crie metas de economia (viagem, reserva, carro…).</div>'}</div></div>`;
  }],
};
const CARD_DEFAULT_ON = ['pendencias', 'contas', 'cartoes', 'categorias', 'planejamento', 'favoritas', 'objetivos'];
function loadCards() {
  let saved = []; try { saved = JSON.parse(localStorage.getItem('fin.cards')) || []; } catch { }
  const out = saved.filter(c => CARD_DEFS[c.id]); const have = new Set(out.map(c => c.id));
  Object.keys(CARD_DEFS).forEach(id => { if (!have.has(id)) out.push({ id, on: CARD_DEFAULT_ON.includes(id) }); });
  return out;
}
const saveCards = c => localStorage.setItem('fin.cards', JSON.stringify(c));

// ---------- views ----------
function viewHome() {
  const total = totalHome(), sums = monthSums(S.month), fc = forecastEnd(S.month);
  const cards = loadCards().filter(c => c.on).map(c => CARD_DEFS[c.id][1]()).join('');
  return `<div class="top">${monthBar()}<h1>Saldo atual</h1><div class="bal">${brl(total)}<small>Previsto no fim do mês: ${brl(fc)}</small><small>${syncChip()}</small></div></div>
  <div class="wrap">
    <div class="row2">
      <div class="card kpi tap" data-a="open-list" data-k="income"><small>Receitas do mês</small><b class="inc">${brl(sums.inc)}</b>${sums.inc > sums.incPaid ? `<small class="muted">a receber ${brl(sums.inc - sums.incPaid)}</small>` : ''}</div>
      <div class="card kpi tap" data-a="open-list" data-k="expense"><small>Despesas do mês</small><b class="exp">${brl(sums.exp)}</b>${sums.exp > sums.expPaid ? `<small class="muted">a pagar ${brl(sums.exp - sums.expPaid)}</small>` : ''}</div>
    </div>
    <div class="cardgrid">${cards || '<div class="card empty">Nenhum card ativo. Em Mais → Cards da tela inicial você escolhe o que mostrar.</div>'}</div>
  </div>`;
}
function filteredTxs() {
  const q = S.q.trim().toLowerCase();
  return monthTxs(S.month).filter(t => (S.filter === 'all' || (S.filter === 'pending' ? (!isDone(t) && !isCardExp(t)) : t.type === S.filter)) && (!q || (t.desc || '').toLowerCase().includes(q) || (getRec(t.categoryId)?.name || '').toLowerCase().includes(q))).sort((a, b) => effDate(b).localeCompare(effDate(a)));
}
function txListHtml() {
  const rows = filteredTxs(); if (!rows.length) return '<div class="empty">Nada por aqui.</div>';
  let last = '', h = '';
  rows.forEach(t => { const ed = effDate(t); if (ed !== last) { h += `<div class="daytitle">${dayLabel(ed)}</div>`; last = ed; } h += txRow(t); });
  return h;
}
function viewTx() {
  const s = monthSums(S.month);
  return `<div class="top" style="padding-bottom:22px">${monthBar()}<div class="muted" style="color:#fff;opacity:.9;font-size:14px">Receitas <b>${brl(s.inc)}</b> · Despesas <b>${brl(s.exp)}</b></div></div>
  <div class="chips">${[['all', 'Todas'], ['expense', 'Despesas'], ['income', 'Receitas'], ['pending', 'Pendentes'], ['transfer', 'Transferências']].map(([k, l]) => `<button class="${S.filter === k ? 'on' : ''}" data-a="filter" data-f="${k}">${l}</button>`).join('')}</div>
  <input class="search" id="q" placeholder="Buscar descrição ou categoria" value="${esc(S.q)}">
  <div class="wrap plain"><div class="card"><div class="list" id="txlist">${txListHtml()}</div></div></div>`;
}
function viewBudget() {
  const sp = spentByCat(S.month), budgets = Object.fromEntries(list('budgets').map(b => [b.categoryId, b.limit]));
  const ex = cats('expense'); const withB = ex.filter(c => budgets[c.id] > 0), without = ex.filter(c => !(budgets[c.id] > 0));
  const tl = sum(withB, c => budgets[c.id]), ts = sum(withB, c => sp[c.id] || 0);
  return `<div class="top" style="padding-bottom:22px">${monthBar()}<h1>Orçamento do mês</h1><div class="bal">${brl(ts)}<small>de ${brl(tl)} planejados</small></div></div>
  <div class="wrap plain" style="margin-top:12px"><div class="card"><h3>Com limite</h3><div class="list">${withB.length ? withB.map(c => budRow({ categoryId: c.id, c, spent: sp[c.id] || 0, limit: budgets[c.id] })).join('') : '<div class="empty">Toque em uma categoria abaixo para definir um limite mensal.</div>'}</div></div>
  <div class="card"><h3>Sem limite</h3><div class="list">${without.map(c => `<div class="item" data-a="edit-bud" data-id="${c.id}"><div class="ico" style="background:${c.color}22">${c.icon}</div><div class="mid"><b>${esc(c.name)}</b><small>Gasto no mês: ${brl(sp[c.id] || 0)}</small></div><div class="val muted">Definir</div></div>`).join('')}</div></div></div>`;
}
function viewAcc() {
  const bal = balances(); const all = accounts(), t0 = today();
  const row = a => {
    let right = `${brl(bal[a.id])}`, extra = '';
    if (a.type === 'card') { const open = invoice(a, invKeyOf(a, t0)); right = `${brl(open.total)}<small>fatura aberta</small>`; extra = `<small>${esc(cardSub(a))}</small>`; }
    return `<div class="item" data-a="${a.type === 'card' ? 'open-invoice' : 'edit-acc'}" data-id="${a.id}"><div class="ico" style="background:${a.color}22">${accIcon(a)}</div>
    <div class="mid"><b>${esc(a.name)}${a.archived ? ' (arquivada)' : ''}</b><small>${ACC_TYPES[a.type]}${a.inHome === false && a.type !== 'card' ? ' · fora do saldo total' : ''}</small>${extra}</div>
    <div class="val ${a.type !== 'card' && bal[a.id] < 0 ? 'exp' : ''}">${right}</div></div>`;
  };
  return `<div class="top" style="padding-bottom:22px"><h1>Saldo total (contas somadas na tela inicial)</h1><div class="bal">${brl(totalHome())}</div></div>
  <div class="wrap plain" style="margin-top:12px"><div class="card"><div class="list">${all.map(row).join('')}</div></div><button class="btn primary big" data-a="new-acc">+ Nova conta ou cartão</button></div>`;
}

// ---------- gráficos (tela) ----------
function chartTxs(from, to) {
  return txs().filter(t => { const d = effDate(t); return t.type !== 'transfer' && d >= from && d <= to; }).filter(t => (!S.gcats.length || S.gcats.includes(t.categoryId || '_')) && (S.gstatus === 'all' || (S.gstatus === 'paid' ? isDone(t) : !isDone(t))));
}
function viewCharts() {
  const y = S.gyear, mode = S.gmode, kind = S.gkind;
  const from = mode === 'month' ? S.month + '-01' : `${y}-01-01`, to = mode === 'month' ? S.month + '-31' : `${y}-12-31`;
  const all = chartTxs(from, to); const inc = sum(all.filter(t => t.type === 'income'), t => t.amount), exp = sum(all.filter(t => t.type === 'expense'), t => t.amount);
  let chart = '';
  const monthly = yy => Array.from({ length: 12 }, (_, i) => { const k = `${yy}-${pad(i + 1)}`; const l = chartTxs(k + '-01', k + '-31'); return { k, l: MON[i], a: sum(l.filter(t => t.type === 'income'), t => t.amount), b: sum(l.filter(t => t.type === 'expense'), t => t.amount), m: k }; });
  if (mode === 'bars') {
    const g = monthly(y);
    chart = `<div class="card"><h3>Mês a mês em ${y} <small class="muted">toque numa barra para abrir o mês</small></h3>${barChart(g, kind)}<div class="legend2"><span><i class="bi"></i>Ganhos</span><span><i class="be"></i>Gastos</span></div>
      <div class="list" style="margin-top:8px">${g.map(x => `<div class="item" data-a="gmonth" data-m="${x.k}"><div class="mid"><b>${monthName(x.k)}</b></div><div class="val"><span class="inc">${brl(x.a)}</span> <span class="exp">${brl(x.b)}</span><small>saldo ${brl(x.a - x.b)}</small></div></div>`).join('')}</div></div>`;
  } else if (mode === 'month') {
    const [yy, mm] = S.month.split('-').map(Number), nd = lastDay(yy, mm);
    const g = Array.from({ length: nd }, (_, i) => { const d = `${S.month}-${pad(i + 1)}`; const l = all.filter(t => effDate(t) === d); return { l: (i + 1) % 5 === 0 || i === 0 ? String(i + 1) : '', a: sum(l.filter(t => t.type === 'income'), t => t.amount), b: sum(l.filter(t => t.type === 'expense'), t => t.amount) }; });
    chart = `<div class="card"><h3>${monthLabel(S.month)}, dia a dia</h3>${barChart(g, kind)}<div class="legend2"><span><i class="bi"></i>Ganhos</span><span><i class="be"></i>Gastos</span></div></div>`;
  } else {
    const pv = chartTxs(`${y - 1}-01-01`, `${y - 1}-12-31`), pi = sum(pv.filter(t => t.type === 'income'), t => t.amount), pe = sum(pv.filter(t => t.type === 'expense'), t => t.amount);
    const dlt = (a, b) => b > 0 ? `${a >= b ? '+' : '−'}${Math.abs(Math.round((a - b) / b * 100))}% vs ${y - 1}` : `sem dados em ${y - 1}`;
    const nm = (y === new Date().getFullYear() ? new Date().getMonth() + 1 : 12);
    chart = `<div class="card"><h3>Resumo de ${y}</h3><div class="row2"><div class="kpi"><small>Ganhos no ano</small><b class="inc">${brl(inc)}</b><small class="muted">${dlt(inc, pi)}</small></div><div class="kpi"><small>Gastos no ano</small><b class="exp">${brl(exp)}</b><small class="muted">${dlt(exp, pe)}</small></div></div>
      <p class="muted" style="margin:10px 0 0;font-size:13px">Média por mês: ganhos ${brl(inc / nm)} · gastos ${brl(exp / nm)}</p></div>`;
  }
  const bdType = kind === 'income' ? 'income' : 'expense', bd = catBreakdown(all, bdType), btot = sum(bd, i => i.value);
  const kc = kind === 'income' ? cats('income') : kind === 'expense' ? cats('expense') : cats();
  const chips = `<div class="chips nopad"><button class="${!S.gcats.length ? 'on' : ''}" data-a="gcat" data-id="">Todas</button>${kc.map(c => `<button class="${S.gcats.includes(c.id) ? 'on' : ''}" data-a="gcat" data-id="${c.id}">${c.icon} ${esc(c.name)}</button>`).join('')}<button class="${S.gcats.includes('_') ? 'on' : ''}" data-a="gcat" data-id="_">❓ Sem categoria</button></div>`;
  const seg = (k, arr, cur) => `<div class="seg2">${arr.map(([v, l]) => `<button class="${cur === v ? 'on' : ''}" data-a="${k}" data-v="${v}">${l}</button>`).join('')}</div>`;
  const nav = mode === 'month' ? monthBar() : `<div class="monthbar"><button data-a="yprev" aria-label="Ano anterior">‹</button><b>${y}</b><button data-a="ynext" aria-label="Próximo ano">›</button></div>`;
  const listAll = all.filter(t => kind === 'both' || t.type === kind).sort((a, b) => effDate(b).localeCompare(effDate(a)));
  return `<div class="top" style="padding-bottom:22px">${nav}<div style="font-size:14px;opacity:.95">Ganhos <b>${brl(inc)}</b> · Gastos <b>${brl(exp)}</b> · Saldo <b>${brl(inc - exp)}</b></div></div>
  <div class="wrap plain" style="margin-top:12px">
    <div class="card filters">${seg('gmode', [['bars', 'Mês a mês'], ['month', 'Mês'], ['year', 'Ano']], mode)}${seg('gkind', [['both', 'Ganhos e gastos'], ['income', 'Ganhos'], ['expense', 'Gastos']], kind)}${seg('gstatus', [['all', 'Tudo'], ['paid', 'Realizado'], ['pending', 'Previsto']], S.gstatus)}
      <small class="muted">Categorias (toque para filtrar, pode escolher várias)</small>${chips}</div>
    ${chart}
    <div class="card"><h3>${bdType === 'income' ? 'Ganhos' : 'Gastos'} por categoria</h3>${bd.length ? `<div class="donutwrap">${donut(bd, bdType === 'income' ? 'Ganhos' : 'Gastos')}</div><div class="list" style="margin-top:8px">${bd.map(i => `<div class="item" data-a="gcat1" data-id="${i.id}"><div class="ico" style="background:${i.color}22">${i.icon}</div><div class="mid"><b>${esc(i.label)}</b>${pbar(i.value, bd[0].value, i.color)}</div><div class="val">${brl(i.value)}<small>${Math.round(i.value / btot * 100)}%</small></div></div>`).join('')}</div>` : '<div class="empty">Sem dados para este filtro.</div>'}</div>
    <div class="card"><h3>Lançamentos do filtro <small class="muted">${listAll.length}</small></h3><div class="list">${listAll.length ? listAll.slice(0, 60).map(txRow).join('') + (listAll.length > 60 ? `<div class="empty">Mostrando 60 de ${listAll.length}</div>` : '') : '<div class="empty">Nada neste filtro.</div>'}</div></div>
  </div>`;
}

function viewList() {
  const inc = S.listKind === 'income', f = S.listFilter || 'all';
  const base = monthTxs(S.month).filter(t => t.type === (inc ? 'income' : 'expense'));
  const FIL = inc ? [['all', 'Todas'], ['done', 'Recebidas'], ['pend', 'A receber']] : [['all', 'Todas'], ['done', 'Pagas'], ['pend', 'A pagar'], ['card', 'Cartão']];
  // despesas no cartão viram um registro por fatura (com o total); o detalhe fica na tela da fatura
  const plain = inc ? base : base.filter(t => !isCardExp(t)); const invs = [];
  if (!inc) cardAccounts().forEach(a => {
    const ks = new Set(txs().filter(t => t.accountId === a.id && t.type === 'expense').map(t => invKeyTx(a, t)));
    ks.forEach(k => { if (invDueKey(a, k) !== S.month) return; const i = invoice(a, k); if (i.total < 0.005) return; invs.push({ a, key: k, v: i.total, n: txs().filter(t => t.accountId === a.id && t.type === 'expense' && invKeyTx(a, t) === k).length, inv: i, quit: i.remaining < 0.005, date: i.due || i.close, kind: 'inv' }); });
  });
  const items = [...plain.map(t => ({ kind: 'tx', t, date: effDate(t), quit: isDone(t) })), ...invs];
  const ok = x => f === 'all' || (f === 'done' && x.kind === 'tx' && x.quit) || (f === 'done' && x.kind === 'inv' && x.quit) || (f === 'pend' && !x.quit) || (f === 'card' && x.kind === 'inv');
  const rows = items.filter(ok).sort((x, y) => y.date.localeCompare(x.date));
  const val = x => x.kind === 'tx' ? +x.t.amount : x.v;
  const tot = sum(items, val), done = sum(items.filter(x => x.quit), val), shown = sum(rows, val);
  const invRow = x => { const i = x.inv, partial = false, st = x.quit ? ['Paga', 'ok'] : i.due && i.due < today() && i.close < today() ? ['Vencida', 'err'] : i.close < today() ? ['Fechada', ''] : ['Aberta', ''];
    return `<div class="item" data-a="open-invoice" data-id="${x.a.id}" data-key="${x.key}" data-from="list"><div class="ico" style="background:${x.a.color}22">💳</div><div class="mid"><b>Fatura de ${invName(x.a, x.key)} · ${esc(x.a.name)}</b><small>${x.n} compra${x.n === 1 ? '' : 's'} · fecha ${dmy(i.close)}${i.due ? ' · vence ' + dmy(i.due) : ''}</small>${partial ? `<small class="muted">parte da fatura (total ${brl(i.total)})</small>` : ''}</div><div class="val exp">− ${brl(x.v)}<small><span class="chip ${st[1]}">${st[0]}</span></small></div></div>`; };
  let last = '', h = ''; rows.forEach(x => { if (x.date !== last) { h += `<div class="daytitle">${dayLabel(x.date)}</div>`; last = x.date; } h += x.kind === 'tx' ? txRow(x.t) : invRow(x); });
  return `<div class="top" style="padding-bottom:22px"><div class="invtop"><button class="backbtn" data-a="list-back">← Início</button></div>${monthBar()}<h1>${inc ? 'Receitas' : 'Despesas'} do mês</h1><div class="bal">${brl(tot)}<small>${inc ? 'Recebido' : 'Pago'} ${brl(done)}${tot - done > 0.005 ? ` · ${inc ? 'a receber' : 'a pagar'} ${brl(tot - done)}` : ''}</small></div></div>
  <div class="chips">${FIL.map(([k, l]) => `<button class="${f === k ? 'on' : ''}" data-a="lfilter" data-f="${k}">${l}</button>`).join('')}</div>
  <div class="wrap plain"><div class="card"><div class="list">${rows.length ? h : '<div class="empty">Nada por aqui.</div>'}</div>${f !== 'all' && rows.length ? `<small class="muted">Total do filtro: ${brl(shown)}</small>` : ''}</div></div>`;
}
function viewInvoice() {
  const a = getRec(S.invAcc); if (!a) { S.view = 'acc'; return viewAcc(); }
  const key = S.invKey, inv = invoice(a, key), t0 = today(), nx = closeDate(a, shiftMonth(key, 1));
  const items = txs().filter(t => t.accountId === a.id && t.type !== 'transfer' && invKeyTx(a, t) === key).sort((x, y) => y.date.localeCompare(x.date));
  const pays = txs().filter(t => t.type === 'transfer' && t.toAccountId === a.id && t.date > inv.close && t.date <= nx).sort((x, y) => y.date.localeCompare(x.date));
  const quit = inv.total > 0 && inv.remaining < 0.005, late = !quit && inv.due && inv.due < t0 && inv.close < t0;
  const status = quit ? 'Paga' : late ? 'Vencida' : inv.close < t0 ? 'Fechada' : 'Aberta';
  const chip = quit ? 'ok' : late ? 'err' : '';
  // todas as faturas do cartão (do primeiro lançamento até a última parcela)
  const cur = invKeyOf(a, t0); const ks = txs().filter(t => t.accountId === a.id && t.type !== 'transfer').map(t => invKeyTx(a, t)); ks.push(cur, key);
  const lo = ks.reduce((m, k) => k < m ? k : m), hi = ks.reduce((m, k) => k > m ? k : m); const all = []; for (let k = hi; k >= lo && all.length < 60; k = shiftMonth(k, -1)) all.push(invoice(a, k));
  const stOf = i => i.total > 0 && i.remaining < 0.005 ? ['Paga', 'ok'] : i.due && i.due < t0 && i.close < t0 && i.total > 0 ? ['Vencida', 'err'] : i.close < t0 ? ['Fechada', ''] : ['Aberta', ''];
  return `<div class="top"><div class="invtop"><button class="backbtn" data-a="inv-back">← Voltar</button><button class="backbtn" data-a="edit-acc" data-id="${a.id}">✎ Editar cartão</button></div>
    <div class="monthbar"><button data-a="iprev" aria-label="Fatura anterior">‹</button><b>${esc(a.name)}${a.brand ? ' · ' + esc(a.brand) : ''}</b><button data-a="inext" aria-label="Próxima fatura">›</button></div>
    <h1>Fatura de ${invName(a, key)}</h1><div class="bal">${brl(inv.total)}<small>Fecha em ${dmy(inv.close)} · Vence em ${inv.due ? dmy(inv.due) : 'defina o dia no cartão'}</small><small>${status}${inv.paid > 0 ? ` · pago ${brl(inv.paid)}` : ''}${!quit && inv.total > 0 ? ` · falta ${brl(inv.remaining)}` : ''}</small></div></div>
  <div class="wrap">
    ${!quit && inv.total > 0 ? `<button class="btn primary big" data-a="pay-invoice" data-id="${a.id}" data-key="${key}">Pagar fatura · ${brl(inv.remaining)}</button>` : ''}
    <div class="card"><h3>Compras desta fatura <small>${items.length}</small></h3><div class="list">${items.length ? items.map(txRow).join('') : '<div class="empty">Nenhuma compra nesta fatura.</div>'}</div></div>
    ${pays.length ? `<div class="card"><h3>Pagamentos</h3><div class="list">${pays.map(txRow).join('')}</div></div>` : ''}
    <div class="card"><h3>Todas as faturas</h3><div class="list">${all.map(i => { const [l, c] = stOf(i); return `<div class="item ${i.key === key ? 'cur' : ''}" data-a="inv-open" data-key="${i.key}"><div class="mid"><b>${invName(a, i.key)}</b><small>fecha ${dmy(i.close)}${i.due ? ' · vence ' + dmy(i.due) : ''}</small></div><div class="val">${brl(i.total)}<small><span class="chip ${c}">${l}</span></small></div></div>`; }).join('')}</div></div>
  </div>`;
}
function syncChip() {
  const st = S.sync;
  if (st.state === 'off') return 'Só neste aparelho';
  if (st.state === 'syncing') return 'Sincronizando…';
  if (st.state === 'error') return 'Erro de sincronização';
  if (st.state === 'offline') return 'Offline (salvo localmente)';
  if (st.state === 'idle') return 'Aguardando sincronização';
  return 'Sincronizado' + (st.last ? ' · ' + new Date(st.last).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
}
function viewMore() {
  const cfg = loadCfg(); const theme = localStorage.getItem('fin.theme') || 'dark'; const lk = getLock();
  const catRow = c => `<div class="item" data-a="edit-cat" data-id="${c.id}"><div class="ico" style="background:${c.color}22">${c.icon}</div><div class="mid"><b>${esc(c.name)}</b></div></div>`;
  return `<div class="pagehead"><h2>Mais</h2></div><div class="wrap plain">
  <div class="card"><h3>Tela inicial</h3><button class="btn" data-a="cards-cfg">Personalizar cards da tela inicial</button></div>
  <div class="card"><h3>Segurança <span class="chip ${lk ? 'ok' : ''}">${lk ? 'PIN ativo' : 'sem PIN'}</span></h3>${!canCrypto() ? '<p class="muted" style="margin:0">O PIN precisa que o app seja aberto por HTTPS (o endereço do GitHub Pages).</p>' : !lk ? '<p class="muted" style="margin:0 0 10px">Proteja o app com um PIN numérico neste aparelho. A senha da sua conta (nuvem) é outra coisa.</p><button class="btn primary" data-a="pin-create">Criar PIN</button>' : `<div class="btns"><button class="btn" data-a="lock-now">Bloquear agora</button><button class="btn" data-a="pin-change">Trocar PIN</button><button class="btn danger" data-a="pin-remove">Remover PIN</button></div>
    <label class="f">Pedir o PIN ao voltar para o app<select id="lock-timeout">${[[0, 'Sempre'], [1, 'Após 1 minuto fora'], [5, 'Após 5 minutos fora'], [15, 'Após 15 minutos fora']].map(([v, l]) => `<option value="${v}" ${lk.timeout === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${S.bioAvail ? (lk.bioId ? '<p class="muted" style="margin:12px 0 6px">Biometria (digital ou rosto) ativada neste aparelho.</p><button class="btn sm" data-a="bio-off">Desativar biometria</button>' : '<div style="margin-top:12px"><button class="btn" data-a="bio-on">Ativar digital / rosto</button></div>') : '<p class="muted" style="font-size:13px;margin:12px 0 0">Biometria não disponível neste aparelho ou navegador.</p>'}`}</div>
  <div class="card"><h3>Preferências</h3><label class="chk" style="margin:0"><input type="checkbox" id="pref-inv" ${byInvoice() ? 'checked' : ''}> Contar compras do cartão no mês da fatura</label><p class="muted" style="font-size:13px;margin:6px 0 0">Ligado: uma compra feita depois do fechamento aparece nas despesas do mês em que a fatura vence (mês, Extrato e gráficos). Vale para todos os seus aparelhos.</p></div>
  <div class="card"><h3>Sincronização <span class="chip ${S.sync.state === 'ok' ? 'ok' : S.sync.state === 'error' ? 'err' : ''}">${syncChip()}</span></h3>
    ${cfg && cfg.access ? `<p class="muted" style="margin:0 0 10px">Conectado como <b>${esc(cfg.email)}</b>. Os dados ficam salvos neste aparelho e sincronizam quando houver internet.</p>${S.sync.msg ? `<p class="exp">${esc(S.sync.msg)}</p>` : ''}<div class="btns"><button class="btn primary" data-a="sync-now">Sincronizar agora</button><button class="btn danger" data-a="logout">Sair</button></div>` :
      `<p class="muted" style="margin:0">Use o mesmo projeto Supabase e a mesma conta no celular e no computador (veja o LEIAME).</p>
      <label class="f">URL do projeto<input id="s_url" placeholder="https://xxxx.supabase.co" value="${esc(cfg?.url || '')}"></label>
      <label class="f">Chave anon (public)<input id="s_anon" placeholder="eyJ... ou sb_publishable_..." value="${esc(cfg?.anon || '')}"></label>
      <label class="f">E-mail<input id="s_email" type="email" value="${esc(cfg?.email || '')}"></label>
      <label class="f">Senha<input id="s_pass" type="password"></label>
      ${S.sync.msg ? `<p class="exp">${esc(S.sync.msg)}</p>` : ''}<div class="btns"><button class="btn primary" data-a="login">Entrar</button><button class="btn" data-a="signup">Criar conta</button></div>`}</div>
  <div class="card"><h3>Categorias</h3><div class="list">${cats().map(catRow).join('')}</div><div class="btns" style="margin-top:12px"><button class="btn" data-a="new-cat" data-k="expense">+ Categoria de despesa</button><button class="btn" data-a="new-cat" data-k="income">+ Categoria de receita</button></div></div>
  <div class="card"><h3>Aparência</h3><label class="f" style="margin:0"><select id="theme"><option value="auto" ${theme === 'auto' ? 'selected' : ''}>Automático</option><option value="light" ${theme === 'light' ? 'selected' : ''}>Claro</option><option value="dark" ${theme === 'dark' ? 'selected' : ''}>Escuro</option></select></label></div>
  <div class="card"><h3>Backup</h3><div class="btns"><button class="btn" data-a="export">Exportar JSON</button><button class="btn" data-a="import">Importar JSON</button>${S.deferredInstall ? '<button class="btn primary" data-a="install">Instalar app</button>' : ''}</div>
    <p class="muted" style="font-size:13px">Dica: exporte de vez em quando. É a sua cópia de segurança independente da nuvem.</p>
    <button class="btn danger sm" data-a="reset">Apagar dados deste aparelho</button></div></div>`;
}

function render() {
  const views = { home: viewHome, tx: viewTx, charts: viewCharts, budget: viewBudget, acc: viewAcc, more: viewMore, invoice: viewInvoice, list: viewList };
  const act = S.view === 'invoice' ? 'acc' : S.view === 'list' ? 'home' : S.view;
  $('#main').innerHTML = views[S.view]();
  $('#bnav').innerHTML = NAV.map(([k, i, l]) => `<button class="${act === k ? 'on' : ''}" data-a="nav" data-v="${k}">${ic(i)}<span>${l}</span></button>`).join('');
  $('#nav').innerHTML = NAV.map(([k, i, l]) => `<button class="${act === k ? 'on' : ''}" data-a="nav" data-v="${k}">${ic(i)}<span>${l}</span></button>`).join('');
  const sc = $('#syncchip-side'); sc.textContent = syncChip(); sc.className = 'chip ' + (S.sync.state === 'ok' ? 'ok' : S.sync.state === 'error' ? 'err' : '');
}

// ---------- modal ----------
function closeModal() { $('#modal').classList.add('hidden'); $('#modal').innerHTML = ''; }
function openModal(title, body, { onSubmit, onDelete, submitLabel = 'Salvar' } = {}) {
  const m = $('#modal');
  m.innerHTML = `<form class="sheet" id="mform"><h3>${title}</h3>${body}<div class="btns">${onDelete ? '<button type="button" class="btn danger" id="mdel">Excluir</button>' : ''}<button type="button" class="btn" id="mcancel">${onSubmit ? 'Cancelar' : 'Fechar'}</button>${onSubmit ? `<button class="btn primary">${submitLabel}</button>` : ''}</div></form>`;
  m.classList.remove('hidden');
  $('#mcancel').onclick = () => { closeModal(); render(); };
  if (onDelete) $('#mdel').onclick = () => { if (confirm('Excluir? Isso não pode ser desfeito.') && onDelete() !== false) { closeModal(); render(); } };
  $('#mform').onsubmit = e => { e.preventDefault(); if (!onSubmit) return closeModal(); if (onSubmit(new FormData(e.target)) !== false) { closeModal(); render(); } };
  m.onclick = e => { if (e.target === m) { closeModal(); render(); } };
  return $('#mform');
}
const opts = (arr, sel) => arr.map(o => `<option value="${o.id}" ${o.id === sel ? 'selected' : ''}>${esc(o.icon ? o.icon + ' ' : '')}${esc(o.name)}</option>`).join('');

function txModal(t) {
  const isNew = !t.id; const accs = accounts().filter(a => !a.archived || a.id === t.accountId);
  if (!accs.length) { toast('Crie uma conta primeiro'); return; }
  const lastAcc = localStorage.getItem('fin.lastAcc');
  t = { type: 'expense', amount: '', desc: '', date: today(), accountId: accs.find(a => a.id === lastAcc) ? lastAcc : accs[0].id, toAccountId: '', categoryId: '', paid: true, note: '', remind: '', ...t };
  const grpInfo = !isNew && t.group ? `<p class="muted" style="font-size:13px;margin:8px 0 0">🔁 Faz parte de uma ${t.fixed ? 'despesa fixa' : 'repetição'} (${(t.gidx || 0) + 1}º lançamento). Alterações valem só para este.</p>` : '';
  const f = openModal(isNew ? 'Novo lançamento' : 'Editar lançamento', `
    <div class="seg">${[['expense', 'e', 'Despesa'], ['income', 'i', 'Receita'], ['transfer', 't', 'Transferência']].map(([v, c, l]) => `<label class="${c}"><input type="radio" name="type" value="${v}" ${t.type === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <label class="f">Valor<input class="money" name="amount" inputmode="decimal" placeholder="0,00" value="${fmtInput(t.amount)}" required autofocus style="font-size:24px;font-weight:700"></label>
    <label class="f">Descrição<input name="desc" value="${esc(t.desc)}" placeholder="Ex.: Mercado, Salário"></label>
    <label class="f">Data<input name="date" type="date" value="${t.date}" required></label>
    <label class="f"><span id="lbl-acc">Conta</span><select name="accountId">${opts(accs, t.accountId)}</select></label>
    <label class="f only-t">Para a conta<select name="toAccountId">${opts(accounts().filter(a => !a.archived), t.toAccountId)}</select></label>
    <label class="f not-t">Categoria<select name="categoryId"></select></label>
    <div class="paidrow"><label class="chk"><input type="checkbox" name="paid" ${t.paid ? 'checked' : ''}> <span id="lbl-paid">Pago</span></label>
    <p class="muted" style="font-size:12.5px;margin:2px 0 0">Desmarcado = fica pendente e <b>não mexe no saldo</b> até você marcar como pago.</p></div>
    <p class="muted cardnote hide" style="font-size:12.5px;margin:10px 0 0">💳 Compra no cartão: entra na fatura pelo dia do fechamento. Quem fica pendente é a fatura, não cada compra.</p>
    ${isNew ? `<div class="not-t"><label class="chk"><input type="checkbox" name="fixed" id="fix"> <span id="lbl-fix">Despesa fixa</span> <small class="muted">(todo mês, sem data final)</small></label>
      <label class="chk"><input type="checkbox" name="rep" id="rep"> Repetir</label>
      <div class="rep-opts hide"><div class="row2"><label class="f">Quantidade<input name="qty" type="number" min="2" max="120" value="2" inputmode="numeric"></label><label class="f">Período<select name="period">${Object.entries(PERIODS).map(([k, v]) => `<option value="${k}" ${k === 'monthly' ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
      <label class="chk"><input type="checkbox" name="split" id="split"> Valor informado é o total (dividir pelas parcelas)</label><p class="muted" id="splitinfo" style="font-size:13px;margin:4px 0 0"></p></div></div>` : grpInfo}
    <label class="f not-t">Lembrar-me (alerta dentro do app)<select name="remind">${[['', 'Não lembrar'], ['0', 'No dia'], ['1', '1 dia antes'], ['2', '2 dias antes'], ['3', '3 dias antes'], ['5', '5 dias antes'], ['7', '7 dias antes']].map(([v, l]) => `<option value="${v}" ${String(t.remind ?? '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="chk"><input type="checkbox" name="fav"> Salvar como favorita</label>
    <label class="f">Observação<textarea name="note" rows="2">${esc(t.note)}</textarea></label>`, {
    onDelete: isNew ? null : () => {
      del(t.id);
      if (t.group) { const fut = txs().filter(x => x.group === t.group && x.date > t.date); if (fut.length && confirm(`Excluir também as ${fut.length} repetições futuras?`)) { fut.forEach(x => del(x.id)); txs().filter(x => x.group === t.group && x.fixed).forEach(x => save('transactions', { ...strip(x), fixed: false }, x.id)); } }
    },
    onSubmit: fd => {
      const type = fd.get('type'), amount = parseMoney(fd.get('amount'));
      if (!(amount > 0)) { toast('Informe um valor maior que zero'); return false; }
      if (type === 'transfer' && fd.get('accountId') === fd.get('toAccountId')) { toast('Escolha contas diferentes'); return false; }
      const cat = getRec(fd.get('categoryId')); const tr = type === 'transfer';
      const base = { type, amount, desc: fd.get('desc').trim() || (cat?.name ?? (tr ? 'Transferência' : 'Lançamento')), date: fd.get('date'), accountId: fd.get('accountId'), toAccountId: tr ? fd.get('toAccountId') : '', categoryId: tr ? '' : fd.get('categoryId'), paid: fd.get('paid') === 'on', note: fd.get('note') || '', remind: tr ? '' : (fd.get('remind') ?? '') };
      localStorage.setItem('fin.lastAcc', base.accountId);
      if (fd.get('fav') === 'on') save('favorites', { type, amount, desc: base.desc, accountId: base.accountId, toAccountId: base.toAccountId, categoryId: base.categoryId });
      const cardAcc = getRec(base.accountId), isCardX = type === 'expense' && cardAcc && cardAcc.type === 'card';
      if (isCardX) base.paid = true;
      if (!isNew) {
        const keep = t.invKey && t.date === base.date && t.accountId === base.accountId;
        save('transactions', { ...base, ...(t.group ? { group: t.group, gidx: t.gidx, period: t.period, fixed: t.fixed } : {}), ...(keep ? { invKey: t.invKey } : {}) }, t.id); return;
      }
      const fixed = !tr && fd.get('fixed') === 'on', rep = !tr && !fixed && fd.get('rep') === 'on';
      const n = fixed ? 24 : rep ? Math.min(120, Math.max(2, parseInt(fd.get('qty')) || 2)) : 1, period = fixed ? 'monthly' : (fd.get('period') || 'monthly');
      if (n === 1) { save('transactions', base); return; }
      let amts = Array(n).fill(base.amount);
      if (rep && fd.get('split') === 'on') { const per = Math.floor(base.amount / n * 100) / 100; amts = Array(n).fill(per); amts[n - 1] = Math.round((base.amount - per * (n - 1)) * 100) / 100; }
      const baseKey = isCardX ? invKeyOf(cardAcc, base.date) : null, g = uid();
      for (let i = 0; i < n; i++) save('transactions', { ...base, amount: amts[i], date: addPeriod(base.date, period, i), desc: fixed ? base.desc : `${base.desc} (${i + 1}/${n})`, paid: isCardX ? true : (i === 0 ? base.paid : false), group: g, gidx: i, period, fixed, ...(isCardX && !fixed && period === 'monthly' ? { invKey: shiftMonth(baseKey, i) } : {}) }, `${g}-${i}`);
      toast(fixed ? 'Despesa fixa criada (próximos 24 meses)' : `${n} lançamentos criados`);
    },
  });
  const upd = () => {
    const type = f.type.value; const tr = type === 'transfer';
    f.querySelectorAll('.only-t').forEach(e => e.classList.toggle('hide', !tr)); f.querySelectorAll('.not-t').forEach(e => e.classList.toggle('hide', tr));
    $('#lbl-acc').textContent = tr ? 'Da conta' : 'Conta'; $('#lbl-paid').textContent = type === 'income' ? 'Recebido' : type === 'expense' ? 'Pago' : 'Efetivada';
    const lf = $('#lbl-fix'); if (lf) lf.textContent = type === 'income' ? 'Receita fixa' : 'Despesa fixa';
    const ac = getRec(f.accountId.value), cardSel = !!ac && ac.type === 'card' && type === 'expense';
    f.querySelector('.paidrow').classList.toggle('hide', cardSel); f.querySelector('.cardnote').classList.toggle('hide', !cardSel);
    if (isNew && !f.dataset.splitTouched) { const sp = $('#split'); if (sp) sp.checked = cardSel; }
    updSplit();
    const cur = f.categoryId.value || t.categoryId; f.categoryId.innerHTML = '<option value="">Sem categoria</option>' + opts(cats(tr ? 'expense' : type), cur);
  };
  const updSplit = () => {
    const sp = $('#split'), info = $('#splitinfo'); if (!sp || !info) return;
    const n = Math.min(120, Math.max(2, parseInt(f.qty.value) || 2)), v = parseMoney(f.amount.value);
    info.textContent = !v ? '' : sp.checked ? `${n} × ${brl(Math.floor(v / n * 100) / 100)}` + (Math.round((v - Math.floor(v / n * 100) / 100 * n) * 100) ? ' (a última ajusta os centavos)' : '') : `${n} × ${brl(v)} = ${brl(v * n)}`;
  };
  f.querySelectorAll('input[name=type]').forEach(r => r.onchange = () => { f.categoryId.value = ''; upd(); });
  f.accountId.onchange = upd; upd();
  if (isNew) { f.addEventListener('input', updSplit); $('#split').onchange = () => { f.dataset.splitTouched = '1'; updSplit(); }; }
  if (isNew) {
    const fix = $('#fix'), rep = $('#rep'), box = f.querySelector('.rep-opts');
    fix.onchange = () => { if (fix.checked) { rep.checked = false; box.classList.add('hide'); } };
    rep.onchange = () => { if (rep.checked) fix.checked = false; box.classList.toggle('hide', !rep.checked); };
  }
}
function accModal(a) {
  const isNew = !a.id; a = { name: '', type: 'bank', initial: 0, color: '#1c7ed6', archived: false, inHome: true, brand: '', closingDay: '', dueDay: '', ...a };
  const bal = isNew ? 0 : (balances()[a.id] || 0); const days = sel => '<option value="">—</option>' + Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${String(sel) === String(i + 1) ? 'selected' : ''}>${i + 1}</option>`).join('');
  const f = openModal(isNew ? 'Nova conta' : 'Editar conta', `
    <label class="f">Nome<input name="name" value="${esc(a.name)}" required placeholder="Ex.: Nubank, Carteira"></label>
    <label class="f">Tipo<select name="type">${Object.entries(ACC_TYPES).map(([k, v]) => `<option value="${k}" ${a.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <div class="card-opts hide"><label class="f">Bandeira<select name="brand"><option value="">—</option>${BRANDS.map(b => `<option ${a.brand === b ? 'selected' : ''}>${b}</option>`).join('')}</select></label>
      <div class="row2"><label class="f">Dia do fechamento<select name="closingDay">${days(a.closingDay)}</select></label><label class="f">Dia do pagamento<select name="dueDay">${days(a.dueDay)}</select></label></div></div>
    <label class="f"><span id="lbl-init">Saldo inicial</span><input class="money" name="initial" inputmode="decimal" value="${fmtInput(a.initial)}" placeholder="0,00"></label>
    <label class="f">Cor<input name="color" type="color" value="${a.color}"></label>
    <label class="chk" id="inhomerow"><input type="checkbox" name="inHome" ${a.inHome !== false ? 'checked' : ''}> Incluir no saldo da tela inicial</label><p class="muted" id="cardnote2" style="font-size:13px;margin:0 0 8px;display:none">Cartão de crédito não entra no saldo: o dinheiro só sai quando você paga a fatura.</p>
    ${isNew ? '' : `<label class="chk"><input type="checkbox" name="archived" ${a.archived ? 'checked' : ''}> Arquivar (esconde a conta)</label><p class="muted" style="font-size:13px">Saldo atual: ${brl(bal)}</p>`}`, {
    onDelete: isNew ? null : () => { if (txs().some(t => t.accountId === a.id || t.toAccountId === a.id)) { toast('Há lançamentos nesta conta. Arquive em vez de excluir.'); return false; } del(a.id); },
    onSubmit: fd => { const type = fd.get('type'); save('accounts', { name: fd.get('name').trim(), type, initial: parseMoney(fd.get('initial')), color: fd.get('color'), archived: fd.get('archived') === 'on', inHome: fd.get('inHome') === 'on', brand: type === 'card' ? fd.get('brand') : '', closingDay: type === 'card' ? fd.get('closingDay') : '', dueDay: type === 'card' ? fd.get('dueDay') : '' }, a.id); },
  });
  const upd = () => { const c = f.type.value === 'card'; f.querySelector('.card-opts').classList.toggle('hide', !c); $('#inhomerow').style.display = c ? 'none' : ''; $('#cardnote2').style.display = c ? '' : 'none'; $('#lbl-init').textContent = c ? 'Fatura/saldo inicial (negativo = dívida)' : 'Saldo inicial'; };
  f.type.onchange = upd; upd();
}
const ICON_GROUPS = [
  ['Comida', '🍽️ 🍕 🍔 🍟 🌭 🍿 🍣 🍜 🍝 🥗 🥪 🌮 🍳 🥐 🍞 🧀 🍎 🍌 🍇 🥦 🥩 🍗 🍦 🍰 🍩 🍫 ☕ 🍺 🍷 🥤 🧃 🛒'],
  ['Casa', '🏠 🏡 🛋️ 🛏️ 🚿 🛁 🧹 🧺 🧽 🔧 🔨 🛠️ 💡 🔌 🪴 🔑 🚪 🪑 🧯 📦'],
  ['Transporte', '🚗 🚕 🚖 🚌 🚇 🚆 🚲 🛵 🏍️ 🛴 ⛽ 🅿️ 🛞 🚚 ✈️ 🚁 🚢 ⛴️ 🛣️ 🧭'],
  ['Saúde', '💊 🩺 🏥 🦷 🩹 💉 🧴 🏋️ 🧘 🏃 🚴 ❤️ 🧠 👓 🧬 🩻'],
  ['Lazer', '🎮 🎬 🎵 🎧 🎤 🎸 🎟️ 🎭 🎨 📺 📷 🏖️ 🎡 🎳 ⚽ 🏀 🎲 🧩 🎯 🏕️ 🎣'],
  ['Trabalho', '📚 📖 🎓 ✏️ 📝 💻 🖥️ 📱 🖨️ 📎 💼 🗂️ 📊 📅 🔬 🧪 🏫'],
  ['Dinheiro', '💰 💵 💳 🏦 🪙 📈 📉 💸 🧾 🤝 🎁 💎 🏷️ 🧮 💲 🏧'],
  ['Pessoas e pets', '🐶 🐱 🐾 👶 🍼 👪 👗 👟 💄 💇 ✂️ 🧸 🎂 🎈 💐 🧳'],
  ['Outros', '⭐ 📦 ❓ 🔔 📌 🌍 ☂️ 🧰 🔒 🚨 ✅ 🎄 🕯️ 🙏'],
];
function iconPicker(cur, color) {
  return `<div class="f" style="margin-top:10px"><span class="muted" style="font-size:13px">Ícone</span>
    <button type="button" class="iconbtn" id="iconbtn" style="background:${color}22">${esc(cur)}<small>trocar</small></button><input type="hidden" name="icon" value="${esc(cur)}"></div>
    <div class="picker hide" id="picker"><div class="ptabs">${ICON_GROUPS.map((g, i) => `<button type="button" data-g="${i}" class="${i === 0 ? 'on' : ''}">${g[0]}</button>`).join('')}</div><div class="pgrid" id="pgrid"></div></div>`;
}
function wireIconPicker(f) {
  const grid = $('#pgrid'), pk = $('#picker'), btn = $('#iconbtn');
  const show = i => { grid.innerHTML = ICON_GROUPS[i][1].split(' ').map(e => `<button type="button" data-e="${e}">${e}</button>`).join(''); pk.querySelectorAll('.ptabs button').forEach(b => b.classList.toggle('on', +b.dataset.g === i)); };
  btn.onclick = () => { pk.classList.toggle('hide'); if (!pk.classList.contains('hide') && !grid.innerHTML) { const cur = f.icon.value; const gi = ICON_GROUPS.findIndex(g => g[1].split(' ').includes(cur)); show(gi < 0 ? 0 : gi); } };
  pk.querySelector('.ptabs').onclick = e => { const b = e.target.closest('button'); if (b) show(+b.dataset.g); };
  grid.onclick = e => { const b = e.target.closest('button'); if (!b) return; f.icon.value = b.dataset.e; btn.firstChild.textContent = b.dataset.e; pk.classList.add('hide'); };
  f.color.oninput = () => { btn.style.background = f.color.value + '22'; };
}
function catModal(c) {
  const isNew = !c.id; c = { name: '', icon: '📦', kind: 'expense', color: PALETTE[Math.floor(Math.random() * PALETTE.length)], ...c };
  openModal(isNew ? 'Nova categoria' : 'Editar categoria', `
    <label class="f">Nome<input name="name" value="${esc(c.name)}" required></label>
    <label class="f">Cor<input name="color" type="color" value="${c.color}"></label>
    ${iconPicker(c.icon || '📦', c.color)}`, {
    onDelete: isNew ? null : () => del(c.id),
    onSubmit: fd => { save('categories', { name: fd.get('name').trim(), icon: fd.get('icon') || '📦', kind: c.kind, color: fd.get('color') }, c.id); },
  });
  wireIconPicker($('#mform'));
}
function budModal(catId) {
  const c = getRec(catId), cur = list('budgets').find(b => b.categoryId === catId);
  openModal(`Limite mensal — ${esc(c.name)}`, `<label class="f">Limite por mês (deixe vazio para remover)<input class="money" name="limit" inputmode="decimal" value="${fmtInput(cur?.limit)}" placeholder="0,00" autofocus></label>`, {
    onSubmit: fd => { const v = parseMoney(fd.get('limit')); if (v > 0) save('budgets', { categoryId: catId, limit: v }, 'bud-' + catId); else if (cur) del('bud-' + catId); },
  });
}
function goalModal(g) {
  const isNew = !g.id; g = { name: '', target: 0, saved: 0, deadline: '', ...g };
  openModal(isNew ? 'Novo objetivo' : 'Editar objetivo', `
    <label class="f">Nome<input name="name" value="${esc(g.name)}" required placeholder="Ex.: Viagem, Reserva de emergência"></label>
    <label class="f">Valor da meta<input class="money" name="target" inputmode="decimal" value="${fmtInput(g.target)}" required placeholder="0,00"></label>
    <label class="f">Já guardado<input class="money" name="saved" inputmode="decimal" value="${fmtInput(g.saved)}" placeholder="0,00"></label>
    ${isNew ? '' : '<label class="f">Guardar agora (+ valor)<input class="money" name="add" inputmode="decimal" placeholder="0,00"></label>'}
    <label class="f">Prazo (opcional)<input name="deadline" type="date" value="${g.deadline || ''}"></label>`, {
    onDelete: isNew ? null : () => del(g.id),
    onSubmit: fd => { const target = parseMoney(fd.get('target')); if (!(target > 0)) { toast('Informe o valor da meta'); return false; } save('goals', { name: fd.get('name').trim(), target, saved: parseMoney(fd.get('saved')) + parseMoney(fd.get('add')), deadline: fd.get('deadline') || '' }, g.id); },
  });
}
function cardsModal() {
  const cfg = loadCards();
  openModal('Cards da tela inicial', `<p class="muted" style="margin:0 0 6px;font-size:13px">Ligue ou desligue e mude a ordem com as setas.</p><div class="list">${cfg.map((c, i) => `<div class="item cfgrow"><div class="mid"><b>${CARD_DEFS[c.id][0]}</b></div><button type="button" class="btn sm" data-a="card-up" data-i="${i}" ${i === 0 ? 'disabled' : ''}>▲</button><button type="button" class="btn sm" data-a="card-down" data-i="${i}" ${i === cfg.length - 1 ? 'disabled' : ''}>▼</button><label class="sw"><input type="checkbox" data-a="card-toggle" data-i="${i}" ${c.on ? 'checked' : ''}><span></span></label></div>`).join('')}</div>`, {});
}

// ---------- sincronização com Supabase (REST, sem bibliotecas) ----------
const loadCfg = () => { try { return JSON.parse(localStorage.getItem('fin.sync')); } catch { return null; } };
const saveCfg = c => c ? localStorage.setItem('fin.sync', JSON.stringify(c)) : localStorage.removeItem('fin.sync');
function setSync(state, msg = '', last) {
  S.sync = { ...S.sync, state, msg, ...(last ? { last } : {}) };
  if (document.activeElement && document.activeElement.closest('#main') && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { $('#syncchip-side').textContent = syncChip(); return; }
  if (!$('#modal').classList.contains('hidden')) { $('#syncchip-side').textContent = syncChip(); return; }
  render();
}
async function authCall(kind, url, anon, email, password) {
  url = url.replace(/\/+$/, '');
  const ep = kind === 'signup' ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password';
  const r = await fetch(url + ep, { method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.msg || j.error_description || j.error || 'Falha na autenticação');
  if (!j.access_token) throw new Error('Conta criada. Confirme o e-mail recebido e depois toque em Entrar.');
  return { url, anon, email, access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, uid: j.user.id };
}
async function refreshToken(c) {
  const r = await fetch(c.url + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: c.anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: c.refresh }) });
  const j = await r.json().catch(() => ({})); if (!r.ok || !j.access_token) throw new Error('Sessão expirada. Entre novamente em Mais → Sincronização.');
  Object.assign(c, { access: j.access_token, refresh: j.refresh_token || c.refresh, exp: Date.now() + (j.expires_in || 3600) * 1000 }); saveCfg(c); return c;
}
async function api(c, method, path, body, extra = {}) {
  const go = () => fetch(c.url + path, { method, headers: { apikey: c.anon, Authorization: 'Bearer ' + c.access, 'Content-Type': 'application/json', ...extra }, body: body ? JSON.stringify(body) : undefined });
  if (Date.now() > c.exp - 60000) await refreshToken(c);
  let r = await go();
  if (r.status === 401) { await refreshToken(c); r = await go(); }
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.message || j.hint || 'Erro ' + r.status); }
  return r.status === 204 || method === 'POST' ? null : r.json();
}
let syncing = false, syncTimer = null;
function queueSync() { clearTimeout(syncTimer); syncTimer = setTimeout(() => sync(), 2000); }
async function sync() {
  const c = loadCfg(); if (!c || !c.access) return;
  if (!navigator.onLine) { setSync('offline'); return; }
  if (syncing) { queueSync(); return; }
  syncing = true; setSync('syncing');
  try {
    const dirty = [...R.values()].filter(r => r.dirty);
    for (let i = 0; i < dirty.length; i += 200) {
      const chunk = dirty.slice(i, i + 200);
      await api(c, 'POST', '/rest/v1/records?on_conflict=user_id,id', chunk.map(r => ({ id: r.id, user_id: c.uid, store: r.store, data: r.data, updated_at: r.updated_at, deleted: r.deleted })), { Prefer: 'resolution=merge-duplicates,return=minimal' });
      for (const r of chunk) { const cur = R.get(r.id); if (cur && cur.updated_at === r.updated_at) { cur.dirty = 0; DB.put(cur); } }
    }
    let cursor = (await DB.getMeta('cursor')) || '1970-01-01T00:00:00Z';
    for (;;) {
      const rows = await api(c, 'GET', `/rest/v1/records?select=id,store,data,updated_at,deleted,synced_at&synced_at=gte.${encodeURIComponent(cursor)}&order=synced_at.asc&limit=1000`);
      for (const x of rows) {
        const loc = R.get(x.id);
        if (!loc || Date.parse(x.updated_at) > Date.parse(loc.updated_at)) { const rec = { id: x.id, store: x.store, data: x.data, updated_at: x.updated_at, deleted: x.deleted, dirty: 0 }; R.set(x.id, rec); DB.put(rec); }
        cursor = x.synced_at;
      }
      if (rows.length < 1000) break;
    }
    await DB.setMeta('cursor', cursor);
    setSync('ok', '', Date.now());
  } catch (e) {
    setSync(navigator.onLine ? 'error' : 'offline', e.message === 'Failed to fetch' ? 'Sem conexão com o servidor.' : e.message);
  } finally { syncing = false; }
}

// ---------- backup ----------
function exportJson() {
  const blob = new Blob([JSON.stringify({ app: 'financas', v: 1, records: [...R.values()].map(({ dirty, ...r }) => r) }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `financas-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function importJson(file) {
  try {
    const j = JSON.parse(await file.text()); if (j.app !== 'financas') throw 0; let n = 0;
    for (const r of j.records) { const loc = R.get(r.id); if (!loc || Date.parse(r.updated_at) > Date.parse(loc.updated_at)) { const rec = { ...r, dirty: 1 }; R.set(r.id, rec); DB.put(rec); n++; } }
    toast(`${n} registros importados`); queueSync(); render();
  } catch { toast('Arquivo inválido'); }
}


// ---------- bloqueio por PIN + biometria (por aparelho) ----------
const LOCK_KEY = 'fin.lock';
const getLock = () => { try { return JSON.parse(localStorage.getItem(LOCK_KEY)); } catch { return null; } };
const setLock = l => l ? localStorage.setItem(LOCK_KEY, JSON.stringify(l)) : localStorage.removeItem(LOCK_KEY);
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const canCrypto = () => !!(window.crypto && crypto.subtle);
async function hashPin(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(salt), iterations: 150000, hash: 'SHA-256' }, key, 256));
}
const verifyPin = async (lk, pin) => (await hashPin(pin, lk.salt)) === lk.hash;
let locked = false, pinBuf = '', lockTimer = null, busy = false;
const lockWait = () => Math.max(0, Math.ceil(((+localStorage.getItem('fin.lockUntil') || 0) - Date.now()) / 1000));
function showLock() {
  if (!getLock()) return; locked = true; pinBuf = ''; S.lockMode = ''; document.body.classList.add('locked'); $('#lock').classList.remove('hidden'); renderLock();
  if (getLock().bioId) setTimeout(tryBio, 250);
}
function unlock() {
  locked = false; pinBuf = ''; S.hiddenAt = null; clearInterval(lockTimer); document.body.classList.remove('locked'); $('#lock').classList.add('hidden'); $('#lock').innerHTML = '';
  render(); if (S.toastPending) { S.toastPending = false; const n = alerts().length; if (n) toast(`Você tem ${n} pendência${n > 1 ? 's' : ''} para ver`); }
}
function renderLock(msg = '', shake = false) {
  const lk = getLock(), el = $('#lock'); if (!lk) return;
  if (S.lockMode === 'forgot') {
    const cfg = loadCfg(), can = cfg && cfg.url && cfg.email;
    el.innerHTML = `<div class="lockbox"><div class="lk-ico">🔑</div><h2>Esqueci o PIN</h2>${can ? `<p class="muted">Para remover o PIN, confirme a senha da sua conta (${esc(cfg.email)}). Seus dados continuam salvos.</p><input id="fg-pass" type="password" class="lk-input" placeholder="Senha da conta" autocomplete="current-password"><p class="exp">${esc(msg)}</p><button class="btn primary big" data-a="forgot-ok">Remover PIN</button>` : `<p class="muted">Este aparelho não está conectado à nuvem. A única saída é apagar os dados deste aparelho, e eles não podem ser recuperados sem sincronização.</p><button class="btn danger big" data-a="forgot-wipe">Apagar dados e remover PIN</button>`}<button class="btn big" data-a="forgot-back" style="margin-top:10px">Voltar</button></div>`;
    return;
  }
  const w = lockWait();
  const dots = Array.from({ length: lk.len }, (_, i) => `<i class="${i < pinBuf.length ? 'on' : ''}"></i>`).join('');
  const key = d => `<button type="button" class="k" data-a="lk-digit" data-d="${d}" ${w ? 'disabled' : ''}>${d}</button>`;
  el.innerHTML = `<div class="lockbox"><div class="lk-ico">🔒</div><h2>Minhas Finanças</h2><p class="muted" id="lk-msg">${w ? `Muitas tentativas. Aguarde ${w} s.` : esc(msg) || 'Digite o PIN'}</p>
    <div class="dots ${shake ? 'shake' : ''}">${dots}</div>
    <div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(key).join('')}${lk.bioId ? '<button type="button" class="k ghost" data-a="lk-bio" title="Digital ou rosto">🖐️</button>' : '<span></span>'}${key(0)}<button type="button" class="k ghost" data-a="lk-back" aria-label="Apagar">⌫</button></div>
    <a href="#" class="lnk" data-a="pin-forgot">Esqueci o PIN</a></div>`;
  clearInterval(lockTimer); if (w) lockTimer = setInterval(() => { if (!lockWait()) { clearInterval(lockTimer); renderLock(); } else renderLock(msg); }, 1000);
}
async function tryUnlockWithPin() {
  const lk = getLock(); if (busy || pinBuf.length !== lk.len || lockWait()) return; busy = true;
  try {
    if (await verifyPin(lk, pinBuf)) { localStorage.removeItem('fin.lockFails'); localStorage.removeItem('fin.lockUntil'); busy = false; unlock(); return; }
    const f = (+localStorage.getItem('fin.lockFails') || 0) + 1; localStorage.setItem('fin.lockFails', f); pinBuf = '';
    if (f % 5 === 0) { const sec = Math.min(900, 30 * 2 ** (f / 5 - 1)); localStorage.setItem('fin.lockUntil', Date.now() + sec * 1000); renderLock('', true); }
    else renderLock(`PIN incorreto (${5 - f % 5} tentativa${5 - f % 5 > 1 ? 's' : ''} antes da pausa)`, true);
  } finally { busy = false; }
}
async function tryBio() {
  const lk = getLock(); if (!locked || !lk?.bioId || lockWait()) return;
  try {
    await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: 'public-key', id: unb64(lk.bioId) }], userVerification: 'required', timeout: 60000 } });
    unlock();
  } catch { /* cancelou ou falhou: segue no PIN */ }
}
async function bioRegister() {
  const lk = getLock(); if (!lk) return;
  try {
    const cred = await navigator.credentials.create({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: 'Minhas Finanças' }, user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'financas', displayName: 'Minhas Finanças' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 60000, attestation: 'none' } });
    lk.bioId = b64(cred.rawId); setLock(lk); toast('Biometria ativada'); render();
  } catch { toast('Não foi possível ativar a biometria'); }
}
function pinModal(mode) {
  const lk = getLock(); const inp = (n, l) => `<label class="f">${l}<input class="pin-in" name="${n}" type="password" inputmode="numeric" maxlength="6" autocomplete="off" required></label>`;
  openModal(mode === 'create' ? 'Criar PIN' : mode === 'change' ? 'Trocar PIN' : 'Remover PIN',
    `${mode !== 'create' ? inp('cur', 'PIN atual') : ''}${mode !== 'remove' ? inp('p1', 'Novo PIN (4 a 6 dígitos)') + inp('p2', 'Repita o PIN') : ''}`, {
    submitLabel: mode === 'remove' ? 'Remover' : 'Salvar',
    onSubmit: fd => {
      (async () => {
        if (!canCrypto()) { toast('O PIN precisa de HTTPS (use o endereço do GitHub Pages)'); return; }
        if (mode !== 'create' && !(await verifyPin(lk, fd.get('cur')))) { toast('PIN atual incorreto'); return; }
        if (mode === 'remove') { setLock(null); closeModal(); render(); toast('PIN removido'); return; }
        const p1 = fd.get('p1'); if (!/^\d{4,6}$/.test(p1)) { toast('Use de 4 a 6 números'); return; } if (p1 !== fd.get('p2')) { toast('Os PINs não são iguais'); return; }
        const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
        setLock({ salt, hash: await hashPin(p1, salt), len: p1.length, timeout: lk?.timeout ?? 1, bioId: lk?.bioId || null });
        closeModal(); render(); toast(mode === 'create' ? 'PIN criado' : 'PIN alterado');
      })(); return false;
    },
  });
}

// ---------- eventos ----------
function payInvoice(accId, key) {
  const a = getRec(accId), inv = invoice(a, key); const from = accounts().find(x => x.type !== 'card' && !x.archived);
  if (!from) { toast('Crie uma conta para pagar a fatura'); return; }
  txModal({ type: 'transfer', amount: inv.remaining > 0 ? inv.remaining : inv.total, desc: `Pagamento fatura ${a.name}`, accountId: from.id, toAccountId: a.id, paid: true });
}
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]'); if (!el) return; const a = el.dataset.a, id = el.dataset.id;
  if (el.tagName === 'A') e.preventDefault();
  if (a === 'toggle-paid') { e.stopPropagation(); const t = getRec(id); save('transactions', { ...strip(t), paid: !t.paid }, id); render(); toast(t.paid ? 'Marcado como pendente' : (t.type === 'income' ? 'Marcado como recebido' : 'Marcado como pago')); return; }
  if (a.startsWith('card-')) {
    const cfg = loadCards(), i = +el.dataset.i;
    if (a === 'card-toggle') cfg[i].on = !cfg[i].on; else { const j = a === 'card-up' ? i - 1 : i + 1; [cfg[i], cfg[j]] = [cfg[j], cfg[i]]; }
    saveCards(cfg); const top = $('.sheet')?.scrollTop; cardsModal(); if (top) $('.sheet').scrollTop = top; return;
  }
  if (a === 'lk-digit') { if (!locked || busy || lockWait()) return; const lk = getLock(); if (pinBuf.length < lk.len) { pinBuf += el.dataset.d; renderLock(); tryUnlockWithPin(); } return; }
  if (a === 'lk-back') { pinBuf = pinBuf.slice(0, -1); renderLock(); return; }
  if (a === 'lk-bio') { tryBio(); return; }
  if (a === 'pin-forgot') { S.lockMode = 'forgot'; renderLock(); return; }
  if (a === 'forgot-back') { S.lockMode = ''; pinBuf = ''; renderLock(); return; }
  if (a === 'forgot-ok') {
    const cfg = loadCfg(), pass = $('#fg-pass').value; if (!pass) { renderLock('Digite a senha.'); return; }
    try { await authCall('login', cfg.url, cfg.anon, cfg.email, pass); setLock(null); localStorage.removeItem('fin.lockFails'); localStorage.removeItem('fin.lockUntil'); unlock(); toast('PIN removido'); }
    catch (err) { S.lockMode = 'forgot'; renderLock(err.message === 'Failed to fetch' ? 'Sem internet para confirmar a senha.' : 'Senha incorreta.'); }
    return;
  }
  if (a === 'forgot-wipe') { if (confirm('Apagar TODOS os dados deste aparelho e remover o PIN?')) { await DB.clear(); R.clear(); await seedDefaults(); setLock(null); unlock(); toast('Dados locais apagados'); } return; }
  switch (a) {
    case 'pin-create': pinModal('create'); break;
    case 'pin-change': pinModal('change'); break;
    case 'pin-remove': pinModal('remove'); break;
    case 'lock-now': showLock(); break;
    case 'bio-on': bioRegister(); break;
    case 'bio-off': { const lk = getLock(); lk.bioId = null; setLock(lk); render(); toast('Biometria desativada'); break; }
    case 'open-invoice': { const ac = getRec(id); if (!ac) break; S.invAcc = id; S.invKey = el.dataset.key || urgentKey(ac); S.prevView = S.view === 'invoice' ? S.prevView : S.view; S.view = 'invoice'; render(); window.scrollTo(0, 0); break; }
    case 'inv-back': S.view = S.prevView || 'acc'; render(); break;
    case 'open-list': S.listKind = el.dataset.k; S.listFilter = 'all'; S.view = 'list'; render(); window.scrollTo(0, 0); break;
    case 'list-back': S.view = 'home'; render(); break;
    case 'lfilter': S.listFilter = el.dataset.f; render(); break;
    case 'inv-open': S.invKey = el.dataset.key; render(); window.scrollTo(0, 0); break;
    case 'iprev': S.invKey = shiftMonth(S.invKey, -1); render(); break;
    case 'inext': S.invKey = shiftMonth(S.invKey, 1); render(); break;
    case 'nav': { S.view = el.dataset.v; render(); window.scrollTo(0, 0); const m = $('#main'); m.classList.remove('enter'); void m.offsetWidth; m.classList.add('enter'); break; }
    case 'mprev': S.month = shiftMonth(S.month, -1); render(); break;
    case 'mnext': S.month = shiftMonth(S.month, 1); render(); break;
    case 'yprev': S.gyear--; render(); break;
    case 'ynext': S.gyear++; render(); break;
    case 'filter': S.filter = el.dataset.f; render(); break;
    case 'gmode': S.gmode = el.dataset.v; render(); break;
    case 'gkind': S.gkind = el.dataset.v; render(); break;
    case 'gstatus': S.gstatus = el.dataset.v; render(); break;
    case 'gcat': if (!id) S.gcats = []; else S.gcats = S.gcats.includes(id) ? S.gcats.filter(x => x !== id) : [...S.gcats, id]; render(); break;
    case 'gcat1': S.gcats = [id]; render(); window.scrollTo(0, 0); break;
    case 'gmonth': S.month = el.dataset.m; S.gyear = +el.dataset.m.slice(0, 4); S.gmode = 'month'; render(); window.scrollTo(0, 0); break;
    case 'new-tx': txModal({}); break;
    case 'edit-tx': { const t = getRec(id); if (t) txModal(t); break; }
    case 'use-fav': { const f = getRec(id); if (f) txModal({ ...strip(f), date: today() }); break; }
    case 'del-fav': e.stopPropagation(); if (confirm('Remover esta favorita?')) { del(id); render(); } break;
    case 'pay-invoice': payInvoice(id, el.dataset.key); break;
    case 'new-acc': accModal({}); break;
    case 'new-card': accModal({ type: 'card', name: '', color: '#9c36b5' }); break;
    case 'edit-acc': accModal(getRec(id)); break;
    case 'new-cat': catModal({ kind: el.dataset.k }); break;
    case 'edit-cat': catModal(getRec(id)); break;
    case 'edit-bud': budModal(id); break;
    case 'new-goal': goalModal({}); break;
    case 'edit-goal': goalModal(getRec(id)); break;
    case 'cards-cfg': cardsModal(); break;
    case 'export': exportJson(); break;
    case 'import': $('#importfile').click(); break;
    case 'install': S.deferredInstall.prompt(); S.deferredInstall = null; render(); break;
    case 'sync-now': sync(); break;
    case 'logout': saveCfg(null); await DB.setMeta('cursor', undefined); setSync('off'); break;
    case 'login': case 'signup': {
      const url = $('#s_url').value.trim(), anon = $('#s_anon').value.trim(), email = $('#s_email').value.trim(), pass = $('#s_pass').value;
      if (!url || !anon || !email || !pass) { setSync('off', 'Preencha todos os campos.'); break; }
      try { setSync('syncing'); const c = await authCall(a, url, anon, email, pass); saveCfg(c); await DB.setMeta('cursor', undefined); await sync(); extendFixed(); render(); } catch (err) { saveCfg({ url, anon, email }); setSync('off', err.message); }
      break;
    }
    case 'reset': if (confirm('Apagar TODOS os dados deste aparelho? (O que já está na nuvem não é apagado.)')) { await DB.clear(); R.clear(); await seedDefaults(); render(); toast('Dados locais apagados'); } break;
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { S.q = e.target.value; $('#txlist').innerHTML = txListHtml(); }
  if (e.target.classList && e.target.classList.contains('money')) maskMoney(e.target, e.data);
  if (e.target.classList && e.target.classList.contains('pin-in')) e.target.value = e.target.value.replace(/\D/g, '');
});
document.addEventListener('change', e => {
  if (e.target.id === 'lock-timeout') { const lk = getLock(); lk.timeout = +e.target.value; setLock(lk); toast('Salvo'); }
  if (e.target.id === 'pref-inv') { save('settings', { ...strip(prefs()), byInvoice: e.target.checked }, 'set-main'); render(); }
  if (e.target.id === 'theme') { localStorage.setItem('fin.theme', e.target.value); applyTheme(); }
  if (e.target.id === 'importfile' && e.target.files[0]) { importJson(e.target.files[0]); e.target.value = ''; }
});
function applyTheme() {
  const t = localStorage.getItem('fin.theme') || 'dark';
  const r = t === 'auto' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t;
  document.documentElement.dataset.theme = r;
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = r === 'light' ? '#f3f5fb' : '#0a0e17';
}
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => { if (localStorage.getItem('fin.theme') === 'auto') applyTheme(); });
document.addEventListener('keydown', e => {
  if (!locked || S.lockMode === 'forgot' || busy || lockWait()) return; const lk = getLock();
  if (/^\d$/.test(e.key) && pinBuf.length < lk.len) { pinBuf += e.key; renderLock(); tryUnlockWithPin(); }
  else if (e.key === 'Backspace') { pinBuf = pinBuf.slice(0, -1); renderLock(); }
});
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.deferredInstall = e; });
window.addEventListener('online', () => sync());
window.addEventListener('offline', () => { if (loadCfg()?.access) setSync('offline'); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { if (!locked && S.hiddenAt == null) S.hiddenAt = Date.now(); return; }
  const lk = getLock();
  if (lk && !locked && S.hiddenAt != null && Date.now() - S.hiddenAt >= lk.timeout * 60000) showLock();
  S.hiddenAt = null;
  sync(); if (!locked && $('#modal').classList.contains('hidden')) { extendFixed(); render(); }
});
setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 60000);

// ---------- inicialização ----------
(async function init() {
  applyTheme();
  await DB.open();
  (await DB.all()).forEach(r => R.set(r.id, r));
  await seedDefaults();
  extendFixed();
  if (loadCfg()?.access) S.sync.state = 'idle';
  S.toastPending = true;
  if (getLock() && canCrypto()) showLock();
  render();
  if (!locked) { S.toastPending = false; const n = alerts().length; if (n) toast(`Você tem ${n} pendência${n > 1 ? 's' : ''} para ver`); }
  if (window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then(v => { S.bioAvail = !!v; if (!locked && S.view === 'more') render(); }).catch(() => { });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  sync();
})();
