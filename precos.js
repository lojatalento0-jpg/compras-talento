// Pure: raw purchase rows -> one entry per supplier+unit, cheapest last price first.
export function resumo(linhas) {
  const por = new Map();
  for (const l of linhas) {
    const k = l.cnpj_fornecedor + '|' + l.unidade;
    if (!por.has(k)) por.set(k, { chave: l.cnpj_fornecedor, fornecedor: l.fornecedor, unidade: l.unidade, compras: [] });
    por.get(k).compras.push({ data: l.data, nf: l.nf, preco: Number(l.preco), qtd: Number(l.qtd) });
  }
  return [...por.values()].map((f) => {
    f.compras.sort((a, b) => String(a.data).localeCompare(String(b.data)) || String(a.nf ?? '').localeCompare(String(b.nf ?? '')));
    f.compras = f.compras.filter((c, i, a) => !(a[i + 1] && c.preco === a[i + 1].preco && c.qtd === a[i + 1].qtd && Date.parse(a[i + 1].data) - Date.parse(c.data) <= 10 * 864e5)); // note undone and entered again: only the last one counts
    const u = f.compras.at(-1), p = f.compras.at(-2);
    return { ...f, ultimo: u, variacao: p ? (u.preco - p.preco) / p.preco : null };
  }).sort((a, b) => a.ultimo.preco - b.ultimo.preco);
}

// Brazilian number -> wa.me link; null when it can't be a phone. shortcut: assumes BR numbers only.
// quantity typed the Brazilian way: "1.000" = 1000, "2,5" = 2.5, "" = null, anything else = NaN
export function lerQtd(t) {
  const s = String(t).trim(); if (!s) return null;
  if (/^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(s)) return Number(s.replaceAll('.', '').replace(',', '.'));
  return /^\d+(,\d+|\.\d{1,2})?$/.test(s) ? Number(s.replace(',', '.')) : NaN;
}
export function linkZap(fone, texto) {
  let d = String(fone || '').replace(/\D/g, '');
  if (!/^(55)?[1-9]{2}\d{8,9}$/.test(d)) return null; // one number, with area code
  if (!(d.startsWith('55') && d.length >= 12)) d = '55' + d;
  return 'https://wa.me/' + d + '?text=' + encodeURIComponent(texto);
}

// Same product + supplier + unit whose last price is above the previous one by more than `min` (0.10 = 10%), biggest rise first.
export function subiram(linhas, min = 0.10) {
  const por = new Map();
  for (const l of linhas) { const k = [l.codigo_interno, l.cnpj_fornecedor, l.unidade].join('|'); if (!por.has(k)) por.set(k, []); por.get(k).push(l); }
  const out = [];
  for (const g of por.values()) {
    g.sort((a, b) => String(a.data).localeCompare(String(b.data)) || String(a.nf).localeCompare(String(b.nf)));
    const u = g.at(-1), p = g.at(-2); if (!p) continue;
    const v = (Number(u.preco) - Number(p.preco)) / Number(p.preco);
    if (v > min) out.push({ codigo: u.codigo_interno, fornecedor: u.fornecedor, unidade: u.unidade, chave: u.cnpj_fornecedor, antes: Number(p.preco), agora: Number(u.preco), qtd: Number(u.qtd) || 0, variacao: v, data: u.data, nf: u.nf, conferir: v > 1 }); // >100%: probably a different unit (box vs piece), not a real rise
  }
  return out.sort((a, b) => b.variacao - a.variacao);
}

// One product -> every supplier that sells it: purchase history merged with the product<->supplier list.
// hist = purchase rows, rels = [{fornecedor_id, prazo_dias, qtd_embalagem}], acha(chave, nome) -> supplier row or undefined.
// Price per unit = last price / units per box (qtd_embalagem, empty = 1). Cheapest per unit first; suppliers never bought from come last.
export function comparar(hist, rels, acha, hoje = Date.now()) {
  const emb = (f) => Number((rels.find((r) => f && String(r.fornecedor_id) === String(f.id)) || {}).qtd_embalagem) || 1;
  const prazo = (f) => { const r = rels.find((x) => f && String(x.fornecedor_id) === String(f.id)); return (r && r.prazo_dias) ?? (f && f.prazo_dias) ?? null; };
  const com = resumo(hist).map((r) => { const f = acha(r.chave, r.fornecedor), e = emb(f); return { ...r, forn: f || null, emb: e, porUn: r.ultimo.preco / e, prazo: prazo(f) }; })
  const med = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  com.forEach((c, i) => { const o = com.filter((_, j) => j !== i).map((x) => x.porUn); c.suspeito = o.length >= 2 && c.porUn > 2.5 * med(o); }); // >2.5x the others' median: probably a box price saved as unit
  // the opposite: more than 2.5x below the others, probably a piece price against box prices
  com.forEach((c) => { const o = com.filter((x) => x !== c && !x.suspeito).map((x) => x.porUn); c.baixo = !c.suspeito && o.length > 0 && c.porUn * 2.5 < med(o); c.antigo = hoje - Date.parse(c.ultimo.data) > 180 * 864e5; c.salto = c.variacao != null && (c.variacao > 1.5 || c.variacao < -0.6); }); // salto: 2.5x up or down since the last purchase, probably box against piece
  com.sort((a, b) => (a.suspeito - b.suspeito) || a.porUn - b.porUn);
  // "lowest price" badge: needs another supplier in the same unit, a believable price and a purchase in the last 180 days
  const top = com[0], quem = (c) => (c.forn ? String(c.forn.id) : c.chave);
  if (top && !top.suspeito && !top.baixo && !top.salto && !top.antigo && com.some((c) => c.unidade === top.unidade && quem(c) !== quem(top))) top.menor = true;
  const vistos = new Set(com.filter((c) => c.forn).map((c) => String(c.forn.id)));
  const sem = rels.filter((r) => !vistos.has(String(r.fornecedor_id))).map((r) => ({ forn: acha(null, null, r.fornecedor_id) || null, prazo: r.prazo_dias ?? null })).filter((s) => s.forn)
    .map((s) => ({ ...s, fornecedor: s.forn.nome, ultimo: null, prazo: s.prazo ?? s.forn.prazo_dias ?? null }));
  return [...com, ...sem];
}

// "Hora de comprar": rows from the compras_hora_de_comprar view -> what runs out within `limite` days, biggest monthly sales value first.
// estoque is already net of reservations; below zero but covered by reserva = customers reserved more than there is, a real shortage.
// dias is counted from the stock date, so what sold since then (estimate) is taken off up to `hoje` (YYYY-MM-DD). Only products that sold in 2+ of the 3 months (one-off sales are not a rhythm).
// conferir = the number itself looks wrong or one month made the average: a person decides, no quantity is suggested.
export function horaDeComprar(linhas, hoje, limite = 15, alvo = 30) {
  const r = linhas.map((l) => ({ ...l, estoque: Number(l.estoque), reserva: Number(l.reserva), media: Number(l.media_mes), idade: Math.max(0, (Date.parse(hoje) - Date.parse(l.estoque_data)) / 864e5), valor: Number(l.valor_mes), maior: Number(l.maior_mes) }))
    .map((l) => ({ ...l, dias: Math.max(0, Number(l.dias) - l.idade), sobra: l.estoque < 0 ? l.estoque : Math.max(0, l.estoque - l.media / 30.4 * l.idade) }))
    .filter((l) => l.meses >= 2 && l.dias <= limite)
    .map((l) => ({ ...l, motivo: l.estoque + l.reserva < 0 ? 'negativo' : l.maior > l.media * 3 * 0.8 ? 'pico' : l.ultima_entrada >= l.estoque_data ? 'chegou' : null }))
    .map((l) => ({ ...l, sugestao: l.motivo ? null : Math.max(1, Math.ceil(l.media * alvo / 30.4 - l.sobra)) }))
    .sort((a, b) => b.valor - a.valor);
  return { comprar: r.filter((l) => !l.motivo), conferir: r.filter((l) => l.motivo) };
}
// 1.234,56; under R$ 1 three decimals (screws and plugs cost cents or less per piece)
export const brl = (n) => 'R$ ' + Number(n).toFixed(n && Math.abs(n) < 0.9995 ? 3 : 2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
