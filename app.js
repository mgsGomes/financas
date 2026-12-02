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
function addMonths(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(y, m - 1 + n, 1);
  t.setDate(Math.min(d, new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()));
  return ymd(t);
}
function shiftMonth(k, n) { const [y, m] = k.split('-').map(Number); const t = new Date(y, m - 1 + n, 1); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}`; }
function monthLabel(k) { const [y, m] = k.split('-').map(Number); const s = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1); }
function dayLabel(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' }); }
function parseMoney(v) {
  let s = String(v || '').trim().replace(/[R$\s]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s); return isNaN(n) ? 0 : Math.round(n * 100) / 100;
}
const fmtInput = n => (n ? String(n).replace('.', ',') : '');
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 2600); }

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
  const acc = { id: 'acc-carteira', store: 'accounts', data: { name: 'Carteira', type: 'wallet', initial: 0, color: '#2f9e44', archived: false }, updated_at: epoch, deleted: false, dirty: 1 };
  if (!R.has(acc.id)) { R.set(acc.id, acc); DB.put(acc); }
  await DB.setMeta('seeded', 1);
}

// ---------- cálculos ----------
const ACC_TYPES = { wallet: 'Carteira', bank: 'Conta bancária', savings: 'Poupança / Investimento', card: 'Cartão de crédito' };
const accounts = () => list('accounts').sort((a, b) => a.name.localeCompare(b.name));
const cats = kind => list('categories').filter(c => !kind || c.kind === kind).sort((a, b) => a.name.localeCompare(b.name));
const txs = () => list('transactions');
function balances() {
  const b = {}; accounts().forEach(a => b[a.id] = Number(a.initial) || 0);
  txs().forEach(t => {
    if (!t.paid) return; const v = Number(t.amount) || 0;
    if (t.type === 'expense' && t.accountId in b) b[t.accountId] -= v;
    else if (t.type === 'income' && t.accountId in b) b[t.accountId] += v;
    else if (t.type === 'transfer') { if (t.accountId in b) b[t.accountId] -= v; if (t.toAccountId in b) b[t.toAccountId] += v; }
  });
  return b;
}
function monthTxs(k) { return txs().filter(t => t.date && t.date.startsWith(k)); }
function monthSums(k) {
  let inc = 0, exp = 0;
  monthTxs(k).forEach(t => { if (t.type === 'income') inc += +t.amount; else if (t.type === 'expense') exp += +t.amount; });
  return { inc, exp, bal: inc - exp };
}
function spentByCat(k) {
  const m = {}; monthTxs(k).filter(t => t.type === 'expense').forEach(t => { const c = t.categoryId || '_'; m[c] = (m[c] || 0) + +t.amount; }); return m;
}

// ---------- estado de UI ----------
const S = { view: 'home', month: today().slice(0, 7), filter: 'all', q: '', sync: { state: 'off', msg: '' }, deferredInstall: null };
const NAV = [['home', '🏠', 'Início'], ['tx', '🧾', 'Transações'], ['budget', '🎯', 'Orçamento'], ['acc', '🏦', 'Contas'], ['more', '⚙️', 'Mais']];

// ---------- gráfico de rosca ----------
function donut(items) {
  const total = items.reduce((s, i) => s + i.value, 0); if (!total) return '';
  const r = 52, C = 2 * Math.PI * r; let off = 0;
  const arcs = items.map(i => { const len = (i.value / total) * C; const a = `<circle r="${r}" cx="70" cy="70" fill="none" stroke="${i.color}" stroke-width="22" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"/>`; off += len; return a; }).join('');
  return `<svg width="140" height="140" viewBox="0 0 140 140">${arcs}<text x="70" y="66" text-anchor="middle" font-size="11" fill="currentColor" opacity=".6">Despesas</text><text x="70" y="83" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">${brl(total).replace(/ /g, ' ')}</text></svg>`;
}

// ---------- views ----------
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
  return `<div class="item" data-a="edit-tx" data-id="${t.id}">
    <div class="ico" style="background:${color}22">${icon}</div>
    <div class="mid"><b>${esc(t.desc || (c ? c.name : 'Lançamento'))}</b><small>${sub}</small></div>
    <div class="val ${cls}">${sign} ${brl(t.amount)}<small>${t.date.split('-').reverse().slice(0, 2).join('/')}</small></div>
    <button class="dot ${t.paid ? 'ok' : ''}" data-a="toggle-paid" data-id="${t.id}" title="${t.paid ? 'Pago/recebido' : 'Pendente'}">${t.paid ? '✓' : ''}</button>
  </div>`;
}
function viewHome() {
  const bal = balances(); const total = accounts().filter(a => !a.archived).reduce((s, a) => s + (bal[a.id] || 0), 0);
  const sums = monthSums(S.month);
  const sp = spentByCat(S.month);
  const items = Object.entries(sp).map(([id, v]) => { const c = getRec(id); return { label: c ? c.name : 'Sem categoria', value: v, color: c ? c.color : '#868e96' }; }).sort((a, b) => b.value - a.value);
  const sumExp = items.reduce((s, i) => s + i.value, 0);
  const recent = monthTxs(S.month).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  const buds = list('budgets').map(b => ({ ...b, c: getRec(b.categoryId), spent: sp[b.categoryId] || 0 })).filter(b => b.c && b.limit > 0).sort((a, b) => b.spent / b.limit - a.spent / a.limit).slice(0, 3);
  return `<div class="top">${monthBar()}<h1>Saldo atual</h1><div class="bal">${brl(total)}<small>Soma de todas as contas · ${syncChip()}</small></div></div>
  <div class="wrap">
    <div class="row2">
      <div class="card kpi"><small>Receitas do mês</small><b class="inc">${brl(sums.inc)}</b></div>
      <div class="card kpi"><small>Despesas do mês</small><b class="exp">${brl(sums.exp)}</b></div>
    </div>
    <div class="card kpi"><small>Balanço do mês</small><b class="${sums.bal >= 0 ? 'inc' : 'exp'}">${brl(sums.bal)}</b></div>
    <div class="grid2">
      <div class="card"><h3>Despesas por categoria</h3>${items.length ? `<div class="donutwrap">${donut(items)}<div class="legend">${items.slice(0, 6).map(i => `<div><i style="background:${i.color}"></i>${esc(i.label)}<span>${Math.round(i.value / sumExp * 100)}%</span></div>`).join('')}</div></div>` : '<div class="empty">Sem despesas neste mês.</div>'}</div>
      <div class="card"><h3>Orçamento <a href="#" data-a="nav" data-v="budget" style="font-size:13px;color:var(--primary)">ver tudo</a></h3>${buds.length ? buds.map(budRow).join('') : '<div class="empty">Defina limites por categoria na aba Orçamento.</div>'}</div>
    </div>
    <div class="card"><h3>Últimos lançamentos <a href="#" data-a="nav" data-v="tx" style="font-size:13px;color:var(--primary)">ver todos</a></h3>
      <div class="list">${recent.length ? recent.map(txRow).join('') : '<div class="empty">Nenhum lançamento neste mês. Toque no + para começar.</div>'}</div></div>
  </div>`;
}
function budRow(b) {
  const pct = Math.min(100, Math.round(b.spent / b.limit * 100)), over = b.spent > b.limit;
  return `<div class="item" data-a="edit-bud" data-id="${b.categoryId}"><div class="ico" style="background:${b.c.color}22">${b.c.icon}</div>
    <div class="mid"><b>${esc(b.c.name)}</b><small>${brl(b.spent)} de ${brl(b.limit)}</small><div class="bar"><i style="width:${pct}%;background:${over ? 'var(--exp)' : pct > 80 ? 'var(--warn)' : 'var(--primary)'}"></i></div></div>
    <div class="val ${over ? 'exp' : ''}">${pct}%</div></div>`;
}
function filteredTxs() {
  const q = S.q.trim().toLowerCase();
  return monthTxs(S.month).filter(t => (S.filter === 'all' || t.type === S.filter) && (!q || (t.desc || '').toLowerCase().includes(q) || (getRec(t.categoryId)?.name || '').toLowerCase().includes(q))).sort((a, b) => b.date.localeCompare(a.date));
}
function txListHtml() {
  const rows = filteredTxs(); if (!rows.length) return '<div class="empty">Nada por aqui.</div>';
  let last = '', h = '';
  rows.forEach(t => { if (t.date !== last) { h += `<div class="daytitle">${dayLabel(t.date)}</div>`; last = t.date; } h += txRow(t); });
  return h;
}
function viewTx() {
  const s = monthSums(S.month);
  return `<div class="top" style="padding-bottom:22px">${monthBar()}<div class="muted" style="color:#fff;opacity:.9;font-size:14px">Receitas <b>${brl(s.inc)}</b> · Despesas <b>${brl(s.exp)}</b></div></div>
  <div class="chips">${[['all', 'Todas'], ['expense', 'Despesas'], ['income', 'Receitas'], ['transfer', 'Transferências']].map(([k, l]) => `<button class="${S.filter === k ? 'on' : ''}" data-a="filter" data-f="${k}">${l}</button>`).join('')}</div>
  <input class="search" id="q" placeholder="Buscar descrição ou categoria" value="${esc(S.q)}">
  <div class="wrap plain"><div class="card"><div class="list" id="txlist">${txListHtml()}</div></div></div>`;
}
function viewBudget() {
  const sp = spentByCat(S.month), budgets = Object.fromEntries(list('budgets').map(b => [b.categoryId, b.limit]));
  const ex = cats('expense'); const withB = ex.filter(c => budgets[c.id] > 0), without = ex.filter(c => !(budgets[c.id] > 0));
  const tl = withB.reduce((s, c) => s + budgets[c.id], 0), ts = withB.reduce((s, c) => s + (sp[c.id] || 0), 0);
  return `<div class="top" style="padding-bottom:22px">${monthBar()}<h1>Orçamento do mês</h1><div class="bal">${brl(ts)}<small>de ${brl(tl)} planejados</small></div></div>
  <div class="wrap plain" style="margin-top:12px"><div class="card"><h3>Com limite</h3><div class="list">${withB.length ? withB.map(c => budRow({ categoryId: c.id, c, spent: sp[c.id] || 0, limit: budgets[c.id] })).join('') : '<div class="empty">Toque em uma categoria abaixo para definir um limite mensal.</div>'}</div></div>
  <div class="card"><h3>Sem limite</h3><div class="list">${without.map(c => `<div class="item" data-a="edit-bud" data-id="${c.id}"><div class="ico" style="background:${c.color}22">${c.icon}</div><div class="mid"><b>${esc(c.name)}</b><small>Gasto no mês: ${brl(sp[c.id] || 0)}</small></div><div class="val muted">Definir</div></div>`).join('')}</div></div></div>`;
}
function viewAcc() {
  const bal = balances(); const all = accounts();
  const total = all.filter(a => !a.archived).reduce((s, a) => s + (bal[a.id] || 0), 0);
  const row = a => `<div class="item" data-a="edit-acc" data-id="${a.id}"><div class="ico" style="background:${a.color}22">${a.type === 'card' ? '💳' : a.type === 'bank' ? '🏦' : a.type === 'savings' ? '🐷' : '👛'}</div>
    <div class="mid"><b>${esc(a.name)}${a.archived ? ' (arquivada)' : ''}</b><small>${ACC_TYPES[a.type]}</small></div>
    <div class="val ${bal[a.id] < 0 ? 'exp' : ''}">${a.type === 'card' ? brl(-(bal[a.id] || 0)) + '<small>fatura</small>' : brl(bal[a.id])}</div></div>`;
  return `<div class="top" style="padding-bottom:22px"><h1>Saldo total</h1><div class="bal">${brl(total)}</div></div>
  <div class="wrap plain" style="margin-top:12px"><div class="card"><div class="list">${all.map(row).join('')}</div></div><button class="btn primary big" data-a="new-acc">+ Nova conta ou cartão</button></div>`;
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
  const cfg = loadCfg(); const theme = localStorage.getItem('fin.theme') || 'auto';
  const catRow = c => `<div class="item" data-a="edit-cat" data-id="${c.id}"><div class="ico" style="background:${c.color}22">${c.icon}</div><div class="mid"><b>${esc(c.name)}</b></div></div>`;
  return `<div class="pagehead"><h2>Mais</h2></div><div class="wrap plain">
  <div class="card"><h3>Sincronização <span class="chip ${S.sync.state === 'ok' ? 'ok' : S.sync.state === 'error' ? 'err' : ''}">${syncChip()}</span></h3>
    ${cfg && cfg.access ? `<p class="muted" style="margin:0 0 10px">Conectado como <b>${esc(cfg.email)}</b>. Os dados ficam salvos neste aparelho e sincronizam quando houver internet.</p>${S.sync.msg ? `<p class="exp">${esc(S.sync.msg)}</p>` : ''}<div class="btns"><button class="btn primary" data-a="sync-now">Sincronizar agora</button><button class="btn danger" data-a="logout">Sair</button></div>` :
      `<p class="muted" style="margin:0">Use o mesmo projeto Supabase e a mesma conta no celular e no computador (veja o LEIAME).</p>
      <label class="f">URL do projeto<input id="s_url" placeholder="https://xxxx.supabase.co" value="${esc(cfg?.url || '')}"></label>
      <label class="f">Chave anon (public)<input id="s_anon" placeholder="eyJ..." value="${esc(cfg?.anon || '')}"></label>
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
  const views = { home: viewHome, tx: viewTx, budget: viewBudget, acc: viewAcc, more: viewMore };
  $('#main').innerHTML = views[S.view]();
  const nav = NAV.map(([k, i, l]) => `<button class="${S.view === k ? 'on' : ''}" data-a="nav" data-v="${k}"><span class="ic">${i}</span>${l}</button>`).join('');
  $('#bnav').innerHTML = nav;
  $('#nav').innerHTML = NAV.map(([k, i, l]) => `<button class="${S.view === k ? 'on' : ''}" data-a="nav" data-v="${k}">${i} ${l}</button>`).join('');
  const sc = $('#syncchip-side'); sc.textContent = syncChip(); sc.className = 'chip ' + (S.sync.state === 'ok' ? 'ok' : S.sync.state === 'error' ? 'err' : '');
}

// ---------- modal ----------
function closeModal() { $('#modal').classList.add('hidden'); $('#modal').innerHTML = ''; }
function openModal(title, body, { onSubmit, onDelete, extra = '' } = {}) {
  const m = $('#modal');
  m.innerHTML = `<form class="sheet" id="mform"><h3>${title}</h3>${body}<div class="btns">${onDelete ? '<button type="button" class="btn danger" id="mdel">Excluir</button>' : ''}<button type="button" class="btn" id="mcancel">Cancelar</button><button class="btn primary">Salvar</button></div>${extra}</form>`;
  m.classList.remove('hidden');
  $('#mcancel').onclick = closeModal;
  if (onDelete) $('#mdel').onclick = () => { if (confirm('Excluir? Isso não pode ser desfeito.') && onDelete() !== false) { closeModal(); render(); } };
  $('#mform').onsubmit = e => { e.preventDefault(); if (onSubmit(new FormData(e.target)) !== false) { closeModal(); render(); } };
  m.onclick = e => { if (e.target === m) closeModal(); };
  return $('#mform');
}
const opts = (arr, sel) => arr.map(o => `<option value="${o.id}" ${o.id === sel ? 'selected' : ''}>${esc(o.icon ? o.icon + ' ' : '')}${esc(o.name)}</option>`).join('');

function txModal(t) {
  const isNew = !t.id; const accs = accounts().filter(a => !a.archived || a.id === t.accountId);
  if (!accs.length) { toast('Crie uma conta primeiro'); return; }
  const lastAcc = localStorage.getItem('fin.lastAcc');
  t = { type: 'expense', amount: '', desc: '', date: today(), accountId: accs.find(a => a.id === lastAcc) ? lastAcc : accs[0].id, toAccountId: '', categoryId: '', paid: true, note: '', ...t };
  const f = openModal(isNew ? 'Novo lançamento' : 'Editar lançamento', `
    <div class="seg">${[['expense', 'e', 'Despesa'], ['income', 'i', 'Receita'], ['transfer', 't', 'Transferência']].map(([v, c, l]) => `<label class="${c}"><input type="radio" name="type" value="${v}" ${t.type === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <label class="f">Valor<input name="amount" inputmode="decimal" placeholder="0,00" value="${fmtInput(t.amount)}" required autofocus style="font-size:24px;font-weight:700"></label>
    <label class="f">Descrição<input name="desc" value="${esc(t.desc)}" placeholder="Ex.: Mercado, Salário"></label>
    <label class="f">Data<input name="date" type="date" value="${t.date}" required></label>
    <label class="f"><span id="lbl-acc">Conta</span><select name="accountId">${opts(accs, t.accountId)}</select></label>
    <label class="f only-t">Para a conta<select name="toAccountId">${opts(accounts().filter(a => !a.archived), t.toAccountId)}</select></label>
    <label class="f not-t">Categoria<select name="categoryId"></select></label>
    <label class="chk"><input type="checkbox" name="paid" ${t.paid ? 'checked' : ''}> <span id="lbl-paid">Pago</span></label>
    ${isNew ? '<label class="f not-t">Repetir (parcelas / meses)<input name="n" type="number" min="1" max="60" value="1"></label>' : ''}
    <label class="f">Observação<textarea name="note" rows="2">${esc(t.note)}</textarea></label>`, {
    onDelete: isNew ? null : () => del(t.id),
    onSubmit: fd => {
      const type = fd.get('type'), amount = parseMoney(fd.get('amount'));
      if (!(amount > 0)) { toast('Informe um valor maior que zero'); return false; }
      if (type === 'transfer' && fd.get('accountId') === fd.get('toAccountId')) { toast('Escolha contas diferentes'); return false; }
      const cat = getRec(fd.get('categoryId'));
      const base = { type, amount, desc: fd.get('desc').trim() || (cat?.name ?? (type === 'transfer' ? 'Transferência' : 'Lançamento')), date: fd.get('date'), accountId: fd.get('accountId'), toAccountId: type === 'transfer' ? fd.get('toAccountId') : '', categoryId: type === 'transfer' ? '' : fd.get('categoryId'), paid: fd.get('paid') === 'on', note: fd.get('note') || '' };
      localStorage.setItem('fin.lastAcc', base.accountId);
      const n = isNew && type !== 'transfer' ? Math.max(1, parseInt(fd.get('n')) || 1) : 1;
      if (isNew) {
        for (let i = 0; i < n; i++) save('transactions', { ...base, date: addMonths(base.date, i), desc: n > 1 ? `${base.desc} (${i + 1}/${n})` : base.desc, paid: i === 0 ? base.paid : false });
        if (n > 1) toast(`${n} lançamentos criados`);
      } else save('transactions', base, t.id);
    },
  });
  const upd = () => {
    const type = f.type.value; const tr = type === 'transfer';
    f.querySelectorAll('.only-t').forEach(e => e.classList.toggle('hide', !tr)); f.querySelectorAll('.not-t').forEach(e => e.classList.toggle('hide', tr));
    $('#lbl-acc').textContent = tr ? 'De a conta' : 'Conta'; $('#lbl-paid').textContent = type === 'income' ? 'Recebido' : type === 'expense' ? 'Pago' : 'Efetivada';
    const cur = f.categoryId.value || t.categoryId; const list_ = cats(tr ? 'expense' : type);
    f.categoryId.innerHTML = '<option value="">Sem categoria</option>' + opts(list_, cur);
  };
  f.querySelectorAll('input[name=type]').forEach(r => r.onchange = () => { f.categoryId.value = ''; upd(); }); upd();
}
function accModal(a) {
  const isNew = !a.id; a = { name: '', type: 'bank', initial: 0, color: '#1c7ed6', archived: false, ...a };
  const bal = isNew ? 0 : (balances()[a.id] || 0);
  openModal(isNew ? 'Nova conta' : 'Editar conta', `
    <label class="f">Nome<input name="name" value="${esc(a.name)}" required placeholder="Ex.: Nubank, Carteira"></label>
    <label class="f">Tipo<select name="type">${Object.entries(ACC_TYPES).map(([k, v]) => `<option value="${k}" ${a.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label class="f">Saldo inicial<input name="initial" inputmode="decimal" value="${fmtInput(a.initial)}" placeholder="0,00"></label>
    <label class="f">Cor<input name="color" type="color" value="${a.color}"></label>
    ${isNew ? '' : `<label class="chk"><input type="checkbox" name="archived" ${a.archived ? 'checked' : ''}> Arquivar (some do saldo total)</label><p class="muted" style="font-size:13px">Saldo atual: ${brl(bal)}</p>`}`, {
    onDelete: isNew ? null : () => { if (txs().some(t => t.accountId === a.id || t.toAccountId === a.id)) { toast('Há lançamentos nesta conta. Arquive em vez de excluir.'); return false; } del(a.id); },
    onSubmit: fd => { save('accounts', { name: fd.get('name').trim(), type: fd.get('type'), initial: parseMoney(fd.get('initial')), color: fd.get('color'), archived: fd.get('archived') === 'on' }, a.id); },
  });
}
function catModal(c) {
  const isNew = !c.id; c = { name: '', icon: '📦', kind: 'expense', color: PALETTE[Math.floor(Math.random() * PALETTE.length)], ...c };
  openModal(isNew ? 'Nova categoria' : 'Editar categoria', `
    <label class="f">Nome<input name="name" value="${esc(c.name)}" required></label>
    <label class="f">Ícone (emoji)<input name="icon" value="${esc(c.icon)}" maxlength="4"></label>
    <label class="f">Cor<input name="color" type="color" value="${c.color}"></label>`, {
    onDelete: isNew ? null : () => del(c.id),
    onSubmit: fd => { save('categories', { name: fd.get('name').trim(), icon: fd.get('icon') || '📦', kind: c.kind, color: fd.get('color') }, c.id); },
  });
}
function budModal(catId) {
  const c = getRec(catId), cur = list('budgets').find(b => b.categoryId === catId);
  openModal(`Limite mensal — ${esc(c.name)}`, `<label class="f">Limite por mês (deixe vazio para remover)<input name="limit" inputmode="decimal" value="${fmtInput(cur?.limit)}" placeholder="0,00" autofocus></label>`, {
    onSubmit: fd => { const v = parseMoney(fd.get('limit')); if (v > 0) save('budgets', { categoryId: catId, limit: v }, 'bud-' + catId); else if (cur) del('bud-' + catId); },
  });
}

// ---------- sincronização com Supabase (REST, sem bibliotecas) ----------
const loadCfg = () => { try { return JSON.parse(localStorage.getItem('fin.sync')); } catch { return null; } };
const saveCfg = c => c ? localStorage.setItem('fin.sync', JSON.stringify(c)) : localStorage.removeItem('fin.sync');
function setSync(state, msg = '', last) {
  S.sync = { ...S.sync, state, msg, ...(last ? { last } : {}) };
  if (document.activeElement && document.activeElement.closest('#main') && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
    const sc = $('#syncchip-side'); sc.textContent = syncChip(); return; // não atrapalha quem está digitando
  }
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
    let cursor = (await DB.getMeta('cursor')) || '1970-01-01T00:00:00Z', changed = false;
    for (;;) {
      const rows = await api(c, 'GET', `/rest/v1/records?select=id,store,data,updated_at,deleted,synced_at&synced_at=gte.${encodeURIComponent(cursor)}&order=synced_at.asc&limit=1000`);
      for (const x of rows) {
        const loc = R.get(x.id);
        if (!loc || Date.parse(x.updated_at) > Date.parse(loc.updated_at)) {
          const rec = { id: x.id, store: x.store, data: x.data, updated_at: x.updated_at, deleted: x.deleted, dirty: 0 }; R.set(x.id, rec); DB.put(rec); changed = true;
        }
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

// ---------- eventos ----------
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]'); if (!el) return; const a = el.dataset.a, id = el.dataset.id;
  if (el.tagName === 'A') e.preventDefault();
  if (a === 'toggle-paid') { e.stopPropagation(); const t = getRec(id); const { id: _, ...d } = t; save('transactions', { ...d, paid: !t.paid }, id); render(); return; }
  switch (a) {
    case 'nav': S.view = el.dataset.v; render(); window.scrollTo(0, 0); break;
    case 'mprev': S.month = shiftMonth(S.month, -1); render(); break;
    case 'mnext': S.month = shiftMonth(S.month, 1); render(); break;
    case 'filter': S.filter = el.dataset.f; render(); break;
    case 'new-tx': txModal({}); break;
    case 'edit-tx': { const t = getRec(id); if (t) txModal(t); break; }
    case 'new-acc': accModal({}); break;
    case 'edit-acc': accModal(getRec(id)); break;
    case 'new-cat': catModal({ kind: el.dataset.k }); break;
    case 'edit-cat': catModal(getRec(id)); break;
    case 'edit-bud': budModal(id); break;
    case 'export': exportJson(); break;
    case 'import': $('#importfile').click(); break;
    case 'install': S.deferredInstall.prompt(); S.deferredInstall = null; render(); break;
    case 'sync-now': sync(); break;
    case 'logout': saveCfg(null); await DB.setMeta('cursor', undefined); setSync('off'); break;
    case 'login': case 'signup': {
      const url = $('#s_url').value.trim(), anon = $('#s_anon').value.trim(), email = $('#s_email').value.trim(), pass = $('#s_pass').value;
      if (!url || !anon || !email || !pass) { setSync('off', 'Preencha todos os campos.'); break; }
      try { setSync('syncing'); const c = await authCall(a, url, anon, email, pass); saveCfg(c); await DB.setMeta('cursor', undefined); await sync(); } catch (err) { saveCfg({ url, anon, email }); setSync('off', err.message); }
      break;
    }
    case 'reset': if (confirm('Apagar TODOS os dados deste aparelho? (O que já está na nuvem não é apagado.)')) { await DB.clear(); R.clear(); await seedDefaults(); render(); toast('Dados locais apagados'); } break;
  }
});
document.addEventListener('input', e => { if (e.target.id === 'q') { S.q = e.target.value; $('#txlist').innerHTML = txListHtml(); } });
document.addEventListener('change', e => {
  if (e.target.id === 'theme') { localStorage.setItem('fin.theme', e.target.value); applyTheme(); }
  if (e.target.id === 'importfile' && e.target.files[0]) { importJson(e.target.files[0]); e.target.value = ''; }
});
function applyTheme() { const t = localStorage.getItem('fin.theme') || 'auto'; if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = t; }
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.deferredInstall = e; });
window.addEventListener('online', () => sync());
window.addEventListener('offline', () => { if (loadCfg()?.access) setSync('offline'); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 60000);

// ---------- inicialização ----------
(async function init() {
  applyTheme();
  await DB.open();
  (await DB.all()).forEach(r => R.set(r.id, r));
  await seedDefaults();
  if (loadCfg()?.access) S.sync.state = 'idle';
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  sync();
})();
