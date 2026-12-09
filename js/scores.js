/* Classificações e escores clínicos validados. Funções puras. */
export function clsPA(s, d) { if (s >= 180 || d >= 110) return ['Hipertensão estágio 3', 'bad']; if (s >= 160 || d >= 100) return ['Hipertensão estágio 2', 'bad']; if (s >= 140 || d >= 90) return ['Hipertensão estágio 1', 'bad']; if (s >= 120 || d >= 80) return ['Pré-hipertensão', 'warn']; return ['Normal', 'ok']; }
export function clsGli(v, m) { if (m === 'pos') return v >= 200 ? ['Faixa de diabetes', 'bad'] : v >= 140 ? ['Elevada', 'warn'] : ['Normal', 'ok']; if (m === 'jejum') return v >= 126 ? ['Faixa de diabetes', 'bad'] : v >= 100 ? ['Pré-diabetes', 'warn'] : ['Normal', 'ok']; return v >= 200 ? ['Alta', 'bad'] : v < 70 ? ['Baixa', 'bad'] : ['Sem referência', 'mut']; }
export function clsCint(c, sexo) { const [a, b] = sexo === 'F' ? [80, 88] : [94, 102]; return c >= b ? ['Risco muito aumentado', 'bad'] : c >= a ? ['Risco aumentado', 'warn'] : ['Risco baixo', 'ok']; }
export function clsIMC(i) { return i >= 40 ? ['Obesidade grau III', 'bad'] : i >= 35 ? ['Obesidade grau II', 'bad'] : i >= 30 ? ['Obesidade grau I', 'bad'] : i >= 25 ? ['Sobrepeso', 'warn'] : i >= 18.5 ? ['Adequado', 'ok'] : ['Abaixo do peso', 'warn']; }
export function clsGordura(p, sexo, idade = 40) { // faixas de referência usuais (ACE / Gallagher, aproximadas)
  const M = sexo !== 'F'; const lim = M ? (idade < 40 ? [8, 20, 25] : idade < 60 ? [11, 22, 28] : [13, 25, 30]) : (idade < 40 ? [21, 33, 39] : idade < 60 ? [23, 34, 40] : [24, 36, 42]);
  return p < lim[0] ? ['Baixa', 'warn'] : p <= lim[1] ? ['Adequada', 'ok'] : p <= lim[2] ? ['Elevada', 'warn'] : ['Muito elevada', 'bad'];
}
export function clsVisceral(v) { return v >= 15 ? ['Muito alta', 'bad'] : v >= 10 ? ['Alta', 'warn'] : ['Adequada', 'ok']; }

/* FINDRISC – risco de diabetes tipo 2 em 10 anos (Lindström & Tuomilehto, 2003). */
export const FINDRISC_Q = [
  { k: 'idade', t: 'Idade', o: [['Menos de 45 anos', 0], ['45 a 54 anos', 2], ['55 a 64 anos', 3], ['Mais de 64 anos', 4]] },
  { k: 'imc', t: 'IMC', o: [['Abaixo de 25', 0], ['25 a 30', 1], ['Acima de 30', 3]] },
  { k: 'cintura', t: 'Cintura', o: [['Homem < 94 cm / mulher < 80 cm', 0], ['Homem 94–102 / mulher 80–88 cm', 3], ['Homem > 102 / mulher > 88 cm', 4]] },
  { k: 'ativ', t: 'Faz pelo menos 30 minutos de atividade física por dia?', o: [['Sim', 0], ['Não', 2]] },
  { k: 'veg', t: 'Come verduras, legumes ou frutas todos os dias?', o: [['Sim', 0], ['Não', 1]] },
  { k: 'antihip', t: 'Já tomou remédio para pressão alta regularmente?', o: [['Não', 0], ['Sim', 2]] },
  { k: 'glic', t: 'Já teve glicose alta em exame, doença ou gravidez?', o: [['Não', 0], ['Sim', 5]] },
  { k: 'fam', t: 'Algum familiar tem ou teve diabetes?', o: [['Não', 0], ['Avós, tios ou primos', 3], ['Pais, irmãos ou filhos', 5]] }
];
export function findrisc(ans) {
  let pts = 0, miss = []; for (const q of FINDRISC_Q) { const v = ans[q.k]; if (v == null) miss.push(q.t); else pts += v; }
  const lvl = pts < 7 ? ['Baixo', 'cerca de 1 em 100', 'ok'] : pts <= 11 ? ['Levemente elevado', 'cerca de 1 em 25', 'warn'] : pts <= 14 ? ['Moderado', 'cerca de 1 em 6', 'warn'] : pts <= 20 ? ['Alto', 'cerca de 1 em 3', 'bad'] : ['Muito alto', 'cerca de 1 em 2', 'bad'];
  return { pts, lvl, miss };
}
/* STOP-Bang – rastreio de apneia obstrutiva do sono (Chung et al., 2008). */
export const STOPBANG_Q = [
  { k: 's', t: 'Ronca alto (dá para ouvir com a porta fechada)?' }, { k: 't', t: 'Sente cansaço ou sonolência durante o dia com frequência?' },
  { k: 'o', t: 'Alguém já viu você parar de respirar durante o sono?' }, { k: 'p', t: 'Tem ou trata pressão alta?' },
  { k: 'b', t: 'IMC acima de 35?' }, { k: 'a', t: 'Idade acima de 50 anos?' }, { k: 'n', t: 'Pescoço acima de 40 cm?' }, { k: 'g', t: 'Sexo masculino?' }
];
export function stopbang(ans) {
  const pts = STOPBANG_Q.reduce((a, q) => a + (ans[q.k] ? 1 : 0), 0), stop = ['s', 't', 'o', 'p'].filter(k => ans[k]).length;
  const high = pts >= 5 || (stop >= 2 && (ans.g || ans.b || ans.n));
  const lvl = high && pts >= 3 ? ['Alto', 'bad'] : pts >= 3 ? ['Intermediário', 'warn'] : ['Baixo', 'ok'];
  return { pts, lvl, miss: STOPBANG_Q.filter(q => ans[q.k] == null).map(q => q.t) };
}
