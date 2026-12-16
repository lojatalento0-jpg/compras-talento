import { resumo, linkZap, subiram } from './precos.js?v=5';
const CFG = window.TALENTO_CFG, DEMO = !!CFG.demo, $ = (s) => document.querySelector(s), SK = 'compras-sessao'; // own session key: separate from the Conferência app
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (n) => 'R$ ' + Number(n).toFixed(2).replace('.', ',');
const fdata = (s) => (s ? s.split('-').reverse().join('/') : '');
const D = DEMO ? await import('./demo.js?v=6') : null; // demo: sample data in memory, nothing leaves the browser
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
const historico = (cod) => DEMO ? D.historico(cod) : rest('/rest/v1/precos_historico?codigo_interno=eq.' + encodeURIComponent(cod) + '&select=*');
async function todas() { // whole history, paged: the server caps one answer at 1000 rows
  if (DEMO) return D.todas();
  const out = []; for (let o = 0; ; o += 1000) { const r = await rest('/rest/v1/precos_historico?select=*&order=codigo_interno,cnpj_fornecedor,data,nf&limit=1000&offset=' + o); out.push(...r); if (r.length < 1000) return out; }
}
async function nomesDe(cods) {
  if (DEMO) return D.nomes(cods);
  const m = {}; for (let i = 0; i < cods.length; i += 50) for (const p of await rest('/rest/v1/produtos?select=codigo_interno,descricao&codigo_interno=in.(' + cods.slice(i, i + 50).map((c) => '"' + String(c).replace(/"/g, '') + '"').join(',') + ')')) m[p.codigo_interno] = p.descricao;
  return m;
}
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
let FORN = null; // supplier list, loaded once; edits update these objects in place
const forns = async () => FORN || (FORN = await (DEMO ? D.listarFornecedores() : rest('/rest/v1/compras_fornecedores?select=id,nome,whatsapp,prazo_dias,codigo_highsoft&ativo=eq.true&order=nome&limit=1000')));
async function salvarForn(id, campos) { // RLS no-op answers 200 with [] -> treat as "no permission"
  if (DEMO) return D.salvarFornecedor(id, campos);
  const r = await rest('/rest/v1/compras_fornecedores?id=eq.' + encodeURIComponent(id), { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(campos) });
  if (!r || !r.length) throw new Error('Sem permissão para salvar.');
}
let LINHAS = null; // cached for the session; the list is recomputed on the % filter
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
  $('#main').classList.add('duas');
  let t = 0, seq = 0; const q = $('#q'); q.focus();
  q.onkeydown = (ev) => { if (ev.key === 'Enter') { const b = $('#res button[data-cod]'); if (b) b.click(); } };
  q.oninput = () => { clearTimeout(t); t = setTimeout(async () => {
    const my = ++seq, v = q.value.trim(); if (!v) { $('#res').innerHTML = ''; return; }
    $('#res').innerHTML = '<p class="meta">Buscando…</p>';
    try { const r = await buscar(v); if (my !== seq) return;
      $('#res').innerHTML = !r.length ? '<p class="meta">Nada encontrado. Tente outras palavras ou o código.</p>' : r.map((p) => `<div class="prod"><div class="prod-txt"><b>${esc(p.descricao)}</b><small>${esc(p.codigo_interno)}${p.marca ? ' · ' + esc(p.marca) : ''}</small></div><button type="button" class="btn primario" data-cod="${esc(p.codigo_interno)}" data-nome="${esc(p.descricao)}">Ver preços</button></div>`).join('');
    } catch (e) { toast(e.message); }
  }, 250); };
  $('#res').onclick = (ev) => { const b = ev.target.closest('button[data-cod]'); if (b) telaPrecos(b.dataset.cod, b.dataset.nome); };
}
function grafico(compras) { // price line over time; one point = nothing to draw
  if (compras.length < 2) return '';
  const ps = compras.map((c) => c.preco), mi = Math.min(...ps), ma = Math.max(...ps), W = 300, H = 40;
  const pts = ps.map((p, i) => `${(i / (ps.length - 1)) * W},${ma === mi ? H / 2 : H - 4 - ((p - mi) / (ma - mi)) * (H - 8)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Histórico de preço"><polyline points="${pts}" fill="none" stroke="#111" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
}
async function telaPrecos(cod, nome) {
  const lado = matchMedia('(min-width: 900px)').matches, alvo = lado ? $('#dir') : $('#main'); // desktop: search stays on the left
  alvo.innerHTML = `${lado ? '' : '<button type="button" class="btn" id="voltar">← Outro produto</button>'}<h2>${esc(nome)}</h2><p class="meta">Buscando…</p>`;
  if (!lado) { $('#main').classList.remove('duas'); $('#voltar').onclick = telaBusca; }
  document.querySelectorAll('.prod.sel').forEach((e) => e.classList.remove('sel')); const b = document.querySelector(`button[data-cod="${CSS.escape(cod)}"]`); if (b) b.closest('.prod').classList.add('sel');
  try {
    const [r, fs] = [resumo(await historico(cod)), await forns().catch(() => [])];
    const zap = (f) => { const x = fs.find((y) => y.codigo_highsoft && 'hs:' + y.codigo_highsoft === f.chave) || fs.find((y) => norm(y.nome) === norm(f.fornecedor)); const l = x && linkZap(x.whatsapp, `Olá! Aqui é da Talento. Preciso de uma cotação de: ${nome}. Qual o preço hoje?`); return l ? `<a class="btn peq zap" href="${esc(l)}" target="_blank" rel="noopener">WhatsApp</a>` : '<small class="meta">sem WhatsApp (aba Fornecedores)</small>'; };
    alvo.querySelector('.meta').outerHTML = !r.length ? '<p class="vazio">Nenhuma compra deste produto registrada ainda.</p>' : r.map((f, k) => {
      const v = f.variacao, seta = v == null ? '<small>1ª compra</small>' : Math.abs(v) < 0.0005 ? '<small>sem mudança</small>' : v > 0 ? `<span class="sobe">▲ subiu ${(v * 100).toFixed(1).replace('.', ',')}%</span>` : `<span class="desce">▼ baixou ${(-v * 100).toFixed(1).replace('.', ',')}%</span>`;
      return `<div class="forn ${k ? '' : 'menor'}"><div class="forn-cab"><b>${esc(f.fornecedor)}</b><span class="preco">${brl(f.ultimo.preco)} / ${esc(f.unidade)}</span></div>
        <small>${k ? '' : '✔ menor preço · '}${fdata(f.ultimo.data)} · NF ${esc(f.ultimo.nf)}</small><div class="linha">${seta}${zap(f)}</div>${grafico(f.compras)}</div>`; }).join('') + '<p class="meta">Preço da última nota de cada fornecedor. Compare só a mesma unidade.</p>';
  } catch (e) { toast(e.message); }
}
async function telaForn() {
  $('#sair').hidden = DEMO; abas('forn'); $('#main').classList.remove('duas');
  $('#main').innerHTML = '<label>Fornecedor<input type="search" id="qf" placeholder="nome do fornecedor" autocomplete="off"></label><p class="meta" id="cont">Carregando…</p><div id="lista"></div>';
  let fs; try { fs = await forns(); } catch (e) { return toast(e.message); }
  const desenhar = () => {
    const v = norm($('#qf').value), vis = fs.filter((f) => !v || norm(f.nome).includes(v)).slice(0, 60);
    $('#cont').textContent = `${fs.filter((f) => linkZap(f.whatsapp, '')).length} de ${fs.length} fornecedores com WhatsApp` + (vis.length === 60 ? ' · mostrando 60, use a busca' : '');
    $('#lista').innerHTML = vis.map((f) => { return `<form class="forn linhaf" data-id="${esc(f.id)}"><b>${esc(f.nome)}</b>
      <label>WhatsApp<input name="whatsapp" inputmode="tel" value="${esc(f.whatsapp || '')}" placeholder="(11) 98888-7777"></label>
      <label>Prazo (dias)<input name="prazo" type="number" min="0" max="365" value="${esc(f.prazo_dias ?? '')}"></label>
      <button class="btn" type="submit">Salvar</button></form>`; }).join('');
  };
  $('#qf').oninput = desenhar; desenhar(); $('#qf').focus();
  $('#lista').onsubmit = async (ev) => { ev.preventDefault(); const fm = ev.target, f = fs.find((x) => String(x.id) === fm.dataset.id), b = fm.querySelector('button');
    b.disabled = true; try { const c = { whatsapp: fm.whatsapp.value.trim() || null, prazo_dias: fm.prazo.value === '' ? null : Number(fm.prazo.value) }; await salvarForn(f.id, c); Object.assign(f, c); toast('Salvo.'); desenhar(); } catch (e) { toast(e.message); b.disabled = false; } };
}
async function telaSubiu(min = 0.10) {
  $('#sair').hidden = DEMO; abas('subiu'); $('#main').classList.remove('duas');
  $('#main').innerHTML = `<label>Subiu mais de<select id="min">${[5, 10, 20, 30].map((n) => `<option value="${n / 100}" ${n / 100 === min ? 'selected' : ''}>${n}%</option>`).join('')}</select></label><p class="meta" id="cont">Carregando…</p><div id="lista"></div>`;
  $('#min').onchange = () => telaSubiu(Number($('#min').value));
  try {
    LINHAS = LINHAS || await todas(); const r = subiram(LINHAS, min), nm = await nomesDe([...new Set(r.map((x) => x.codigo))]);
    $('#cont').textContent = r.length ? `${r.length} preço(s) subiram desde a compra anterior do mesmo fornecedor.` : 'Nenhum preço subiu tanto assim.';
    $('#lista').innerHTML = r.map((x, i) => `<button type="button" class="prod subiu" data-i="${i}"><span class="prod-txt"><b>${esc(nm[x.codigo] || x.codigo)}</b><small>${esc(x.fornecedor)} · ${fdata(x.data)} · NF ${esc(x.nf)}</small></span><span class="de-para">${brl(x.antes)} → <b>${brl(x.agora)}</b> / ${esc(x.unidade)}</span><span class="sobe">▲ ${(x.variacao * 100).toFixed(1).replace('.', ',')}%</span></button>`).join('');
    $('#lista').onclick = (ev) => { const b = ev.target.closest('button[data-i]'); if (!b) return; const x = r[b.dataset.i]; telaBusca(); telaPrecos(x.codigo, nm[x.codigo] || x.codigo); };
  } catch (e) { toast(e.message); }
}
async function iniciar() {
  if (DEMO) return telaSubiu();
  if (!sess) return telaLogin();
  try { if (!(await temAcesso())) { guardar(null); return telaLogin('Este login não tem acesso a Compras.'); } } catch (e) { return telaLogin(e.message); }
  telaSubiu();
}
$('#nav').onclick = (ev) => { const b = ev.target.closest('button[data-aba]'); if (b) (b.dataset.aba === 'forn' ? telaForn : b.dataset.aba === 'subiu' ? telaSubiu : telaBusca)(); };
$('#sair').onclick = () => { guardar(null); telaLogin(); };
if (!DEMO && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
iniciar();
