import { linkZap, subiram, comparar, horaDeComprar, lerQtd, brl } from './precos.js?v=15';
const CFG = window.TALENTO_CFG, DEMO = !!CFG.demo, $ = (s) => document.querySelector(s), SK = 'compras-sessao', SUB = 'Preço por fornecedor'; // own session key: separate from the Conferência app
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fdata = (s) => (s ? s.split('-').reverse().join('/').replace('/' + new Date().getFullYear(), '') : ''); // year only when it is not the current one
const D = DEMO ? await import('./demo.js?v=25') : null; // demo: sample data in memory, nothing leaves the browser
let sess = null; try { sess = JSON.parse(localStorage.getItem(SK) || 'null'); } catch (_) {}
let sessionGeneration = 0, refreshFlight = null;
const lerSessao = () => { try { return JSON.parse(localStorage.getItem(SK) || 'null'); } catch (_) { return null; } };
// Portal / another tab owns the key too: a refresh may only write or clear it if it still holds the refresh_token we sent.
// Same user already renewed -> adopt that session (true). Key empty or other user -> reload, never overwrite (throws stale).
function outraSessao(enviado) {
  if (DEMO) return false; const c = lerSessao(); if (c?.refresh_token === enviado) return false;
  if (c && c.user?.id === sess?.user?.id) { sess = c; return true; }
  location.reload(); throw Object.assign(new Error('Sessão trocada.'), { stale: true });
}
function assertSession(g) { if (g !== sessionGeneration) throw Object.assign(new Error('Sessão encerrada.'), { stale: true }); }
function clearSessionData() { sessionGeneration++; refreshFlight = null; HIST.clear(); REL.clear(); REL_WRITES.clear(); FORN = null; PEND = null; LINHAS = null; HORA_L = null; CARGA = null; resetUiState(); }
const guardar = (s) => { if (!s || !sess || sess.user?.id !== s.user?.id) clearSessionData(); sess = s; s ? localStorage.setItem(SK, JSON.stringify(s)) : localStorage.removeItem(SK); };
function toast(t, desfazer) { const e = $('#toast'); clearTimeout(toastTimer); e.textContent = t; e.hidden = false; toastTimer = setTimeout(() => { e.hidden = true; }, desfazer ? 9000 : 3500);
  if (desfazer) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = 'Desfazer'; b.onclick = () => { e.hidden = true; desfazer(); }; e.append(b); } }
const rede = (e) => { throw e instanceof TypeError ? new Error('Sem conexão com o servidor. Confira a internet e tente de novo.') : e; }; // fetch reports a network failure as TypeError, in English
async function readRequest(url, opt = {}, consume = (response) => response) {
  const controller = new AbortController(), abort = () => controller.abort(), timer = setTimeout(abort, 20000);
  opt.signal?.addEventListener('abort', abort, { once: true }); if (opt.signal?.aborted) abort();
  try { return await consume(await fetch(url, { ...opt, signal: controller.signal })); }
  catch (e) { if (e.name === 'AbortError' && !opt.signal?.aborted) throw new Error('O servidor demorou demais. Confira a internet e tente de novo.'); rede(e); }
  finally { clearTimeout(timer); opt.signal?.removeEventListener('abort', abort); }
}
async function auth(grant, body, generation = sessionGeneration) {
  const { response: r, next } = await readRequest(CFG.supabaseUrl + '/auth/v1/token?grant_type=' + grant, { method: 'POST', headers: { apikey: CFG.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, async (response) => ({ response, next: response.ok ? await response.json() : null }));
  assertSession(generation);
  if (!r.ok) throw Object.assign(new Error(grant === 'password' ? (r.status >= 500 ? 'Servidor fora do ar agora. Tente de novo em alguns minutos.' : r.status === 429 ? 'Muitas tentativas. Espere um pouco.' : 'Login não aceito.') : r.status >= 500 ? 'Não foi possível renovar a sessão agora. Tente de novo.' : 'Sessão expirada. Entre de novo.'), { invalidSession: grant === 'refresh_token' && [400,401,403].includes(r.status) });
  assertSession(generation); if (grant === 'refresh_token' && outraSessao(body.refresh_token)) return; guardar(next);
}
function refreshSession(generation, token) {
  assertSession(generation); if (outraSessao(token)) return;
  if (!refreshFlight) {
    const flight = auth('refresh_token', { refresh_token: token }, generation).catch((e) => { assertSession(generation); if (e.invalidSession) { if (outraSessao(token)) return; guardar(null); telaLogin(e.message); } throw e; }).finally(() => { if (refreshFlight === flight) refreshFlight = null; }); refreshFlight = flight;
  }
  return refreshFlight;
}
async function rest(path, opt = {}, retry = true, generation = sessionGeneration) {
  assertSession(generation); if (sess) outraSessao(sess.refresh_token); const token = sess?.access_token; // another tab may hold a newer session
  const headers = { apikey: CFG.anonKey, Authorization: 'Bearer ' + (token || CFG.anonKey), 'Content-Type': 'application/json', ...(opt.headers || {}) };
  const url = CFG.supabaseUrl + path, options = { ...opt, headers };
  const result = await readRequest(url, options, async (response) => ({ response, text: response.ok ? await response.text() : null })); // saves time out too
  const r = result.response; assertSession(generation);
  if (r.status === 401 && sess && retry) { if (sess.access_token === token) await refreshSession(generation, sess.refresh_token); assertSession(generation); return rest(path, opt, false, generation); }
  if (!r.ok) throw Object.assign(new Error('O servidor respondeu com erro ' + r.status + '. Tente de novo em alguns minutos.'), { status: r.status });
  const t = result.text; assertSession(generation); return t ? JSON.parse(t) : null;
}
const buscar = (q, signal) => DEMO ? D.buscar(q) : rest('/rest/v1/rpc/buscar_produto_rapido', { method: 'POST', signal, body: JSON.stringify({ q, limite: 21 }) });
const memo = (m, k, f) => {
  if (m.has(k)) return m.get(k);
  const generation = sessionGeneration;
  const pending = Promise.resolve().then(() => { assertSession(generation); return f(); }).then((value) => { assertSession(generation); return value; }).catch((e) => { if (m.get(k) === pending) m.delete(k); throw e; });
  m.set(k, pending); return pending;
};
const HIST = new Map(), REL = new Map(), REL_WRITES = new Map();
let lidoEm = Date.now(); // screens read again when what is in memory is over 10 minutes old
function renovar() { if (Date.now() - lidoEm < 6e5) return; lidoEm = Date.now(); FORN = null; HORA_L = null; CARGA = null; HIST.clear(); REL.clear(); }
const historico = (cod) => memo(HIST, cod, async () => DEMO ? D.historico(cod) : rest('/rest/v1/precos_historico?codigo_interno=eq.' + encodeURIComponent(cod) + '&select=*'));
let CARGA = null; // last purchase day in the HighSoft load. Not precos_historico: it also has XML notes, newer than the load, that would hide a late load
const carga = () => {
  if (CARGA) return CARGA;
  const ultima = (t) => rest(`/rest/v1/${t}?select=data&data=lte.${new Date().toLocaleDateString('sv')}&order=data.desc&limit=1`); // a mistyped future date is ignored
  const pending = (DEMO ? D.carga() : Promise.all(['compras_entradas', 'compras_mov_entradas'].map(ultima)).then((r) => r.flat().map((x) => x.data).sort().at(-1))).catch((e) => { if (CARGA === pending) CARGA = null; throw e; });
  CARGA = pending; return pending;
};
const CARGA_P = '<p class="meta" data-carga>Conferindo até que dia vão as compras carregadas…</p>';
async function mostrarCarga(p) { // fills the line on its own: slow or failed, the screen works and no date is shown
  const d = await carga().catch(() => null); if (!p.isConnected) return;
  if (!d) { p.textContent = 'Não deu para conferir até que dia vão as compras carregadas.'; return; }
  const idade = diasAtras(d), velha = idade > 7; p.className = velha ? 'aviso atencao' : 'meta';
  p.innerHTML = `Compras carregadas até <b>${fdata(d)}</b> (${velha ? `há ${idade} dias` : ha(d)}).${velha ? ' Está antigo: pode haver compra mais nova que ainda não aparece aqui.' : ''}`;
}
// purchases the history view leaves out because the supplier in the load is not linked to our list (or has no name)
const semFornecedor = (cod) => DEMO ? D.semFornecedor(cod) : rest('/rest/v1/compras_mov_entradas?select=data,quantidade,um,preco_unit,nome_planilha&fornecedor_id=is.null&preco_unit=not.is.null&ocultar=is.false&order=data.desc&limit=50&codigo_interno=eq.' + encodeURIComponent(cod));
// HighSoft stock report: last purchase date and cost, shown only when no purchase is loaded. Read apart: a failure (null) never hides the suppliers
const custoSistema = (cod) => (DEMO ? D.custoSistema(cod) : rest('/rest/v1/compras_custo_sistema?select=ultima_compra,custo,um,relatorio_em&codigo_interno=eq.' + encodeURIComponent(cod))).catch(() => null);
const semCompra = (rows) => { const c = rows && rows[0];
  if (!c) return vazioBox('vazio', rows ? 'Não temos nenhum dado de compra deste produto.' : 'Nenhuma compra deste produto nas compras carregadas. Não deu para consultar o custo do sistema agora.');
  return `<section class="soltas"><h3>Sem compra carregada: dados do HighSoft</h3><div class="lista"><div class="prod"><div class="prod-txt"><b>${c.ultima_compra ? 'Última compra em ' + fdata(c.ultima_compra) : 'Sem data da última compra'}</b><small>fornecedor não informado neste relatório</small></div><b>${c.custo == null ? 'sem custo' : 'custo ' + brl(c.custo) + ' / ' + esc(c.um || 'un.')}</b></div></div><p class="meta">Do relatório de estoque de ${fdata(c.relatorio_em)}. Use só como base: o preço de hoje pode ser outro.</p></section>`; };
async function todas() { // whole history, paged: the server caps one answer at 1000 rows
  if (DEMO) return D.todas();
  const out = []; for (let o = 0; ; o += 1000) { const r = await rest('/rest/v1/precos_historico?select=*&order=codigo_interno,cnpj_fornecedor,data,nf&limit=1000&offset=' + o); out.push(...r); if (r.length < 1000) return out; }
}
async function nomesDe(cods) {
  if (DEMO) return D.nomes(cods);
  const m = {}; for (let i = 0; i < cods.length; i += 50) for (const p of await rest('/rest/v1/produtos?select=codigo_interno,descricao&codigo_interno=in.(' + cods.slice(i, i + 50).map((c) => '"' + String(c).replace(/"/g, '') + '"').join(',') + ')')) m[p.codigo_interno] = p.descricao;
  return m;
}
const ICO = { up: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>', alert: '<path d="M12 3l10 18H2L12 3zM12 10v5M12 18v.5"/>', tag: '<path d="M3 12V4h8l10 10-8 8L3 12z"/><circle cx="7.5" cy="8.5" r="1.2"/>', coin: '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9.5 9.5c0-1 1-1.7 2.5-1.7s2.5.7 2.5 1.7-1 1.5-2.5 1.7-2.5.7-2.5 1.7 1 1.7 2.5 1.7 2.5-.7 2.5-1.7"/>' };
const ico = (n) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICO[n]}</svg>`;
const ILUS = { ok: '<circle cx="60" cy="48" r="32" class="i1"/><path d="M44 49l12 12 22-24" class="i2"/>', erro: '<path d="M30 66a16 16 0 010-32 22 22 0 0142-6 18 18 0 018 38z" class="i1"/><path d="M52 44l16 16M68 44L52 60" class="i2"/>', vazio: '<rect x="28" y="30" width="64" height="42" rx="9" class="i1"/><circle cx="58" cy="50" r="11" class="i2"/><path d="M67 59l13 13" class="i2"/>' };
const vazioBox = (t, txt) => `<div class="vazio"><div class="ilus"><svg viewBox="0 0 120 96" role="img" aria-label="">${ILUS[t]}</svg></div><p>${txt}</p></div>`;
const sk = (n, c = '') => Array.from({ length: n }, () => `<div class="sk ${c}"></div>`).join('');
const selo = (nome) => `<span class="selo" aria-hidden="true">${esc((String(nome).trim()[0] || '?').toUpperCase())}</span>`;
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
let FORN = null; // supplier list, loaded once; edits update these objects in place
const FSEL = 'id,nome,whatsapp,prazo_dias,codigo_highsoft';
async function ligadosIds() {
  try { return new Set((await rest('/rest/v1/compras_fornecedores_ligados?select=fornecedor_id')).map((x) => String(x.fornecedor_id))); }
  catch (e) { if (e.stale || ![400, 404].includes(e.status)) throw e; }
  const ids = new Set();
  for (let o = 0; ; o += 1000) { const rows = await rest('/rest/v1/compras_produto_fornecedor?select=fornecedor_id&order=codigo_interno,fornecedor_id&limit=1000&offset=' + o); rows.forEach((x) => ids.add(String(x.fornecedor_id))); if (rows.length < 1000) return ids; }
}
const forns = () => {
  if (FORN) return FORN;
  const generation = sessionGeneration;
  const pending = Promise.resolve().then(async () => {
    assertSession(generation);
    if (DEMO) return D.listarFornecedores();
    const q = (c) => rest('/rest/v1/compras_fornecedores?select=' + FSEL + c + '&ativo=eq.true&order=nome&limit=1000');
    const [fs, lig] = await Promise.all([q(',e_fornecedor').catch((e) => { if (e.stale || e.status !== 400) throw e; return q(''); }), ligadosIds()]);
    fs.forEach((f) => { f.ligado = lig.has(String(f.id)); }); return fs;
  }).then((fs) => { assertSession(generation); return fs; }).catch((e) => { if (FORN === pending) FORN = null; throw e; });
  FORN = pending; return pending;
};
// real supplier = linked to a product in the sheet load OR marked by hand; everything else (customers' returns, one-offs) is "outras entradas". Unknown supplier (XML note) counts as real.
const ehForn = (f) => !f || f.e_fornecedor === true || f.ligado === true;
async function salvarForn(id, campos) { // RLS no-op answers 200 with [] -> treat as "no permission"
  if (DEMO) return D.salvarFornecedor(id, campos);
  const r = await rest('/rest/v1/compras_fornecedores?id=eq.' + encodeURIComponent(id), { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(campos) });
  if (!r || !r.length) throw new Error('Sem permissão para salvar.');
}
async function promover(id, depois) { // one click: mark as real supplier; "Desfazer" puts the previous mark back
  const token = { nav: navigationGeneration, session: sessionGeneration };
  try { const fs = await forns(); if (!currentNavigation(token)) return; const f = fs.find((x) => String(x.id) === String(id)); if (!f || !confirm(`Marcar "${f.nome}" como fornecedor? Ele passa a entrar na comparação.`)) return;
    const antes = f.e_fornecedor ?? null;
    await salvarForn(f.id, { e_fornecedor: true }); assertSession(token.session); f.e_fornecedor = true; if (!currentNavigation(token)) return;
    PEND = { t: `${f.nome} agora é fornecedor.`, fn: async () => { await salvarForn(f.id, { e_fornecedor: antes }); assertSession(token.session); f.e_fornecedor = antes; } }; depois();
  } catch (e) { if (!e.stale && token.session === sessionGeneration) toast(/400/.test(e.message) ? 'Falta aplicar a migração e_fornecedor no banco.' : 'Não salvou. ' + e.message); }
}
function salvarEmb(cod, fid, v) {
  const generation = sessionGeneration, previous = REL_WRITES.get(cod);
  const write = (async () => {
    if (previous) await previous.catch(() => {}); assertSession(generation);
    const r = DEMO ? await D.salvarEmbalagem(cod, fid, v) : await rest('/rest/v1/compras_produto_fornecedor?on_conflict=codigo_interno,fornecedor_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify([{ codigo_interno: cod, fornecedor_id: fid, qtd_embalagem: v }]) });
    assertSession(generation); if (!DEMO && (!r || !r.length)) throw new Error('Sem permissão para salvar.'); REL.delete(cod);
  })().finally(() => { if (REL_WRITES.get(cod) === write) REL_WRITES.delete(cod); });
  REL_WRITES.set(cod, write); return write;
}
let VOLTA = null; // list the product was opened from: { nome, fn }; null = the product search
let PEND = null; // undo hint shown once after saving units per box
let LINHAS = null; // cached for the session; the list is recomputed on the % filter
const achaForn = (fs) => (chave, nome, id) => id != null ? fs.find((y) => String(y.id) === String(id)) : fs.find((y) => y.codigo_highsoft && 'hs:' + y.codigo_highsoft === chave) || fs.find((y) => norm(y.nome) === norm(nome));
const zapDe = (fs, chave, nome, texto) => { const x = achaForn(fs)(chave, nome); return x && linkZap(x.whatsapp, texto); };
const relacoes = async (cod) => {
  const generation = sessionGeneration, write = REL_WRITES.get(cod);
  if (write) { await write; assertSession(generation); return relacoes(cod); }
  const pending = memo(REL, cod, async () => DEMO ? D.relacoes(cod) : rest('/rest/v1/compras_produto_fornecedor?codigo_interno=eq.' + encodeURIComponent(cod) + '&ativo=eq.true&select=*'));
  const rows = await pending; assertSession(generation);
  if (REL_WRITES.has(cod) || REL.get(cod) !== pending) return relacoes(cod); return rows;
};
let TELA = ''; // screen name sent with a report: fixed words, never typed text
const abas = (a) => { if (a !== 'pedidos') document.body.classList.remove('ficha-aberta'); TELA = { precos: 'Produtos', hora: 'Hora de comprar', pedidos: 'Pedidos', forn: 'Fornecedores' }[a] || ''; $('#rodape').hidden = false; $('#nav').hidden = VEND; $('#quem').textContent = (!DEMO && sess?.user?.email) || SUB; document.querySelectorAll('#nav button').forEach((b) => b.setAttribute('aria-current', b.dataset.aba === a ? 'page' : 'false')); };
const temAcesso = async () => (await rest('/rest/v1/compras_usuarios?select=user_id')).length > 0; // RLS: only own row is visible

let navigationGeneration = 0, toastTimer = 0, searchTimer = 0, searchController = null;
let searchSnapshot = { query: '', html: '', scroll: 0, page: 0 };
const supplierDrafts = new Map(), quotationDrafts = new Map();
function resetUiState() {
  navigationGeneration++; clearTimeout(searchTimer); searchController?.abort(); clearTimeout(toastTimer);
  supplierDrafts.clear(); quotationDrafts.clear(); NOVO = novoPedido(); PEDIDOS = []; pedidosEm = null; searchSnapshot = { query: '', html: '', scroll: 0, page: 0 };
  $('#toast').hidden = true;
}
const navigationToken = () => ({ nav: ++navigationGeneration, session: sessionGeneration });
const currentNavigation = (t) => t.nav === navigationGeneration && t.session === sessionGeneration;
function persistentError(el, error, retry) {
  el.setAttribute('aria-busy', 'false');
  el.innerHTML = `<div class="aviso erro" role="alert"><p>${esc(error.message || 'Não deu para carregar agora.')}</p><button class="btn" type="button">Tentar de novo</button></div>`;
  el.querySelector('button').onclick = retry;
}
function rememberSearch() {
  if (!$('#q')) return;
  searchSnapshot = { query: $('#q').value, html: $('#res').innerHTML, scroll: $('#res').scrollTop, page: scrollY };
}
function telaLogin(msg, email = '') {
  const token = navigationToken(); clearTimeout(searchTimer); searchController?.abort();
  $('#rodape').hidden = true; $('#relato').close(); $('#relato form').reset(); // the next person never sees this text
  $('#sair').hidden = true; $('#nav').hidden = true; $('#quem').textContent = SUB; $('#main').classList.remove('duas', 'produto-ativo'); $('#main').onclick = null;
  $('#main').innerHTML = `<form id="f" class="cartao entrada"><img src="logo.png" alt="Talento Construção, Móveis e Decoração"><h2>Entre no Compras</h2>${msg ? `<p class="aviso erro" role="alert" tabindex="-1">${esc(msg)}</p>` : ''}<label class="campo">E-mail<input type="email" name="email" autocomplete="username" value="${esc(email)}" required></label><label class="campo">Senha<input type="password" name="senha" autocomplete="current-password" required></label><button class="btn principal largo" type="submit">Entrar</button></form>`;
  (msg ? $('#f .aviso') : $('#f input')).focus();
  $('#f').onsubmit = async (ev) => {
    ev.preventDefault(); const fm = ev.target, b = fm.querySelector('button'), address = fm.email.value.trim(); b.disabled = true; b.textContent = 'Entrando…'; fm.setAttribute('aria-busy', 'true');
    try { await auth('password', { email: address, password: fm.senha.value }); if (!fm.isConnected) return; await iniciar(address); }
    catch (e) { if (!e.stale && token.nav === navigationGeneration) telaLogin(e.message, address); }
    finally { b.disabled = false; fm.setAttribute('aria-busy', 'false'); }
  };
}
// Enter in a product search (a scanner sends it before the answer comes): opens a single result or the exact code; with several, goes to the first and a second Enter confirms
function porEnter(q, lista, buscarJa) {
  let novo = false, quer = false, pronto = false;
  const abrir = () => { quer = false; const bs = [...lista.querySelectorAll('button[data-cod]')], b = bs.find((x) => x.dataset.cod === q.value.trim()) || (bs.length === 1 ? bs[0] : null); b ? b.click() : bs[0]?.focus(); };
  q.addEventListener('focus', () => { q.select(); novo = true; }); q.addEventListener('click', () => { setTimeout(() => { if (novo && q.selectionStart === q.selectionEnd) q.select(); novo = false; }); }); // the next scan replaces the old text; timeout: a click on selected text only drops the selection after this event
  q.addEventListener('input', () => { novo = quer = pronto = false; });
  q.onkeydown = (ev) => { if (ev.key !== 'Enter') return; ev.preventDefault(); if (pronto) return abrir(); if (q.value.trim()) { quer = true; clearTimeout(searchTimer); buscarJa(); } };
  return (ok) => { pronto = ok; if (ok && quer && document.activeElement === q) abrir(); else quer = false; };
}
document.addEventListener('keydown', (ev) => { if (/^\d$/.test(ev.key) && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.target.closest?.('input,select,textarea')) $('#q')?.focus({ preventScroll: true }); }); // scan with a product open
function telaBusca() {
  VOLTA = null;
  $('#sair').hidden = DEMO; abas('precos'); $('#main').onclick = null;
  $('#main').classList.add('duas'); $('#main').classList.remove('anim', 'produto-ativo');
  if ($('#q') && $('#dir')) { $('#q').focus({ preventScroll: true }); window.scrollTo(0, searchSnapshot.page); return; } // the open product stays usable, so its navigation token must stay valid
  navigationToken(); clearTimeout(searchTimer); searchController?.abort();
  $('#main').innerHTML = `<div class="lado"><label class="campo">Produto<input type="search" id="q" placeholder="fita crepe branca · código · EAN" autocomplete="off" enterkeyhint="search"></label><div id="res" aria-live="polite"></div></div><section id="dir" aria-live="polite">${vazioBox('vazio', 'Busque um produto para comparar o preço de cada fornecedor.')}</section>`;
  let seq = 0; const q = $('#q'), results = $('#res'), owner = sessionGeneration;
  q.value = searchSnapshot.query; results.innerHTML = searchSnapshot.html; results.scrollTop = searchSnapshot.scroll;
  const run = async (my, value) => {
    const controller = new AbortController(); searchController = controller;
    results.setAttribute('aria-busy', 'true'); results.innerHTML = sk(2);
    const valid = () => my === seq && owner === sessionGeneration && q.isConnected && !controller.signal.aborted;
    try { const r = await buscar(value, controller.signal); if (!valid()) return;
      results.innerHTML = !r.length ? vazioBox('vazio', 'Nada encontrado. Tente outras palavras ou o código.') : r.slice(0, 20).map((p) => `<div class="prod"><div class="prod-txt"><b>${esc(p.descricao)}</b><small>${esc(p.codigo_interno)}${p.marca ? ' · ' + esc(p.marca) : ''}</small></div><button type="button" class="btn" data-cod="${esc(p.codigo_interno)}" data-nome="${esc(p.descricao)}">Ver preços</button></div>`).join('') + (r.length > 20 ? '<p class="meta">Mostrando 20. Escreva mais uma palavra para achar os outros.</p>' : ''); rememberSearch(); chegou(true);
    } catch (e) { if (valid()) chegou(false); if (valid() && !e.stale) persistentError(results, e, () => run(++seq, q.value.trim())); }
    finally { if (valid()) results.setAttribute('aria-busy', 'false'); }
  };
  const chegou = porEnter(q, results, () => { searchController?.abort(); run(++seq, q.value.trim()); }); chegou(!!results.querySelector('button[data-cod]')); q.focus();
  if (q.value.trim() && !results.querySelector('.prod, .vazio')) run(++seq, q.value.trim()); // left mid-search or after a failure: search again
  q.oninput = () => { const my = ++seq, v = q.value.trim(); clearTimeout(searchTimer); searchController?.abort(); results.setAttribute('aria-busy', 'false'); results.innerHTML = ''; rememberSearch(); if (v) searchTimer = setTimeout(() => run(my, v), 250); };
  results.onclick = (ev) => { const b = ev.target.closest('button[data-cod]'); if (b) { rememberSearch(); telaPrecos(b.dataset.cod, b.dataset.nome); } };
}

function grafico(compras) { // price line over time; fewer than 3 points = nothing to draw
  if (compras.length < 3) return ''; // two points always look steep, and "subiu/baixou" already says it
  const ps = compras.map((c) => c.preco), mi = Math.min(...ps), ma = Math.max(...ps), W = 300, H = 40;
  const pts = ps.map((p, i) => `${(i / (ps.length - 1)) * W},${ma === mi ? H / 2 : H - 4 - ((p - mi) / (ma - mi)) * (H - 8)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Histórico de preço"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
}
const rolar = (el, bloco = 'start') => el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: bloco }); // follow the user: never leave new content off screen
document.addEventListener('toggle', (e) => { if (e.target.matches && e.target.matches('details.it') && e.target.open) rolar(e.target, 'nearest'); }, true); // opened card in "O que subiu"
{ const t = document.createElement('button'); t.id = 'topo'; t.type = 'button'; t.hidden = true; t.className = 'btn'; t.setAttribute('aria-label', 'Voltar ao topo'); t.textContent = '↑ Topo'; document.querySelector('.topo').insertBefore(t, document.querySelector('#nav')); // in the sticky header: never covers list buttons
  t.onclick = () => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  addEventListener('scroll', () => { t.hidden = scrollY < 700; }, { passive: true }); }
function cotar(box, lista, state, bt, mudou) { // state = draft of this product + request: another request never reuses the old quantity or the "sent" marks
  if (!box.hidden) { box.hidden = true; state.expanded = false; return; }
  state.expanded = true; box.hidden = false; rolar(box,'nearest');
  box.innerHTML = `<label class="campo">Mensagem (um fornecedor por vez, sem preços de outros)<textarea id="cmsg" rows="3">${esc(state.message)}</textarea></label><p class="cont" id="ccont" aria-live="polite"></p>` + lista.map((f,i) => `<div class="cot-l" data-i="${i}"><b class="fn">${selo(f.fornecedor)}${esc(f.fornecedor)}</b><span><a class="btn zap" target="_blank" rel="noopener" href="#">Abrir WhatsApp</a> <button type="button" class="btn ja">Já enviei</button></span></div>`).join('');
  box.querySelector('#cmsg').oninput = (ev) => { state.message = ev.target.value; mudou(); };
  const count = () => { const n = lista.filter((f) => state.sent.has(String(f.forn.id))).length; box.querySelector('#ccont').textContent = `${n} de ${lista.length} enviados`; bt.textContent = `Pedir cotação a todos (${n}/${lista.length} enviados)`; }; count();
  box.querySelectorAll('.cot-l').forEach((line) => {
    const f = lista[line.dataset.i], key = String(f.forn.id), a = line.querySelector('a'), done = line.querySelector('.ja');
    const render = () => { line.classList.toggle('feito',state.sent.has(key)); done.hidden = !state.opened.has(key) && !state.sent.has(key); done.textContent = state.sent.has(key) ? '✔ Enviado (desfazer)' : 'Já enviei'; }; render(); (state.ver ||= new Map()).set(key, render);
    a.onclick = () => { a.href = linkZap(f.forn.whatsapp,state.message); state.opened.add(key); render(); };
    done.onclick = () => { state.sent.has(key) ? state.sent.delete(key) : state.sent.add(key); render(); count(); };
  });
}

async function telaPrecos(cod, nome, topo = true) {
  renovar();
  if (!$('#dir')) telaBusca();
  rememberSearch(); const token = navigationToken(), alvo = $('#dir'), ped = VOLTA?.ped && (VOLTA.ped.codigo_interno || '') === (cod || '') && VOLTA.ped.descricao === nome ? VOLTA.ped : null, par = !cod && ped?.parecido_codigo || '', chaveCot = `${cod}|${ped?.id ?? ''}`, sug = VOLTA?.sug && VOLTA.cod === cod ? VOLTA.sug : ''; // cod '' = request without a catalog code
  $('#main').classList.add('duas', 'produto-ativo');
  alvo.setAttribute('aria-busy', 'true');
  alvo.innerHTML = `<button type="button" class="btn${VOLTA ? '' : ' so-busca'}" id="voltar">← ` + (VOLTA ? 'Voltar para ' + VOLTA.nome : 'Outro produto') + '</button><h2>' + esc(nome) + '</h2><div class="meta">' + sk(3, 'alto') + '</div>';
  $('#voltar').onclick = VOLTA ? VOLTA.fn : telaBusca;
  { const h = alvo.querySelector('h2'); h.tabIndex = -1; h.focus({ preventScroll: true }); if (topo) rolar(h); }
  document.querySelectorAll('.prod.sel').forEach((e) => e.classList.remove('sel')); const b = document.querySelector(`button[data-cod="${CSS.escape(cod)}"]`); if (b) b.closest('.prod').classList.add('sel');
  try {
    const [fs, hist, rels, soltas, custo] = cod ? await Promise.all([forns(), historico(cod), relacoes(cod), semFornecedor(cod), custoSistema(cod)]) : par ? [...await Promise.all([forns(), historico(par), relacoes(par)]), [], null] : [await forns(), [], [], [], null]; if (!currentNavigation(token)) return; const ach = achaForn(fs), r = comparar(hist.filter((h) => ehForn(ach(h.cnpj_fornecedor, h.fornecedor))), rels, ach), outras = comparar(hist.filter((h) => !ehForn(ach(h.cnpj_fornecedor, h.fornecedor))), [], ach), msg = `Olá, tudo bem? ${ped && ehNovo(ped.motivo) ? 'Vocês trabalham com' : 'Preciso de uma cotação de'} ${nome}${ped?.quantidade ? ', quantidade ' + qun(ped) : sug ? ', quantidade ' + sug : ''}${ped && ehNovo(ped.motivo) ? '?' : '.'} Qual o valor que está hoje?`;
    const rasc = quotationDrafts.get(chaveCot) || { auto: msg, message: msg, sent: new Set(), opened: new Set(), expanded: false }; if (rasc.message === rasc.auto) rasc.message = rasc.auto = msg; // one message for every WhatsApp button; what was typed by hand stays
    const zap = (f) => { const l = f.forn && linkZap(f.forn.whatsapp, rasc.message); return l ? `<a class="btn zap" data-f="${esc(f.forn.id)}" href="${esc(l)}" target="_blank" rel="noopener">WhatsApp</a>` : (f.forn ? `<button type="button" class="btn" data-cad="${esc(f.forn.id)}">Sem WhatsApp: cadastrar</button>` : '<small class="meta">sem cadastro de fornecedor</small>'); };
    const caixa = (f) => f.forn && cod ? `<details class="cx"><summary>Unidades por caixa${f.emb > 1 ? ' (hoje ' + f.emb + ')' : ''}</summary><form class="cxf" data-f="${esc(f.forn.id)}" data-e="${f.emb}"><label class="campo">Quantas unidades vêm na caixa?<input name="emb" type="number" min="1" max="10000" step="1" inputmode="numeric" value="${f.emb > 1 ? f.emb : ''}" placeholder="vazio = vem solto"></label><button class="btn" type="submit">Salvar</button></form></details>` : '';
    const sem = soltas.filter((s) => !hist.some((h) => h.data === s.data && Number(h.preco) === Number(s.preco_unit))).slice(0, 5); // same day and price = the same purchase, already on a card
    const pz = (f) => f.prazo != null ? `entrega em ${f.prazo} dias` : 'prazo não informado';
    const pedir = r.filter((f) => f.forn && linkZap(f.forn.whatsapp, ''));
    alvo.querySelector('.meta').outerHTML = (par ? `<p class="aviso info">Estes são os fornecedores e os preços do produto parecido: <b>${esc(ped.parecido_descricao)}</b> (${esc(par)}). A mensagem pergunta pelo produto novo.</p>` : !cod ? '<p class="meta">Produto sem cadastro: não há preço nem compra para mostrar.</p>' : sem.length || r.some((f) => f.ultimo) ? '' : semCompra(custo)) + (!r.length ? '' : (pedir.length ? `<button type="button" class="btn principal" id="todos">Pedir cotação a todos (${pedir.length})</button><div id="cot" class="cartao" hidden></div>` : '') + r.map((f) => {
      const v = f.variacao, seta = f.salto ? '<span></span>' : v == null ? '<small>só 1 compra registrada</small>' : Math.abs(v) < 0.0005 ? '<small>sem mudança</small>' : v > 0 ? `<span class="sobe">▲ subiu ${(v * 100).toFixed(1).replace('.', ',')}%</span>` : `<span class="desce">▼ baixou ${(-v * 100).toFixed(1).replace('.', ',')}%</span>`;
      if (!f.ultimo) return `<div class="forn sem"><div class="forn-cab"><b class="fn">${selo(f.fornecedor)}${esc(f.fornecedor)}</b><span class="preco sempreco">sem preço ainda</span></div><small>${pz(f)}</small><div class="linha"><small>Nunca compramos deste fornecedor.</small>${zap(f)}</div></div>`;
      const cx = f.emb > 1 ? ` · ${brl(f.ultimo.preco)} a caixa de ${f.emb}` : '';
      const eh = !!f.menor; return `<div class="forn ${eh ? 'menor' : ''} ${f.suspeito || f.baixo || f.salto ? 'susp' : ''}"><div class="forn-cab"><b class="fn">${selo(f.fornecedor)}${esc(f.fornecedor)}</b><span class="preco">${brl(f.porUn)} / ${esc(f.unidade)}</span></div>
        <small>${f.suspeito ? '<span class="chip-conf">confira a unidade · pode ser caixa</span> ' : ''}${f.baixo ? '<span class="chip-conf">confira a unidade · preço baixo demais</span> ' : ''}${f.salto && !f.suspeito && !f.baixo ? '<span class="chip-conf">confira a unidade · mudou demais</span> ' : ''}${f.antigo ? '<span class="chip-conf">preço antigo · mais de 6 meses</span> ' : ''}${eh ? '<span class="chip-ok">✔ menor preço por unidade</span> ' : ''}última compra ${fdata(f.ultimo.data)}${f.ultimo.nf ? ' · NF ' + esc(f.ultimo.nf) : ''}${cx} · ${pz(f)}</small><div class="linha">${seta}${zap(f)}</div>${grafico(f.compras)}${caixa(f)}</div>`; }).join('') + '<p class="meta">Preço da última nota de cada fornecedor. Compare só a mesma unidade.</p>') + (sem.length ? `<section class="soltas"><h3>${r.length ? 'Outras compras' : 'Últimas compras'}, sem fornecedor ligado</h3><div class="lista">${sem.map((s) => `<div class="prod"><div class="prod-txt"><b>${fdata(s.data)}</b><small>${esc(s.nome_planilha || 'fornecedor não informado no HighSoft')}${s.quantidade == null ? '' : ' · comprou ' + qtd(s.quantidade)}</small></div><b>${brl(s.preco_unit)} / ${esc(s.um || 'un.')}</b></div>`).join('')}</div><p class="meta">Estas compras não entram na comparação de menor preço.</p></section>` : '') + (outras.length ? `<details class="outras"><summary>Outras entradas (clientes/devoluções?) · ${outras.length}</summary><p class="meta">Quem não é fornecedor da planilha nem foi marcado. Fica fora da comparação. Se for fornecedor de verdade, promova.</p>${outras.map((o) => `<div class="forn sem"><div class="forn-cab"><b class="fn">${selo(o.fornecedor)}${esc(o.fornecedor)}</b><span class="preco">${brl(o.ultimo.preco)} / ${esc(o.unidade)}</span></div><small>${fdata(o.ultimo.data)}${o.ultimo.nf ? ' · NF ' + esc(o.ultimo.nf) : ''}</small>${o.forn ? `<div class="linha"><span></span><button type="button" class="btn" data-prom="${esc(o.forn.id)}">É fornecedor: promover</button></div>` : ''}</div>`).join('')}</details>` : '');
    const temZap = (f) => !!linkZap(f.whatsapp, ''), livres = fs.filter((f) => ehForn(f) && !r.some((x) => x.forn && x.forn.id === f.id)).sort((a, b) => temZap(b) - temZap(a) || a.nome.localeCompare(b.nome));
    alvo.insertAdjacentHTML('beforeend', `<details class="grupo conf"${pedir.length ? '' : ' open'}><summary>Falar com ${r.length ? 'outro' : 'um'} fornecedor</summary><label class="campo">Fornecedor<input type="search" id="qz" placeholder="nome do fornecedor" autocomplete="off"></label><div id="fz"></div></details>`);
    const acharZap = () => { const v = norm($('#qz').value), vis = livres.filter((f) => (v ? norm(f.nome).includes(v) : temZap(f)));
      $('#fz').innerHTML = (vis.length ? `<div class="lista">${vis.map((f) => `<div class="prod"><div class="prod-txt"><b>${esc(f.nome)}</b></div>${zap({ forn: f })}</div>`).join('')}</div>` : `<p class="meta">${v ? 'Nenhum fornecedor com esse nome.' : 'Nenhum outro fornecedor com WhatsApp.'}</p>`) + (v ? '' : '<p class="meta">Só os que têm WhatsApp cadastrado. Busque pelo nome para ver os outros.</p>'); };
    $('#qz').oninput = acharZap; $('#fz').onclick = (ev) => { const b = ev.target.closest('[data-cad]'); if (b) telaForn({ id: b.dataset.cad, origem: { cod, nome } }); }; acharZap();
    if (sug) alvo.querySelector('h2').insertAdjacentHTML('afterend', `<p class="meta">Sugestão: comprar <b>${esc(sug)}</b>. Já vai na mensagem ao fornecedor, confira antes de enviar.</p>`);
    if (cod) { alvo.querySelector('h2').insertAdjacentHTML('afterend', CARGA_P); mostrarCarga(alvo.querySelector('[data-carga]')); }
    if (ped) { alvo.querySelector('h2').insertAdjacentHTML('afterend', `<div class="cartao do-pedido"><div class="prod-txt"><b>Pedido de ${esc(ped.vendedor)}, ${quando(ped.criado_em)}</b><small>${ehNovo(ped.motivo) ? 'Produto novo · ' : ''}${MOTIVOS[ped.motivo]}${ped.quantidade ? ' · quantidade ' + qun(ped) : ''}${ped.obs ? ' · ' + esc(ped.obs) : ''}</small></div><button type="button" class="btn">Já pedi</button></div>`);
      const b = alvo.querySelector('.do-pedido button'); b.onclick = async () => { b.disabled = true; const ok = await moverPedido(ped, 'pedido'); if (!currentNavigation(token)) return; if (ok) VOLTA?.fn(); else b.disabled = false; }; }
    alvo.querySelectorAll('button[data-cad]').forEach((b) => { b.onclick = () => telaForn({ id: b.dataset.cad, origem: { cod, nome } }); }); // opens Fornecedores filtered on this supplier, WhatsApp field focused
    alvo.querySelectorAll('button[data-prom]').forEach((b) => { b.onclick = () => promover(b.dataset.prom, () => { if (currentNavigation(token)) telaPrecos(cod, nome, false); }); });
    if (PEND) { const p = PEND; PEND = null; alvo.querySelector('h2').insertAdjacentHTML('afterend', `<p class="desf aviso ok" role="status">${esc(p.t)} <button type="button" class="btn">Desfazer</button></p>`); alvo.querySelector('.desf button').onclick = async () => { try { await p.fn(); if (!currentNavigation(token)) return; toast('Desfeito.'); telaPrecos(cod, nome, false); } catch (e) { if (!e.stale && token.session === sessionGeneration) toast('Não desfez. ' + e.message); } }; }
    alvo.querySelectorAll('.cxf').forEach((fm) => { fm.onsubmit = async (ev) => { ev.preventDefault(); const fid = fm.dataset.f, antes = Number(fm.dataset.e) > 1 ? Number(fm.dataset.e) : null, nv = fm.emb.value === '' ? null : Number(fm.emb.value), nm = (r.find((x) => x.forn && String(x.forn.id) === fid) || {}).fornecedor;
      if (nv !== null && (!Number.isInteger(nv) || nv < 1)) return toast('Use um número inteiro, 1 ou mais.');
      if (!confirm(nv ? `Gravar "${nv} unidades por caixa" para ${nm} neste produto? A comparação de preço vai usar o preço por unidade.` : `Tirar a caixa de ${nm} neste produto? O preço volta a valer por unidade comprada.`)) return;
      const b = fm.querySelector('button'); b.disabled = true; try { await salvarEmb(cod, fid, nv); if (!currentNavigation(token)) return; PEND = { t: `Salvo: ${nv ? nv + ' unidades por caixa' : 'sem caixa'} (${nm}).`, fn: () => salvarEmb(cod, fid, antes) }; telaPrecos(cod, nome, false); } catch (e) { if (e.stale || token.session !== sessionGeneration) return; toast(currentNavigation(token) ? e.message : `${nm}: caixa não salva. ${e.message}`); b.disabled = false; } }; });
    const bt = alvo.querySelector('#todos'); if (bt) bt.onclick = () => { quotationDrafts.set(chaveCot, rasc); cotar(alvo.querySelector('#cot'), pedir, rasc, bt, mudou); };
    const mudou = () => alvo.querySelectorAll('a[data-f]').forEach((a) => { a.href = linkZap(fs.find((f) => String(f.id) === a.dataset.f).whatsapp, rasc.message); });
    alvo.onclick = (ev) => { const a = ev.target.closest('a[data-f]'); if (a) { quotationDrafts.set(chaveCot, rasc); rasc.opened.add(a.dataset.f); rasc.ver?.get(a.dataset.f)?.(); } }; // the panel then offers "Já enviei" for this supplier too
    const quoteState = quotationDrafts.get(chaveCot);
    if (bt && quoteState) { const n = pedir.filter((f) => quoteState.sent.has(String(f.forn.id))).length; bt.textContent = `Pedir cotação a todos (${n}/${pedir.length} enviados)`; if (quoteState.expanded) cotar(alvo.querySelector('#cot'), pedir, rasc, bt, mudou); }
  } catch (e) { if (currentNavigation(token) && !e.stale) persistentError(alvo.querySelector('.meta') || alvo, e, () => telaPrecos(cod, nome, false)); }
  finally { if (currentNavigation(token)) alvo.setAttribute('aria-busy', 'false'); }
}
let FT = 'forn';
async function telaForn(context = '') {
  renovar();
  rememberSearch(); const token = navigationToken(), origin = typeof context === 'object' ? context.origem : null, supplierId = typeof context === 'object' ? String(context.id) : null;
  clearTimeout(searchTimer); searchController?.abort(); $('#sair').hidden = DEMO; abas('forn'); $('#main').onclick = null; $('#main').classList.remove('duas', 'produto-ativo', 'anim');
  $('#main').innerHTML = `${origin ? '<button class="btn" type="button" id="return-product">Voltar sem salvar</button>' : ''}<label class="campo">Fornecedor<input type="search" id="qf" placeholder="nome do fornecedor" autocomplete="off"></label><div class="barra" id="ft"></div><p class="meta" id="cont">Carregando…</p><div id="lista" aria-busy="true">${sk(4, 'alto')}</div>`;
  const sair = (t) => { const b = $('#return-product'); if (b) b.textContent = t; };
  const volta = VOLTA, back = () => { telaBusca(); VOLTA = volta; telaPrecos(origin.cod, origin.nome); };
  if (origin) $('#return-product').onclick = () => { supplierDrafts.delete(supplierId); back(); };
  let fs; try { fs = await forns(); if (!currentNavigation(token)) return; }
  catch (e) { if (currentNavigation(token) && !e.stale) { $('#cont').textContent = 'Fornecedores não carregados.'; persistentError($('#lista'), e, () => telaForn(context)); } return; }
  $('#lista').setAttribute('aria-busy', 'false');
  if (supplierId) { FT = 'todos'; $('#qf').value = (fs.find((f) => String(f.id) === supplierId) || {}).nome || ''; }
  else $('#qf').value = typeof context === 'string' ? context : '';
  const campos = (f) => ({ whatsapp: f.whatsapp || '', prazo: String(f.prazo_dias ?? '') });
  // a draft holds only the fields really changed, so an old untouched field never overwrites what another person saved
  const capture = () => $('#lista').querySelectorAll('form').forEach((fm) => { const base = campos(fs.find((x) => String(x.id) === fm.dataset.id)), d = {}; for (const k in base) if (fm[k].value.trim() !== base[k]) d[k] = fm[k].value; Object.keys(d).length ? supplierDrafts.set(fm.dataset.id, d) : supplierDrafts.delete(fm.dataset.id); });
  const marca = (fm) => { const s = fm.querySelector('.form-status'), falta = supplierDrafts.has(fm.dataset.id); s.className = 'form-status' + (falta ? ' aviso atencao' : ''); s.setAttribute('role', 'status'); s.textContent = falta ? 'Não salvo.' : ''; };
  const draw = () => {
    if (!currentNavigation(token)) return;
    capture(); const active = document.activeElement, focusedId = active?.closest('form')?.dataset.id, field = active?.name, start = active?.selectionStart;
    const nF = fs.filter(ehForn).length;
    $('#ft').innerHTML = [['forn', `Fornecedores (${nF})`], ['outras', `Outras entradas (${fs.length - nF})`], ['todos', 'Todos']].map(([v,t]) => `<button class="chip" type="button" data-ft="${v}" aria-pressed="${FT === v}">${t}</button>`).join('');
    const v = norm($('#qf').value), vis = fs.filter((f) => (FT === 'todos' || (FT === 'forn') === ehForn(f)) && (!v || norm(f.nome).includes(v))).slice(0,60);
    $('#cont').textContent = `${fs.filter((f) => linkZap(f.whatsapp, '')).length} de ${fs.length} fornecedores com WhatsApp` + (vis.length === 60 ? ' · mostrando 60, use a busca' : '');
    $('#lista').innerHTML = vis.map((f) => { const draft = { ...campos(f), ...supplierDrafts.get(String(f.id)) }; return `<form class="forn linhaf" data-id="${esc(f.id)}"><b class="fn">${selo(f.nome)}${esc(f.nome)}</b><label class="campo">WhatsApp<input name="whatsapp" inputmode="tel" value="${esc(draft.whatsapp)}" placeholder="(11) 98888-7777"></label><label class="campo">Prazo (dias)<input name="prazo" type="number" min="0" max="365" value="${esc(draft.prazo)}"></label>${origin && String(f.id) === supplierId ? '<button class="btn" type="submit" name="return" value="yes">Salvar e voltar ao produto</button>' : ''}<button class="btn" type="submit">Salvar</button>${f.e_fornecedor === true && !f.ligado ? `<button class="btn" type="button" data-desm="${esc(f.id)}">Voltar para outras entradas</button>` : ''}${ehForn(f) ? '' : `<button class="btn" type="button" data-prom="${esc(f.id)}">É fornecedor: promover</button>`}<p class="form-status" role="status"></p></form>`; }).join('') || vazioBox('vazio', 'Nenhum fornecedor encontrado. Limpe ou ajuste o filtro.');
    capture(); $('#lista').querySelectorAll('form').forEach(marca);
    if (focusedId && field) { const input = $(`#lista form[data-id="${CSS.escape(focusedId)}"] [name="${field}"]`); input?.focus({ preventScroll: true }); if (typeof start === 'number' && input?.type !== 'number') input.setSelectionRange(start,start); }
  };
  $('#qf').oninput = draw; $('#ft').onclick = (ev) => { const b = ev.target.closest('[data-ft]'); if (b) { FT = b.dataset.ft; draw(); $('#ft').querySelector(`[data-ft="${FT}"]`)?.focus(); } };
  $('#lista').oninput = (ev) => { capture(); const fm = ev.target.closest('form'); if (fm) { marca(fm); if (fm.dataset.id === supplierId) sair('Voltar sem salvar'); } };
  $('#lista').onclick = (ev) => {
    const b = ev.target.closest('button[data-prom]'); if (b) promover(b.dataset.prom, () => { if (currentNavigation(token)) { PEND = null; draw(); toast('Marcado como fornecedor.'); } });
    const u = ev.target.closest('button[data-desm]'); if (u) { const f = fs.find((x) => String(x.id) === u.dataset.desm); salvarForn(f.id, { e_fornecedor: null }).then(() => { f.e_fornecedor = null; if (!currentNavigation(token)) return; draw(); toast('Voltou para outras entradas.'); }).catch((e) => { if (!e.stale && token.session === sessionGeneration) toast(`${f.nome}: não salvou. ${e.message}`); }); }
  };
  draw(); (supplierId && $(`#lista form[data-id="${CSS.escape(supplierId)}"] input[name="whatsapp"]`) || $('#qf')).focus();
  $('#lista').onsubmit = async (ev) => {
    ev.preventDefault(); const fm = ev.target, f = fs.find((x) => String(x.id) === fm.dataset.id), returnAfter = ev.submitter?.name === 'return', buttons = fm.querySelectorAll('button'), situacao = (t, erro) => { const s = fm.querySelector('.form-status'); s.className = 'form-status aviso ' + (erro ? 'erro' : 'ok'); s.setAttribute('role', erro ? 'alert' : 'status'); s.textContent = t; }; capture();
    const submitted = { whatsapp: fm.whatsapp.value, prazo: fm.prazo.value }, zap = submitted.whatsapp.trim() || null, prazo = submitted.prazo === '' ? null : Number(submitted.prazo), c = {};
    if (zap !== (f.whatsapp || null)) c.whatsapp = zap; if (prazo !== (f.prazo_dias ?? null)) c.prazo_dias = prazo; // send only what changed
    if (c.whatsapp && !linkZap(c.whatsapp, '')) return situacao('Confira o WhatsApp: DDD e número, um só por fornecedor. Nada foi salvo.', true);
    if (c.prazo_dias === null) return situacao('O prazo ainda não pode ficar em branco. Nada foi salvo.', true); // shortcut: the column is NOT NULL, drop this when the database accepts empty
    buttons.forEach((b) => b.disabled = true); fm.setAttribute('aria-busy','true');
    try { if (Object.keys(c).length) await salvarForn(f.id,c); if (token.session !== sessionGeneration) return; Object.assign(f,c);
      if (!currentNavigation(token)) return;
      capture(); if (supplierDrafts.has(String(f.id))) return marca(fm); // typed more while saving
      fm.classList.add('salvo'); situacao('Salvo.'); if (String(f.id) === supplierId) sair('← Voltar ao produto'); toast('Salvo.');
      if (returnAfter && fm.whatsapp.value === submitted.whatsapp && fm.prazo.value === submitted.prazo) { supplierDrafts.delete(String(f.id)); back(); }
    } catch(e) { if (e.stale || token.session !== sessionGeneration) return; if (currentNavigation(token)) situacao(e.message, true); else toast(`${f.nome}: não salvou. ${e.message}`); }
    finally { buttons.forEach((b) => b.disabled = false); fm.setAttribute('aria-busy','false'); if (fm.isConnected && currentNavigation(token)) (ev.submitter || fm.querySelector('button')).focus({ preventScroll: true }); }
  };
}

const OC = 'compras-ocultos'; // supplier keys hidden from "O que subiu" on this device (not resale: market, gas station); nothing is deleted
const ocultos = () => { try { return JSON.parse(localStorage.getItem(OC) || '[]'); } catch (_) { return []; } };
const SUBIU = { min: 0.10, modo: 'forn' };
const DF = new Intl.DateTimeFormat('sv'), NF = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }); // shared: creating one per row froze long lists
const diasAtras = (d) => Math.round((Date.parse(DF.format(new Date())) - Date.parse(d)) / 864e5); // calendar days, local date
const ha = (d) => { const n = diasAtras(d); return n <= 0 ? 'hoje' : n === 1 ? 'ontem' : n < 45 ? `há ${n} dias` : fdata(d); };
const faixa = (v) => v > 0.2 ? 'alta' : v > 0.1 ? 'media' : 'leve';
const pc = (v) => (v * 100).toFixed(1).replace('.', ',') + '%';
async function telaSubiu(animar = true) {
  const token = navigationToken(); rememberSearch();
  $('#sair').hidden = DEMO; abas('subiu'); $('#main').classList.remove('duas'); $('#main').classList.toggle('anim', animar);
  const chips = (arr, atual, att) => arr.map(([v, t]) => `<button type="button" class="chip" data-${att}="${v}" aria-pressed="${String(v) === String(atual)}">${t}</button>`).join('');
  $('#main').innerHTML = `<div class="barra"><span>Mostrar aumentos a partir de</span>${chips([[0.05, '5%'], [0.1, '10%'], [0.2, '20%'], [0.3, '30%']], SUBIU.min, 'min')}</div>
    <div class="barra"><span>Ver</span>${chips([['forn', 'Por fornecedor'], ['prod', 'Maiores altas']], SUBIU.modo, 'modo')}</div>
    <div id="resumo" class="resumo">${sk(4)}</div><div id="lista" aria-live="polite">${sk(3)}</div>`;
  $('#main').onclick = (ev) => { const b = ev.target.closest('button[data-min],button[data-modo]'); if (!b) return; if (b.dataset.min) SUBIU.min = Number(b.dataset.min); else SUBIU.modo = b.dataset.modo; telaSubiu(false); };
  try {
    LINHAS = LINHAS || await todas(); const oc = new Set(ocultos()), fs = await forns().catch(() => []);
    if (!currentNavigation(token)) return; const ach = achaForn(fs), eh = (x) => ehForn(ach(x.cnpj_fornecedor, x.fornecedor)), outrasL = subiram(LINHAS.filter((x) => !eh(x)), SUBIU.min).filter((x) => !oc.has(x.chave));
    const todos = subiram(LINHAS.filter(eh), SUBIU.min).filter((x) => !oc.has(x.chave)), r = todos.filter((x) => !x.conferir), conf = todos.filter((x) => x.conferir);
    const nm = await nomesDe([...new Set(todos.map((x) => x.codigo))]), nome = (x) => nm[x.codigo] || x.codigo;
    if (!currentNavigation(token)) return; const imp = (x) => (x.agora - x.antes) * x.qtd, topA = r[0], topI = [...r].sort((a, b) => imp(b) - imp(a))[0];
    $('#resumo').innerHTML = r.length ? `<div class="c c-total" style="--i:0">${ico('up')}<b>${r.length}</b><span>produtos ficaram mais caros</span></div><div class="c c-alta" style="--i:1">${ico('alert')}<b>${r.filter((x) => x.variacao > 0.2).length}</b><span>subiram mais de 20%</span></div>
      <div class="c c-top" style="--i:2">${ico('tag')}<b class="nm">${esc(nome(topA))}</b><span>maior aumento: ▲ ${pc(topA.variacao)}</span></div>${imp(topI) > 0 ? `<div class="c c-imp" style="--i:3">${ico('coin')}<b class="nm">${esc(nome(topI))}</b><span>maior impacto: ${brl(imp(topI))} a mais na última compra</span></div>` : ''}`
      : vazioBox('ok', `Nenhum produto subiu mais de ${Math.round(SUBIU.min * 100)}% por enquanto. Boa notícia.${SUBIU.min > 0.05 ? ' Tente um limite menor.' : ''}`);
    let n = 0; const linha = (x, aviso) => { const l = zapDe(fs, x.chave, x.fornecedor, `Olá, tudo bem? Preciso de uma cotação de ${nome(x)}. Qual o valor que está hoje?`);
      return `<details class="it g-${aviso ? 'conf' : faixa(x.variacao)}" style="--i:${n++}"><summary><span class="prod-txt"><b>${esc(nome(x))}</b><small>${esc(x.fornecedor)} · comprado ${ha(x.data)}</small></span><span class="de-para">${brl(x.antes)} → <b>${brl(x.agora)}</b> / ${esc(x.unidade)}</span>
        <span class="chip-f ${aviso ? 'conf' : faixa(x.variacao)}">${aviso === 'outra' ? 'outra entrada' : aviso ? 'confira a unidade' : '▲ ' + pc(x.variacao)}</span></summary>
        <div class="acoes"><button type="button" class="btn" data-ver="${esc(x.codigo)}" data-nome="${esc(nome(x))}">Ver histórico do produto</button>${l ? `<a class="btn zap" href="${esc(l)}" target="_blank" rel="noopener">Pedir cotação</a>` : ''}
        ${aviso === 'outra' && ach(x.chave, x.fornecedor) ? `<button type="button" class="btn" data-prom="${esc(ach(x.chave, x.fornecedor).id)}">É fornecedor: promover</button>` : `<button type="button" class="btn" data-ocultar="${esc(x.chave)}">Não é revenda: esconder este fornecedor</button>`}</div></details>`; };
    let h = '';
    if (SUBIU.modo === 'prod') h = r.map((x) => linha(x)).join('');
    else { const g = new Map(); r.forEach((x) => { if (!g.has(x.chave)) g.set(x.chave, []); g.get(x.chave).push(x); });
      h = [...g.values()].map((xs) => `<section class="grupo"><h3 style="--i:${n}">${selo(xs[0].fornecedor)}<span>${esc(xs[0].fornecedor)}</span> <small>${xs.length} ${xs.length > 1 ? 'itens' : 'item'}${xs.length > 1 ? ' · de ' + pc(xs.at(-1).variacao) + ' a ' + pc(xs[0].variacao) : ' · ▲ ' + pc(xs[0].variacao)}</small></h3>${xs.map((x) => linha(x)).join('')}</section>`).join(''); }
    if (conf.length) h += `<details class="grupo conf"><summary>${conf.length} preço(s) para conferir a unidade</summary><p class="meta">O preço mudou mais de 100%. Quase sempre é compra em unidade diferente (caixa e peça), não aumento de verdade.</p>${conf.map((x) => linha(x, true)).join('')}</details>`;
    if (outrasL.length) h += `<details class="grupo conf"><summary>${outrasL.length} alta(s) em outras entradas (clientes/devoluções?)</summary><p class="meta">Quem não é fornecedor da planilha nem foi marcado. Fica fora da lista acima.</p>${outrasL.map((x) => linha(x, 'outra')).join('')}</details>`;
    if (oc.size) h += `<p class="meta">${oc.size} fornecedor(es) escondido(s) neste aparelho. <button type="button" class="link" id="desfazer">Mostrar de novo</button></p>`;
    $('#lista').innerHTML = h; if (PEND) { const p = PEND; PEND = null; $('#lista').insertAdjacentHTML('afterbegin', `<p class="desf aviso ok" role="status">${esc(p.t)} <button type="button" class="btn" id="undo">Desfazer</button></p>`); $('#undo').onclick = async () => { try { await p.fn(); toast('Desfeito.'); telaSubiu(false); } catch (e) { toast(e.message); } }; }
    $('#lista').onclick = (ev) => { const t = ev.target;
      const v = t.closest('button[data-ver]'); if (v) { telaBusca(); return telaPrecos(v.dataset.ver, v.dataset.nome); }
      const pr = t.closest('button[data-prom]'); if (pr) return promover(pr.dataset.prom, () => telaSubiu(false));
      const o = t.closest('button[data-ocultar]'); if (o) { localStorage.setItem(OC, JSON.stringify([...new Set([...ocultos(), o.dataset.ocultar])])); toast('Fornecedor escondido. Dá para mostrar de novo no fim da lista.'); return telaSubiu(false); }
      if (t.id === 'desfazer') { localStorage.removeItem(OC); telaSubiu(false); } };
  } catch (e) { if (!currentNavigation(token) || e.stale) return; $('#resumo').innerHTML = vazioBox('erro', 'Não deu para carregar agora. Confira a internet e tente de novo.'); $('#lista').innerHTML = ''; toast(e.message); }
}
let HORA_L = null; const HORA = { limite: 15, scroll: 0 }; // rows cached until the page reloads; scroll kept for coming back from a product
const horaLinhas = () => HORA_L || (HORA_L = (DEMO ? D.hora() : rest('/rest/v1/compras_hora_de_comprar?select=*&meses=gte.2&dias=lte.90&order=valor_mes.desc,codigo_interno&limit=1000')).catch((e) => { HORA_L = null; throw e; })); // shortcut: 1000 rows max and stock up to 60 days old, page it when the list gets near that
const qtd = (n) => NF.format(Number(n));
const MOTIVO = { negativo: 'estoque negativo no HighSoft', pico: 'um mês só puxou a média', chegou: 'entrou depois desse estoque' };
async function telaHora() {
  renovar();
  rememberSearch(); const token = navigationToken(); clearTimeout(searchTimer); searchController?.abort();
  $('#sair').hidden = DEMO; abas('hora'); $('#main').onclick = null; $('#main').classList.remove('duas', 'produto-ativo', 'anim');
  $('#main').innerHTML = `<div id="hora" aria-busy="true">${sk(5)}</div>`;
  let linhas; try { [linhas] = await Promise.all([horaLinhas(), pedidosEm || atualizarPedidos()]); if (!currentNavigation(token)) return; }
  catch (e) { if (currentNavigation(token) && !e.stale) persistentError($('#hora'), e, telaHora); return; }
  $('#hora').setAttribute('aria-busy', 'false');
  if (!linhas.length) { $('#hora').innerHTML = vazioBox('vazio', 'Nenhum produto acabando nos próximos 30 dias, ou o estoque ainda não foi carregado.'); return; }
  const l0 = linhas[0], idade = diasAtras(l0.estoque_data), mes = (d) => d.slice(5, 7) + '/' + d.slice(0, 4);
  const linha = (l) => { const ja = jaTem(l).replace('na lista', 'na aba Pedidos'); return `<div class="prod hora"><div class="prod-txt"><b>${esc(l.descricao)}</b><small>${esc(l.codigo_interno)} · vende ${qtd(l.media)} ${esc(l.unidade)} por mês · ${l.estoque < 0 && !(l.estoque + l.reserva < 0) ? `faltam ${qtd(-l.estoque)} para o que já está reservado` : `livre em ${fdata(l.estoque_data).slice(0, 5)}: ${qtd(l.estoque)}`} · ${l.ultima_compra ? 'última compra ' + ha(l.ultima_compra) : 'sem compra registrada de fornecedor'}</small>${ja ? `<span class="ja">Atenção: este produto ${esc(ja)}.</span>` : ''}</div>
    <span class="chip-f ${l.motivo ? 'conf' : l.dias < 3 ? 'alta' : l.dias <= 7 ? 'media' : 'leve'}">${l.motivo === 'negativo' ? 'conferir' : l.estoque < 0 ? 'faltando' : l.estoque === 0 ? 'acabou' : l.dias < 1 ? 'deve ter acabado' : Math.floor(l.dias) + (l.dias < 2 ? ' dia' : ' dias')}</span>
    <span class="sug">${l.motivo ? MOTIVO[l.motivo] : `comprar ${qtd(l.sugestao)} ${esc(l.unidade)}`}</span><button type="button" class="btn" data-ver="${esc(l.codigo_interno)}" data-nome="${esc(l.descricao)}" data-sug="${l.motivo ? '' : esc(qtd(l.sugestao) + ' ' + l.unidade)}">Ver preços</button></div>`; };
  const draw = () => {
    const { comprar, conferir } = horaDeComprar(linhas, new Date().toLocaleDateString('sv'), HORA.limite);
    $('#hora').innerHTML = `<p class="${idade > 3 ? 'aviso atencao' : 'meta'}">Estoque de <b>${fdata(l0.estoque_data)}</b> (${ha(l0.estoque_data)}). Os dias que faltam são uma estimativa: descontam o que costuma vender desde essa data.${idade > 3 ? ' Está antigo: confira na loja antes de comprar.' : ''}</p>
      ${CARGA_P}${pedidosEm ? '' : '<p class="aviso atencao">Não deu para conferir a aba Pedidos agora: veja lá se o produto já foi pedido.</p>'}
      <div class="barra"><span>Acaba em até</span>${[7, 15, 30].map((d) => `<button type="button" class="chip" data-lim="${d}" aria-pressed="${d === HORA.limite}">${d} dias</button>`).join('')}</div>
      <p class="meta" role="status">${comprar.length} para comprar · ${conferir.length} para conferir. Primeiro os que mais vendem em reais.</p>
      ${comprar.length ? `<div class="lista">${comprar.map(linha).join('')}</div>` : vazioBox('ok', 'Nada para comprar nesse prazo.')}
      ${conferir.length ? `<details class="grupo conf"><summary>${conferir.length} para conferir antes de comprar</summary><div class="lista">${conferir.map(linha).join('')}</div></details>` : ''}
      <p class="meta">Média do que foi faturado de ${mes(l0.vendas_de)} a ${mes(l0.vendas_ate)}. "Livre" já desconta o que está reservado para clientes. A quantidade é para durar 30 dias. Só entram produtos vendidos em pelo menos 2 dos 3 meses.</p>`; mostrarCarga($('#hora [data-carga]'));
  };
  draw(); scrollTo(0, HORA.scroll);
  $('#hora').onclick = (ev) => {
    const c = ev.target.closest('button[data-lim]'); if (c) { HORA.limite = Number(c.dataset.lim); draw(); $(`#hora [data-lim="${HORA.limite}"]`).focus(); return; }
    const v = ev.target.closest('button[data-ver]'); if (v) { HORA.scroll = scrollY; telaBusca(); VOLTA = { nome: 'Hora de comprar', fn: telaHora, cod: v.dataset.ver, sug: v.dataset.sug }; telaPrecos(v.dataset.ver, v.dataset.nome); }
  };
}
// Sellers' requests. Same screen for both logins: the seller (VEND) can only ask and cancel; Compras moves the request along. The database enforces the same rules.
let VEND = DEMO && /[?&]vendedor=1/.test(location.search), PEDIDOS = [], pedidosEm = null, NOMES = [];
const novoPedido = () => ({ vendedor: '', produto: null, q: '', quantidade: '', motivo: '', obs: '', novo: null });
let NOVO = novoPedido(); // kept while the user visits another tab
const MOTIVOS = { encomenda: 'Encomenda de cliente', novo_cliente: 'Cliente quer comprar', acabou: 'Acabou', repor: 'Está acabando', novo_ideia: 'Ideia para a loja ter' };
const ehNovo = (m) => /^novo_/.test(m), etiqueta = (m) => (ehNovo(m) ? 'Produto novo' : MOTIVOS[m]); // product the store does not carry yet
const RECUSAS = ['Saiu de linha', 'Tem parecido na loja', 'Vende pouco', 'Outro'];
const FIM = { chegou: 'Chegou', recusado: 'Não vamos comprar', cancelado: 'Cancelado pelo vendedor' };
const qped = (n) => Number(n).toLocaleString('pt-BR'), recente = (t) => !!t && diasAtras(diaDe(t)) <= 7;
const quando = (t) => { const d = diaDe(t); return diasAtras(d) <= 0 ? 'hoje' : 'em ' + d.split('-').reverse().join('/'); }; // owner: 'hoje', then the full date
const diaDe = (t) => DF.format(new Date(t)), hora = (t) => t.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const lerPedidos = () => DEMO ? D.pedidos() : rest(`/rest/v1/compras_faltas?select=*&or=(status.in.(aberto,pedido),criado_em.gte.${diaDe(Date.now() - 30 * 864e5)},chegou_em.gte.${diaDe(Date.now() - 30 * 864e5)})&order=criado_em.desc&limit=1000`); // shortcut: newest 1000, page it if requests pile up to that
const UNID = new Map(), qun = (p) => qped(p.quantidade) + (UNID.get(p.codigo_interno) ? ' ' + UNID.get(p.codigo_interno) : ''); // Compras only: "10 CX", unit from the catalog
async function lerUnidades(ps) {
  const f = VEND ? [] : [...new Set(ps.filter((p) => p.codigo_interno && p.quantidade != null && !UNID.has(p.codigo_interno)).map((p) => p.codigo_interno))].slice(0, 200); if (!f.length) return; // the rest comes in the next minute
  try { const r = DEMO ? await D.unidades(f) : await rest(`/rest/v1/produtos?select=codigo_interno,unidade&codigo_interno=in.(${encodeURIComponent(f.map((c) => `"${c}"`).join(','))})`); f.forEach((c) => UNID.set(c, r.find((x) => x.codigo_interno === c)?.unidade || '')); } catch (e) { if (e.stale) throw e; } // no unit is better than no list
}
async function mudarPedido(id, de, para, porque) { // filters by the old status: two people acting at once never overwrite each other
  const c = { status: para }, agora = new Date().toISOString();
  if (de === 'aberto' && para === 'pedido') c.pedido_em = agora; if (para === 'chegou') c.chegou_em = agora; if (de === 'chegou') c.chegou_em = null; if (de === 'pedido' && para === 'aberto') c.pedido_em = null; if (para === 'recusado') c.motivo_recusa = porque; if (de === 'recusado') c.motivo_recusa = null;
  const r = DEMO ? await D.mudarPedido(id, de, c) : await rest(`/rest/v1/compras_faltas?id=eq.${id}&status=eq.${de}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(c) });
  if (!r || !r.length) throw new Error('Este pedido já tinha mudado. A lista foi atualizada.');
}
const FEITO = { pedido: 'marcado como já pedido.', chegou: 'marcado como chegou.', recusado: 'marcado como não vamos comprar.' };
async function moverPedido(p, para, porque) { // true = saved; says what was done and lets Compras undo it
  const g = sessionGeneration, de = p.status, tenta = async (...a) => { try { await mudarPedido(p.id, ...a); assertSession(g); return true; } catch (e) { if (!e.stale && g === sessionGeneration) toast(e.message); return false; } finally { if (g === sessionGeneration) atualizarPedidos(); } };
  const ok = await tenta(de, para, porque);
  if (ok) toast(p.descricao + ': ' + (para === 'cancelado' ? 'pedido cancelado. Se foi engano, avise Compras.' : de === 'aberto' || para === 'chegou' ? FEITO[para] : 'voltou.'), de === 'aberto' && para !== 'cancelado' || para === 'chegou' ? () => tenta(para, de) : null);
  return ok;
}
let leitura = 0;
async function atualizarPedidos() { // tab counter + list when it is on screen; true = read now
  const generation = sessionGeneration, minha = ++leitura;
  try { const r = await lerPedidos(); await lerUnidades(r); assertSession(generation); if (minha !== leitura) return true; /* a newer read is on the way */ PEDIDOS = r; pedidosEm = new Date(); return true; }
  catch (e) { if (e.stale) return false; if (!pedidosEm && $('#peds')) persistentError($('#peds'), e, atualizarPedidos); return false; }
  finally { if (generation === sessionGeneration) { const n = PEDIDOS.filter((p) => p.status === 'aberto').length; $('#nav [data-aba=pedidos]').textContent = n ? `Pedidos (${n})` : 'Pedidos'; if (pedidosEm) { desenharPedidos(); jaPedido(); } } }
}
let mexeu = 0, tCiclo; for (const t of ['pointermove', 'keydown']) document.addEventListener(t, () => { mexeu = Date.now(); }, { passive: true });
const cicloPedidos = () => { clearTimeout(tCiclo); const el = $('#peds');
  if (el && Date.now() - mexeu < 3000 && (el.matches(':hover') || el.contains(document.activeElement))) { tCiclo = setTimeout(cicloPedidos, 3100); return; } // someone is choosing a row: never move it under the mouse
  if (!document.hidden && (sess || DEMO)) atualizarPedidos().then((ok) => { const m = $('#pquando'); if (m && !ok && pedidosEm) { m.className = 'aviso atencao'; m.textContent = `Sem conexão agora. Esta lista é das ${hora(pedidosEm)}.`; } }); };
setInterval(cicloPedidos, 60000); document.addEventListener('visibilitychange', cicloPedidos); addEventListener('online', cicloPedidos); // also recovers when the first read failed
// another request for the same product (same code, or same text when it has none): ordered, waiting, or arrived in the last 7 days. '' = none
const chavePed = (p) => p.codigo_interno || norm(p.descricao);
function jaTem(p) {
  const o = PEDIDOS.filter((x) => x.id !== p.id && chavePed(x) === chavePed(p)), dia = (t) => { const n = diasAtras(diaDe(t)); return quando(t) + (n > 0 ? ` (há ${n} dia${n > 1 ? 's' : ''})` : ''); }, q = (x) => (x.quantidade == null ? '' : ', quantidade ' + qped(x.quantidade));
  const pe = o.find((x) => x.status === 'pedido'); if (pe) return `já foi pedido ao fornecedor ${dia(pe.pedido_em || pe.criado_em)}${q(pe)}`;
  const ab = o.find((x) => x.status === 'aberto' && (!p.id || x.criado_em < p.criado_em)); if (ab) return `já está na lista: ${ab.quantidade == null ? '' : qped(ab.quantidade) + ', '}por ${ab.vendedor}, ${dia(ab.criado_em)}`;
  const ch = o.find((x) => x.status === 'chegou' && recente(x.chegou_em)); return ch ? `chegou na loja ${dia(ch.chegou_em)}${q(ch)}` : '';
}
let pedidosHtml = '', RECUSA = null; // RECUSA: request whose refusal reason is being chosen
function desenharPedidos() {
  const el = $('#peds'); if (!el) return;
  const ordem = Object.keys(MOTIVOS), porMotivo = (a, b) => ordem.indexOf(a.motivo) - ordem.indexOf(b.motivo) || a.criado_em.localeCompare(b.criado_em);
  const linha = (p) => { const ja = p.status === 'aberto' && jaTem(p), vista = p.status === 'chegou' && recente(p.chegou_em), b = (para, t) => `<button type="button" class="btn" data-id="${p.id}" data-para="${para}">${t}</button>`;
    const acoes = VEND ? (p.status === 'aberto' ? b('cancelado', 'Cancelar') : '') : p.status === 'aberto' && String(p.id) === RECUSA ? '<span>Por que não?</span>' + RECUSAS.map((r) => `<button type="button" class="btn" data-id="${p.id}" data-para="recusado" data-porque="${r}">${r}</button>`).join('') + `<button type="button" class="btn" data-recusar="">Deixar como está</button>` : ({ aberto: b('pedido', 'Já pedi') + `<button type="button" class="btn" data-recusar="${p.id}">Não vamos comprar</button>`, cancelado: b('aberto', 'Voltar'), pedido: b('chegou', 'Chegou') + b('aberto', 'Voltar'), chegou: b('pedido', 'Voltar'), recusado: b('aberto', 'Voltar') }[p.status] || '') + (p.status === 'aberto' ? `<button type="button" class="btn" data-ver="${p.id}">${p.codigo_interno ? 'Ver preços' : 'Falar com fornecedor'}</button>` : '');
    const recusando = !VEND && p.status === 'aberto' && String(p.id) === RECUSA;
    const sinal = { encomenda: 'erro', acabou: 'atencao' }[p.motivo] || 'neutro';
    return `<article class="cartao cartao-linha ped"><div class="ficha-info"><div class="ficha-nome"><h3>${esc(p.descricao)}</h3></div><div class="ficha-meta"><b>${p.codigo_interno ? esc(p.codigo_interno) : 'sem cadastro'}</b><span>${esc(p.vendedor)}, ${quando(p.criado_em)}</span>${p.pedido_em ? `<span>pedido ao fornecedor ${quando(p.pedido_em)}</span>` : ''}${p.chegou_em ? `<span>chegou ${quando(p.chegou_em)}</span>` : ''}${p.obs ? `<span>${esc(p.obs)}</span>` : ''}</div><div class="sinais"><span class="chip-f ${{ encomenda: 'alta', acabou: 'media', repor: 'leve' }[p.motivo] || 'novo'} ${sinal}">${vista ? etiqueta(p.motivo) : FIM[p.status] || etiqueta(p.motivo)}</span>${p.parecido_codigo ? `<span class="neutro">Parecido com: ${esc(p.parecido_descricao)} (${esc(p.parecido_codigo)})</span>` : ''}${p.status === 'recusado' && p.motivo_recusa ? `<span class="neutro">Motivo: ${esc(p.motivo_recusa)}</span>` : ''}${ja ? `<span class="ja atencao">Atenção: este produto ${esc(ja)}.</span>` : ''}</div></div><b class="pq">${p.quantidade == null ? '' : qun(p)}</b>${recusando ? `<div class="ficha-detalhes">${acoes}</div>` : `<div class="ficha-acoes">${acoes}</div>`}</article>`; };
  const de = (...s) => PEDIDOS.filter((p) => s.includes(p.status)), ab = de('aberto').sort(porMotivo), an = ab.filter((p) => ehNovo(p.motivo)), ar = ab.filter((p) => !ehNovo(p.motivo)), pe = de('pedido').sort(porMotivo), fim = de('chegou', 'recusado', 'cancelado'), ch = fim.filter((p) => p.status === 'chegou' && recente(p.chegou_em)).sort(porMotivo), re = fim.filter((p) => VEND && p.status === 'recusado' && recente(p.criado_em)), fi = fim.filter((p) => !ch.includes(p) && !re.includes(p));
  const bloco = (t, l, nota = '') => l.length ? `<h2>${t} (${l.length})</h2>${nota}<div class="lista">${l.map(linha).join('')}</div>` : '', chegou = bloco('Chegou na loja', ch, '<p class="meta">Nos últimos 7 dias. Encomenda de cliente: avise o cliente.</p>');
  const h = `${VEND ? chegou : ''}<h2>${VEND ? 'Esperando o setor de compras' : 'Pedidos novos'} (${ar.length})</h2>${ar.length ? `<div class="lista">${ar.map(linha).join('')}</div>` : vazioBox('ok', 'Nenhum pedido esperando.')}
    ${bloco('Produtos novos', an, '<p class="meta">A loja ainda não tem.</p>')}
    ${bloco('Já pedidos ao fornecedor', pe)}${VEND ? bloco('Compras não vai comprar', re) : chegou}
    ${fi.length ? `<details class="grupo conf"><summary>${fi.length} terminado${fi.length > 1 ? 's' : ''} nos últimos 30 dias</summary><div class="lista">${fi.map(linha).join('')}</div></details>` : ''}`;
  if (h !== pedidosHtml || !el.querySelector('h2')) { const aberto = el.querySelector('details')?.open; el.innerHTML = pedidosHtml = h; if (aberto && el.querySelector('details')) el.querySelector('details').open = true; } // unchanged list is left alone: keeps focus
  const m = $('#pquando'); m.className = 'meta'; m.textContent = `Atualizado às ${hora(pedidosEm)}. Atualiza sozinho a cada minuto.`;
}
const descNovo = () => [NOVO.novo.quer, NOVO.novo.medida].map((x) => x.trim()).filter(Boolean).join(' · ');
function jaPedido() { // warns, never blocks: two customers may want the same product
  const el = $('#pja'); if (!el) return; const p = NOVO.novo ? NOVO.novo.quer.trim() && { codigo_interno: null, descricao: descNovo() } : NOVO.produto, ja = p && jaTem(p);
  el.hidden = !ja; if (ja) el.textContent = `Este produto ${ja}. Envie de novo só se precisar de mais.`;
}
async function telaPedidos() {
  rememberSearch(); const token = navigationToken(); clearTimeout(searchTimer); searchController?.abort();
  $('#sair').hidden = DEMO; abas('pedidos'); $('#main').onclick = null; $('#main').classList.remove('duas', 'produto-ativo', 'anim');
  document.body.classList.remove('ficha-aberta');
  $('#main').innerHTML = `<div class="pedidos com-ficha ${VEND ? 'pedidos-vendedor' : ''}"><section class="pedidos-lista" aria-label="Pedidos"><div class="barra-topo titulo-lista"><h2>Pedidos</h2><p id="pquando" class="meta" role="status"></p>${VEND ? '' : '<button type="button" class="btn principal" id="novo-pedido">+ Novo pedido</button>'}</div><div id="peds">${sk(4)}</div></section><section class="painel-ficha" id="painel-pedido" aria-label="Novo pedido" ${VEND ? '' : 'hidden'}><div class="ficha-topo"><h2>Pedir para Compras</h2>${VEND ? '' : '<button type="button" class="btn" id="fechar-pedido">Fechar</button>'}</div><form id="fp" novalidate><div class="ficha-corpo">
    <label class="campo">Quem está pedindo<select name="vendedor"><option value="">Escolha o nome</option></select></label>
    <div id="pprod"></div><p id="pja" class="aviso atencao" role="status" hidden></p>
    <div class="campo" role="group" aria-labelledby="pmot"><span id="pmot"></span><div class="barra" id="pmots"></div></div>
    <label class="campo">Quantidade (se precisar)<input name="quantidade" maxlength="12" autocomplete="off" inputmode="decimal" value="${esc(NOVO.quantidade)}"></label>
    <label class="campo">Observação (se precisar)<input name="obs" maxlength="300" autocomplete="off" placeholder="sobraram 2 na gôndola · notinha 12345" value="${esc(NOVO.obs)}"></label>
    <p class="meta">Se for para um cliente, coloque só o número da notinha, sem nome nem telefone do cliente.</p>
    <p id="perr" class="aviso erro" role="alert" hidden></p></div><div class="ficha-pe"><button class="btn principal largo" type="submit">Enviar para Compras</button></div></form></section></div>`;
  const fm = $('#fp'), abrirFicha = () => { $('#painel-pedido').hidden = false; document.body.classList.add('ficha-aberta'); fm.vendedor.focus(); }, fecharFicha = () => { $('#painel-pedido').hidden = true; document.body.classList.remove('ficha-aberta'); $('#novo-pedido')?.focus(); };
  $('#novo-pedido')?.addEventListener('click', abrirFicha); $('#fechar-pedido')?.addEventListener('click', fecharFicha);
  const erro = (t, foco, perto = foco) => { const e = $('#perr'); e.hidden = !t; if (t) { ([...fm.querySelector('.ficha-corpo').children].find((x) => x.contains(perto)) || fm.querySelector('.ficha-corpo').lastElementChild).before(e); foco?.focus({ preventScroll: true }); rolar(e, 'center'); } e.textContent = t; }, nomes = () => { fm.vendedor.innerHTML = '<option value="">Escolha o nome</option>' + NOMES.map((n) => `<option${n === NOVO.vendedor ? ' selected' : ''}>${esc(n)}</option>`).join(''); };
  const motivos = () => { $('#pmot').textContent = NOVO.novo ? 'Para quê' : 'Motivo'; const l = Object.entries(MOTIVOS).filter(([v]) => ehNovo(v) === !!NOVO.novo); $('#pmots').innerHTML = (NOVO.novo ? l : l.reverse()).map(([v, t]) => `<button type="button" class="chip" data-motivo="${v}" aria-pressed="${NOVO.motivo === v}">${t}</button>`).join(''); };
  const modo = (novo) => { NOVO.novo = novo; NOVO.produto = null; NOVO.q = NOVO.motivo = ''; erro(''); motivos(); produto(true); };
  const escolhido = (p, sub) => `<div class="escolhido"><div class="prod-txt"><b>${esc(p.descricao)}</b><small>${sub}</small></div><button type="button" class="btn">Trocar</button></div>`;
  const produto = (foco) => { const p = NOVO.produto, el = $('#pprod'), novo = NOVO.novo;
    if (novo) { el.innerHTML = `<div class="novo-cab"><b>Produto que a loja ainda não tem</b><button type="button" class="btn" id="pvolta">Voltar</button></div>
      <label class="campo">O que o cliente quer<input name="quer" maxlength="120" autocomplete="off" placeholder="serra circular" value="${esc(novo.quer)}"></label>
      <label class="campo">Medida, cor ou modelo (se souber)<input name="medida" maxlength="70" autocomplete="off" placeholder="40 cm" value="${esc(novo.medida)}"></label><div id="ppar"></div>`;
      $('#pvolta').onclick = () => modo(null);
      const parecido = (f) => { const x = novo.parecido, d = $('#ppar'); if (!x) return procurar(d, 'Parecido com qual produto nosso? (se tiver)', false, (y) => { novo.parecido = y; NOVO.q = ''; parecido(true); }, f);
        d.innerHTML = `<div class="campo"><span>Parecido com</span>${escolhido(x, esc(x.codigo_interno))}</div>`; const b = d.querySelector('button'); b.onclick = () => { novo.parecido = null; parecido(true); }; if (f) b.focus(); };
      parecido(false); if (foco) fm.quer.focus(); return jaPedido(); }
    if (p) { el.innerHTML = `<div class="campo"><span>Produto</span>${escolhido(p, p.codigo_interno ? esc(p.codigo_interno) + (p.unidade ? ' · unidade: ' + esc(p.unidade) : '') : 'sem cadastro: vai como você escreveu')}</div>`; el.querySelector('button').onclick = () => { NOVO.produto = null; produto(true); }; if (foco) (NOVO.motivo ? fm.quantidade : fm.querySelector('[data-motivo]')).focus(); return jaPedido(); }
    jaPedido(); el.innerHTML = '<div id="pbusca"></div><button type="button" class="btn largo" id="pnovo">Produto novo (a loja ainda não tem)</button>';
    $('#pnovo').onclick = () => modo({ quer: NOVO.q.trim().slice(0, 120), medida: '', parecido: null });
    procurar($('#pbusca'), 'Produto', true, (x) => { NOVO.produto = x; produto(true); }, foco); };
  const procurar = (el, rotulo, livre, usar, foco) => { // product search: the request itself, or the similar product of a new one
    el.innerHTML = '<label class="campo">' + rotulo + '<input type="search" id="pq" placeholder="nome, código ou código de barras" autocomplete="off"></label><div id="pres" aria-live="polite"></div>';
    const q = $('#pq'), res = $('#pres'); let seq = 0; q.value = NOVO.q; const chegou = porEnter(q, res, () => run(q.value.trim().slice(0, 80))); if (foco) q.focus();
    const run = async (v) => { const my = ++seq, ok = () => my === seq && q.isConnected; searchController?.abort(); const c = searchController = new AbortController(); res.innerHTML = sk(2);
      try { const r = await (VEND && !DEMO ? rest('/rest/v1/rpc/vendedor_buscar_produto', { method: 'POST', signal: c.signal, body: JSON.stringify({ q: v }) }) : buscar(v, c.signal)); if (!ok()) return;
        res.innerHTML = r.slice(0, 20).map((p, i) => `<button type="button" class="achado" data-cod="${esc(p.codigo_interno)}" data-i="${i}"><b>${esc(p.descricao)}</b><small>${esc(p.codigo_interno)}${p.marca ? ' · ' + esc(p.marca) : ''}</small></button>`).join('') + (r.length > 20 ? '<p class="meta">Mostrando 20. Escreva mais uma palavra para achar os outros.</p>' : '') + (!livre ? (r.length ? '' : '<p class="meta">Nada encontrado.</p>') : `<button type="button" class="achado" data-livre><b>${r.length ? 'Não é nenhum destes' : 'Nada encontrado'}: pedir como escrevi</b><small>${esc(v)}</small></button>`);
        res.onclick = (ev) => { const b = ev.target.closest('.achado'); if (b) usar('livre' in b.dataset ? { codigo_interno: null, descricao: v.slice(0, 200) } : r[b.dataset.i]); }; chegou(true);
      } catch (e) { if (ok()) chegou(false); if (ok() && !e.stale && !c.signal.aborted) persistentError(res, e, () => run(v)); } };
    q.oninput = () => { NOVO.q = q.value; seq++; clearTimeout(searchTimer); searchController?.abort(); res.innerHTML = ''; const v = q.value.trim().slice(0, 80); if (v) searchTimer = setTimeout(() => run(v), 250); };
    if (NOVO.q.trim()) run(NOVO.q.trim().slice(0, 80)); };
  nomes(); motivos(); produto(false);
  fm.oninput = (ev) => { if (['vendedor', 'quantidade', 'obs'].includes(ev.target.name)) { NOVO[ev.target.name] = ev.target.value; erro(''); } else if (['quer', 'medida'].includes(ev.target.name)) { NOVO.novo[ev.target.name] = ev.target.value; erro(''); jaPedido(); } };
  fm.onclick = (ev) => { const b = ev.target.closest('[data-motivo]'); if (!b) return; NOVO.motivo = b.dataset.motivo; erro(''); fm.querySelectorAll('[data-motivo]').forEach((x) => x.setAttribute('aria-pressed', x === b)); };
  fm.onsubmit = async (ev) => { ev.preventDefault(); const n = lerQtd(NOVO.quantidade), b = fm.querySelector('[type=submit]'); if (b.disabled) return; // already sending
    if (!NOVO.vendedor) return erro(NOMES.length ? 'Escolha o seu nome.' : semNomes, fm.vendedor);
    if (NOVO.novo && !NOVO.novo.quer.trim()) return erro('Escreva o que o cliente quer.', fm.quer);
    if (NOVO.novo && $('#pq')?.value.trim()) return erro('Escolha o produto parecido na lista, ou apague o que escreveu.', $('#pq'));
    if (!NOVO.novo && !NOVO.produto) return erro('Escolha o produto na lista da busca.', $('#pq'));
    if (!NOVO.motivo) return erro(NOVO.novo ? 'Escolha para quê.' : 'Escolha o motivo.', fm.querySelector('[data-motivo]'));
    if (n !== null && !(n > 0 && n <= 100000)) return erro('A quantidade precisa ser um número maior que zero, como 10, 2,5 ou 1.000. Se não souber, deixe em branco.', fm.quantidade);
    b.disabled = fm.inert = true; b.textContent = 'Enviando…'; // locked: what is typed now would be lost when the form clears
    const novo = NOVO.novo, obs = NOVO.obs.trim(), linha = { codigo_interno: novo ? null : NOVO.produto.codigo_interno, descricao: novo ? descNovo() : NOVO.produto.descricao, vendedor: NOVO.vendedor, quantidade: n, motivo: NOVO.motivo, obs: (/^\d+$/.test(obs) ? 'notinha ' : '') + obs || null, ...(novo?.parecido ? { parecido_codigo: novo.parecido.codigo_interno, parecido_descricao: novo.parecido.descricao.slice(0, 200) } : {}) };
    try { DEMO ? await D.criarPedido(linha) : await rest('/rest/v1/compras_faltas', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(linha) }); assertSession(token.session); NOVO = novoPedido(); toast('Pedido enviado.'); if (currentNavigation(token)) { telaPedidos(); if (VEND) $('#fp')?.vendedor.focus(); } else atualizarPedidos(); }
    catch (e) { if (e.stale) return; if (!currentNavigation(token)) return toast(`${linha.descricao}: pedido não enviado. ${e.message}`); b.disabled = fm.inert = false; b.textContent = 'Enviar para Compras'; erro(`Não deu para confirmar o envio. Veja na lista se o pedido apareceu antes de enviar de novo. ${e.message}`, b); atualizarPedidos(); } };
  $('#peds').onclick = async (ev) => { const v = ev.target.closest('button[data-ver]'); const acha = (id) => PEDIDOS.find((p) => String(p.id) === id); if (v) { const y = scrollY, ped = acha(v.dataset.ver); telaBusca(); VOLTA = { nome: 'Pedidos', fn: () => { telaPedidos(); scrollTo(0, y); }, ped }; return telaPrecos(ped.codigo_interno || '', ped.descricao); }
    const rc = ev.target.closest('button[data-recusar]'); if (rc) { const id = rc.dataset.recusar || RECUSA; RECUSA = rc.dataset.recusar || null; desenharPedidos(); return $(RECUSA ? '#peds [data-porque]' : `#peds [data-recusar="${id}"]`)?.focus(); }
    const b = ev.target.closest('button[data-para]'); if (!b) return; const { id, para, porque } = b.dataset, p = acha(id); if (para === 'cancelado' && !confirm(`Cancelar o pedido de ${p.descricao}, feito por ${p.vendedor}?`)) return; b.disabled = true;
    await moverPedido(p, para, porque); if (porque) RECUSA = null; if (b.isConnected) b.disabled = false; };
  pedidosHtml = ''; RECUSA = null; if (pedidosEm) desenharPedidos();
  atualizarPedidos();
  let semNomes = 'Os nomes ainda não carregaram. Espere um instante.', falhou = false;
  const lerNomes = async () => { try { const r = DEMO ? await D.vendedores() : await rest('/rest/v1/compras_vendedores?select=nome&ativo=eq.true&order=nome'); if (!currentNavigation(token)) return; NOMES = r.map((x) => x.nome); nomes(); if (falhou) erro(''); if (!NOMES.length) erro(semNomes = 'Ainda não há nomes de vendedores cadastrados.', null, fm.vendedor); }
  catch (e) { if (!currentNavigation(token) || e.stale || NOMES.length) return; if (!falhou) erro('Os nomes não carregaram. Vou tentar de novo sozinho. ' + e.message, null, fm.vendedor); falhou = true; setTimeout(() => { if (currentNavigation(token)) lerNomes(); }, 5000); } };
  await lerNomes();
}
async function iniciar(email = '') {
  const generation = sessionGeneration;
  if (DEMO) { forns().catch(() => {}); if (VEND) return telaPedidos(); atualizarPedidos(); return telaBusca(); }
  if (!sess) return telaLogin();
  try { VEND = false; let access = await temAcesso(); assertSession(generation); if (!access) access = VEND = (await rest('/rest/v1/compras_vendedor_login?select=user_id')).length > 0; assertSession(generation); if (!access) { guardar(null); return telaLogin('Este login não tem acesso a Compras.', email); } } catch (e) { if (e.stale) return; if (!sess) return telaLogin(e.message, email); $('#sair').hidden = false; return persistentError($('#main'), e, () => iniciar(email)); }
  if (VEND) return telaPedidos();
  atualizarPedidos(); forns().catch(() => {}); // preload while the user types the search
  telaBusca(); horaLinhas().catch(() => {}); // Hora de comprar is the slow read (~0.7 s): start it before the click
  // landing = Produtos; telaSubiu kept but no tab (user decision 17/12: report, not a task)
}
$('#nav').onclick = (ev) => { const b = ev.target.closest('button[data-aba]'); if (b) (b.dataset.aba === 'forn' ? telaForn : b.dataset.aba === 'hora' ? telaHora : b.dataset.aba === 'pedidos' ? telaPedidos : b.dataset.aba === 'subiu' ? telaSubiu : telaBusca)(); };
$('#sair').onclick = () => {
  const token = sess?.access_token; guardar(null); telaLogin();
  if (token && !DEMO) readRequest(CFG.supabaseUrl + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: CFG.anonKey, Authorization: 'Bearer ' + token } }).then((r) => { if (!r.ok && ![401,403,404].includes(r.status)) throw new Error(); }).catch(() => { if (!sess) toast('Você saiu deste app. Não foi possível confirmar o encerramento no servidor.'); });
};
$('#relatar').onclick = () => { $('#relato-erro').hidden = true; $('#relato').showModal(); };
$('#relato-fechar').onclick = () => $('#relato').close();
$('#relato form').onsubmit = async (ev) => {
  ev.preventDefault(); const fm = ev.target, b = fm.querySelector('[type=submit]'), description = fm.description.value.trim(), generation = sessionGeneration;
  const erro = (t, campo) => { const e = $('#relato-erro'); e.textContent = t; e.hidden = !t; if (t) e.scrollIntoView({ block: 'nearest' }); campo?.focus(); };
  if (b.disabled) return; erro('');
  if (!fm.kind.value) return erro('Escolha o tipo.', fm.kind);
  if (description.length < 10) return erro('Escreva um pouco mais: pelo menos 10 letras.', fm.description);
  if (!fm.impact.value) return erro('Escolha o impacto.', fm.impact);
  if (DEMO) { fm.reset(); $('#relato').close(); return toast('Demonstração: nada foi enviado.'); }
  b.disabled = fm.inert = true; b.textContent = 'Enviando…';
  try { await rest('/rest/v1/rpc/send_app_report', { method: 'POST', body: JSON.stringify({ p_app: 'purchases', p_kind: fm.kind.value, p_description: description, p_impact: fm.impact.value, p_tela: TELA }) }); fm.reset(); $('#relato').close(); toast('Relato enviado.'); }
  catch (e) { if (generation === sessionGeneration) { erro(e.status ? 'Não foi enviado. Confira a internet e toque em Enviar de novo.' : 'Não deu para confirmar o envio. Espere um pouco antes de enviar de novo.'); if (!$('#relato').open) toast((e.status ? 'Relato não enviado.' : 'Não deu para confirmar o envio do relato.') + ' O texto continua guardado no formulário.'); } }
  finally { b.disabled = fm.inert = false; b.textContent = 'Enviar relato'; }
};
const mudouDono = () => { if (!DEMO && (lerSessao()?.user?.id ?? null) !== (sess?.user?.id ?? null)) location.reload(); }; // someone else signed in/out through the Portal; same-user renewals keep the page
addEventListener('storage', (e) => { if (e.key === SK || e.key === null) mudouDono(); });
addEventListener('pageshow', (e) => { if (e.persisted) mudouDono(); }); // Forward/Back cache
if (!DEMO && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
iniciar();

if ('ResizeObserver' in window) { const header = document.querySelector('.topo'), fixo = $('#fixo'); const measure = () => { document.documentElement.style.setProperty('--header-height', header.getBoundingClientRect().height + 'px'); document.documentElement.style.setProperty('--fixo', fixo.getBoundingClientRect().height + 'px'); }; const observer = new ResizeObserver(measure); observer.observe(header); observer.observe(fixo); measure(); }
