/* Leitura inteligente com a API da Anthropic (opcional; usa a chave do próprio usuário). */
import { getSecret, getCfg } from './store.js';

export const MODELS = [['claude-sonnet-5-5', 'Claude Sonnet (mais preciso)'], ['claude-haiku-5-5', 'Claude Haiku (mais rápido e barato)']];
export async function aiReady() { return !!(await getSecret('apiKey')); }

const toB64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });

async function call(content, { max = 2500, system } = {}) {
  const apiKey = await getSecret('apiKey'); if (!apiKey) throw Object.assign(new Error('Configure a chave da IA em Configurações.'), { code: 'nokey' });
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model: getCfg('aiModel', MODELS[0][0]), max_tokens: max, ...(system ? { system } : {}), messages: [{ role: 'user', content }] })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const m = j?.error?.message || ('Erro ' + r.status); throw Object.assign(new Error(r.status === 401 ? 'Chave da IA inválida.' : r.status === 429 ? 'Limite de uso da IA atingido. Tente mais tarde.' : m), { code: r.status }); }
  return (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
}
async function blocks(files) {
  const out = [];
  for (const f of files) {
    const data = await toB64(f);
    if (f.type === 'application/pdf') out.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } });
    else out.push({ type: 'image', source: { type: 'base64', media_type: /png|webp|gif/.test(f.type) ? f.type : 'image/jpeg', data } });
  }
  return out;
}
function json(text) {
  const t = text.replace(/```json|```/g, ''); const a = t.indexOf('['), o = t.indexOf('{');
  const s = (a >= 0 && (o < 0 || a < o)) ? t.slice(a, t.lastIndexOf(']') + 1) : t.slice(o, t.lastIndexOf('}') + 1);
  return JSON.parse(s);
}
const SYS = 'Você extrai dados de documentos e fotos de saúde com precisão. Responda somente com JSON válido, sem comentários. Use ponto como separador decimal. Se um valor não estiver legível, use null; nunca invente.';

export async function readBP(img) {
  return json(await call([...await blocks([img]), { type: 'text', text: 'Foto do visor de um monitor de pressão arterial. Leia a pressão sistólica (SYS, número maior), a diastólica (DIA) e o pulso (PUL). Responda {"s":numero,"d":numero,"fc":numero|null}.' }], { system: SYS, max: 300 }));
}
export async function readScale(img) {
  return json(await call([...await blocks([img]), { type: 'text', text: 'Foto do visor de uma balança. Leia o peso em kg e, se a balança mostrar, % de gordura, % de água, massa muscular (kg) e gordura visceral. Responda {"peso":numero|null,"gordura":numero|null,"agua":numero|null,"musculo":numero|null,"visceral":numero|null}.' }], { system: SYS, max: 300 }));
}
export async function readLab(files) {
  return json(await call([...await blocks(files), { type: 'text', text: 'Laudo de exames laboratoriais. Extraia todos os resultados, inclusive valores de coletas anteriores citados no laudo (cada um com sua data). Ignore valores calculados como glicose média estimada. Responda um array [{"nome":string,"valor":numero,"unidade":string,"referencia":string curta como "70 a 99" ou "< 150","data":"AAAA-MM-DD" da coleta}]. Não inclua nome, CPF ou dados do paciente.' }], { system: SYS, max: 6000 }));
}
export async function readBio(files) {
  return json(await call([...await blocks(files), { type: 'text', text: 'Relatório de bioimpedância (InBody, Tanita, Omron ou similar). Responda {"data":"AAAA-MM-DD"|null,"aparelho":string|null,"peso":n,"imc":n,"gordura":n (% de gordura),"massaGorda":n (kg),"musculo":n (massa muscular esquelética kg),"massaMagra":n (kg),"agua":n (água corporal total, kg ou %),"aguaUn":"kg"|"%","visceral":n (nível de gordura visceral),"tmb":n (taxa metabólica basal kcal),"idadeMet":n,"proteina":n,"minerais":n,"rcq":n,"obs":string|null}. Use null no que não existir.' }], { system: SYS, max: 1200 }));
}
export async function readRx(files) {
  return json(await call([...await blocks(files), { type: 'text', text: 'Receita médica. Extraia os medicamentos e a posologia. Converta a frequência em horários sugeridos no formato HH:MM (ex.: de 12 em 12 horas = ["08:00","20:00"]; 1 vez ao dia pela manhã = ["08:00"]; antes de dormir = ["22:00"]). Responda {"medico":string|null,"crm":string|null,"data":"AAAA-MM-DD"|null,"itens":[{"nome":string,"concentracao":string|null,"dose":string,"via":string|null,"horarios":["HH:MM"],"frequencia":string,"duracaoDias":numero|null,"continuo":boolean,"obs":string|null}]}.' }], { system: SYS, max: 2500 }));
}
export async function analyze(summary, onText) {
  const prompt = `Você é um assistente de acompanhamento de saúde masculina para homens acima de 40 anos, com base nas diretrizes brasileiras (Hipertensão 2025: pré-hipertensão 120-139/80-89, meta < 130/80; SBD 2025: glicemia de jejum 100-125 e HbA1c 5,7-6,4% = pré-diabetes; cintura masculina 94 e 102 cm).\n\nDados:\n${summary}\n\nResponda em português do Brasil, texto simples sem markdown, até 350 palavras, com os títulos em linhas próprias: Resumo; O que melhorou; Pontos de atenção; Três ações para esta semana; Perguntas para o médico. Seja específico com os números. Não faça diagnóstico e não sugira iniciar, parar ou mudar doses de remédios ou suplementos.`;
  return call([{ type: 'text', text: prompt }], { max: 1500 });
}
export async function testKey() { return call([{ type: 'text', text: 'Responda apenas: ok' }], { max: 10 }); }
