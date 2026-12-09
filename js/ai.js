/* Inteligência artificial opcional: Anthropic (lê fotos e PDFs) e AI Horde (gratuita, só texto, rede de voluntários). */
import { getSecret, getCfg } from './store.js';
import { pdfLines } from './parser.js';

export const MODELS = [['claude-sonnet-5-5', 'Claude Sonnet (mais preciso)'], ['claude-haiku-5-5', 'Claude Haiku (mais rápido e barato)']];
export const HORDE_ANON = '0000000000';
const HORDE = 'https://aihorde.net/api/v2';
const AGENT = 'caderneta-saude:1.2:github.com/Capi-Linux/caderneta-saude';

const hasAnthropic = async () => !!(await getSecret('apiKey'));
const hordeOn = () => !!getCfg('hordeOn', false);
export async function aiReady() { return (await hasAnthropic()) || hordeOn(); }
export async function aiVision() { return hasAnthropic(); }
export async function aiStatus() { const a = await hasAnthropic(), h = hordeOn(); return { anthropic: a, horde: h, text: a || h, vision: a, prefer: getCfg('aiPrefer', a ? 'anthropic' : 'horde') }; }
async function textProvider() { const a = await hasAnthropic(), h = hordeOn(); if (a && h) return getCfg('aiPrefer', 'anthropic'); return a ? 'anthropic' : h ? 'horde' : null; }
const NOKEY = () => Object.assign(new Error('Configure a IA em Configurações.'), { code: 'nokey' });
const NOVISION = () => Object.assign(new Error('A leitura de fotos precisa da chave da Anthropic (a AI Horde só lê texto). Digite os valores ou configure a chave.'), { code: 'novision' });

const toB64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });

/* ---------- Anthropic ---------- */
async function claude(content, { max = 2500, system } = {}) {
  const apiKey = await getSecret('apiKey'); if (!apiKey) throw NOKEY();
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model: getCfg('aiModel', MODELS[0][0]), max_tokens: max, ...(system ? { system } : {}), messages: [{ role: 'user', content }] })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'Chave da Anthropic inválida.' : r.status === 429 ? 'Limite de uso da IA atingido. Tente mais tarde.' : (j?.error?.message || 'Erro ' + r.status)), { code: r.status });
  return (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
}
async function blocks(files) {
  const out = [];
  for (const f of files) { const data = await toB64(f); out.push(f.type === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } } : { type: 'image', source: { type: 'base64', media_type: /png|webp|gif/.test(f.type) ? f.type : 'image/jpeg', data } }); }
  return out;
}

/* ---------- AI Horde ---------- */
export async function hordeModels() {
  const r = await fetch(`${HORDE}/status/models?type=text`, { headers: { 'Client-Agent': AGENT } }); if (!r.ok) throw new Error('AI Horde indisponível (' + r.status + ')');
  return (await r.json()).filter(m => m.count > 0).sort((a, b) => b.count - a.count).map(m => ({ name: m.name, workers: m.count, queued: m.queued || 0 }));
}
export async function hordeUser() { const key = await getSecret('hordeKey') || HORDE_ANON; const r = await fetch(`${HORDE}/find_user`, { headers: { apikey: key, 'Client-Agent': AGENT } }); if (!r.ok) throw new Error(r.status === 404 ? 'Chave da AI Horde não encontrada.' : 'Erro ' + r.status); return r.json(); }
async function horde(prompt, { max = 400, ctx = 4096, onWait, signal } = {}) {
  const key = await getSecret('hordeKey') || HORDE_ANON, model = getCfg('hordeModel', '');
  const models = model ? [model] : await bestModels();
  const body = { prompt, params: { max_length: max, max_context_length: ctx, temperature: 0.2, rep_pen: 1.08, top_p: 0.9, n: 1 }, ...(models.length ? { models } : {}) };
  const r = await fetch(`${HORDE}/generate/text/async`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: key, 'Client-Agent': AGENT }, body: JSON.stringify(body), signal });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) throw new Error('AI Horde: ' + (j.message || 'erro ' + r.status));
  const t0 = Date.now();
  while (Date.now() - t0 < 6 * 60e3) {
    await new Promise(res => setTimeout(res, 3000)); if (signal?.aborted) throw new Error('Cancelado');
    const s = await (await fetch(`${HORDE}/generate/text/status/${j.id}`, { headers: { 'Client-Agent': AGENT } })).json().catch(() => ({}));
    if (s.faulted) throw new Error('AI Horde: o voluntário que processava falhou. Tente de novo.');
    if (s.done && s.generations?.length) return s.generations[0].text || '';
    onWait?.(s);
    if (s.is_possible === false) throw new Error('AI Horde: nenhum voluntário disponível para esse modelo agora. Escolha "automático" ou tente mais tarde.');
  }
  fetch(`${HORDE}/generate/text/status/${j.id}`, { method: 'DELETE', headers: { 'Client-Agent': AGENT } }).catch(() => { });
  throw new Error('AI Horde: demorou demais (fila cheia). Tente mais tarde.');
}
/* No modo automático, evita modelos minúsculos (ruins para extrair dados): prefere os de 8 bilhões de parâmetros ou mais. */
let best = null, bestAt = 0;
async function bestModels() {
  if (best && Date.now() - bestAt < 10 * 60e3) return best;
  try { const ms = await hordeModels(), size = n => { const m = String(n).match(/(\d+(?:\.\d+)?)\s*[bB](?![a-z])/); return m ? +m[1] : 0; };
    best = ms.filter(m => size(m.name) >= 8 && size(m.name) <= 200).slice(0, 8).map(m => m.name); bestAt = Date.now(); } catch { best = []; }
  return best;
}
export const sizeOf = n => { const m = String(n).match(/(\d+(?:\.\d+)?)\s*[bB](?![a-z])/); return m ? +m[1] : 0; };
const instr = (task, input) => `### Instruction:\n${task}\n\n${input ? '### Input:\n' + input + '\n\n' : ''}### Response:\n`;

/* ---------- utilidades ---------- */
function json(text) {
  const t = String(text).replace(/```json|```/g, ''); const a = t.indexOf('['), o = t.indexOf('{');
  if (a < 0 && o < 0) throw new Error('A IA não devolveu dados legíveis.');
  const s = (a >= 0 && (o < 0 || a < o)) ? t.slice(a, t.lastIndexOf(']') + 1) : t.slice(o, t.lastIndexOf('}') + 1);
  try { return JSON.parse(s); } catch { }
  // resposta cortada: aproveita cada objeto completo de um array
  if (a >= 0 && (o < 0 || a < o)) { const objs = (t.slice(a).match(/\{[^{}]*\}/g) || []).map(x => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean); if (objs.length) return objs; }
  throw new Error('A IA devolveu dados incompletos. Tente de novo.');
}
const REDACT = /(Paciente|Nome|CPF|RG\b|Solicitante|Pedido|Conv[êe]nio|Endere[çc]o|Telefone|Celular|Prontu[áa]rio|E-?mail|Cart[ãa]o)/i;
async function filesText(files) {
  let out = ''; for (const f of files) { if (f.type !== 'application/pdf') throw NOVISION(); const L = await pdfLines(f); if (!L.join('').trim()) throw Object.assign(new Error('Este PDF é uma imagem escaneada, sem texto. A AI Horde não consegue ler; use a chave da Anthropic ou digite.'), { code: 'novision' }); out += L.filter(l => !REDACT.test(l)).join('\n') + '\n'; }
  return out;
}
function chunks(text, n = 3500) { const out = []; let cur = ''; for (const l of text.split('\n')) { if ((cur + l).length > n && cur) { out.push(cur); cur = ''; } cur += l + '\n'; } if (cur.trim()) out.push(cur); return out; }
const SYS = 'Você extrai dados de documentos e fotos de saúde com precisão. Responda somente com JSON válido, sem comentários. Use ponto como separador decimal. Se um valor não estiver legível, use null; nunca invente.';

/* ---------- tarefas ---------- */
export async function readBP(img) {
  if (!(await hasAnthropic())) throw NOVISION();
  return json(await claude([...await blocks([img]), { type: 'text', text: 'Foto do visor de um monitor de pressão arterial. Leia a sistólica (SYS, número maior), a diastólica (DIA) e o pulso (PUL). Responda {"s":numero,"d":numero,"fc":numero|null}.' }], { system: SYS, max: 300 }));
}
export async function readScale(img) {
  if (!(await hasAnthropic())) throw NOVISION();
  return json(await claude([...await blocks([img]), { type: 'text', text: 'Foto do visor de uma balança. Leia o peso em kg e, se aparecerem, % de gordura, % de água, massa muscular (kg) e gordura visceral. Responda {"peso":n|null,"gordura":n|null,"agua":n|null,"musculo":n|null,"visceral":n|null}.' }], { system: SYS, max: 300 }));
}
const LAB_TASK = 'Extraia todos os resultados de exames laboratoriais, inclusive valores de coletas anteriores citados (cada um com sua data). Ignore valores calculados como glicose média estimada. Responda somente um array JSON [{"nome":string,"valor":numero,"unidade":string,"referencia":string curta como "70 a 99" ou "< 150","data":"AAAA-MM-DD"}]. Não inclua dados pessoais.';
export async function readLab(files, onWait) {
  const p = (await hasAnthropic()) ? 'anthropic' : hordeOn() ? 'horde' : null; if (!p) throw NOKEY();
  if (p === 'anthropic') return json(await claude([...await blocks(files), { type: 'text', text: 'Laudo de exames laboratoriais. ' + LAB_TASK }], { system: SYS, max: 6000 }));
  const out = []; for (const c of chunks(await filesText(files), 1800)) { try { const r = json(await horde(instr(LAB_TASK, c), { max: 512, onWait })); if (Array.isArray(r)) out.push(...r); } catch (e) { if (!out.length) throw e; } } return out;
}
const BIO_TASK = 'Relatório de bioimpedância (InBody, Tanita, Omron ou similar). Responda somente {"data":"AAAA-MM-DD"|null,"aparelho":string|null,"peso":n,"imc":n,"gordura":n (% de gordura),"massaGorda":n (kg),"musculo":n (massa muscular esquelética kg),"massaMagra":n (kg),"agua":n,"aguaUn":"kg"|"%","visceral":n,"tmb":n (kcal),"idadeMet":n,"proteina":n,"minerais":n,"rcq":n,"obs":string|null}, com null no que não existir.';
export async function readBio(files, onWait) {
  if (await hasAnthropic()) return json(await claude([...await blocks(files), { type: 'text', text: BIO_TASK }], { system: SYS, max: 1200 }));
  if (!hordeOn()) throw NOKEY(); return json(await horde(instr(BIO_TASK, (await filesText(files)).slice(0, 6000)), { max: 400, onWait }));
}
const RX_TASK = 'Receita médica. Extraia os medicamentos e a posologia. Converta a frequência em horários HH:MM (de 12 em 12 horas = ["08:00","20:00"]; 1 vez ao dia pela manhã = ["08:00"]; antes de dormir = ["22:00"]). Responda somente {"medico":string|null,"crm":string|null,"data":"AAAA-MM-DD"|null,"itens":[{"nome":string,"concentracao":string|null,"dose":string,"via":string|null,"horarios":["HH:MM"],"frequencia":string,"duracaoDias":numero|null,"continuo":boolean,"obs":string|null}]}.';
export async function readRx(files, onWait) {
  if (await hasAnthropic()) return json(await claude([...await blocks(files), { type: 'text', text: RX_TASK }], { system: SYS, max: 2500 }));
  if (!hordeOn()) throw NOKEY(); return json(await horde(instr(RX_TASK, (await filesText(files)).slice(0, 6000)), { max: 500, onWait }));
}
const ANALYZE = summary => `Você é um assistente de acompanhamento de saúde masculina para homens acima de 40 anos, com base nas diretrizes brasileiras (Hipertensão 2025: pré-hipertensão 120-139/80-89, meta abaixo de 130/80; SBD 2025: glicemia de jejum 100-125 e HbA1c 5,7-6,4% = pré-diabetes; cintura masculina 94 e 102 cm).\n\nDados:\n${summary}\n\nResponda em português do Brasil, texto simples sem markdown, até 350 palavras, com os títulos em linhas próprias: Resumo; O que melhorou; Pontos de atenção; Três ações para esta semana; Perguntas para o médico. Seja específico com os números. Não faça diagnóstico e não sugira iniciar, parar ou mudar doses de remédios ou suplementos.`;
export async function analyze(summary, onWait) {
  const p = await textProvider(); if (!p) throw NOKEY();
  if (p === 'anthropic') return claude([{ type: 'text', text: ANALYZE(summary) }], { max: 1500 });
  return (await horde(instr(ANALYZE(summary)), { max: 512, onWait })).trim();
}
export async function testKey() { return claude([{ type: 'text', text: 'Responda apenas: ok' }], { max: 10 }); }
export async function testHorde(onWait) { return horde(instr('Responda apenas com a palavra: ok'), { max: 16, ctx: 1024, onWait }); }
