// Demo data, in memory only (no network). Same codes as the Conferência demo catalog so the link scene works.
// Link scene: notes already checked in the Conferência demo (same origin, localStorage 'conf-demo-v2') show up as extra history rows.
const PRODUTOS = [
  ['10231', 'TUBO PVC SOLDAVEL 50MM 6M', 'TIGRE', 'BR'], ['10232', 'TUBO PVC SOLDAVEL 25MM 6M', 'TIGRE', 'BR'],
  ['10240', 'JOELHO 90 SOLDAVEL 50MM', 'TIGRE', 'UN'], ['10241', 'JOELHO 90 SOLDAVEL 25MM', 'TIGRE', 'UN'],
  ['10310', 'TUBO ESGOTO 100MM 6M', 'AMANCO', 'BR'], ['20110', 'CIMENTO CP II 50KG', 'VOTORAN', 'SC'],
  ['20115', 'ARGAMASSA AC-I 20KG', 'QUARTZOLIT', 'SC'], ['30500', 'TORNEIRA JARDIM 1/2 METAL', 'DOCOL', 'UN'],
  ['30510', 'REGISTRO GAVETA 3/4', 'DOCOL', 'UN'], ['40001', 'COLA PVC 175G', 'TIGRE', 'UN'],
  ['50010', 'FITA VEDA ROSCA 18MM X 50M', 'EXEMPLO', 'UN'], ['50020', 'LUVA SOLDAVEL 50MM', 'TIGRE', 'UN'],
  ['50030', 'TINTA ACRILICA BRANCA 18L', 'EXEMPLO', 'LT'], ['50040', 'FIO FLEXIVEL 2,5MM 100M', 'EXEMPLO', 'RL'],
  ['50050', 'LAMPADA LED 9W BRANCA', 'EXEMPLO', 'UN'], ['60010', 'INSETICIDA AEROSSOL 300ML', 'EXEMPLO', 'UN'],
  ['60020', 'INSETICIDA EM PO 100G', 'EXEMPLO', 'UN'], ['60030', 'INSETICIDA GEL 10G', 'EXEMPLO', 'UN'], ['70010', 'PARAFUSO EXEMPLO 4,0X40', 'EXEMPLO', 'UN'],
].map(([codigo_interno, descricao, marca, unidade]) => ({ codigo_interno, descricao, marca, unidade }));
const F = { alfa: ['alfa', 'Fornecedor Alfa'], beta: ['beta', 'Fornecedor Beta'], gama: ['gama', 'Fornecedor Gama'], delta: ['delta', 'Fornecedor Delta'],
  exe: ['00000000000191', 'DISTRIBUIDORA EXEMPLO LTDA'], mod: ['11222333000181', 'FERRAGENS MODELO LTDA'], p1: ['p1', 'MARIA APARECIDA DA SILVA'], p2: ['p2', 'JOSE CARLOS PEREIRA'] };
// product -> supplier -> prices, oldest first (last one = latest purchase)
const PRECOS = {
  10231: { alfa: [57.2, 56.8], beta: [59.9, 62.4], gama: [55.3, 54.9], exe: [55.4], p1: [79.9], p2: [72.5] }, // p1/p2: customers' returns at counter price
  10232: { alfa: [29.9, 34.5], beta: [30.4, 30.4], gama: [28.7, 27.9] },
  10240: { alfa: [3.4, 3.3], beta: [3.1, 3.25], gama: [3.6, 3.55], exe: [3.0] },
  10241: { alfa: [1.8, 1.7], beta: [1.95, 2.1], delta: [1.6, 1.6] },
  10310: { alfa: [88, 99], gama: [84.9, 83.2], delta: [90, 90] },
  20110: { alfa: [35.4, 36.2], beta: [34.9, 39.9], mod: [34.5], p1: [31, 49.5] },
  20115: { alfa: [18.9, 18.2], gama: [17.8, 18.4], exe: [16.9] },
  30500: { alfa: [33.5, 34.9], beta: [35, 33.8], gama: [31.9, 31.9], exe: [31.5] },
  30510: { alfa: [41, 39.9], delta: [38.5, 40.2], gama: [42, 42] },
  40001: { alfa: [9.5, 9.9], beta: [10.2, 9.7], mod: [9.6] },
  50010: { alfa: [4.8, 4.5], beta: [4.2, 14.5], delta: [4.4, 4.4] },
  50020: { alfa: [2.9, 3.1], gama: [3, 2.85], beta: [3.2, 3.2], delta: [27.5] }, // delta sells a box of 10
  50030: { alfa: [289, 279], beta: [275, 312], gama: [282, 282] },
  50040: { alfa: [219, 256], delta: [231, 224], beta: [215, 215] },
  50050: { alfa: [7.9, 7.5], beta: [7.2, 7.8], gama: [8.1, 7.4], delta: [30.8] }, // delta: box price saved as unit (suspect)
  60030: { alfa: [2.75], beta: [27.5], gama: [28] }, // alfa: piece price against boxes (too low, no badge)
  70010: { alfa: [0.0435, 0.0421], beta: [0.0452, 0.0496] }, // under R$ 1: three decimals
  60010: { alfa: [0.055, 27.48], beta: [29.9, 30.5] }, // alfa: piece, then box of 500 (jump, no percentage)
};
const dia = (n) => new Date(Date.UTC(2026, 10, 28) - n * 864e5).toISOString().slice(0, 10); // all seeds end by 2026-11-28
let nf = 4000;
const SEMENTE = Object.entries(PRECOS).flatMap(([cod, forns]) => Object.entries(forns).flatMap(([k, ps], j) => ps.map((preco, i) => ({
  codigo_interno: cod, cnpj_fornecedor: F[k][0], fornecedor: F[k][1], unidade: PRODUTOS.find((p) => p.codigo_interno === cod).unidade,
  data: dia((ps.length - 1 - i) * 38 + j * 3), nf: String(nf++), qtd: 10 + j * 5, preco }))));
function deNotas() { // conferred notes from the Conferência demo (same origin only)
  let s = null; try { s = JSON.parse(localStorage.getItem('conf-demo-v2') || 'null'); } catch (_) {}
  return ((s && s.notas) || []).filter((n) => n.status === 'conferida' || n.status === 'lancada').flatMap((n) => n.itens.filter((i) => i.codigo_interno).map((i) => ({
    codigo_interno: i.codigo_interno, cnpj_fornecedor: n.cnpj_fornecedor, fornecedor: n.fornecedor,
    unidade: (PRODUTOS.find((p) => p.codigo_interno === i.codigo_interno) || {}).unidade || i.unidade,
    data: String(n.emitida_em || n.criado_em || '2026-12-10').slice(0, 10), nf: String(n.numero || 'notinha'), preco: Number(i.valor_unit) })));
}
const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const buscar = async (q) => { const ws = norm(q).split(/\s+/).filter(Boolean);
  return PRODUTOS.filter((p) => ws.every((w) => norm(p.descricao + ' ' + p.codigo_interno + ' ' + p.marca).includes(w))).slice(0, 20); };
export const historico = async (cod) => [...SEMENTE, ...deNotas()].filter((r) => r.codigo_interno === cod);

const FORN = Object.values(F).map(([, nome], i) => ({ id: 'd' + i, nome, whatsapp: i < 4 ? '(11) 90000-000' + (i + 1) : '', prazo_dias: 5, codigo_highsoft: null, e_fornecedor: i < 6 ? true : null, ligado: false }));
export const listarFornecedores = async () => FORN;
// product<->supplier list (the real one comes from the owner's sheet); delta sells 50020 by the box of 10; some suppliers never bought from
const REL = { 50020: [['d3', 10]], 10240: [['d3', 1]], 10241: [['d1', 1], ['d2', 1]], 30500: [['d3', 1]] };
const EMB = {}; // edited units-per-box (demo only, memory)
export const salvarEmbalagem = async (cod, id, v) => { EMB[cod + '|' + id] = v; };
export const relacoes = async (cod) => [...Object.keys(PRECOS[cod] || {}).filter((k) => !k.startsWith('p')).map((k) => ({ fornecedor_id: 'd' + Object.keys(F).indexOf(k) })), ...(REL[cod] || []).map(([id, e]) => ({ fornecedor_id: id, qtd_embalagem: e }))]
  .reduce((a, r) => { const x = a.find((y) => y.fornecedor_id === r.fornecedor_id); x ? Object.assign(x, r) : a.push(r); return a; }, []).map((r) => ({ ...r, qtd_embalagem: (cod + '|' + r.fornecedor_id) in EMB ? EMB[cod + '|' + r.fornecedor_id] : r.qtd_embalagem }));
export const salvarFornecedor = async (id, campos) => { Object.assign(FORN.find((f) => f.id === id), campos); };

// Sellers' requests (index.html?demo=1&vendedor=1 = seller's view)
const PED = [['20110', 'repor', null, 'Vendedor Um', 'aberto', 0, 'sobraram 12 no depósito'], ['30500', 'encomenda', 4, 'Vendedor Dois', 'aberto', 1, 'notinha 12345'], ['50010', 'acabou', 60, 'Vendedor Um', 'aberto', 2, null], [null, 'encomenda', 1, 'Vendedor Três', 'aberto', 0, null, 'CUBA DE APOIO REDONDA PRETA 40CM'], ['10240', 'repor', 50, 'Vendedor Dois', 'pedido', 3, null], ['40001', 'encomenda', 24, 'Vendedor Três', 'chegou', 6, 'notinha 12300'], ['10310', 'repor', null, 'Vendedor Um', 'recusado', 2, null], ['10240', 'acabou', null, 'Vendedor Um', 'aberto', 0, null], [null, 'novo_cliente', 2, 'Vendedor Dois', 'aberto', 0, 'notinha 12346', 'COLA PVC · 850 g', '40001']]
  .map(([codigo_interno, motivo, quantidade, vendedor, status, d, obs, livre, par], i) => { const t = (n) => new Date(Date.now() - n * 864e5).toISOString(); return { id: i + 1, codigo_interno, descricao: livre || PRODUTOS.find((p) => p.codigo_interno === codigo_interno).descricao, motivo, quantidade, vendedor, status, obs, parecido_codigo: par || null, parecido_descricao: par ? PRODUTOS.find((p) => p.codigo_interno === par).descricao : null, criado_em: t(d), motivo_recusa: status === 'recusado' ? 'Saiu de linha' : null, pedido_em: ['aberto', 'recusado'].includes(status) ? null : t(d - 1), chegou_em: status === 'chegou' ? t(1) : null }; });
export const pedidos = async () => PED.map((p) => ({ ...p })).sort((a, b) => b.criado_em.localeCompare(a.criado_em));
export const criarPedido = async (p) => { PED.push({ id: PED.length + 1, status: 'aberto', criado_em: new Date().toISOString(), pedido_em: null, chegou_em: null, ...p }); };
export const mudarPedido = async (id, de, c) => { const p = PED.find((x) => String(x.id) === String(id) && x.status === de); return p ? [Object.assign(p, c)] : []; };
export const unidades = async (f) => PRODUTOS.filter((p) => f.includes(p.codigo_interno));
export const vendedores = async () => [{ nome: 'Vendedor Um' }, { nome: 'Vendedor Dois' }, { nome: 'Vendedor Três' }];

const CUSTO = { 60010: ['2021-05-10', 9.9], 60020: [null, 4.5] };
export const custoSistema = async (cod) => (CUSTO[cod] ? [{ ultima_compra: CUSTO[cod][0], custo: CUSTO[cod][1], um: 'UN', relatorio_em: '2026-12-11' }] : []);
export const semFornecedor = async (cod) => (cod === '50040' ? [{ data: '2026-06-09', quantidade: 12, um: 'RL', preco_unit: 209.9, nome_planilha: 'ATACADO EXEMPLO LTDA' }, { data: '2025-11-18', quantidade: 6, um: 'RL', preco_unit: 198, nome_planilha: null }] : []);
export const carga = async () => '2026-12-11'; // same day as the demo stock
export const todas = async () => [...SEMENTE, ...deNotas()];
export const nomes = async (cods) => Object.fromEntries(PRODUTOS.filter((p) => cods.includes(p.codigo_interno)).map((p) => [p.codigo_interno, p.descricao]));

// Hora de comprar: codigo, stock, months sold, avg/month, best month, value/month, last purchase
export const hora = async () => [['20110', 40, 3, 300, 360, 11000, 12], ['10231', 0, 3, 22, 30, 1250, 40], ['20115', 25, 3, 60, 70, 1100, 20], ['50010', 3, 2, 18, 30, 90, 60], ['10240', 30, 3, 40, 45, 140, 35],
  ['40001', -6, 3, 12, 15, 120, 50], ['50030', 0, 2, 5, 14, 1400, 90], ['30500', 2, 3, 9, 11, 310, -1], ['10310', -4, 3, 6, 8, 500, 45]].map(([codigo_interno, estoque, meses, media_mes, maior_mes, valor_mes, h]) => {
  const p = PRODUTOS.find((x) => x.codigo_interno === codigo_interno);
  const compra = new Date(Date.UTC(2026, 11, 11) - h * 864e5).toISOString().slice(0, 10);
  return { ...p, estoque, reserva: codigo_interno === '10310' ? 20 : 0, estoque_data: '2026-12-11', vendas_de: '2026-09-01', vendas_ate: '2026-11-01', meses, media_mes, maior_mes, valor_mes, dias: Math.round(Math.max(estoque, 0) / (media_mes * 3 / 91) * 10) / 10, ultima_compra: compra, ultima_entrada: compra };
});
