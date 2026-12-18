import { linkZap, subiram, comparar } from './precos.js?v=8';
const CFG = window.TALENTO_CFG, DEMO = !!CFG.demo, $ = (s) => document.querySelector(s), SK = 'compras-sessao'; // own session key: separate from the Conferência app
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (n) => 'R$ ' + Number(n).toFixed(2).replace('.', ',');
const fdata = (s) => (s ? s.split('-').reverse().join('/') : '');
const D = DEMO ? await import('./demo.js?v=13') : null; // demo: sample data in memory, nothing leaves the browser
let sess = null; try { sess = JSON.parse(localStorage.getItem(SK) || 'null'); } catch (_) {}
const guardar = (s) => { sess = s; s ? localStorage.setItem(SK, JSON.stringify(s)) : localStorage.removeItem(SK); };
function toast(t) { const e = $('#toast'); e.textContent = t; e.hidden = false; setTimeout(() => { e.hidden = true; }, 3500); }

async function auth(grant, body) {
  const r = await fetch(CFG.supabaseUrl + '/auth/v1/token?grant_type=' + grant, { method: 'POST', headers: { apikey: CFG.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(grant === 'password' ? 'Login não aceito.' : 'Sessão expirada. Entre de novo.');
  guardar(await r.json());
}
async function rest(path, opt = {}, retry = true) {
  const headers = { apikey: CFG.anonKey, Authorization: 'Bearer ' + (sess ? sess.access_token : CFG.anonKey), 'Content-Type': 'application/json', ...(opt.headers || {}) };
  const r = await fetch(CFG.supabaseUrl + path, { ...opt, headers });
  if (r.status === 401 && sess && retry) { try { await auth('refresh_token', { refresh_token: sess.refresh_token }); } catch (e) { guardar(null); throw e; } return rest(path, opt, false); }
  if (!r.ok) throw new Error('Servidor respondeu ' + r.status);
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
const buscar = (q) => DEMO ? D.buscar(q) : rest('/rest/v1/rpc/buscar_produto_rapido', { method: 'POST', body: JSON.stringify({ q, limite: 20 }) });
const memo = (m, k, f) => m.get(k) || m.set(k, f().catch((e) => { m.delete(k); throw e; })).get(k); // shortcut: cache lives until the page reloads (Ctrl+F5 shows new purchases)
const HIST = new Map(), REL = new Map();
const historico = (cod) => memo(HIST, cod, async () => DEMO ? D.historico(cod) : rest('/rest/v1/precos_historico?codigo_interno=eq.' + encodeURIComponent(cod) + '&select=*'));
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
const selo = (nome) => { let h = 0; for (const ch of String(nome)) h = (h * 31 + ch.charCodeAt(0)) % 360; return `<span class="selo" style="--h:${h}" aria-hidden="true">${esc((String(nome).trim()[0] || '?').toUpperCase())}</span>`; };
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
let FORN = null; // supplier list, loaded once; edits update these objects in place
const FSEL = 'id,nome,whatsapp,prazo_dias,codigo_highsoft';
async function ligadosIds() { const s = new Set(); try { (await rest('/rest/v1/compras_fornecedores_ligados?select=fornecedor_id')).forEach((x) => s.add(String(x.fornecedor_id))); return s; } catch (_) {} // one request; old paged read below is the fallback
  try { for (let o = 0; ; o += 1000) { const p = await rest('/rest/v1/compras_produto_fornecedor?select=fornecedor_id&order=codigo_interno,fornecedor_id&limit=1000&offset=' + o); p.forEach((x) => s.add(String(x.fornecedor_id))); if (p.length < 1000) break; } } catch (_) {} return s; }
const forns = () => FORN || (FORN = (DEMO ? D.listarFornecedores() : (async () => {
  const q = (c) => rest('/rest/v1/compras_fornecedores?select=' + FSEL + c + '&ativo=eq.true&order=nome&limit=1000'); // e_fornecedor column may not exist yet
  const [fs, lig] = await Promise.all([q(',e_fornecedor').catch(() => q('')), ligadosIds()]); fs.forEach((f) => { f.ligado = lig.has(String(f.id)); }); return fs; })()).catch((e) => { FORN = null; throw e; })); // promise shared: preload and first product never load twice
// real supplier = linked to a product in the sheet load OR marked by hand; everything else (customers' returns, one-offs) is "outras entradas". Unknown supplier (XML note) counts as real.
const ehForn = (f) => !f || f.e_fornecedor === true || f.ligado === true;
async function salvarForn(id, campos) { // RLS no-op answers 200 with [] -> treat as "no permission"
  if (DEMO) return D.salvarFornecedor(id, campos);
  const r = await rest('/rest/v1/compras_fornecedores?id=eq.' + encodeURIComponent(id), { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(campos) });
  if (!r || !r.length) throw new Error('Sem permissão para salvar.');
}
async function promover(id, depois) { // one click: mark as real supplier; "Desfazer" puts the previous mark back
  const fs = await forns(), f = fs.find((x) => String(x.id) === String(id)); if (!f || !confirm(`Marcar "${f.nome}" como fornecedor? Ele passa a entrar na comparação.`)) return;
  const antes = f.e_fornecedor ?? null;
  try { await salvarForn(f.id, { e_fornecedor: true }); f.e_fornecedor = true; PEND = { t: `${f.nome} agora é fornecedor.`, fn: async () => { await salvarForn(f.id, { e_fornecedor: antes }); f.e_fornecedor = antes; } }; depois(); }
  catch (e) { toast(/400/.test(e.message) ? 'Falta aplicar a migração e_fornecedor no banco.' : e.message); } }
async function salvarEmb(cod, fid, v) { // upsert one product<->supplier row; v = units per box or null
  REL.delete(cod); // next open reads the saved box size
  if (DEMO) return D.salvarEmbalagem(cod, fid, v);
  const r = await rest('/rest/v1/compras_produto_fornecedor?on_conflict=codigo_interno,fornecedor_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify([{ codigo_interno: cod, fornecedor_id: fid, qtd_embalagem: v }]) });
  if (!r || !r.length) throw new Error('Sem permissão para salvar.');
}
let PEND = null; // undo hint shown once after saving units per box
let LINHAS = null; // cached for the session; the list is recomputed on the % filter
const achaForn = (fs) => (chave, nome, id) => id != null ? fs.find((y) => String(y.id) === String(id)) : fs.find((y) => y.codigo_highsoft && 'hs:' + y.codigo_highsoft === chave) || fs.find((y) => norm(y.nome) === norm(nome));
const zapDe = (fs, chave, nome, texto) => { const x = achaForn(fs)(chave, nome); return x && linkZap(x.whatsapp, texto); };
const relacoes = (cod) => memo(REL, cod, async () => DEMO ? D.relacoes(cod) : rest('/rest/v1/compras_produto_fornecedor?codigo_interno=eq.' + encodeURIComponent(cod) + '&ativo=eq.true&select=*').catch(() => [])); // list may be empty or not loaded yet
const abas = (a) => { $('#nav').hidden = false; document.querySelectorAll('#nav button').forEach((b) => b.setAttribute('aria-current', b.dataset.aba === a ? 'page' : 'false')); };
const temAcesso = async () => (await rest('/rest/v1/compras_usuarios?select=user_id')).length > 0; // RLS: only own row is visible

function telaLogin(msg) {
  $('#sair').hidden = true; $('#nav').hidden = true;
  $('#main').innerHTML = `<form id="f">${msg ? `<p class="erro">${esc(msg)}</p>` : ''}<label>E-mail<input type="email" name="email" autocomplete="username" required></label>
    <label>Senha<input type="password" name="senha" autocomplete="current-password" required></label><button class="btn primario" style="width:100%" type="submit">Entrar</button></form>`;
  $('#f').onsubmit = async (ev) => {
    ev.preventDefault(); const b = ev.target.querySelector('button'); b.disabled = true; b.textContent = 'Entrando…';
    try { await auth('password', { email: ev.target.email.value.trim(), password: ev.target.senha.value }); await iniciar(); } catch (e) { telaLogin(e.message); }
  };
}
function telaBusca() {
  $('#sair').hidden = DEMO; abas('precos');
  $('#main').innerHTML = `<div class="lado"><label>Produto<input type="search" id="q" placeholder="fita crepe branca · código · EAN" autocomplete="off" enterkeyhint="search"></label><div id="res" aria-live="polite"></div></div><section id="dir" aria-live="polite"></section>`;
  $('#main').classList.add('duas'); $('#main').classList.remove('anim');
  let t = 0, seq = 0; const q = $('#q'); q.focus();
  q.onkeydown = (ev) => { if (ev.key === 'Enter') { const b = $('#res button[data-cod]'); if (b) b.click(); } };
  q.oninput = () => { clearTimeout(t); t = setTimeout(async () => {
    const my = ++seq, v = q.value.trim(); if (!v) { $('#res').innerHTML = ''; return; }
    $('#res').innerHTML = sk(2);
    try { const r = await buscar(v); if (my !== seq) return;
      $('#res').innerHTML = !r.length ? vazioBox('vazio', 'Nada encontrado. Tente outras palavras ou o código.') : r.map((p) => `<div class="prod"><div class="prod-txt"><b>${esc(p.descricao)}</b><small>${esc(p.codigo_interno)}${p.marca ? ' · ' + esc(p.marca) : ''}</small></div><button type="button" class="btn primario" data-cod="${esc(p.codigo_interno)}" data-nome="${esc(p.descricao)}">Ver preços</button></div>`).join('');
    } catch (e) { toast(e.message); }
  }, 250); };
  $('#res').onclick = (ev) => { const b = ev.target.closest('button[data-cod]'); if (b) telaPrecos(b.dataset.cod, b.dataset.nome); };
}
function grafico(compras) { // price line over time; one point = nothing to draw
  if (compras.length < 2) return '';
  const ps = compras.map((c) => c.preco), mi = Math.min(...ps), ma = Math.max(...ps), W = 300, H = 40;
  const pts = ps.map((p, i) => `${(i / (ps.length - 1)) * W},${ma === mi ? H / 2 : H - 4 - ((p - mi) / (ma - mi)) * (H - 8)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Histórico de preço"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
}
const rolar = (el, bloco = 'start') => el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: bloco }); // follow the user: never leave new content off screen
document.addEventListener('toggle', (e) => { if (e.target.matches && e.target.matches('details.it') && e.target.open) rolar(e.target, 'nearest'); }, true); // opened card in "O que subiu"
{ const t = document.createElement('button'); t.id = 'topo'; t.type = 'button'; t.hidden = true; t.className = 'btn'; t.setAttribute('aria-label', 'Voltar ao topo'); t.textContent = '↑ Topo'; document.querySelector('.top').insertBefore(t, document.querySelector('#nav')); // in the sticky header: never covers list buttons
  t.onclick = () => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  addEventListener('scroll', () => { t.hidden = scrollY < 700; }, { passive: true }); }
function cotar(box, lista, msg, bt) { // one WhatsApp chat at a time; the person sends each message. Nothing is sent from here.
  if (!box.hidden) { box.hidden = true; return; }
  const feitos = new Set(); box.hidden = false; rolar(box, 'nearest');
  box.innerHTML = `<label>Mensagem (um fornecedor por vez, sem preços de outros)<textarea id="cmsg" rows="3">${esc(msg)}</textarea></label><p class="cont" id="ccont" aria-live="polite"></p>` + lista.map((f, i) => `<div class="cot-l" data-i="${i}"><b class="fn">${selo(f.fornecedor)}${esc(f.fornecedor)}</b><span><a class="btn peq zap" target="_blank" rel="noopener" href="#">Abrir WhatsApp</a> <button type="button" class="btn peq ja" hidden>Já enviei</button></span></div>`).join('');
  const conta = () => { box.querySelector('#ccont').textContent = `${feitos.size} de ${lista.length} enviados`; bt.textContent = `Pedir cotação a todos (${feitos.size}/${lista.length} enviados)`; }; conta();
  box.querySelectorAll('.cot-l').forEach((l) => { const f = lista[l.dataset.i], a = l.querySelector('a'), ja = l.querySelector('.ja');
    a.onclick = () => { a.href = linkZap(f.forn.whatsapp, box.querySelector('#cmsg').value); ja.hidden = false; };
    ja.onclick = () => { feitos.has(l.dataset.i) ? feitos.delete(l.dataset.i) : feitos.add(l.dataset.i); l.classList.toggle('feito'); ja.textContent = feitos.has(l.dataset.i) ? '✔ Enviado (desfazer)' : 'Já enviei'; conta(); }; });
}
async function telaPrecos(cod, nome, topo = true) {
  const lado = matchMedia('(min-width: 900px)').matches, alvo = lado ? $('#dir') : $('#main'); // desktop: search stays on the left
  alvo.innerHTML = `${lado ? '' : '<button type="button" class="btn" id="voltar">← Outro produto</button>'}<h2>${esc(nome)}</h2><div class="meta">${sk(3, 'alto')}</div>`; $('#main').classList.add('anim');
  if (!lado) { $('#main').classList.remove('duas'); $('#voltar').onclick = telaBusca; }
  { const h = alvo.querySelector('h2'); h.tabIndex = -1; h.focus({ preventScroll: true }); if (topo) rolar(h); } // tapped "Ver preços" far down the list: bring the product panel into view
  document.querySelectorAll('.prod.sel').forEach((e) => e.classList.remove('sel')); const b = document.querySelector(`button[data-cod="${CSS.escape(cod)}"]`); if (b) b.closest('.prod').classList.add('sel');
  try {
    const [fs, hist, rels] = await Promise.all([forns().catch(() => []), historico(cod), relacoes(cod)]), ach = achaForn(fs), r = comparar(hist.filter((h) => ehForn(ach(h.cnpj_fornecedor, h.fornecedor))), rels, ach), outras = comparar(hist.filter((h) => !ehForn(ach(h.cnpj_fornecedor, h.fornecedor))), [], ach), msg = `Olá, tudo bem? Preciso de uma cotação de ${nome}. Qual o valor que está hoje?`;
    const zap = (f) => { const l = f.forn && linkZap(f.forn.whatsapp, msg); return l ? `<a class="btn peq zap" href="${esc(l)}" target="_blank" rel="noopener">WhatsApp</a>` : (f.forn ? `<button type="button" class="btn peq" data-cad="${esc(f.forn.nome)}">Sem WhatsApp: cadastrar</button>` : '<small class="meta">sem cadastro de fornecedor</small>'); };
    const caixa = (f) => f.forn ? `<details class="cx"><summary>Unidades por caixa${f.emb > 1 ? ' (hoje ' + f.emb + ')' : ''}</summary><form class="cxf" data-f="${esc(f.forn.id)}" data-e="${f.emb}"><label>Quantas unidades vêm na caixa?<input name="emb" type="number" min="1" max="10000" step="1" inputmode="numeric" value="${f.emb > 1 ? f.emb : ''}" placeholder="vazio = vem solto"></label><button class="btn peq" type="submit">Salvar</button></form></details>` : '';
    const pz = (f) => f.prazo != null ? `entrega em ${f.prazo} dias` : 'prazo não informado';
    const pedir = r.filter((f) => f.forn && linkZap(f.forn.whatsapp, ''));
    alvo.querySelector('.meta').outerHTML = !r.length ? vazioBox('vazio', 'Nenhum fornecedor ligado a este produto e nenhuma compra registrada ainda.') : (pedir.length ? `<button type="button" class="btn" id="todos">Pedir cotação a todos (${pedir.length})</button><div id="cot" hidden></div>` : '') + r.map((f, k) => {
      const v = f.variacao, seta = v == null ? '<small>1ª compra</small>' : Math.abs(v) < 0.0005 ? '<small>sem mudança</small>' : v > 0 ? `<span class="sobe">▲ subiu ${(v * 100).toFixed(1).replace('.', ',')}%</span>` : `<span class="desce">▼ baixou ${(-v * 100).toFixed(1).replace('.', ',')}%</span>`;
      if (!f.ultimo) return `<div class="forn sem" style="--i:${k}"><div class="forn-cab"><b class="fn">${selo(f.fornecedor)}${esc(f.fornecedor)}</b><span class="preco sempreco">sem preço ainda</span></div><small>${pz(f)}</small><div class="linha"><small>Nunca compramos deste fornecedor.</small>${zap(f)}</div></div>`;
      const cx = f.emb > 1 ? ` · ${brl(f.ultimo.preco)} a caixa de ${f.emb}` : '';
      const eh = k === 0 && !f.suspeito; return `<div class="forn ${eh ? 'menor' : ''} ${f.suspeito ? 'susp' : ''}" style="--i:${k}"><div class="forn-cab"><b class="fn">${selo(f.fornecedor)}${esc(f.fornecedor)}</b><span class="preco">${brl(f.porUn)} / ${esc(f.unidade)}</span></div>
        <small>${f.suspeito ? '<span class="chip-conf">confira a unidade · pode ser caixa</span> ' : ''}${eh ? '✔ menor preço por unidade · ' : ''}${fdata(f.ultimo.data)}${f.ultimo.nf ? ' · NF ' + esc(f.ultimo.nf) : ''}${cx} · ${pz(f)}</small><div class="linha">${seta}${zap(f)}</div>${grafico(f.compras)}${caixa(f)}</div>`; }).join('') + '<p class="meta">Preço da última nota de cada fornecedor. Compare só a mesma unidade.</p>' + (outras.length ? `<details class="outras"><summary>Outras entradas (clientes/devoluções?) · ${outras.length}</summary><p class="meta">Quem não é fornecedor da planilha nem foi marcado. Fica fora da comparação. Se for fornecedor de verdade, promova.</p>${outras.map((o) => `<div class="forn sem"><div class="forn-cab"><b class="fn">${selo(o.fornecedor)}${esc(o.fornecedor)}</b><span class="preco">${brl(o.ultimo.preco)} / ${esc(o.unidade)}</span></div><small>${fdata(o.ultimo.data)}${o.ultimo.nf ? ' · NF ' + esc(o.ultimo.nf) : ''}</small>${o.forn ? `<div class="linha"><span></span><button type="button" class="btn peq" data-prom="${esc(o.forn.id)}">É fornecedor: promover</button></div>` : ''}</div>`).join('')}</details>` : '');
    alvo.querySelectorAll('button[data-cad]').forEach((b) => { b.onclick = () => telaForn(b.dataset.cad); }); // opens Fornecedores filtered on this supplier, WhatsApp field focused
    alvo.querySelectorAll('button[data-prom]').forEach((b) => { b.onclick = () => promover(b.dataset.prom, () => telaPrecos(cod, nome, false)); });
    if (PEND) { const p = PEND; PEND = null; alvo.querySelector('h2').insertAdjacentHTML('afterend', `<p class="desf" role="status">${esc(p.t)} <button type="button" class="btn peq">Desfazer</button></p>`); alvo.querySelector('.desf button').onclick = async () => { try { await p.fn(); toast('Desfeito.'); telaPrecos(cod, nome, false); } catch (e) { toast(e.message); } }; }
    alvo.querySelectorAll('.cxf').forEach((fm) => { fm.onsubmit = async (ev) => { ev.preventDefault(); const fid = fm.dataset.f, antes = Number(fm.dataset.e) > 1 ? Number(fm.dataset.e) : null, nv = fm.emb.value === '' ? null : Number(fm.emb.value), nm = (r.find((x) => x.forn && String(x.forn.id) === fid) || {}).fornecedor;
      if (nv !== null && (!Number.isInteger(nv) || nv < 1)) return toast('Use um número inteiro, 1 ou mais.');
      if (!confirm(nv ? `Gravar "${nv} unidades por caixa" para ${nm} neste produto? A comparação de preço vai usar o preço por unidade.` : `Tirar a caixa de ${nm} neste produto? O preço volta a valer por unidade comprada.`)) return;
      const b = fm.querySelector('button'); b.disabled = true; try { await salvarEmb(cod, fid, nv); PEND = { t: `Salvo: ${nv ? nv + ' unidades por caixa' : 'sem caixa'} (${nm}).`, fn: () => salvarEmb(cod, fid, antes) }; telaPrecos(cod, nome, false); } catch (e) { toast(e.message); b.disabled = false; } }; });
    const bt = alvo.querySelector('#todos'); if (bt) bt.onclick = () => cotar(alvo.querySelector('#cot'), pedir, msg, bt);
  } catch (e) { toast(e.message); }
}
let FT = 'forn'; // Fornecedores tab filter: real suppliers by default
async function telaForn(nome = '') {
  $('#sair').hidden = DEMO; abas('forn'); $('#main').classList.remove('duas');
  $('#main').innerHTML = '<label>Fornecedor<input type="search" id="qf" placeholder="nome do fornecedor" autocomplete="off"></label><div class="barra" id="ft"></div><p class="meta" id="cont">Carregando…</p><div id="lista">' + sk(4, 'alto') + '</div>'; $('#main').classList.remove('anim'); $('#qf').value = nome; if (nome) FT = 'todos';
  let fs; try { fs = await forns(); } catch (e) { return toast(e.message); }
  const desenhar = () => {
    const nF = fs.filter(ehForn).length, nO = fs.length - nF;
    $('#ft').innerHTML = [['forn', `Fornecedores (${nF})`], ['outras', `Outras entradas (${nO})`], ['todos', 'Todos']].map(([v, t]) => `<button type="button" class="chip" data-ft="${v}" aria-pressed="${FT === v}">${t}</button>`).join('');
    const v = norm($('#qf').value), vis = fs.filter((f) => (FT === 'todos' || (FT === 'forn') === ehForn(f)) && (!v || norm(f.nome).includes(v))).slice(0, 60);
    $('#cont').textContent = `${fs.filter((f) => linkZap(f.whatsapp, '')).length} de ${fs.length} fornecedores com WhatsApp` + (vis.length === 60 ? ' · mostrando 60, use a busca' : '');
    $('#lista').innerHTML = vis.map((f) => { return `<form class="forn linhaf" data-id="${esc(f.id)}"><b class="fn">${selo(f.nome)}${esc(f.nome)}</b>
      <label>WhatsApp<input name="whatsapp" inputmode="tel" value="${esc(f.whatsapp || '')}" placeholder="(11) 98888-7777"></label>
      <label>Prazo (dias)<input name="prazo" type="number" min="0" max="365" value="${esc(f.prazo_dias ?? '')}"></label>
      <button class="btn" type="submit">Salvar</button>${f.e_fornecedor === true && !f.ligado ? `<button class="btn" type="button" data-desm="${esc(f.id)}">Voltar para outras entradas</button>` : ''}${ehForn(f) ? '' : `<button class="btn" type="button" data-prom="${esc(f.id)}">É fornecedor: promover</button>`}</form>`; }).join('');
  };
  $('#qf').oninput = desenhar; $('#ft').onclick = (ev) => { const b = ev.target.closest('button[data-ft]'); if (b) { FT = b.dataset.ft; desenhar(); } }; $('#lista').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-prom]'); if (b) promover(b.dataset.prom, () => { PEND = null; desenhar(); toast('Marcado como fornecedor.'); }); const u = ev.target.closest('button[data-desm]'); if (u) { const f = fs.find((x) => String(x.id) === u.dataset.desm); salvarForn(f.id, { e_fornecedor: null }).then(() => { f.e_fornecedor = null; desenhar(); toast('Voltou para outras entradas.'); }).catch((e) => toast(e.message)); } }); desenhar(); (nome && $('#lista input[name=whatsapp]') || $('#qf')).focus();
  $('#lista').onsubmit = async (ev) => { ev.preventDefault(); const fm = ev.target, f = fs.find((x) => String(x.id) === fm.dataset.id), b = fm.querySelector('button');
    b.disabled = true; try { const c = { whatsapp: fm.whatsapp.value.trim() || null }; if (fm.prazo.value !== '') c.prazo_dias = Number(fm.prazo.value); /* NOT NULL column: empty = keep saved value */ await salvarForn(f.id, c); Object.assign(f, c); toast('Salvo.'); desenhar(); $(`#lista form[data-id="${CSS.escape(String(f.id))}"]`)?.classList.add('salvo'); } catch (e) { toast(e.message); b.disabled = false; } };
}
const OC = 'compras-ocultos'; // supplier keys hidden from "O que subiu" on this device (not resale: market, gas station); nothing is deleted
const ocultos = () => { try { return JSON.parse(localStorage.getItem(OC) || '[]'); } catch (_) { return []; } };
const SUBIU = { min: 0.10, modo: 'forn' };
const ha = (d) => { const n = Math.floor((Date.now() - new Date(d + 'T12:00:00')) / 864e5); return n <= 0 ? 'hoje' : n === 1 ? 'ontem' : n < 45 ? `há ${n} dias` : fdata(d); };
const faixa = (v) => v > 0.2 ? 'alta' : v > 0.1 ? 'media' : 'leve';
const pc = (v) => (v * 100).toFixed(1).replace('.', ',') + '%';
async function telaSubiu(animar = true) {
  $('#sair').hidden = DEMO; abas('subiu'); $('#main').classList.remove('duas'); $('#main').classList.toggle('anim', animar);
  const chips = (arr, atual, att) => arr.map(([v, t]) => `<button type="button" class="chip" data-${att}="${v}" aria-pressed="${String(v) === String(atual)}">${t}</button>`).join('');
  $('#main').innerHTML = `<div class="barra"><span>Mostrar aumentos a partir de</span>${chips([[0.05, '5%'], [0.1, '10%'], [0.2, '20%'], [0.3, '30%']], SUBIU.min, 'min')}</div>
    <div class="barra"><span>Ver</span>${chips([['forn', 'Por fornecedor'], ['prod', 'Maiores altas']], SUBIU.modo, 'modo')}</div>
    <div id="resumo" class="resumo">${sk(4)}</div><div id="lista" aria-live="polite">${sk(3)}</div>`;
  $('#main').onclick = (ev) => { const b = ev.target.closest('button[data-min],button[data-modo]'); if (!b) return; if (b.dataset.min) SUBIU.min = Number(b.dataset.min); else SUBIU.modo = b.dataset.modo; telaSubiu(false); };
  try {
    LINHAS = LINHAS || await todas(); const oc = new Set(ocultos()), fs = await forns().catch(() => []);
    const ach = achaForn(fs), eh = (x) => ehForn(ach(x.cnpj_fornecedor, x.fornecedor)), outrasL = subiram(LINHAS.filter((x) => !eh(x)), SUBIU.min).filter((x) => !oc.has(x.chave));
    const todos = subiram(LINHAS.filter(eh), SUBIU.min).filter((x) => !oc.has(x.chave)), r = todos.filter((x) => !x.conferir), conf = todos.filter((x) => x.conferir);
    const nm = await nomesDe([...new Set(todos.map((x) => x.codigo))]), nome = (x) => nm[x.codigo] || x.codigo;
    const imp = (x) => (x.agora - x.antes) * x.qtd, topA = r[0], topI = [...r].sort((a, b) => imp(b) - imp(a))[0];
    $('#resumo').innerHTML = r.length ? `<div class="c c-total" style="--i:0">${ico('up')}<b>${r.length}</b><span>produtos ficaram mais caros</span></div><div class="c c-alta" style="--i:1">${ico('alert')}<b>${r.filter((x) => x.variacao > 0.2).length}</b><span>subiram mais de 20%</span></div>
      <div class="c c-top" style="--i:2">${ico('tag')}<b class="nm">${esc(nome(topA))}</b><span>maior aumento: ▲ ${pc(topA.variacao)}</span></div>${imp(topI) > 0 ? `<div class="c c-imp" style="--i:3">${ico('coin')}<b class="nm">${esc(nome(topI))}</b><span>maior impacto: ${brl(imp(topI))} a mais na última compra</span></div>` : ''}`
      : vazioBox('ok', `Nenhum produto subiu mais de ${Math.round(SUBIU.min * 100)}% por enquanto. Boa notícia.${SUBIU.min > 0.05 ? ' Tente um limite menor.' : ''}`);
    let n = 0; const linha = (x, aviso) => { const l = zapDe(fs, x.chave, x.fornecedor, `Olá, tudo bem? Preciso de uma cotação de ${nome(x)}. Qual o valor que está hoje?`);
      return `<details class="it g-${aviso ? 'conf' : faixa(x.variacao)}" style="--i:${n++}"><summary><span class="prod-txt"><b>${esc(nome(x))}</b><small>${esc(x.fornecedor)} · comprado ${ha(x.data)}</small></span><span class="de-para">${brl(x.antes)} → <b>${brl(x.agora)}</b> / ${esc(x.unidade)}</span>
        <span class="chip-f ${aviso ? 'conf' : faixa(x.variacao)}">${aviso === 'outra' ? 'outra entrada' : aviso ? 'confira a unidade' : '▲ ' + pc(x.variacao)}</span></summary>
        <div class="acoes"><button type="button" class="btn peq" data-ver="${esc(x.codigo)}" data-nome="${esc(nome(x))}">Ver histórico do produto</button>${l ? `<a class="btn peq zap" href="${esc(l)}" target="_blank" rel="noopener">Pedir cotação</a>` : ''}
        ${aviso === 'outra' && ach(x.chave, x.fornecedor) ? `<button type="button" class="btn peq" data-prom="${esc(ach(x.chave, x.fornecedor).id)}">É fornecedor: promover</button>` : `<button type="button" class="btn peq" data-ocultar="${esc(x.chave)}">Não é revenda: esconder este fornecedor</button>`}</div></details>`; };
    let h = '';
    if (SUBIU.modo === 'prod') h = r.map((x) => linha(x)).join('');
    else { const g = new Map(); r.forEach((x) => { if (!g.has(x.chave)) g.set(x.chave, []); g.get(x.chave).push(x); });
      h = [...g.values()].map((xs) => `<section class="grupo"><h3 style="--i:${n}">${selo(xs[0].fornecedor)}<span>${esc(xs[0].fornecedor)}</span> <small>${xs.length} ${xs.length > 1 ? 'itens' : 'item'}${xs.length > 1 ? ' · de ' + pc(xs.at(-1).variacao) + ' a ' + pc(xs[0].variacao) : ' · ▲ ' + pc(xs[0].variacao)}</small></h3>${xs.map((x) => linha(x)).join('')}</section>`).join(''); }
    if (conf.length) h += `<details class="grupo conf"><summary>${conf.length} preço(s) para conferir a unidade</summary><p class="meta">O preço mudou mais de 100%. Quase sempre é compra em unidade diferente (caixa e peça), não aumento de verdade.</p>${conf.map((x) => linha(x, true)).join('')}</details>`;
    if (outrasL.length) h += `<details class="grupo conf"><summary>${outrasL.length} alta(s) em outras entradas (clientes/devoluções?)</summary><p class="meta">Quem não é fornecedor da planilha nem foi marcado. Fica fora da lista acima.</p>${outrasL.map((x) => linha(x, 'outra')).join('')}</details>`;
    if (oc.size) h += `<p class="meta">${oc.size} fornecedor(es) escondido(s) neste aparelho. <button type="button" class="link" id="desfazer">Mostrar de novo</button></p>`;
    $('#lista').innerHTML = h; if (PEND) { const p = PEND; PEND = null; $('#lista').insertAdjacentHTML('afterbegin', `<p class="desf" role="status">${esc(p.t)} <button type="button" class="btn peq" id="undo">Desfazer</button></p>`); $('#undo').onclick = async () => { try { await p.fn(); toast('Desfeito.'); telaSubiu(false); } catch (e) { toast(e.message); } }; }
    $('#lista').onclick = (ev) => { const t = ev.target;
      const v = t.closest('button[data-ver]'); if (v) { telaBusca(); return telaPrecos(v.dataset.ver, v.dataset.nome); }
      const pr = t.closest('button[data-prom]'); if (pr) return promover(pr.dataset.prom, () => telaSubiu(false));
      const o = t.closest('button[data-ocultar]'); if (o) { localStorage.setItem(OC, JSON.stringify([...new Set([...ocultos(), o.dataset.ocultar])])); toast('Fornecedor escondido. Dá para mostrar de novo no fim da lista.'); return telaSubiu(false); }
      if (t.id === 'desfazer') { localStorage.removeItem(OC); telaSubiu(false); } };
  } catch (e) { $('#resumo').innerHTML = vazioBox('erro', 'Não deu para carregar agora. Confira a internet e tente de novo.'); $('#lista').innerHTML = ''; toast(e.message); }
}
async function iniciar() {
  if (DEMO) { forns().catch(() => {}); return telaBusca(); }
  if (!sess) return telaLogin();
  try { if (!(await temAcesso())) { guardar(null); return telaLogin('Este login não tem acesso a Compras.'); } } catch (e) { return telaLogin(e.message); }
  forns().catch(() => {}); // preload while the user types the search
  telaBusca(); // landing = Produtos; telaSubiu kept but no tab (user decision 17/12: report, not a task)
}
$('#nav').onclick = (ev) => { const b = ev.target.closest('button[data-aba]'); if (b) (b.dataset.aba === 'forn' ? telaForn : b.dataset.aba === 'subiu' ? telaSubiu : telaBusca)(); };
$('#sair').onclick = () => { guardar(null); telaLogin(); };
if (!DEMO && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
iniciar();
