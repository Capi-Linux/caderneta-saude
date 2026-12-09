import * as DB from './store.js';
import { $, $$, esc, pad, DAY, ymd, tsOf, nowLocal, fmtD, fmtDT, nf, dg, num, avg, bytes, pill, toast, sheet, closeSheet, sheetOpen, ask, chart, spark, download, share } from './ui.js';
import { parseLab, pdfLines, toNum, canon } from './parser.js';
import * as AI from './ai.js';
import * as N from './native.js';
import { prevent, egfrCkdEpi, PREVENT_LIMITS } from './prevent.js';
import { clsPA, clsGli, clsCint, clsIMC, clsGordura, clsVisceral, FINDRISC_Q, findrisc, STOPBANG_Q, stopbang } from './scores.js';

const VERSION = '1.3.0';
const KN = { pa: 'Pressão', peso: 'Medidas', glic: 'Glicose', hab: 'Hábitos', nota: 'Nota', exame: 'Exame', bio: 'Bioimpedância', med: 'Remédio' };
const COND = ['Hipertensão', 'Pré-hipertensão', 'Diabetes tipo 2', 'Pré-diabetes', 'Resistência à insulina', 'Colesterol alto', 'HDL baixo', 'Triglicerídeos altos', 'Esteatose hepática', 'Apneia do sono', 'Doença cardíaca', 'AVC prévio', 'Doença renal', 'Hipotireoidismo', 'Gota / ácido úrico alto', 'Ansiedade ou depressão'];
const FAM = ['Infarto ou AVC antes dos 55 anos', 'Hipertensão', 'Diabetes', 'Colesterol alto', 'Câncer de próstata', 'Câncer de intestino', 'Morte súbita'];
const EXS = ['Glicose', 'Hemoglobina glicada (HbA1c)', 'Insulina', 'Colesterol total', 'HDL', 'LDL', 'VLDL', 'Triglicerídeos', 'Lipoproteína (a)', 'Vitamina D', 'Vitamina B12', 'Ferritina', 'PSA total', 'PSA livre', 'Testosterona total', 'SHBG', 'TSH', 'T4 livre', 'Creatinina', 'Ureia', 'TGO', 'TGP', 'GGT', 'CPK', 'Ácido úrico', 'PCR', 'Hemoglobina', 'Hematócrito', 'Leucócitos', 'Plaquetas'];

const waitTxt = s => `Na fila da AI Horde: ${s.queue_position ? 'posição ' + s.queue_position + ', ' : ''}cerca de ${Math.max(5, Math.round(s.wait_time || 30))} s…`;

/* ---------------- dados derivados ---------------- */
const P = () => DB.getRec('perfil') || {};
const of = k => DB.list(k).sort((a, b) => b.t - a.t);
const since = (arr, d) => arr.filter(r => r.t >= Date.now() - d * DAY);
const lastWith = (k, f) => of(k).find(r => r[f] != null);
function age() { const n = P().nasc; if (!n) return null; const b = new Date(n + 'T12:00'), d = new Date(); let a = d.getFullYear() - b.getFullYear(); if (d < new Date(d.getFullYear(), b.getMonth(), b.getDate())) a--; return a; }
function exGroups() { const by = {}; for (const r of DB.list('exame')) (by[r.nome] = by[r.nome] || []).push(r); Object.values(by).forEach(a => a.sort((x, y) => y.t - x.t)); return by; }
const exLast = n => exGroups()[n]?.[0];
function sameDay(a, b) { const G = exGroups(), A = G[a] || [], B = G[b] || []; for (const x of A) { const y = B.find(y => ymd(y.t) === ymd(x.t)); if (y) return [x, y]; } return null; }
const bodyLast = f => { const a = [...DB.list('peso'), ...DB.list('bio')].filter(r => r[f] != null).sort((x, y) => y.t - x.t); return a[0]; };
function refRead(r) {
  const t = String(r.ref || ''); let m = t.match(/([\d.,]+)\s*(?:a|-|–)\s*([\d.,]+)/i);
  if (m) { const lo = toNum(m[1]), hi = toNum(m[2]); return r.v < lo ? ['Abaixo', 'warn'] : r.v > hi ? ['Acima', 'warn'] : ['Dentro', 'ok']; }
  m = t.match(/([<>]=?)\s*([\d.,]+)/); if (m) { const v = toNum(m[2]), ok = m[1][0] === '<' ? (m[1][1] ? r.v <= v : r.v < v) : (m[1][1] ? r.v >= v : r.v > v); return ok ? ['Dentro', 'ok'] : ['Fora', 'warn']; }
  return null;
}
function indicators() {
  const p = P(), M = p.sexo !== 'F', o = {};
  const pw = bodyLast('peso'), pc = bodyLast('cintura'), pq = bodyLast('quadril');
  if (pw && p.altura) o.imc = pw.peso / ((p.altura / 100) ** 2);
  if (pc && p.altura) o.rcest = pc.cintura / p.altura;
  if (pc && pq) o.rcq = pc.cintura / pq.quadril;
  let x = sameDay('Glicose', 'Insulina'); if (x) o.homa = { v: x[0].v * x[1].v / 405, t: x[0].t };
  x = sameDay('Triglicerídeos', 'HDL'); if (x) o.tghdl = { v: x[0].v / x[1].v, t: x[0].t };
  x = sameDay('Colesterol total', 'HDL'); if (x) o.naohdl = { v: x[0].v - x[1].v, t: x[0].t };
  const pa = since(of('pa'), 14), s = avg(pa.map(r => r.s)), d = avg(pa.map(r => r.d)), cd = p.conds || [];
  const g = [exLast('Glicose'), of('glic').find(r => r.mom === 'jejum')].filter(Boolean).sort((a, b) => b.t - a.t)[0];
  const tg = exLast('Triglicerídeos'), hdl = exLast('HDL'), has = c => cd.includes(c);
  o.sm = [
    ['Cintura', pc ? nf(pc.cintura, 1) + ' cm' : null, pc ? pc.cintura > (M ? 102 : 88) : null, M ? 'acima de 102 cm' : 'acima de 88 cm'],
    ['Triglicerídeos', tg ? nf(tg.v) + ' mg/dL' : null, tg ? tg.v >= 150 : null, '150 ou mais'],
    ['HDL', hdl ? nf(hdl.v) + ' mg/dL' : null, hdl ? hdl.v < (M ? 40 : 50) : null, M ? 'abaixo de 40' : 'abaixo de 50'],
    ['Pressão', s ? nf(s) + '/' + nf(d) + (pa.length > 1 ? ' (média de ' + pa.length + ')' : ' (1 medida)') : has('Hipertensão') ? 'em tratamento' : null, s ? (s >= 130 || d >= 85 || has('Hipertensão')) : has('Hipertensão') ? true : null, '130/85 ou mais, ou tratamento'],
    ['Glicose de jejum', g ? nf(g.v) + ' mg/dL' : has('Diabetes tipo 2') ? 'diabetes' : null, g ? (g.v >= 100 || has('Diabetes tipo 2')) : has('Diabetes tipo 2') ? true : null, '100 ou mais']];
  return o;
}
function activeMeds(day = ymd(Date.now())) { return DB.list('med').filter(m => m.ativo !== false && (!m.inicio || m.inicio <= day) && (!m.fim || m.fim >= day)); }
const doseId = (m, day, h) => `dose-${m.id}-${day}-${h.replace(':', '')}`;
function dosesOf(day) { const out = []; for (const m of activeMeds(day)) for (const h of (m.horarios || [])) out.push({ m, h, rec: DB.getRec(doseId(m, day, h)) }); return out.sort((a, b) => a.h.localeCompare(b.h)); }
function adherence(days = 7) { let exp = 0, tk = 0; for (let i = 1; i <= days; i++) { const d = ymd(Date.now() - i * DAY); for (const x of dosesOf(d)) { exp++; if (x.rec?.status === 'tomado') tk++; } } return exp ? tk / exp : null; }

/* ---------------- roteamento ---------------- */
const VIEWS = ['painel', 'registrar', 'historico', 'exames', 'bio', 'remedios', 'plano', 'assistente', 'relatorio', 'perfil', 'config'];
let view = 'painel';
function route() {
  let h = location.hash.slice(1); if (h.startsWith('registrar-')) { setForm(h.split('-')[1]); h = 'registrar'; }
  view = VIEWS.includes(h) ? h : 'painel';
  $$('section[data-v]').forEach(s => s.classList.toggle('on', s.dataset.v === view));
  $$('nav a').forEach(a => { if (a.getAttribute('href') === '#' + view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (!['painel', 'registrar', 'exames', 'remedios'].includes(view)) $('#moreBtn').setAttribute('aria-current', 'page'); else $('#moreBtn').removeAttribute('aria-current');
  render(); scrollTo(0, 0);
}
addEventListener('hashchange', route);
const SECTIONS = [['registrar-pa', 'i-pa', 'Pressão', 'medir'], ['registrar-medidas', 'i-peso', 'Peso e medidas', 'pesar'], ['registrar-glic', 'i-gli', 'Glicose', 'registrar'], ['registrar-hab', 'i-hab', 'Hábitos', 'do dia'], ['exames', 'i-ex', 'Exames', 'laudos'], ['remedios', 'i-med', 'Remédios', 'doses'], ['bio', 'i-bio', 'Bioimpe­dância', 'composição'], ['plano', 'i-plano', 'Plano e escores', 'riscos'], ['assistente', 'i-ai', 'Assistente', 'análise'], ['relatorio', 'i-rel', 'Relatório', 'médico'], ['historico', 'i-hist', 'Histórico', 'registros'], ['perfil', 'i-perfil', 'Perfil', 'dados'], ['config', 'i-cfg', 'Configu­rações', 'backup']];
const tile = ([h, ic, t, sub], hi) => `<a class="tile${hi ? ' hi' : ''}" href="#${h}" data-close><svg class="ic"><use href="#${ic}"/></svg><span>${t}</span></a>`;
$('#moreBtn').onclick = () => { sheet('Menu', `<div class="tiles">${SECTIONS.map(x => tile(x)).join('')}</div>`); };
document.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSheet(); const g = e.target.closest('[data-go]'); if (g) { const el = $('#' + g.dataset.go); if (el && !el.hidden) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
$('#sheetX').onclick = closeSheet;

/* ---------------- render ---------------- */
let rq = 0;
function render() { cancelAnimationFrame(rq); rq = requestAnimationFrame(() => { try { ({ painel: rPainel, historico: rHist, exames: rExames, bio: rBio, remedios: rMeds, plano: rPlano, assistente: rAssist, relatorio: rReport, perfil: rPerfil, config: rConfig, registrar: () => { } })[view](); rHeader(); } catch (e) { console.error(e); } }); }
DB.S.listeners.add(render);
addEventListener('resize', () => { clearTimeout(render.rz); render.rz = setTimeout(render, 150); });
function rHeader() { const p = DB.hasPassword(); $('#hlock').hidden = !p; const lb = DB.getCfg('lastBackup'), days = +DB.getCfg('bkDays', 7), late = !lb || (days && Date.now() - lb > days * DAY); $('#hstatT').textContent = lb ? 'Cópia: ' + fmtD(lb) : 'Sem cópia'; $('#hstat').classList.toggle('warn', !!late && DB.list().length > 3); $('#hstat').title = lb ? 'Última cópia de segurança: ' + fmtDT(lb) : 'Nenhuma cópia de segurança'; }

function rPainel() {
  const p = P(), a = age();
  $('#hello').textContent = p.nome ? `Olá, ${p.nome}` : 'Seu painel';
  if (!$('#quick').children.length) $('#quick').innerHTML = SECTIONS.slice(0, 12).map((x, i) => tile(x, i === 0)).join('');
  const pa7 = since(of('pa'), 7), s7 = avg(pa7.map(r => r.s)), d7 = avg(pa7.map(r => r.d)), pa = of('pa')[0];
  const pw = bodyLast('peso'), pc = bodyLast('cintura'), pg = bodyLast('gordura'), g = of('glic').find(r => r.mom === 'jejum'), o = indicators();
  const prevW = [...DB.list('peso'), ...DB.list('bio')].filter(r => r.peso != null && pw && r.t <= pw.t - 25 * DAY).sort((x, y) => y.t - x.t)[0];
  const k = (l, v, s) => `<div class="card kpi"><div class="l">${l}</div><div class="v num">${v}</div><div class="s">${s || ''}</div></div>`;
  $('#kpis').innerHTML =
    k('Pressão, média 7 dias', s7 ? nf(s7) + '/' + nf(d7) : '—', s7 ? pill(clsPA(s7, d7)) + ' · ' + pa7.length + ' medida' + (pa7.length > 1 ? 's' : '') : pa ? 'Última: ' + esc(pa.s + '/' + pa.d) + ' em ' + fmtD(pa.t) : 'Nenhuma medida') +
    k('Peso', pw ? nf(pw.peso, 1) + ' kg' : '—', (o.imc ? 'IMC ' + nf(o.imc, 1) + ' ' + pill(clsIMC(o.imc)) : p.altura ? '' : 'Informe a altura no perfil') + (prevW ? ` · ${pw.peso - prevW.peso > 0 ? '+' : ''}${nf(pw.peso - prevW.peso, 1)} kg em 30 dias` : '')) +
    k('Cintura', pc ? nf(pc.cintura, 1) + ' cm' : '—', pc ? pill(clsCint(pc.cintura, p.sexo)) : 'Meça na altura do umbigo') +
    k('Glicose de jejum', g ? nf(g.v) + ' mg/dL' : '—', g ? pill(clsGli(g.v, 'jejum')) + ' · ' + fmtD(g.t) : 'Registre em jejum') +
    k('Gordura corporal', pg ? nf(pg.gordura, 1) + '%' : '—', pg ? pill(clsGordura(pg.gordura, p.sexo, a ?? 40)) + ' · ' + fmtD(pg.t) : 'Balança ou bioimpedância');
  // alertas
  const al = []; const cd = p.conds || [];
  if (pa && (pa.s >= 180 || pa.d >= 110)) al.push(['bad', `Última pressão em ${esc(pa.s + '/' + pa.d)}. Repita em repouso; com dor no peito, falta de ar, fraqueza ou fala enrolada, ligue 192.`]);
  else if (s7 && (s7 >= 130 || d7 >= 80)) al.push(['', `Média de pressão da semana (${nf(s7)}/${nf(d7)}) fora da meta, que é abaixo de 13 por 8. Leve os registros à consulta.`]);
  if (of('pa').length < 7) al.push(['info', `Faltam dados: meça a pressão por 7 dias, de manhã e à noite (${since(of('pa'), 14).length} medidas nas últimas 2 semanas).`]);
  if (o.imc >= 35 && p.sexo !== 'F' && /Ronco/.test(p.ronco || '')) al.push(['', 'Ronco, IMC acima de 35 e sexo masculino indicam risco de apneia do sono. Faça o STOP-Bang em Plano e escores e converse com o médico sobre polissonografia.']);
  if (!bodyLast('pescoco')) al.push(['info', 'Registre a medida do pescoço: acima de 43 cm em homens aumenta o risco de apneia.']);
  const vd = exLast('Vitamina D'); if (vd && vd.v >= 80) al.push(['', `Vitamina D em ${nf(vd.v, 1)} ng/mL, perto do limite de 100. ${DB.list('med').some(m => /vitamina d|colecalciferol/i.test(m.nome)) ? 'Confira a dose do suplemento com o médico.' : 'Se toma suplemento, cadastre em Remédios e confira a dose com o médico.'}`]);
  const days = +DB.getCfg('bkDays', 7), lb = DB.getCfg('lastBackup'); if (days && DB.list().length > 3 && (!lb || Date.now() - lb > days * DAY)) al.push(['', `${lb ? 'Sua última cópia de segurança foi em ' + fmtD(lb) : 'Você ainda não fez cópia de segurança'}. <a href="#config">Fazer cópia agora</a>.`]);
  { const nowH = `${pad(new Date().getHours())}:${pad(new Date().getMinutes())}`, late = dosesOf(ymd(Date.now())).filter(x => !x.rec && x.h < nowH); if (late.length) al.push(['bad', `${late.length === 1 ? 'Dose atrasada' : late.length + ' doses atrasadas'}: ${late.map(x => esc(x.m.nome) + ' das ' + x.h).join(', ')}. Marque abaixo em Doses de hoje.`]); }
  if (N.isNative && DB.getCfg('updLatest') && appVer && verNum(DB.getCfg('updLatest')) > verNum(appVer)) al.push(['info', `Nova versão do app disponível. <a href="#config">Ver em Configurações</a>.`]);
  if (!DB.list().length) al.push(['ok', 'Comece pelo Perfil (altura e nascimento) e registre sua pressão e seu peso de hoje.']);
  $('#alerts').innerHTML = al.map(([c, t]) => `<div class="alert ${c}">${t}</div>`).join('');
  // doses
  const ds = dosesOf(ymd(Date.now())); $('#dosesCard').hidden = !ds.length; $('#dosesHoje').innerHTML = dosesHtml(ds);
  rIndic(o);
  // hábitos
  const h7 = since(of('hab'), 7), me = p.metaExer || 150, ex7 = h7.reduce((s, r) => s + (r.exer || 0), 0), sono = avg(h7.filter(r => r.sono != null).map(r => r.sono)), agua = avg(h7.filter(r => r.agua != null).map(r => r.agua)), passos = avg(h7.filter(r => r.passos).map(r => r.passos));
  const bar = (l, v, max, txt) => `<div style="margin-bottom:12px"><div style="display:flex;justify-content:space-between;font-size:.9rem"><span>${l}</span><span class="num">${txt}</span></div><div style="height:8px;background:var(--pri2);border-radius:9px;margin-top:4px"><div style="height:100%;width:${Math.min(100, (v || 0) / max * 100)}%;background:var(--pri);border-radius:9px"></div></div></div>`;
  $('#habSemana').innerHTML = h7.length ? bar('Exercício', ex7, me, ex7 + ' / ' + me + ' min') + bar('Sono médio', sono, 8, sono ? nf(sono, 1) + ' h' : '—') + bar('Água média', agua, 2.5, agua ? nf(agua, 1) + ' L' : '—') + bar('Passos por dia', passos, 8000, passos ? nf(passos) : '—') + `<p class="hint">Álcool: ${h7.reduce((s, r) => s + (r.alcool || 0), 0)} doses · dias com doce: ${h7.filter(r => r.doce === 'sim' || r.doce === 'pouco').length} de ${h7.length}</p>` : '<div class="empty">Registre seus hábitos do dia em Registrar.</div>';
  $('#planoMini').innerHTML = planoResumo();
  // gráficos
  const pa90 = since(of('pa'), 90); chart($('#chPA'), [{ pts: pa90.map(r => ({ t: r.t, v: r.s })), c: 'var(--acc)' }, { pts: pa90.map(r => ({ t: r.t, v: r.d })), c: 'var(--pri)' }], { band: [60, 120], lines: [[130, 'var(--warn)'], [80, 'var(--warn)']] });
  const b90 = since([...DB.list('peso'), ...DB.list('bio')], 90);
  chart($('#chPeso'), [{ pts: b90.filter(r => r.peso != null).map(r => ({ t: r.t, v: r.peso })), c: 'var(--pri)' }, { pts: b90.filter(r => r.cintura != null).map(r => ({ t: r.t, v: r.cintura })), c: 'var(--warn)', right: true }]);
  const gl = since(of('glic'), 90); chart($('#chGli'), [{ pts: gl.filter(r => r.mom === 'jejum').map(r => ({ t: r.t, v: r.v })), c: 'var(--pri)' }, { pts: gl.filter(r => r.mom === 'pos').map(r => ({ t: r.t, v: r.v })), c: 'var(--warn)' }], { lines: [[100, 'var(--warn)']] });
  const bAll = [...DB.list('peso'), ...DB.list('bio')]; chart($('#chBio'), [{ pts: bAll.filter(r => r.gordura != null).map(r => ({ t: r.t, v: r.gordura })), c: 'var(--acc)' }, { pts: bAll.filter(r => r.musculo != null).map(r => ({ t: r.t, v: r.musculo })), c: 'var(--ok)', right: true }], { empty: 'Sem dados de bioimpedância' });
}
function rIndic(o) {
  const sm = o.sm, yes = sm.filter(x => x[2] === true).length, known = sm.filter(x => x[2] !== null).length;
  const v = yes >= 3 ? ['bad', `Preenche ${yes} de 5 critérios. Converse com o médico.`] : known < 5 ? ['info', `${yes} de ${known} critérios com dados. Falta avaliar: ${sm.filter(x => x[2] === null).map(x => x[0]).join(', ')}.`] : ['ok', `${yes} de 5 critérios (são necessários 3).`];
  $('#sindMet').innerHTML = `<div class="alert ${v[0]}" style="margin-bottom:10px">${v[1]}</div><table>${sm.map(([n, val, st, lim]) => `<tr><td>${n}<br><span class="small mut">${lim}</span></td><td class="r num">${val ? esc(val) : '—'}</td><td class="r">${st === null ? pill(['Sem dado', 'mut']) : st ? pill(['Presente', 'bad']) : pill(['Ausente', 'ok'])}</td></tr>`).join('')}</table>`;
  const p = P(), row = (n, val, cl, h) => `<tr><td>${n}<br><span class="small mut">${h}</span></td><td class="r num">${val}</td><td class="r">${cl ? pill(cl) : ''}</td></tr>`;
  $('#indic').innerHTML = `<table>${[
    row('IMC', o.imc ? nf(o.imc, 1) : '—', o.imc && clsIMC(o.imc), p.altura ? 'peso ÷ altura²' : 'informe a altura no perfil'),
    row('Cintura ÷ altura', o.rcest ? nf(o.rcest, 2) : '—', o.rcest && (o.rcest >= .6 ? ['Risco alto', 'bad'] : o.rcest >= .5 ? ['Risco aumentado', 'warn'] : ['Adequada', 'ok']), 'ideal abaixo de 0,50'),
    row('Cintura ÷ quadril', o.rcq ? nf(o.rcq, 2) : '—', o.rcq && (o.rcq >= (p.sexo === 'F' ? .85 : .9) ? ['Aumentada', 'warn'] : ['Adequada', 'ok']), p.sexo === 'F' ? 'risco a partir de 0,85' : 'risco a partir de 0,90'),
    row('HOMA-IR', o.homa ? nf(o.homa.v, 1) : '—', o.homa && (o.homa.v >= 2.7 ? ['Resistência à insulina provável', 'warn'] : ['Adequado', 'ok']), o.homa ? 'glicose × insulina ÷ 405 · ' + fmtD(o.homa.t) : 'precisa de glicose e insulina do mesmo dia'),
    row('Triglicerídeos ÷ HDL', o.tghdl ? nf(o.tghdl.v, 1) : '—', o.tghdl && (o.tghdl.v >= 3.5 ? ['Elevada', 'warn'] : o.tghdl.v >= 2 ? ['Limítrofe', 'mut'] : ['Adequada', 'ok']), o.tghdl ? fmtD(o.tghdl.t) : 'precisa de lipidograma'),
    row('Colesterol não-HDL', o.naohdl ? nf(o.naohdl.v) + ' mg/dL' : '—', o.naohdl && (o.naohdl.v >= 160 ? ['Elevado', 'warn'] : o.naohdl.v >= 130 ? ['Limítrofe', 'mut'] : ['Adequado', 'ok']), o.naohdl ? 'colesterol total − HDL · ' + fmtD(o.naohdl.t) : 'precisa de lipidograma')
  ].join('')}</table><p class="hint" style="margin-top:8px">Estimativas para conversar com o médico; os limites de HOMA-IR variam entre estudos.</p>`;
}

/* ---------------- registrar ---------------- */
const pend = {}; // anexos pendentes por formulário
function setForm(k) { $$('.seg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === k)); $$('form[data-k]').forEach(f => f.hidden = f.dataset.k !== k); }
$$('.seg button').forEach(b => b.onclick = () => setForm(b.dataset.f));
function resetTimes() { ['#pa_t', '#me_t', '#gl_t', '#nt_t'].forEach(s => $(s).value = nowLocal()); $('#hb_t').value = ymd(Date.now()); }
function liveCls() { const s = num($('#pa_s').value), d = num($('#pa_d').value); $('#paLive').innerHTML = s && d ? 'Classificação: ' + pill(clsPA(s, d)) : ''; }
$('#pa_s').oninput = liveCls; $('#pa_d').oninput = liveCls;
function prevHtml(k) { return (pend[k] || []).map((f, i) => `<span class="pill p-mut" style="margin:4px 6px 0 0">${esc(f.name)} · ${bytes(f.size)} <button type="button" class="link" data-unpend="${k}:${i}" aria-label="Remover anexo" style="min-height:0">✕</button></span>`).join(''); }
document.addEventListener('click', e => { const b = e.target.closest('[data-unpend]'); if (!b) return; const [k, i] = b.dataset.unpend.split(':'); pend[k].splice(+i, 1); $(`form[data-k=${k}] .photoPrev`).innerHTML = prevHtml(k); });
$$('input[data-photo]').forEach(inp => inp.addEventListener('change', async () => {
  const k = inp.dataset.photo, files = [...inp.files]; inp.value = ''; if (!files.length) return;
  const form = $(`form[data-k=${k}]`), box = $('.photoPrev', form);
  for (const f of files) { const opt = /^image\//.test(f.type) ? await DB.optimizeImage(f) : f; pend[k] = [...(pend[k] || []), new File([opt], f.name.replace(/\.\w+$/, '') + (opt.type === 'image/webp' ? '.webp' : opt.type === 'image/jpeg' ? '.jpg' : '.' + (f.name.split('.').pop() || 'bin')), { type: opt.type })]; }
  box.innerHTML = prevHtml(k);
  if ((k === 'pa' || k === 'medidas') && await AI.aiVision()) {
    box.insertAdjacentHTML('beforeend', '<p class="small mut" id="aiReading">Lendo o visor com a IA…</p>');
    try {
      const img = pend[k][pend[k].length - 1];
      if (k === 'pa') { const r = await AI.readBP(img); if (r.s) $('#pa_s').value = r.s; if (r.d) $('#pa_d').value = r.d; if (r.fc) $('#pa_f').value = r.fc; liveCls(); }
      else { const r = await AI.readScale(img); for (const [f, id] of [['peso', 'me_p'], ['gordura', 'me_g'], ['musculo', 'me_m'], ['visceral', 'me_v']]) if (r[f] != null) $('#' + id).value = String(r[f]).replace('.', ','); }
      $('#aiReading').textContent = 'Valores lidos da foto. Confira antes de salvar.';
    } catch (e) { $('#aiReading').textContent = 'Não foi possível ler a foto: ' + e.message + ' Digite os valores.'; }
  }
}));
async function attach(k) { const out = []; for (const f of pend[k] || []) out.push(await DB.saveFile(f, f.name)); pend[k] = []; return out; }
const NUMF = ['s', 'd', 'fc', 'peso', 'cintura', 'quadril', 'pescoco', 'gordura', 'musculo', 'visceral', 'v', 'sono', 'agua', 'exer', 'alcool', 'passos'];
$$('form[data-k]').forEach(f => f.addEventListener('submit', async e => {
  e.preventDefault(); const k = f.dataset.k, fd = Object.fromEntries(new FormData(f)), kind = k === 'medidas' ? 'peso' : k;
  const o = { kind, t: k === 'hab' ? tsOf(fd.t) : new Date(fd.t).getTime() };
  for (const [key, v] of Object.entries(fd)) { if (key === 't') continue; const n = NUMF.includes(key) ? num(v) : (v || '').trim(); if (n !== null && n !== '') o[key] = n; }
  if (kind === 'peso' && ['peso', 'cintura', 'quadril', 'pescoco', 'gordura', 'musculo', 'visceral'].every(x => o[x] == null)) return toast('Informe pelo menos uma medida');
  if (kind === 'pa' && (!o.s || !o.d || o.s <= o.d)) return toast('Confira: a máxima precisa ser maior que a mínima');
  if (kind === 'hab') o.id = 'hab-' + fd.t;
  try { const files = await attach(k); if (files.length) o.files = files; await DB.save(o); f.reset(); resetTimes(); liveCls(); $('.photoPrev', f) && ($('.photoPrev', f).innerHTML = '');
    toast(kind === 'pa' && (o.s >= 180 || o.d >= 110) ? 'Pressão muito alta. Repita em 5 minutos; com sintomas, ligue 192.' : 'Registro salvo'); }
  catch (err) { console.error(err); toast('Não foi possível salvar'); }
}));

/* ---------------- histórico ---------------- */
let histN = 200;
function desc(r) {
  const n = (v, d = 1) => `<span class="num">${nf(v, d)}</span>`;
  switch (r.kind) {
    case 'pa': return [`<span class="num">${esc(r.s + '/' + r.d)}</span> mmHg${r.fc ? ' · pulso ' + esc(r.fc) : ''} · ${esc(r.mom || '')}${r.obs ? ' · ' + esc(r.obs) : ''}`, pill(clsPA(r.s, r.d))];
    case 'peso': return [[r.peso != null && n(r.peso) + ' kg', r.cintura != null && 'cintura ' + n(r.cintura) + ' cm', r.quadril != null && 'quadril ' + n(r.quadril) + ' cm', r.pescoco != null && 'pescoço ' + n(r.pescoco) + ' cm', r.gordura != null && 'gordura ' + n(r.gordura) + '%', r.musculo != null && 'músculo ' + n(r.musculo) + ' kg', r.visceral != null && 'visceral ' + n(r.visceral, 0), r.obs && esc(r.obs)].filter(Boolean).join(' · '), r.cintura != null ? pill(clsCint(r.cintura, P().sexo)) : ''];
    case 'glic': return [`<span class="num">${esc(r.v)} mg/dL</span> · ${({ jejum: 'jejum', pos: '2 h após refeição', outro: 'outro horário' })[r.mom] || ''}${r.obs ? ' · ' + esc(r.obs) : ''}`, pill(clsGli(r.v, r.mom))];
    case 'hab': return [[r.sono != null && 'sono ' + esc(r.sono) + ' h', r.agua != null && 'água ' + esc(r.agua) + ' L', r.passos && esc(r.passos) + ' passos', r.exer != null && esc(r.exer) + ' min ' + esc(r.tipo || ''), r.alcool != null && esc(r.alcool) + ' doses', r.doce && 'doce: ' + esc(r.doce), r.veg && 'verduras: ' + esc(r.veg), r.cha && 'chá: ' + esc(r.cha)].filter(Boolean).join(' · '), ''];
    case 'nota': return [`${esc(r.cat)}${r.int ? ' (' + esc(r.int) + ')' : ''}: ${esc(r.txt)}`, ''];
  } return ['', ''];
}
const fileBtns = r => (r.files || []).map(f => `<button class="link" data-file="${esc(f.id)}" data-fname="${esc(f.name)}">${/pdf/.test(f.type) ? 'PDF' : 'Foto'}</button>`).join('');
function rHist() {
  const k = $('#hk').value, q = $('#hq').value.trim().toLowerCase();
  const list = DB.list().filter(r => ['pa', 'peso', 'glic', 'hab', 'nota'].includes(r.kind) && (!k || r.kind === k) && (!q || JSON.stringify(r).toLowerCase().includes(q))).sort((a, b) => b.t - a.t);
  $('#hist').innerHTML = list.length ? list.slice(0, histN).map(r => { const [d, c] = desc(r); return `<tr><td class="num">${r.kind === 'hab' ? fmtD(r.t) : fmtDT(r.t)}</td><td>${KN[r.kind]}</td><td>${d} ${fileBtns(r)}</td><td>${c}</td><td class="r"><button class="link" style="color:var(--acc)" data-del="${esc(r.id)}">Excluir</button></td></tr>`; }).join('') : '<tr><td colspan="5" class="empty">Nenhum registro.</td></tr>';
  $('#histMore').innerHTML = list.length > histN ? `<button id="histMoreB">Mostrar mais (${list.length - histN})</button>` : '';
  $('#histMoreB') && ($('#histMoreB').onclick = () => { histN += 200; rHist(); });
}
$('#hk').onchange = render; $('#hq').oninput = render;
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Confirmar?'; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = 'Excluir'; } }, 4000); return; }
  const r = await DB.remove(b.dataset.del); if (r) toast('Excluído', () => DB.restore(r));
});
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-file]'); if (!b) return; const blob = await DB.getFile(b.dataset.file); if (!blob) return toast('Arquivo não encontrado');
  const url = URL.createObjectURL(blob);
  if (/^image\//.test(blob.type)) sheet(b.dataset.fname || 'Foto', `<img src="${url}" alt="" style="width:100%;border-radius:12px"><div class="acts"><button id="fDl">Baixar</button></div>`, { wide: true });
  else if (N.isNative) { try { await N.nativeOpen(blob, b.dataset.fname || 'documento.pdf'); } catch (x) { toast('Nenhum app para abrir o PDF'); } return; }
  else sheet(b.dataset.fname || 'Documento', `<p class="hint">PDF de ${bytes(blob.size)}.</p><div class="acts"><a class="lbtn btn" href="${url}" target="_blank" rel="noopener">Abrir PDF</a><button id="fDl">Baixar</button></div>`);
  $('#fDl').onclick = () => download(blob, b.dataset.fname || 'arquivo');
});
$('#csvBtn').onclick = () => {
  const cols = ['data', 'tipo', 'sistolica', 'diastolica', 'pulso', 'peso', 'cintura', 'quadril', 'pescoco', 'gordura', 'musculo', 'glicose', 'momento', 'sono', 'agua', 'passos', 'exercicio', 'tipo_exercicio', 'alcool', 'exame', 'resultado', 'unidade', 'referencia', 'observacao'];
  const q = v => { const s = String(v ?? ''); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const rows = DB.list().filter(r => KN[r.kind] && r.kind !== 'med').sort((a, b) => a.t - b.t).map(r => [fmtDT(r.t), KN[r.kind], r.s, r.d, r.fc, r.peso, r.cintura, r.quadril, r.pescoco, r.gordura, r.musculo, r.kind === 'glic' ? r.v : '', r.mom, r.sono, r.agua, r.passos, r.exer, r.tipo, r.alcool, r.nome, r.kind === 'exame' ? r.v : '', r.un, r.ref, r.obs || r.txt || ''].map(q).join(';'));
  download(new Blob(['﻿' + [cols.join(';'), ...rows].join('\n')], { type: 'text/csv' }), `caderneta-${ymd(Date.now())}.csv`);
};

/* ---------------- exames ---------------- */
let impRows = [], impFiles = [], impNasc = null;
const exMsg = (h, c = '') => $('#exMsg').innerHTML = h ? `<div class="alert ${c}">${h}</div>` : '';
function rExames() {
  const by = exGroups(), q = $('#exq').value.trim().toLowerCase(), f = $('#exf').value;
  const names = Object.keys(by).sort((a, b) => a.localeCompare(b, 'pt')).filter(n => (!q || n.toLowerCase().includes(q)) && (f !== 'fora' || ['Acima', 'Abaixo', 'Fora'].includes(refRead(by[n][0])?.[0])));
  $('#extab').innerHTML = names.length ? names.map(n => { const [a, b] = by[n], dv = b ? a.v - b.v : null, rr = refRead(a);
    return `<tr><td><b>${esc(n)}</b><br><span class="small mut">${by[n].length} resultado${by[n].length > 1 ? 's' : ''}</span></td><td><span class="num">${nf(a.v, dg(a.v))} ${esc(a.un || '')}</span><br><span class="small mut">${fmtD(a.t)}</span></td><td>${b ? `<span class="num">${nf(b.v, dg(b.v))}</span><br><span class="small mut">${fmtD(b.t)}</span>` : '—'}</td><td class="num">${dv == null ? '—' : (dv > 0 ? '▲ +' : dv < 0 ? '▼ ' : '') + nf(dv, dg(dv))}</td><td>${esc(a.ref || '')}</td><td>${rr ? pill(rr) : ''}</td><td><button class="link" data-ex="${esc(n)}">${spark(by[n])} Ver</button></td></tr>`; }).join('')
    : `<tr><td colspan="7" class="empty">${DB.list('exame').length ? 'Nenhum exame com esse filtro.' : 'Importe seus laudos para começar.'}</td></tr>`;
  const ls = of('laudo'); $('#laudos').innerHTML = ls.length ? ls.map(l => `<div><div class="grow"><b>${esc(l.titulo || 'Laudo')}</b><br><span class="small mut">${fmtD(l.t)} · ${l.n || 0} resultados</span></div>${fileBtns(l)}<button class="link" style="color:var(--acc)" data-del="${esc(l.id)}">Excluir</button></div>`).join('') : '<div class="empty" style="display:block">Os arquivos dos laudos importados aparecem aqui.</div>';
}
$('#exq').oninput = render; $('#exf').onchange = render;
document.addEventListener('click', e => {
  const b = e.target.closest('[data-ex]'); if (!b) return; const n = b.dataset.ex, a = exGroups()[n]; if (!a) return;
  sheet(n, `<div class="fig" id="chEx" style="min-height:220px"><svg></svg></div><div class="scroll"><table><thead><tr><th>Data</th><th>Resultado</th><th>Referência</th><th></th></tr></thead><tbody>${a.map(r => `<tr><td class="num">${fmtD(r.t)}</td><td class="num">${nf(r.v, dg(r.v))} ${esc(r.un || '')}</td><td>${esc(r.ref || '')} ${refRead(r) ? pill(refRead(r)) : ''}</td><td class="r">${fileBtns(r)}<button class="link" style="color:var(--acc)" data-del="${esc(r.id)}">Excluir</button></td></tr>`).join('')}</tbody></table></div>`, { wide: true });
  const rg = String(a[0].ref || '').match(/([\d.,]+)\s*(?:a|-|–)\s*([\d.,]+)/i);
  requestAnimationFrame(() => chart($('#chEx'), [{ pts: a.map(r => ({ t: r.t, v: r.v })), c: 'var(--pri)' }], { band: rg ? [toNum(rg[1]), toNum(rg[2])] : null }));
});
async function prepFile(f) { return /^image\//.test(f.type) ? new File([await DB.optimizeImage(f, 2400, .85)], f.name.replace(/\.\w+$/, '.webp'), { type: 'image/webp' }) : f; }
async function importExams(files) {
  files = [...files]; if (!files.length) return; exMsg('Lendo ' + files.length + ' arquivo' + (files.length > 1 ? 's' : '') + '…'); $('#exPrev').innerHTML = '';
  impRows = []; impNasc = null; impFiles = []; const raw = [], needAI = [];
  for (const f0 of files) {
    const f = await prepFile(f0); impFiles.push(f);
    if (f.type === 'application/pdf') {
      try { const L = await pdfLines(f), r = parseLab(L, age()); if (r.patient.nasc) impNasc = r.patient.nasc;
        if (r.results.length) { for (const x of r.results) { raw.push({ ...x, origem: 'laudo', file: f.name }); for (const pv of x.prev) raw.push({ nome: x.nome, v: pv.v, un: x.un, ref: x.ref, data: pv.data, origem: 'anterior', file: f.name }); } continue; } } catch (e) { console.warn(e); }
    }
    needAI.push(f);
  }
  if (needAI.length) {
    if (await AI.aiReady()) { exMsg(`Lendo ${needAI.length} arquivo(s) com a IA…`); for (const f of needAI) { try { const out = await AI.readLab([f], st => exMsg(waitTxt(st))); for (const x of Array.isArray(out) ? out : []) { const v = typeof x.valor === 'number' ? x.valor : toNum(x.valor); if (!x.nome || isNaN(v) || !/^\d{4}-\d{2}-\d{2}$/.test(x.data || '')) continue; raw.push({ nome: canon(String(x.nome)), v, un: String(x.unidade || ''), ref: String(x.referencia || '').slice(0, 40), data: x.data, origem: 'laudo', file: f.name }); } } catch (e) { exMsg('IA: ' + esc(e.message), 'bad'); } } }
    else exMsg(`${needAI.map(f => esc(f.name)).join(', ')}: formato não lido automaticamente. Configure a IA em Configurações (a AI Horde é gratuita para PDFs com texto), ou digite os resultados; o arquivo pode ser guardado assim mesmo.`, '');
  }
  const have = new Set(DB.list('exame').map(r => r.nome + '|' + ymd(r.t))), seen = new Map();
  for (const r of raw) { if (!r.data || isNaN(r.v)) continue; const k = r.nome + '|' + r.data, p = seen.get(k); if (p && (p.origem === 'laudo' || r.origem !== 'laudo')) continue; seen.set(k, { ...r, dup: have.has(k) }); }
  impRows = [...seen.values()].sort((a, b) => b.data.localeCompare(a.data) || a.nome.localeCompare(b.nome, 'pt')); impRows.forEach(r => r.sel = !r.dup);
  rImp();
}
function rImp() {
  const n = impRows.filter(r => r.sel).length, nd = impRows.filter(r => r.dup).length, dates = [...new Set(impRows.map(r => r.data))];
  if (!impRows.length && !impFiles.length) { $('#exPrev').innerHTML = ''; return; }
  $('#exPrev').innerHTML = (impRows.length ? `<p style="margin:10px 0"><b>${impRows.length}</b> resultados em ${dates.length} coleta${dates.length > 1 ? 's' : ''}${nd ? `; ${nd} já estão no sistema (desmarcados)` : ''}.</p>
    <div class="scroll" style="max-height:420px;overflow-y:auto;border:1px solid var(--line);border-radius:12px"><table><thead><tr><th><input type="checkbox" class="chk" id="impAll" aria-label="Selecionar novos" ${n === impRows.length - nd ? 'checked' : ''}></th><th>Coleta</th><th>Exame</th><th>Resultado</th><th>Referência</th><th>Origem</th></tr></thead><tbody>${impRows.map((r, i) => `<tr><td><input type="checkbox" class="chk" data-imp="${i}" ${r.sel ? 'checked' : ''} aria-label="Importar"></td><td class="num">${fmtD(tsOf(r.data))}</td><td>${esc(r.nome)}</td><td class="num">${nf(r.v, dg(r.v))} ${esc(r.un || '')}</td><td>${esc(r.ref || '')}</td><td>${r.dup ? pill(['Já existe', 'mut']) : r.origem === 'anterior' ? pill(['Coleta anterior', 'warn']) : pill(['Novo', 'ok'])}</td></tr>`).join('')}</tbody></table></div>` : '')
    + `${impNasc && !P().nasc ? `<label style="display:flex;gap:8px;align-items:center;color:var(--ink);margin-top:10px"><input type="checkbox" class="chk" id="impNasc" checked>Salvar a data de nascimento do laudo no perfil</label>` : ''}
    <label style="display:flex;gap:8px;align-items:center;color:var(--ink);margin-top:10px"><input type="checkbox" class="chk" id="impKeep" checked>Guardar ${impFiles.length > 1 ? 'os ' + impFiles.length + ' arquivos originais' : 'o arquivo original'} (${bytes(impFiles.reduce((s, f) => s + f.size, 0))})</label>
    <div class="acts"><button class="btn" id="impGo">Importar ${n} resultado${n === 1 ? '' : 's'}</button><button id="impCancel">Cancelar</button></div>`;
  $('#impAll') && ($('#impAll').onchange = e => { impRows.forEach(r => r.sel = e.target.checked && !r.dup); rImp(); });
  $$('[data-imp]').forEach(c => c.onchange = () => { impRows[+c.dataset.imp].sel = c.checked; const k = impRows.filter(r => r.sel).length; $('#impGo').textContent = `Importar ${k} resultado${k === 1 ? '' : 's'}`; });
  $('#impCancel').onclick = () => { impRows = []; impFiles = []; rImp(); exMsg(''); };
  $('#impGo').onclick = async () => {
    const sel = impRows.filter(r => r.sel), b = $('#impGo'); b.disabled = true; b.textContent = 'Salvando…';
    try {
      const metas = []; if ($('#impKeep')?.checked) for (const f of impFiles) metas.push(await DB.saveFile(f, f.name));
      const byFile = n => metas.filter(m => m.name === n);
      await DB.saveMany(sel.map(r => ({ kind: 'exame', nome: r.nome, v: r.v, un: r.un || '', ref: r.ref || '', t: tsOf(r.data), fonte: r.origem === 'anterior' ? 'coleta anterior citada no laudo' : 'laudo', ...(r.origem === 'laudo' && byFile(r.file).length ? { files: byFile(r.file) } : {}) })));
      for (const f of impFiles) { const m = byFile(f.name); const rs = sel.filter(r => r.file === f.name && r.origem === 'laudo'); if (!m.length && !rs.length) continue; const d = rs.map(r => r.data).sort().pop(); await DB.save({ kind: 'laudo', titulo: f.name.replace(/\.\w+$/, ''), t: d ? tsOf(d) : Date.now(), n: rs.length, files: m }); }
      if ($('#impNasc')?.checked) await DB.save({ ...P(), id: 'perfil', kind: 'perfil', nasc: impNasc, sexo: P().sexo || 'M' });
      impRows = []; impFiles = []; rImp(); exMsg(`${sel.length} resultados importados.`, 'ok');
    } catch (e) { console.error(e); b.disabled = false; b.textContent = 'Tentar de novo'; exMsg('Erro ao salvar: ' + esc(e.message), 'bad'); }
  };
}
$('#exIn').onchange = e => { importExams(e.target.files); e.target.value = ''; };
$('#exCam').onchange = e => { importExams(e.target.files); e.target.value = ''; };
$('#exManual').onclick = () => {
  sheet('Digitar resultado', `<form class="f" id="fx"><div class="row"><div><label for="ex_n">Exame</label><input id="ex_n" name="nome" list="exl" required><datalist id="exl">${EXS.map(x => `<option value="${esc(x)}">`).join('')}</datalist></div><div><label for="ex_v">Resultado</label><input id="ex_v" name="v" inputmode="decimal" required></div></div><div class="row"><div><label for="ex_u">Unidade</label><input id="ex_u" name="un" placeholder="mg/dL"></div><div><label for="ex_r">Referência</label><input id="ex_r" name="ref" placeholder="70 a 99"></div><div><label for="ex_t">Data da coleta</label><input id="ex_t" name="t" type="date" required value="${ymd(Date.now())}"></div></div><div class="acts"><button class="btn">Salvar</button></div></form>`);
  $('#fx').onsubmit = async e => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)); const v = num(fd.v); if (v == null) return toast('Resultado inválido'); await DB.save({ kind: 'exame', nome: canon(fd.nome), v, un: fd.un.trim(), ref: fd.ref.trim(), t: tsOf(fd.t), fonte: 'digitado' }); closeSheet(); toast('Resultado salvo'); };
};
function findDups() { const seen = new Map(), dups = []; for (const r of DB.list('exame').sort((a, b) => (b.files?.length || 0) - (a.files?.length || 0) || a.upd - b.upd)) { const k = r.nome + '|' + ymd(r.t) + '|' + r.v; if (seen.has(k)) dups.push(r); else seen.set(k, r); } return dups; }
$('#exDedupe').onclick = async () => {
  const dups = findDups();
  if (!dups.length) return toast('Nenhum resultado duplicado');
  if (!await ask('Remover duplicados', `Encontrei ${dups.length} resultados repetidos (mesmo exame, mesma data e mesmo valor). Manter um de cada?`, 'Remover ' + dups.length)) return;
  for (const r of dups) await DB.remove(r.id); toast(dups.length + ' duplicados removidos');
};

/* ---------------- bioimpedância ---------------- */
const BIOF = [['peso', 'Peso', 'kg', 1], ['imc', 'IMC', '', 1], ['gordura', 'Gordura', '%', 1], ['massaGorda', 'Massa gorda', 'kg', 1], ['musculo', 'Massa muscular', 'kg', 1], ['massaMagra', 'Massa magra', 'kg', 1], ['agua', 'Água corporal', '', 1], ['visceral', 'Gordura visceral', '', 0], ['tmb', 'Metabolismo basal', 'kcal', 0], ['idadeMet', 'Idade metabólica', 'anos', 0], ['proteina', 'Proteína', 'kg', 1], ['minerais', 'Minerais', 'kg', 1]];
function bioForm(d = {}, files = []) {
  sheet('Bioimpedância', `<form class="f" id="fb"><div class="row"><div><label for="bi_t">Data</label><input id="bi_t" name="t" type="date" required value="${esc(d.data || ymd(Date.now()))}"></div><div><label for="bi_ap">Aparelho / local</label><input id="bi_ap" name="aparelho" value="${esc(d.aparelho || '')}"></div></div>
    <div class="row">${BIOF.map(([k, l, u]) => `<div><label for="bi_${k}">${l}${u ? ' (' + u + ')' : ''}</label><input id="bi_${k}" name="${k}" inputmode="decimal" value="${d[k] != null ? esc(String(d[k]).replace('.', ',')) : ''}"></div>`).join('')}</div>
    <div><label for="bi_o">Observações</label><input id="bi_o" name="obs" value="${esc(d.obs || '')}"></div>
    ${files.length ? `<p class="hint">${files.length} arquivo(s) serão guardados junto.</p>` : ''}<div class="acts"><button class="btn">Salvar</button></div></form>`, { wide: true });
  $('#fb').onsubmit = async e => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)); const o = { kind: 'bio', t: tsOf(fd.t), aparelho: fd.aparelho.trim(), obs: fd.obs.trim() }; for (const [k] of BIOF) { const v = num(fd[k]); if (v != null) o[k] = v; }
    if (d.aguaUn) o.aguaUn = d.aguaUn; const metas = []; for (const f of files) metas.push(await DB.saveFile(f, f.name)); if (metas.length) o.files = metas; await DB.save(o); closeSheet(); toast('Bioimpedância salva'); };
}
async function importBio(files) {
  files = [...files]; if (!files.length) return; const prepped = []; for (const f of files) prepped.push(await prepFile(f));
  if (!await AI.aiReady()) { $('#bioMsg').innerHTML = '<div class="alert">Sem IA configurada: digite os valores. O arquivo será guardado junto.</div>'; return bioForm({}, prepped); }
  $('#bioMsg').innerHTML = '<p class="small mut">Lendo o relatório com a IA…</p>';
  try { const d = await AI.readBio(prepped, st => $('#bioMsg').innerHTML = `<p class="small mut">${waitTxt(st)}</p>`); $('#bioMsg').innerHTML = '<div class="alert ok">Valores lidos. Confira antes de salvar.</div>'; bioForm(d || {}, prepped); }
  catch (e) { $('#bioMsg').innerHTML = `<div class="alert bad">${esc(e.message)} Digite os valores.</div>`; bioForm({}, prepped); }
}
$('#bioIn').onchange = e => { importBio(e.target.files); e.target.value = ''; }; $('#bioCam').onchange = e => { importBio(e.target.files); e.target.value = ''; };
$('#bioManual').onclick = () => bioForm();
function rBio() {
  const bs = of('bio'), [a, b] = bs, p = P(), k = (l, v, s) => `<div class="card kpi"><div class="l">${l}</div><div class="v num">${v}</div><div class="s">${s || ''}</div></div>`;
  const dlt = (f, d = 1, u = '') => a && b && a[f] != null && b[f] != null ? ` · ${a[f] - b[f] > 0 ? '+' : ''}${nf(a[f] - b[f], d)}${u} desde ${fmtD(b.t)}` : '';
  $('#bioKpis').innerHTML = a ? k('Gordura corporal', nf(a.gordura, 1) + '%', (a.gordura != null ? pill(clsGordura(a.gordura, p.sexo, age() ?? 40)) : '') + dlt('gordura', 1, ' p.p.')) + k('Massa muscular', a.musculo != null ? nf(a.musculo, 1) + ' kg' : '—', dlt('musculo', 1, ' kg')) + k('Gordura visceral', a.visceral != null ? nf(a.visceral) : '—', a.visceral != null ? pill(clsVisceral(a.visceral)) : '') + k('Metabolismo basal', a.tmb ? nf(a.tmb) + ' kcal' : '—', 'gasto em repouso por dia') : '';
  chart($('#chBio2'), [{ pts: bs.filter(r => r.gordura != null).map(r => ({ t: r.t, v: r.gordura })), c: 'var(--acc)' }, { pts: bs.filter(r => r.musculo != null).map(r => ({ t: r.t, v: r.musculo })), c: 'var(--ok)', right: true }], { empty: 'Importe ou digite sua primeira bioimpedância' });
  $('#biotab').innerHTML = bs.length ? bs.map(r => `<tr><td class="num">${fmtD(r.t)}<br><span class="small mut">${esc(r.aparelho || '')}</span></td><td class="num">${nf(r.peso, 1)}</td><td class="num">${nf(r.gordura, 1)}%</td><td class="num">${nf(r.musculo, 1)}</td><td class="num">${nf(r.massaMagra, 1)}</td><td class="num">${nf(r.agua, 1)}${r.aguaUn === '%' ? '%' : ''}</td><td class="num">${nf(r.visceral)}</td><td class="num">${nf(r.tmb)}</td><td class="r">${fileBtns(r)}<button class="link" style="color:var(--acc)" data-del="${esc(r.id)}">Excluir</button></td></tr>`).join('') : '<tr><td colspan="9" class="empty">Nenhum exame de bioimpedância.</td></tr>';
}

/* ---------------- remédios ---------------- */
function dosesHtml(ds) {
  if (!ds.length) return '<div class="empty">Nenhum remédio com horário para hoje.</div>';
  const nowH = `${pad(new Date().getHours())}:${pad(new Date().getMinutes())}`;
  return `<div class="list">${ds.map(({ m, h, rec }) => { const late = !rec && h < nowH; return `<div><span class="num" style="font-size:1.25rem;font-weight:650;width:3.2em">${esc(h)}</span><div class="grow"><b>${esc(m.nome)}</b> ${esc(m.concentracao || '')}<br><span class="small mut">${esc(m.dose || '')}${m.obs ? ' · ' + esc(m.obs) : ''}</span></div>${rec?.status === 'tomado' ? pill(['Tomado ' + esc(rec.hReal || ''), 'ok']) + ` <button class="link" data-undose="${esc(rec.id)}">Desfazer</button>` : rec?.status === 'pulado' ? pill(['Pulado', 'mut']) + ` <button class="link" data-undose="${esc(rec.id)}">Desfazer</button>` : `${late ? pill(['Atrasado', 'warn']) : ''}<button class="btn" data-dose="${esc(m.id)}|${esc(h)}">Tomei</button><button class="link" data-skip="${esc(m.id)}|${esc(h)}">Pular</button>`}</div>`; }).join('')}</div>`;
}
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-dose],[data-skip],[data-undose]'); if (!t) return; const day = ymd(Date.now());
  if (t.dataset.undose) return DB.remove(t.dataset.undose);
  const [mid, h] = (t.dataset.dose || t.dataset.skip).split('|'), m = DB.getRec(mid); if (!m) return;
  const d = new Date(); await DB.save({ id: doseId(m, day, h), kind: 'dose', medId: mid, nome: m.nome, dia: day, h, hReal: `${pad(d.getHours())}:${pad(d.getMinutes())}`, status: t.dataset.dose ? 'tomado' : 'pulado', t: Date.now() });
});
function rMeds() {
  $('#dosesHoje2').innerHTML = dosesHtml(dosesOf(ymd(Date.now()))); const ad = adherence(7); $('#adesao').textContent = ad == null ? '' : `Adesão nos últimos 7 dias: ${Math.round(ad * 100)}%`;
  const ms = DB.list('med').sort((a, b) => (b.ativo !== false) - (a.ativo !== false) || a.nome.localeCompare(b.nome, 'pt')), day = ymd(Date.now());
  $('#medtab').innerHTML = ms.length ? ms.map(m => { const st = m.ativo === false ? ['Suspenso', 'mut'] : m.fim && m.fim < day ? ['Terminado', 'mut'] : m.fim && tsOf(m.fim) - Date.now() < 3 * DAY ? ['Termina em breve', 'warn'] : ['Em uso', 'ok'];
    return `<tr><td><b>${esc(m.nome)}</b> ${esc(m.concentracao || '')}<br><span class="small mut">${esc(m.via || '')}${m.medico ? ' · ' + esc(m.medico) : ''}</span></td><td>${esc(m.dose || '')}<br><span class="small mut">${esc(m.frequencia || '')}</span></td><td class="num">${esc((m.horarios || []).join(', ') || '—')}</td><td class="small">${m.inicio ? fmtD(tsOf(m.inicio)) : ''}${m.fim ? ' a ' + fmtD(tsOf(m.fim)) : m.continuo ? ' · uso contínuo' : ''}</td><td>${pill(st)}</td><td class="r"><button class="link" data-medit="${esc(m.id)}">Editar</button><button class="link" style="color:var(--acc)" data-del="${esc(m.id)}">Excluir</button></td></tr>`; }).join('') : '<tr><td colspan="6" class="empty">Adicione seus remédios e suplementos, ou importe a receita.</td></tr>';
  const rx = of('receita'); $('#receitas').innerHTML = rx.length ? rx.map(r => `<div><div class="grow"><b>${esc(r.medico || 'Receita')}</b>${r.crm ? ' · CRM ' + esc(r.crm) : ''}<br><span class="small mut">${fmtD(r.t)} · ${esc((r.itens || []).join(', '))}</span></div>${fileBtns(r)}<button class="link" style="color:var(--acc)" data-del="${esc(r.id)}">Excluir</button></div>`).join('') : '<div class="empty" style="display:block">As receitas importadas ficam guardadas aqui.</div>';
}
function medForm(m = {}, onSave) {
  sheet(m.id ? 'Editar remédio' : 'Adicionar remédio', `<form class="f" id="fmed"><div class="row"><div><label for="md_n">Nome</label><input id="md_n" name="nome" required value="${esc(m.nome || '')}"></div><div><label for="md_c">Concentração</label><input id="md_c" name="concentracao" placeholder="500 mg" value="${esc(m.concentracao || '')}"></div></div>
  <div class="row"><div><label for="md_d">Dose</label><input id="md_d" name="dose" placeholder="1 comprimido" value="${esc(m.dose || '')}"></div><div><label for="md_v">Via</label><input id="md_v" name="via" placeholder="oral" value="${esc(m.via || '')}"></div><div><label for="md_f">Frequência</label><input id="md_f" name="frequencia" placeholder="de 12 em 12 horas" value="${esc(m.frequencia || '')}"></div></div>
  <div><label for="md_h">Horários (separe por vírgula)</label><input id="md_h" name="horarios" placeholder="08:00, 20:00" value="${esc((m.horarios || []).join(', '))}"></div>
  <div class="row"><div><label for="md_i">Início</label><input id="md_i" name="inicio" type="date" value="${esc(m.inicio || ymd(Date.now()))}"></div><div><label for="md_dd">Duração (dias)</label><input id="md_dd" name="dias" inputmode="numeric" placeholder="vazio = contínuo" value="${m.inicio && m.fim ? Math.round((tsOf(m.fim) - tsOf(m.inicio)) / DAY) + 1 : ''}"></div><div><label for="md_m">Médico</label><input id="md_m" name="medico" value="${esc(m.medico || '')}"></div></div>
  <div><label for="md_o">Observações</label><input id="md_o" name="obs" placeholder="em jejum, com comida…" value="${esc(m.obs || '')}"></div>
  <label style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" class="chk" name="ativo" ${m.ativo === false ? '' : 'checked'}>Em uso</label>
  <div class="acts"><button class="btn">Salvar</button></div></form>`);
  $('#fmed').onsubmit = async e => { e.preventDefault(); const fd = Object.fromEntries(new FormData(e.target)); const hs = [...fd.horarios.matchAll(/(\d{1,2})(?:\s*[:hH]\s*(\d{2}))?/g)].map(m => pad(Math.min(23, +m[1])) + ':' + pad(Math.min(59, +(m[2] || 0)))).sort();
    const dias = num(fd.dias), o = { ...m, kind: 'med', nome: fd.nome.trim(), concentracao: fd.concentracao.trim(), dose: fd.dose.trim(), via: fd.via.trim(), frequencia: fd.frequencia.trim(), horarios: [...new Set(hs)], inicio: fd.inicio, fim: dias ? ymd(tsOf(fd.inicio) + (dias - 1) * DAY) : null, continuo: !dias, medico: fd.medico.trim(), obs: fd.obs.trim(), ativo: !!fd.ativo, t: m.t || Date.now() };
    if (onSave) return onSave(o); await DB.save(o); closeSheet(); toast('Remédio salvo'); };
}
$('#medAdd').onclick = () => medForm();
document.addEventListener('click', e => { const b = e.target.closest('[data-medit]'); if (b) medForm(DB.getRec(b.dataset.medit)); });
async function importRx(files) {
  files = [...files]; if (!files.length) return; const prepped = []; for (const f of files) prepped.push(await prepFile(f));
  const saveRx = async (d, meds) => { const metas = []; for (const f of prepped) metas.push(await DB.saveFile(f, f.name)); const rx = await DB.save({ kind: 'receita', medico: d.medico || '', crm: d.crm || '', t: d.data ? tsOf(d.data) : Date.now(), itens: meds.map(m => m.nome), files: metas }); await DB.saveMany(meds.map(m => ({ ...m, receitaId: rx.id, medico: m.medico || d.medico || '' }))); };
  if (!await AI.aiReady()) { $('#rxMsg').innerHTML = '<div class="alert">Sem IA configurada: a receita será guardada e você cadastra os remédios em "Adicionar remédio".</div>'; await saveRx({}, []); return; }
  $('#rxMsg').innerHTML = '<p class="small mut">Lendo a receita com a IA…</p>';
  try {
    const d = await AI.readRx(prepped, st => $('#rxMsg').innerHTML = `<p class="small mut">${waitTxt(st)}</p>`), day = d.data || ymd(Date.now());
    const meds = (d.itens || []).map(x => ({ kind: 'med', nome: x.nome, concentracao: x.concentracao || '', dose: x.dose || '', via: x.via || '', frequencia: x.frequencia || '', horarios: (x.horarios || []).filter(h => /^\d{2}:\d{2}$/.test(h)), inicio: day, fim: x.duracaoDias && !x.continuo ? ymd(tsOf(day) + (x.duracaoDias - 1) * DAY) : null, continuo: !!x.continuo || !x.duracaoDias, obs: x.obs || '', ativo: true, t: Date.now() }));
    $('#rxMsg').innerHTML = '';
    const show = () => sheet('Conferir receita', `<p class="hint">${esc(d.medico || 'Médico não identificado')}${d.crm ? ' · CRM ' + esc(d.crm) : ''}${d.data ? ' · ' + fmtD(tsOf(d.data)) : ''}. Confira cada item: a IA pode errar a leitura de letra de mão.</p><div class="list">${meds.map((m, i) => `<div><div class="grow"><b>${esc(m.nome)}</b> ${esc(m.concentracao)}<br><span class="small mut">${esc(m.dose)} · ${esc(m.frequencia)} · ${esc(m.horarios.join(', ') || 'sem horário')}${m.fim ? ' · até ' + fmtD(tsOf(m.fim)) : ' · contínuo'}</span></div><button class="link" data-rxe="${i}">Editar</button><button class="link" style="color:var(--acc)" data-rxd="${i}">Remover</button></div>`).join('') || '<div class="empty" style="display:block">Nenhum remédio identificado.</div>'}</div><div class="acts"><button class="btn" id="rxOk">Salvar receita e ${meds.length} remédio${meds.length === 1 ? '' : 's'}</button></div>`, { wide: true });
    show();
    $('#sheetB').onclick = async ev => {
      const ed = ev.target.closest('[data-rxe]'), dl = ev.target.closest('[data-rxd]');
      if (dl) { meds.splice(+dl.dataset.rxd, 1); show(); }
      if (ed) { const i = +ed.dataset.rxe; medForm(meds[i], o => { meds[i] = o; show(); }); }
      if (ev.target.id === 'rxOk') { await saveRx(d, meds); closeSheet(); toast('Receita salva'); }
    };
  } catch (e) { $('#rxMsg').innerHTML = `<div class="alert bad">${esc(e.message)}</div>`; }
}
$('#rxIn').onchange = e => { importRx(e.target.files); e.target.value = ''; }; $('#rxCam').onchange = e => { importRx(e.target.files); e.target.value = ''; };
$('#medAlarms').onclick = () => {
  const by = {}; for (const m of activeMeds()) for (const h of m.horarios || []) (by[h] = by[h] || []).push(`${m.nome}${m.dose ? ' (' + m.dose + ')' : ''}`);
  const txt = Object.keys(by).sort().map(h => `${h} – ${by[h].join(', ')}`).join('\n') || 'Nenhum horário cadastrado.';
  sheet('Horários para o alarme', `<p class="hint">Crie um alarme no relógio do celular para cada horário. No Samsung: app Relógio → Alarme → +, e use o texto como nome do alarme.</p><pre style="white-space:pre-wrap;background:var(--pri2);padding:14px;border-radius:12px;font:inherit">${esc(txt)}</pre><div class="acts"><button class="btn" id="alCopy">Copiar</button></div>`);
  $('#alCopy').onclick = async () => { try { await navigator.clipboard.writeText(txt); toast('Copiado'); } catch { toast('Não foi possível copiar'); } };
};

/* ---------------- plano e escores ---------------- */
const FASES = [[1, 2, 'Arranque', 'Caminhar 10 minutos depois do almoço e do jantar, todos os dias. Pesar uma vez na semana.', 140], [3, 4, 'Ritmo', 'Caminhar 30 minutos por dia, ou bicicleta / hidroginástica. Levantar 3 a 5 minutos a cada hora de trabalho.', 150], [5, 8, 'Força', '150 minutos de exercício aeróbico mais 2 sessões de musculação leve por semana.', 180], [9, 12, 'Consolidação', '150 a 200 minutos de aeróbico e 3 sessões de musculação por semana.', 200]];
function planoInfo() {
  const pl = DB.getRec('plano'); if (!pl) return null;
  const sem = Math.min(12, Math.floor((Date.now() - tsOf(pl.inicio)) / (7 * DAY)) + 1), fase = FASES.find(f => sem >= f[0] && sem <= f[1]) || FASES[3];
  const ws = tsOf(pl.inicio) + (sem - 1) * 7 * DAY, we = ws + 7 * DAY, inW = r => r.t >= ws && r.t < we;
  const ex = DB.list('hab').filter(inW).reduce((s, r) => s + (r.exer || 0), 0), mus = DB.list('hab').filter(r => inW(r) && /Muscula/.test(r.tipo || '')).length;
  const pesou = DB.list('peso').some(r => inW(r) && r.peso != null), cint = [...DB.list('peso'), ...DB.list('bio')].some(r => r.cintura != null && r.t >= Date.now() - 15 * DAY), pa = DB.list('pa').filter(inW).length;
  const pw = bodyLast('peso');
  return { pl, sem, fase, ex, mus, pesou, cint, pa, pw, perdido: pw && pl.pesoInicial ? pl.pesoInicial - pw.peso : null };
}
function planoResumo() {
  const i = planoInfo(); if (!i) return '<p class="hint">Comece o plano de 12 semanas em Plano e escores.</p>';
  return `<p><b>Semana ${i.sem} de 12 · ${i.fase[2]}</b></p><p class="small">${i.fase[3]}</p><p class="small mut">Exercício nesta semana: ${i.ex} de ${i.fase[4]} min${i.perdido != null ? ` · ${i.perdido >= 0 ? 'perdeu' : 'ganhou'} ${nf(Math.abs(i.perdido), 1)} kg desde o início` : ''}</p>`;
}
function preventInputs() {
  const p = P(), a = age(), o = indicators(), sc = DB.getRec('escores') || {}, miss = [], warn = [], L = PREVENT_LIMITS;
  const pa = since(of('pa'), 30), sbp = pa.length ? avg(pa.map(r => r.s)) : of('pa')[0]?.s;
  const tc = exLast('Colesterol total'), hdl = exLast('HDL'), cr = exLast('Creatinina'), meds = DB.list('med').filter(m => m.ativo !== false);
  const statin = sc.statin ?? (meds.some(m => /statina|rosuva|atorva|sinva|prava|pitava|lova/i.test(m.nome)) ? true : null);
  const bpTx = sc.bpTx ?? ((p.conds || []).includes('Hipertensão') ? null : null);
  if (a == null) miss.push('data de nascimento'); if (!sbp) miss.push('pressão'); if (!tc) miss.push('colesterol total'); if (!hdl) miss.push('HDL'); if (!cr) miss.push('creatinina'); if (!o.imc) miss.push('peso e altura'); if (bpTx == null) miss.push('se toma remédio para pressão'); if (statin == null) miss.push('se toma estatina');
  if (miss.length) return { miss, warn };
  const egfr = egfrCkdEpi(cr.v, a, p.sexo), v = { age: a, sex: p.sexo === 'F' ? 'F' : 'M', sbp, bpTx, tc: tc.v, hdl: hdl.v, statin, dm: (p.conds || []).includes('Diabetes tipo 2'), smoking: p.fumo === 'atual', egfr, bmi: o.imc };
  for (const [k, n, val] of [['age', 'idade', a], ['sbp', 'pressão', sbp], ['tc', 'colesterol total', tc.v], ['hdl', 'HDL', hdl.v], ['bmi', 'IMC', o.imc], ['egfr', 'função renal', egfr]]) if (val < L[k][0] || val > L[k][1]) warn.push(`${n} (${nf(val, 1)}) fora da faixa validada (${L[k][0]} a ${L[k][1]}): o resultado é menos confiável.`);
  return { miss, warn, v, desc: `${a} anos, pressão ${nf(sbp)}${pa.length > 1 ? ' (média de 30 dias)' : ''}, colesterol ${nf(tc.v)}, HDL ${nf(hdl.v)}, função renal (eGFR) ${egfr} calculada da creatinina ${nf(cr.v, 2)}, IMC ${nf(o.imc, 1)}${v.dm ? ', diabetes' : ''}${v.smoking ? ', fumante' : ''}${bpTx ? ', em tratamento para pressão' : ''}${statin ? ', usa estatina' : ''}` };
}
function rPlano() {
  const i = planoInfo(), p = P(), pw = bodyLast('peso');
  if (!i) $('#planoCard').innerHTML = `<h2>Plano de 12 semanas</h2><p class="hint" style="margin:8px 0 14px">Exercício em degraus de baixo impacto, pesagem semanal e metas intermediárias. Primeiro marco: perder 5 a 10% do peso, que já melhora bastante a insulina e o HDL.</p><div class="row"><div><label for="pl_i">Início</label><input id="pl_i" type="date" value="${ymd(Date.now())}"></div><div><label for="pl_p">Peso inicial (kg)</label><input id="pl_p" inputmode="decimal" value="${pw ? String(pw.peso).replace('.', ',') : ''}"></div><div><label for="pl_m">Primeiro marco (kg)</label><input id="pl_m" inputmode="decimal" value="${pw ? String(Math.round(pw.peso * .92)).replace('.', ',') : ''}"></div></div><div class="acts"><button class="btn" id="plGo">Começar o plano</button></div>`;
  else {
    const ck = (ok, t) => `<div>${ok ? pill(['Feito', 'ok']) : pill(['A fazer', 'mut'])}<span class="grow">${t}</span></div>`, marco = i.pl.marco, meta = p.metaPeso;
    const prog = i.pw && marco && i.pl.pesoInicial > marco ? Math.max(0, Math.min(1, (i.pl.pesoInicial - i.pw.peso) / (i.pl.pesoInicial - marco))) : null;
    $('#planoCard').innerHTML = `<div class="chead"><h2>Semana ${i.sem} de 12 · ${i.fase[2]}</h2><button class="link" id="plReset">Recomeçar</button></div><p>${i.fase[3]}</p>
    ${prog != null ? `<div style="margin:14px 0"><div style="display:flex;justify-content:space-between" class="small"><span>${nf(i.pl.pesoInicial, 1)} kg</span><span>Marco: ${nf(marco, 1)} kg${meta ? ' · meta final ' + nf(meta, 1) + ' kg' : ''}</span></div><div style="height:12px;background:var(--pri2);border-radius:9px;margin-top:4px"><div style="height:100%;width:${prog * 100}%;background:var(--ok);border-radius:9px"></div></div><p class="small mut">Atual: ${nf(i.pw.peso, 1)} kg (${i.perdido >= 0 ? '−' : '+'}${nf(Math.abs(i.perdido), 1)} kg)</p></div>` : ''}
    <h3 style="margin:14px 0 4px">Checklist da semana</h3><div class="list">${ck(i.ex >= i.fase[4], `Exercício: ${i.ex} de ${i.fase[4]} minutos (registre em Hábitos do dia)`)}${i.sem >= 5 ? ck(i.mus >= (i.sem >= 9 ? 3 : 2), `Musculação: ${i.mus} de ${i.sem >= 9 ? 3 : 2} sessões`) : ''}${ck(i.pesou, 'Pesar uma vez nesta semana')}${ck(i.cint, 'Medir a cintura (a cada 15 dias)')}${ck(i.pa >= 7, `Pressão: ${i.pa} de 7 medidas nesta semana`)}</div>
    <h3 style="margin:16px 0 4px">Fases</h3><div class="list">${FASES.map(f => `<div><span class="num" style="width:6em">Sem. ${f[0]}–${f[1]}</span><div class="grow"><b>${f[2]}</b><br><span class="small mut">${f[3]}</span></div>${i.sem >= f[0] && i.sem <= f[1] ? pill(['Agora', 'ok']) : ''}</div>`).join('')}</div>
    <p class="hint" style="margin-top:12px">Com IMC acima de 35, prefira exercícios que poupam os joelhos. Antes de intensificar, confirme com o médico.</p>`;
    $('#plReset').onclick = async () => { if (await ask('Recomeçar o plano', 'O plano atual será encerrado e você poderá começar outro.', 'Recomeçar')) DB.remove('plano'); };
  }
  $('#plGo') && ($('#plGo').onclick = async () => { const pi = num($('#pl_p').value), mc = num($('#pl_m').value); await DB.save({ id: 'plano', kind: 'plano', inicio: $('#pl_i').value || ymd(Date.now()), pesoInicial: pi, marco: mc, t: Date.now() }); toast('Plano iniciado'); });
  // PREVENT
  { const pr = preventInputs(), lim = PREVENT_LIMITS, pct = v => nf(v * 100, 1) + '%';
    let body;
    if (pr.miss.length) body = `<p class="small">Faltam dados para calcular: <b>${pr.miss.join(', ')}</b>.</p>`;
    else { const r = prevent(pr.v), t = r.total_cvd, cat = t >= .2 ? ['Alto', 'bad'] : t >= .075 ? ['Intermediário', 'warn'] : t >= .05 ? ['Limítrofe', 'mut'] : ['Baixo', 'ok'];
      body = `<div style="display:flex;align-items:baseline;gap:10px;margin:10px 0;flex-wrap:wrap"><span class="num" style="font-size:2.2rem;font-weight:650">${pct(t)}</span><span>de risco cardiovascular em 10 anos</span>${pill(cat)}</div>
      <table><tr><td>Doença aterosclerótica (infarto e AVC)</td><td class="r num">${pct(r.ascvd)}</td></tr><tr><td>Insuficiência cardíaca</td><td class="r num">${pct(r.heart_failure)}</td></tr><tr><td>Doença coronariana</td><td class="r num">${pct(r.chd)}</td></tr><tr><td>AVC</td><td class="r num">${pct(r.stroke)}</td></tr></table>
      <p class="small mut" style="margin-top:8px">Usado: ${pr.desc}.</p>${pr.warn.length ? `<div class="alert" style="margin-top:8px">${pr.warn.join(' ')}</div>` : ''}`; }
    $('#prevCard').innerHTML = `<h2>PREVENT · risco cardiovascular em 10 anos</h2>${body}<form id="fprev" class="row" style="margin-top:10px"><div><label for="pv_tx">Toma remédio para pressão?</label><select id="pv_tx"><option value="">—</option><option value="1">Sim</option><option value="0">Não</option></select></div><div><label for="pv_st">Toma estatina (remédio para colesterol)?</label><select id="pv_st"><option value="">—</option><option value="1">Sim</option><option value="0">Não</option></select></div></form><p class="hint" style="margin-top:8px">Equações PREVENT da American Heart Association (2023), para 30 a 79 anos sem doença cardiovascular. Categorias: abaixo de 5% baixo; 5 a 7,4% limítrofe; 7,5 a 19,9% intermediário; 20% ou mais alto. Converse com o médico antes de qualquer decisão.</p>`;
    const sc0 = DB.getRec('escores') || {}; if (sc0.bpTx != null) $('#pv_tx').value = sc0.bpTx ? '1' : '0'; if (sc0.statin != null) $('#pv_st').value = sc0.statin ? '1' : '0';
    $$('#fprev select').forEach(x => x.onchange = async () => { const r0 = DB.getRec('escores') || { id: 'escores', kind: 'escores' }; await DB.save({ ...r0, id: 'escores', kind: 'escores', bpTx: $('#pv_tx').value === '' ? null : $('#pv_tx').value === '1', statin: $('#pv_st').value === '' ? null : $('#pv_st').value === '1', t: Date.now() }); });
  }
  // escores
  const sc = DB.getRec('escores') || {}, fa = { ...(sc.find || {}) }, sb = { ...(sc.stop || {}) }, o = indicators(), a = age();
  if (a != null) fa.idade = a < 45 ? 0 : a < 55 ? 2 : a < 65 ? 3 : 4;
  if (o.imc) fa.imc = o.imc < 25 ? 0 : o.imc <= 30 ? 1 : 3;
  const pc = bodyLast('cintura'); if (pc) { const [l1, l2] = p.sexo === 'F' ? [80, 88] : [94, 102]; fa.cintura = pc.cintura < l1 ? 0 : pc.cintura <= l2 ? 3 : 4; }
  if (fa.fam == null && (p.fam || []).includes('Diabetes')) fa.fam = 5;
  if (fa.glic == null && (exLast('Glicose')?.v >= 100 || (p.conds || []).some(c => /diabetes/i.test(c)))) fa.glic = 5;
  if (p.sexo) sb.g = p.sexo !== 'F'; if (o.imc) sb.b = o.imc > 35; if (a != null) sb.a = a > 50; const pn = bodyLast('pescoco'); if (pn) sb.n = pn.pescoco > 40;
  if (sb.s == null && p.ronco) sb.s = /Ronco|Apneia/.test(p.ronco); if (sb.p == null && (p.conds || []).includes('Hipertensão')) sb.p = true;
  const F = findrisc(fa), SB = stopbang(sb), auto = ['idade', 'imc', 'cintura'];
  $('#findCard').innerHTML = `<h2>FINDRISC · risco de diabetes em 10 anos</h2><div style="display:flex;align-items:baseline;gap:10px;margin:10px 0"><span class="num" style="font-size:2.2rem;font-weight:650">${F.pts}</span><span>pontos</span>${pill([F.lvl[0], F.lvl[2]])}</div><p class="small">Risco estimado: <b>${F.lvl[1]}</b> pessoas com essa pontuação desenvolvem diabetes em 10 anos.${F.miss.length ? ' Responda as perguntas abaixo para completar.' : ''}</p>
  <form class="f" id="ffind" style="margin-top:12px;gap:10px">${FINDRISC_Q.map(q => `<div><label for="fq_${q.k}">${q.t}${auto.includes(q.k) && fa[q.k] != null ? ' · calculado dos seus dados' : ''}</label><select id="fq_${q.k}" name="${q.k}" ${auto.includes(q.k) && fa[q.k] != null ? 'disabled' : ''}><option value="">Responder…</option>${q.o.map(([t, v]) => `<option value="${v}" ${fa[q.k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`).join('')}</form><p class="hint" style="margin-top:8px">Lindström e Tuomilehto, 2003. Usado pela Sociedade Brasileira de Diabetes para rastreamento.</p>`;
  $('#stopCard').innerHTML = `<h2>STOP-Bang · apneia do sono</h2><div style="display:flex;align-items:baseline;gap:10px;margin:10px 0"><span class="num" style="font-size:2.2rem;font-weight:650">${SB.pts}</span><span>de 8</span>${pill(['Risco ' + SB.lvl[0].toLowerCase(), SB.lvl[1]])}</div><p class="small">${SB.pts >= 3 ? 'Vale conversar com o médico sobre polissonografia (exame do sono).' : 'Risco baixo pelas respostas atuais.'}</p>
  <form id="fstop" class="list" style="margin-top:8px">${STOPBANG_Q.map(q => `<div><span class="grow small">${q.t}</span><select name="${q.k}" aria-label="${esc(q.t)}" style="width:auto;min-width:6.5em"><option value="">—</option><option value="1" ${sb[q.k] === true ? 'selected' : ''}>Sim</option><option value="0" ${sb[q.k] === false ? 'selected' : ''}>Não</option></select></div>`).join('')}</form><p class="hint" style="margin-top:8px">Chung e colaboradores, 2008.</p>`;
  const saveSc = async () => { const f = {}, s = {}; $$('#ffind select:not([disabled])').forEach(x => { if (x.value !== '') f[x.name] = +x.value; }); $$('#fstop select').forEach(x => { if (x.value !== '') s[x.name] = x.value === '1'; }); await DB.save({ id: 'escores', kind: 'escores', find: f, stop: s, t: Date.now() }); };
  $$('#ffind select,#fstop select').forEach(x => x.onchange = saveSc);
}

/* ---------------- resumo / assistente / relatório ---------------- */
function summary() {
  const p = P(), d30 = k => since(of(k), 30), pa = d30('pa'), gl = d30('glic'), hb = d30('hab'), L = [], o = indicators();
  L.push(`${p.sexo === 'F' ? 'Mulher' : 'Homem'}, ${age() ?? '?'} anos, altura ${p.altura || '?'} cm${p.sangue ? ', tipo sanguíneo ' + p.sangue : ''}. Tabagismo: ${({ nunca: 'nunca fumou', ex: 'ex-fumante', atual: 'fuma' })[p.fumo] || '?'}. Álcool: ${p.alcool || '?'}. Atividade: ${p.ativ || '?'}. Sono: ${p.sonoHab || '?'} h. Trabalho: ${p.trab || '?'}. Ronco: ${p.ronco || '?'}.`);
  L.push(`Condições: ${(p.conds || []).join(', ') || 'nenhuma marcada'}. Família: ${(p.fam || []).join(', ') || 'nada marcado'}.${p.alergias ? ' Alergias: ' + p.alergias + '.' : ''}${p.cond ? ' Observações: ' + p.cond : ''}`);
  if (pa.length) L.push(`Pressão (30 dias, ${pa.length} medidas): média ${nf(avg(pa.map(r => r.s)))}/${nf(avg(pa.map(r => r.d)))}, maior ${Math.max(...pa.map(r => r.s))}/${Math.max(...pa.map(r => r.d))}.`);
  const w = [...DB.list('peso'), ...DB.list('bio')].filter(r => r.peso != null).sort((a, b) => b.t - a.t);
  if (w.length) L.push(`Peso: ${w[0].peso} kg em ${fmtD(w[0].t)}; primeiro registro ${w[w.length - 1].peso} kg em ${fmtD(w[w.length - 1].t)}. Meta ${p.metaPeso || '?'} kg.`);
  for (const [f, n, u] of [['cintura', 'Cintura', 'cm'], ['quadril', 'Quadril', 'cm'], ['pescoco', 'Pescoço', 'cm'], ['gordura', 'Gordura corporal', '%'], ['musculo', 'Massa muscular', 'kg'], ['visceral', 'Gordura visceral', '']]) { const r = bodyLast(f); if (r) L.push(`${n}: ${r[f]} ${u} (${fmtD(r.t)}).`); }
  const ind = [o.imc && 'IMC ' + nf(o.imc, 1), o.rcest && 'cintura/altura ' + nf(o.rcest, 2), o.homa && 'HOMA-IR ' + nf(o.homa.v, 1), o.tghdl && 'TG/HDL ' + nf(o.tghdl.v, 1), o.naohdl && 'não-HDL ' + nf(o.naohdl.v)].filter(Boolean);
  if (ind.length) L.push('Indicadores: ' + ind.join(', ') + `. Síndrome metabólica: ${o.sm.filter(x => x[2] === true).length} de 5 critérios (${o.sm.filter(x => x[2] === null).length} sem dado).`);
  if (gl.length) L.push(`Glicose em casa: jejum ${gl.filter(r => r.mom === 'jejum').map(r => r.v).join(', ') || '—'}; pós-refeição ${gl.filter(r => r.mom === 'pos').map(r => r.v).join(', ') || '—'}.`);
  if (hb.length) L.push(`Hábitos (${hb.length} dias): exercício ${hb.reduce((s, r) => s + (r.exer || 0), 0)} min no total, sono médio ${nf(avg(hb.filter(r => r.sono != null).map(r => r.sono)), 1)} h, álcool ${hb.reduce((s, r) => s + (r.alcool || 0), 0)} doses.`);
  const ex = Object.entries(exGroups()).map(([n, a]) => `${n}: ${a[0].v} ${a[0].un || ''} (${fmtD(a[0].t)})${a[1] ? ` antes ${a[1].v} (${fmtD(a[1].t)})` : ''}${a[0].ref ? ' ref ' + a[0].ref : ''}`); if (ex.length) L.push('Exames: ' + ex.join('; ') + '.');
  const md = activeMeds(); if (md.length) L.push('Remédios em uso: ' + md.map(m => `${m.nome} ${m.concentracao || ''} ${m.dose || ''} ${(m.horarios || []).join('/')}`).join('; ') + (adherence() != null ? ` (adesão 7 dias ${Math.round(adherence() * 100)}%)` : '') + '.');
  { const pr = preventInputs(); if (!pr.miss.length) { const r = prevent(pr.v); L.push(`PREVENT (AHA): risco cardiovascular em 10 anos ${nf(r.total_cvd * 100, 1)}% (aterosclerótico ${nf(r.ascvd * 100, 1)}%, insuficiência cardíaca ${nf(r.heart_failure * 100, 1)}%).`); } }
  const nt = since(of('nota'), 30).slice(0, 6); if (nt.length) L.push('Notas: ' + nt.map(r => `${fmtD(r.t)} ${r.cat}: ${String(r.txt).slice(0, 140)}`).join(' | '));
  return L.join('\n');
}
async function rAssist() { const ok = await AI.aiReady(), st = await AI.aiStatus(); $('#aiGo').disabled = !ok; $('#aiInfo').innerHTML = ok ? `Só o resumo numérico é enviado (${(st.anthropic && st.horde ? st.prefer : st.anthropic ? 'anthropic' : 'horde') === 'horde' ? 'à AI Horde, processado por voluntários' : 'à Anthropic'}), sem seu nome. A análise é educativa e não substitui a consulta.` : 'Configure a chave da IA em <a href="#config">Configurações</a> para usar o Assistente. Sem ela, use "Copiar resumo" e cole numa conversa com o Claude.'; }
$('#aiGo').onclick = async () => { const b = $('#aiGo'); b.disabled = true; $('#aiOut').textContent = 'Analisando…'; try { $('#aiOut').textContent = await AI.analyze(summary(), st => $('#aiOut').textContent = waitTxt(st)); } catch (e) { $('#aiOut').textContent = e.message; } finally { b.disabled = false; } };
$('#aiCopy').onclick = async () => { try { await navigator.clipboard.writeText(summary()); toast('Resumo copiado'); } catch { toast('Não foi possível copiar'); } };
$('#pfCopy').onclick = $('#aiCopy').onclick;
function rReport() {
  const p = P(), o = indicators(), by = exGroups(), pa = since(of('pa'), 30), md = activeMeds();
  const tr = (a, b) => `<tr><td>${a}</td><td class="r">${b}</td></tr>`;
  $('#report').innerHTML = `<div class="card f"><div><h2>${esc(p.nome || 'Paciente')} · ${p.sexo === 'F' ? 'feminino' : 'masculino'}, ${age() ?? '?'} anos</h2><p class="small mut">Relatório gerado em ${fmtDT(Date.now())} pela Caderneta de saúde${p.sangue ? ' · tipo sanguíneo ' + esc(p.sangue) : ''}${p.alergias ? ' · alergias: ' + esc(p.alergias) : ''}</p></div>
  <div class="grid2"><div><h3>Medidas e indicadores</h3><table>${tr('Altura', p.altura ? p.altura + ' cm' : '—')}${tr('Peso', bodyLast('peso') ? nf(bodyLast('peso').peso, 1) + ' kg' : '—')}${tr('IMC', o.imc ? nf(o.imc, 1) + ' ' + pill(clsIMC(o.imc)) : '—')}${tr('Cintura', bodyLast('cintura') ? nf(bodyLast('cintura').cintura, 1) + ' cm' : '—')}${tr('Cintura ÷ altura', o.rcest ? nf(o.rcest, 2) : '—')}${tr('Gordura corporal', bodyLast('gordura') ? nf(bodyLast('gordura').gordura, 1) + '%' : '—')}${tr('HOMA-IR', o.homa ? nf(o.homa.v, 1) : '—')}${tr('TG ÷ HDL', o.tghdl ? nf(o.tghdl.v, 1) : '—')}${tr('Síndrome metabólica', o.sm.filter(x => x[2] === true).length + ' de 5 critérios')}${(() => { const pr = preventInputs(); if (pr.miss.length) return ''; const r = prevent(pr.v); return tr('PREVENT, risco CV 10 anos', nf(r.total_cvd * 100, 1) + '%'); })()}</table></div>
  <div><h3>Pressão arterial (30 dias)</h3>${pa.length ? `<table>${tr('Medidas', pa.length)}${tr('Média', nf(avg(pa.map(r => r.s))) + '/' + nf(avg(pa.map(r => r.d))) + ' mmHg')}${tr('Maior', Math.max(...pa.map(r => r.s)) + '/' + Math.max(...pa.map(r => r.d)))}${tr('Menor', Math.min(...pa.map(r => r.s)) + '/' + Math.min(...pa.map(r => r.d)))}</table>` : '<p class="mut">Sem medidas no período.</p>'}
  <h3 style="margin-top:14px">Remédios em uso</h3>${md.length ? `<table>${md.map(m => tr(`${esc(m.nome)} ${esc(m.concentracao || '')}`, `${esc(m.dose || '')} · ${esc((m.horarios || []).join(', '))}`)).join('')}</table>` : '<p class="mut">Nenhum cadastrado.</p>'}</div></div>
  <div><h3>Condições e histórico</h3><p>${esc((p.conds || []).join(', ') || 'Nenhuma condição marcada')}. Família: ${esc((p.fam || []).join(', ') || 'nada marcado')}. Tabagismo: ${esc(({ nunca: 'nunca fumou', ex: 'ex-fumante', atual: 'fuma' })[p.fumo] || '—')}. Atividade: ${esc(p.ativ || '—')}. Ronco: ${esc(p.ronco || '—')}.</p></div>
  <div class="scroll"><h3>Exames (último e anterior)</h3><table><thead><tr><th>Exame</th><th>Último</th><th>Anterior</th><th>Referência</th></tr></thead><tbody>${Object.keys(by).sort((a, b) => a.localeCompare(b, 'pt')).map(n => { const [a, b] = by[n]; return `<tr><td>${esc(n)}</td><td class="num">${nf(a.v, dg(a.v))} ${esc(a.un || '')} <span class="small mut">${fmtD(a.t)}</span></td><td class="num">${b ? nf(b.v, dg(b.v)) + ' <span class="small mut">' + fmtD(b.t) + '</span>' : '—'}</td><td>${esc(a.ref || '')} ${refRead(a) ? pill(refRead(a)) : ''}</td></tr>`; }).join('') || '<tr><td colspan="4" class="mut">Sem exames.</td></tr>'}</tbody></table></div>
  ${p.cond ? `<div><h3>Observações</h3><p>${esc(p.cond)}</p></div>` : ''}</div>`;
}
$('#repPrint').onclick = () => print();

/* ---------------- perfil ---------------- */
const PNUM = ['altura', 'metaPeso', 'metaCint', 'metaExer', 'sonoHab'];
$('#ckCond').innerHTML = COND.map(x => `<label style="display:flex;gap:8px;align-items:center;color:var(--ink);margin:0;min-height:36px"><input type="checkbox" class="chk" name="conds" value="${esc(x)}">${esc(x)}</label>`).join('');
$('#ckFam').innerHTML = FAM.map(x => `<label style="display:flex;gap:8px;align-items:center;color:var(--ink);margin:0;min-height:36px"><input type="checkbox" class="chk" name="fam" value="${esc(x)}">${esc(x)}</label>`).join('');
let pfFilled = false;
function rPerfil() {
  const p = P(), o = indicators(), a = age(), pw = bodyLast('peso'), k = (l, v, s) => `<div class="card kpi"><div class="l">${l}</div><div class="v num">${v}</div><div class="s">${s || ''}</div></div>`;
  $('#pfSum').innerHTML = k('Idade', a != null ? a + ' anos' : '—', p.nasc ? 'nascido em ' + fmtD(tsOf(p.nasc)) : 'informe o nascimento') + k('IMC', o.imc ? nf(o.imc, 1) : '—', o.imc ? pill(clsIMC(o.imc)) : 'precisa de peso e altura') + k('Cintura ÷ altura', o.rcest ? nf(o.rcest, 2) : '—', o.rcest ? (o.rcest >= .5 ? pill(['Acima de 0,50', 'warn']) : pill(['Adequada', 'ok'])) : '') + k('Peso atual', pw ? nf(pw.peso, 1) + ' kg' : '—', pw ? fmtD(pw.t) : '');
  if (pfFilled || document.activeElement?.closest?.('#fp')) return; pfFilled = true;
  const f = $('#fp'); f.reset(); for (const el of f.elements) { if (!el.name) continue; if (el.type === 'checkbox') el.checked = (p[el.name] || []).includes(el.value); else if (p[el.name] != null) el.value = p[el.name]; }
  if (!p.sexo) $('#pf_sx').value = 'M';
}
$('#fp').addEventListener('submit', async e => { e.preventDefault(); const fd = new FormData(e.target), o = { ...P(), id: 'perfil', kind: 'perfil' };
  for (const [k, v] of fd.entries()) { if (k === 'conds' || k === 'fam') continue; o[k] = PNUM.includes(k) ? num(v) : v.trim(); } o.conds = fd.getAll('conds'); o.fam = fd.getAll('fam'); o.t = o.t || Date.now();
  await DB.save(o); pfFilled = false; toast('Perfil salvo'); });

/* ---------------- configurações ---------------- */
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#cfgInstall').hidden = false; });
$('#installBtn').onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#cfgInstall').hidden = true; };
async function rConfig() {
  const has = DB.hasPassword();
  $('#pwState').textContent = has ? 'Senha ativa: registros e anexos estão criptografados (AES-256) neste aparelho e nas cópias.' : 'Sem senha. Quem tiver acesso a este aparelho pode ver os registros.';
  $('#pwCurW').hidden = !has; $('#pwGo').textContent = has ? 'Trocar senha' : 'Definir senha'; $('#pwDel').hidden = !has;
  $('#alMin').value = String(DB.getCfg('autolock', 15)); $('#bkDays').value = String(DB.getCfg('bkDays', 7));
  $('#thm').value = DB.getCfg('theme', ''); $('#fnt').value = DB.getCfg('font', '');
  $('#aiModel').innerHTML = AI.MODELS.map(([v, t]) => `<option value="${v}">${t}</option>`).join(''); $('#aiModel').value = DB.getCfg('aiModel', AI.MODELS[0][0]);
  const ast = await AI.aiStatus(); $('#aiKey').placeholder = ast.anthropic ? 'Chave salva (digite para trocar)' : 'sk-ant-…';
  $('#aiNow').innerHTML = (ast.anthropic ? pill(['Anthropic ativa', 'ok']) : pill(['Anthropic desligada', 'mut'])) + ' ' + (ast.horde ? pill(['AI Horde ativa', 'ok']) : pill(['AI Horde desligada', 'mut'])) + (ast.text ? '' : ' <span class="mut">· sem IA: leitura automática só dos PDFs do laboratório</span>');
  $('#aiPrefW').hidden = !(ast.anthropic && ast.horde); $('#aiPrefer').value = DB.getCfg('aiPrefer', 'anthropic');
  if (!document.activeElement?.closest?.('details')) { $('#hoOn').checked = !!DB.getCfg('hordeOn', false); const hm = DB.getCfg('hordeModel', ''); if (hm && ![...$('#hoModel').options].some(o => o.value === hm)) $('#hoModel').insertAdjacentHTML('beforeend', `<option value="${esc(hm)}">${esc(hm)}</option>`); $('#hoModel').value = hm; $('#hoKey').placeholder = (await DB.getSecret('hordeKey')) ? 'Chave salva (digite para trocar)' : 'anônimo (0000000000)'; }
  const lb = DB.getCfg('lastBackup'); $('#bkInfo').textContent = lb ? 'Última cópia: ' + fmtDT(lb) : 'Nenhuma cópia feita ainda.';
  const st = await DB.storageInfo();
  $('#stInfo').innerHTML = `${st.nRecs} registros e ${st.nFiles} anexos (${bytes(st.fbytes)}). Espaço usado pelo app: ${bytes(st.usage)}${st.quota ? ' de ' + bytes(st.quota) + ' disponíveis' : ''}.<br>${st.persisted ? pill(['Protegido contra limpeza automática', 'ok']) : pill(['O navegador pode limpar os dados se faltar espaço', 'warn'])}`;
  $('#stPersist').hidden = st.persisted || N.isNative; const ai = await N.appInfo(); $('#ver').textContent = 'versão ' + VERSION + (ai ? ` · app Android ${ai.version} (${ai.build})` : ' · web'); await rRem(); showUpd();
}
$('#pwF').addEventListener('submit', async e => { e.preventDefault(); const n1 = $('#pwN1').value, n2 = $('#pwN2').value, er = $('#pwErr'); er.textContent = '';
  if (n1.length < 6) return er.textContent = 'Use pelo menos 6 caracteres.'; if (n1 !== n2) return er.textContent = 'As senhas não conferem.';
  $('#pwGo').disabled = true; $('#pwGo').textContent = 'Criptografando…';
  try { if (!await DB.setPassword(n1, $('#pwCur').value)) er.textContent = 'Senha atual incorreta.'; else { e.target.reset(); toast('Senha definida. Guarde-a: não pode ser recuperada.'); bump(); } }
  catch (x) { console.error(x); er.textContent = 'Não foi possível salvar a senha.'; } finally { $('#pwGo').disabled = false; render(); } });
$('#pwDel').onclick = async () => { const er = $('#pwErr'); if (!await DB.verify($('#pwCur').value)) return er.textContent = 'Digite a senha atual para remover.'; await DB.setPassword('', $('#pwCur').value); $('#pwF').reset(); er.textContent = ''; toast('Senha removida'); render(); };
$('#alMin').onchange = e => { DB.setCfg('autolock', +e.target.value); bump(); };
$('#bkDays').onchange = e => DB.setCfg('bkDays', +e.target.value);
function applyLook() { const t = DB.getCfg('theme', ''), f = DB.getCfg('font', ''); if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; if (f) document.documentElement.dataset.font = f; else delete document.documentElement.dataset.font; }
$('#thm').onchange = async e => { await DB.setCfg('theme', e.target.value); applyLook(); render(); };
$('#fnt').onchange = async e => { await DB.setCfg('font', e.target.value); applyLook(); render(); };
$('#aiSave').onclick = async () => { const k = $('#aiKey').value.trim(), m = $('#aiMsg'); await DB.setCfg('aiModel', $('#aiModel').value); if (k) await DB.setSecret('apiKey', k);
  m.textContent = 'Testando…'; try { await AI.testKey(); m.innerHTML = pill(['IA funcionando', 'ok']); $('#aiKey').value = ''; } catch (e) { m.textContent = e.message; } render(); };
$('#aiDel').onclick = async () => { await DB.setSecret('apiKey', null); $('#aiMsg').textContent = 'Chave removida.'; render(); };
$('#aiPrefer').onchange = e => DB.setCfg('aiPrefer', e.target.value);
$('#hoOn').onchange = async e => { await DB.setCfg('hordeOn', e.target.checked); render(); };
$('#hoList').onclick = async () => { const m = $('#hoMsg'); m.textContent = 'Buscando modelos…'; try { const ms = await AI.hordeModels(), cur = DB.getCfg('hordeModel', ''); $('#hoModel').innerHTML = '<option value="">Automático (modelos de 8B ou mais)</option>' + ms.slice(0, 40).map(x => `<option value="${esc(x.name)}">${esc(x.name.split('/').pop())} · ${x.workers} voluntário${x.workers > 1 ? 's' : ''}${AI.sizeOf(x.name) && AI.sizeOf(x.name) < 8 ? ' · pequeno' : ''}</option>`).join(''); $('#hoModel').value = cur; m.textContent = ms.length + ' modelos disponíveis agora.'; } catch (e) { m.textContent = e.message; } };
$('#hoModel').onchange = e => DB.setCfg('hordeModel', e.target.value);
$('#hoSave').onclick = async () => { const m = $('#hoMsg'), k = $('#hoKey').value.trim(); if (k) await DB.setSecret('hordeKey', k); await DB.setCfg('hordeOn', true); $('#hoOn').checked = true; $('#hoKey').value = '';
  m.textContent = 'Testando (a fila pode levar alguns minutos)…';
  try { if (k) { const u = await AI.hordeUser(); m.textContent = `Chave de ${u.username || 'usuário'} reconhecida. Testando geração…`; } await AI.testHorde(st => m.textContent = waitTxt(st)); m.innerHTML = pill(['AI Horde funcionando', 'ok']); } catch (e) { m.textContent = e.message; } render(); };
/* aviso de nova versão do app Android */
async function checkUpdate(force) {
  if (!N.isNative) return; const last = DB.getCfg('updChecked', 0); if (!force && Date.now() - last < 12 * 3600e3 && DB.getCfg('updLatest')) return showUpd();
  try { const r = await fetch('https://api.github.com/repos/Capi-Linux/caderneta-saude/releases/latest', { headers: { Accept: 'application/vnd.github+json' } }); if (!r.ok) return; const j = await r.json(); await DB.setCfg('updLatest', String(j.tag_name || '').replace(/^v/, '')); await DB.setCfg('updChecked', Date.now()); } catch { }
  showUpd();
}
let appVer = null;
const verNum = v => String(v || '').split('.').map(n => +n || 0).reduce((a, n) => a * 10000 + n, 0);
async function showUpd() { if (!N.isNative) return; appVer = appVer || (await N.appInfo())?.version; const lt = DB.getCfg('updLatest'); const has = lt && appVer && verNum(lt) > verNum(appVer);
  $('#updInfo').innerHTML = has ? `<div class="alert info">Nova versão ${esc(lt)} disponível (você tem ${esc(appVer)}). <a href="https://github.com/Capi-Linux/caderneta-saude/releases/latest/download/Caderneta-de-saude.apk">Baixar e instalar por cima</a>; seus dados são mantidos.</div>` : appVer ? `<p class="small mut">App atualizado (${esc(appVer)}). <button class="link" id="updNow">Verificar agora</button></p>` : '';
  $('#updNow') && ($('#updNow').onclick = () => checkUpdate(true)); return has; }
$('#stPersist').onclick = async () => { const ok = await DB.askPersist(); toast(ok ? 'Dados protegidos' : 'O navegador não permitiu agora. Instale o app e tente de novo.'); render(); };
$('#stClean').onclick = async () => { const n = await DB.cleanOrphans(); toast(n ? n + ' anexos sem uso removidos' : 'Nada para limpar'); render(); };
$('#wipeBtn').onclick = async () => { if (!await ask('Apagar tudo', 'Todos os registros, fotos e PDFs deste aparelho serão apagados. Isso não pode ser desfeito.', 'Apagar tudo', true)) return; await DB.wipe(); toast('Dados apagados'); location.hash = '#painel'; };
const bkName = () => `caderneta-saude-${ymd(Date.now())}.zip`;
async function makeBackup() { const m = $('#bkMsg'); m.textContent = 'Preparando a cópia…'; const blob = await DB.exportZip((i, n) => m.textContent = `Preparando anexos ${i} de ${n}…`); m.textContent = `Cópia pronta: ${bytes(blob.size)}${DB.hasPassword() ? ', criptografada com sua senha' : ''}.`; render(); return blob; }
$('#bkShare').onclick = async () => { try { const b = await makeBackup(), r = await share(b, bkName(), 'Cópia de segurança da Caderneta de saúde'); if (r === 'downloaded') $('#bkMsg').textContent += ' Salva na pasta de downloads.'; else if (r === 'error') $('#bkMsg').textContent = 'A cópia foi criada, mas o menu de compartilhar do Android não abriu. Detalhes em Lembretes → Diagnóstico.'; } catch (e) { console.error(e); N.dlog('exportar falhou', e?.message || String(e)); $('#bkMsg').textContent = 'Erro ao criar a cópia: ' + (e.message || e); } };
$('#bkSave').onclick = async () => { try { download(await makeBackup(), bkName()); } catch (e) { $('#bkMsg').textContent = 'Erro: ' + e.message; } };
$('#bkIn').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; const m = $('#bkMsg');
  try { const bk = await DB.readBackup(f); let pw = '';
    if (bk.enc) { pw = await new Promise(res => { sheet('Senha da cópia', `<form class="f" id="bkpw"><p class="hint">Esta cópia foi criptografada. Digite a senha usada no aparelho de origem.</p><input type="password" id="bkpwi" autocomplete="off" required><div class="acts"><button class="btn">Importar</button></div></form>`); $('#bkpw').onsubmit = ev => { ev.preventDefault(); const v = $('#bkpwi').value; closeSheet(); res(v); }; $('#sheet').addEventListener('close', () => res(null), { once: true }); }); if (pw == null) return; }
    m.textContent = 'Importando…'; const r = await DB.importBackup(bk, pw, (i, n) => m.textContent = `Importando anexos ${i} de ${n}…`);
    const dups = findDups(); for (const x of dups) await DB.remove(x.id);
    pfFilled = false; m.textContent = `Pronto: ${r.added} registros novos, ${r.updated} atualizados e ${r.files} anexos adicionados${dups.length ? `; ${dups.length} exames repetidos foram unificados` : ''}.`; toast('Cópia importada');
  } catch (x) { console.error(x); m.textContent = x.message || 'Não foi possível ler o arquivo.'; }
};


/* ---------------- lembretes nativos ---------------- */
const remCfg = () => ({ meds: DB.getCfg('remMeds', true), priv: DB.getCfg('remPriv', false), paTimes: DB.getCfg('remPA', []), pesoDia: DB.getCfg('remPesoD', ''), pesoHora: DB.getCfg('remPesoH', '07:00'), bk: DB.getCfg('remBk', true) });
let schedT = null, lastSig = '';
function scheduleSoon() { if (!N.isNative || DB.S.locked) return; clearTimeout(schedT); schedT = setTimeout(doSchedule, 800); }
async function doSchedule() {
  const c = remCfg(), days = +DB.getCfg('bkDays', 7), lb = DB.getCfg('lastBackup') || Date.now();
  const meds = c.meds ? activeMeds().map(m => ({ id: m.id, nome: m.nome, concentracao: m.concentracao, dose: m.dose, obs: m.obs, horarios: m.horarios, fim: m.fim })) : [];
  let due = c.bk && days ? Math.max(Date.now() + 60e3, lb + days * DAY) : null; if (due) { const d = new Date(due); d.setHours(19, 0, 0, 0); due = d.getTime() < Date.now() ? Date.now() + 3600e3 : d.getTime(); }
  const sig = JSON.stringify([meds, c, due && ymd(due)]); if (sig === lastSig) return; lastSig = sig;
  try { const r = await N.reschedule({ meds, cfg: { paTimes: c.paTimes, pesoDia: c.pesoDia, pesoHora: c.pesoHora, backupDue: due }, privacy: c.priv }); DB.setCfg('remInfo', r); } catch (e) { console.warn('agendamento', e); lastSig = ''; }
}
DB.S.listeners.add(scheduleSoon);
async function rRem() {
  $('#remWeb').hidden = N.isNative; $('#remNat').hidden = !N.isNative; if (!N.isNative) return;
  const c = remCfg(), perm = await N.notifPermission(false), sys = await N.sysStatus(), ex = sys ? (sys.exactAlarms ? 'granted' : 'denied') : await N.exactAlarmStatus(), pend = await N.pendingCount();
  const blockedCh = (sys?.channels || []).filter(x => x.blocked).map(x => x.id);
  $('#remPerm').innerHTML = [perm === 'granted' ? pill(['Notificações permitidas', 'ok']) : pill(['Notificações bloqueadas', 'bad']), ex === 'granted' ? pill(['Alarmes exatos', 'ok']) : pill(['Alarmes podem atrasar', 'warn']), sys ? (sys.batteryUnrestricted ? pill(['Bateria sem restrições', 'ok']) : pill(['Bateria otimizada', 'warn'])) : '', blockedCh.length ? pill(['Canal bloqueado: ' + blockedCh.join(', '), 'bad']) : '', pend != null ? `<span class="mut">${pend} lembretes programados</span>` : ''].filter(Boolean).join(' ')
    + (sys?.model ? `<br><span class="mut">${esc(sys.manufacturer)} ${esc(sys.model)} · Android ${esc(sys.release)}</span>` : '');
  $('#remAllow').hidden = perm === 'granted'; $('#remExact').hidden = ex === 'granted'; $('#remBat').hidden = !!sys?.batteryUnrestricted;
  $('#remDiag').textContent = [sys ? 'sistema: ' + JSON.stringify(sys) : 'sistema: indisponível', ...N.diag].join('\n');
  const set = (id, prop, v) => { const el = $('#' + id); if (el && el !== document.activeElement) el[prop] = v; };
  set('remMeds', 'checked', c.meds); set('remPriv', 'checked', c.priv); set('remPA', 'value', (c.paTimes || []).join(', ')); set('remPesoD', 'value', String(c.pesoDia ?? '')); set('remPesoH', 'value', c.pesoHora); set('remBk', 'checked', c.bk);
}
const parseTimes = t => [...new Set([...String(t).matchAll(/(\d{1,2})(?:\s*[:hH]\s*(\d{2}))?/g)].map(m => pad(Math.min(23, +m[1])) + ':' + pad(Math.min(59, +(m[2] || 0)))))].sort();
async function saveRem() { await DB.setCfg('remMeds', $('#remMeds').checked); await DB.setCfg('remPriv', $('#remPriv').checked); await DB.setCfg('remPA', parseTimes($('#remPA').value)); await DB.setCfg('remPesoD', $('#remPesoD').value); await DB.setCfg('remPesoH', $('#remPesoH').value || '07:00'); await DB.setCfg('remBk', $('#remBk').checked); lastSig = ''; await doSchedule(); $('#remMsg').textContent = 'Lembretes atualizados.'; rRem(); }
['remMeds', 'remPriv', 'remPesoD', 'remPesoH', 'remBk'].forEach(id => $('#' + id).onchange = saveRem); $('#remPA').onchange = saveRem;
$('#remAllow').onclick = async () => { const p = await N.notifPermission(true); if (p !== 'granted') { $('#remMsg').textContent = 'O Android não liberou. Abrindo a tela de notificações do app: ative "Permitir notificações" e volte.'; await N.openNotifSettings(); } lastSig = ''; await doSchedule(); rRem(); };
$('#remSys').onclick = () => N.openNotifSettings();
$('#remBat').onclick = () => N.openBattery();
$('#remDiagCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#remDiag').textContent); toast('Diagnóstico copiado'); } catch { toast('Não foi possível copiar'); } };
$('#remExact').onclick = async () => { await N.openExactAlarmSettings(); setTimeout(rRem, 1500); };
$('#remTest').onclick = async () => { const m = $('#remMsg'); if ((await N.notifPermission(true)) !== 'granted') { m.textContent = 'As notificações estão bloqueadas no Android. Toque em "Abrir notificações do app" e ative.'; return rRem(); }
  try { await N.testNotification(); m.textContent = 'Enviei uma notificação agora e outra programada para daqui a 1 minuto. Se a primeira não apareceu, a notificação está bloqueada no Android; se só a segunda não apareceu, os alarmes estão sendo segurados (veja bateria e alarmes exatos).'; } catch (e) { m.textContent = 'Falhou: ' + (e.message || e) + '. Veja o diagnóstico abaixo.'; } rRem(); };
async function applyDose(medId, h, day, status = 'tomado') { const m = DB.getRec(medId); if (!m) return; const d = new Date(); await DB.save({ id: doseId(m, day, h), kind: 'dose', medId, nome: m.nome, dia: day, h, hReal: `${pad(d.getHours())}:${pad(d.getMinutes())}`, status, t: Date.now() }); }
async function flushPending() { const q = DB.getCfg('pendDoses', []); if (!q.length || DB.S.locked) return; for (const x of q) await applyDose(x.medId, x.h, x.day); await DB.setCfg('pendDoses', []); toast(q.length + ' dose(s) marcada(s) pela notificação'); }
async function onNotif(action, ex, n) {
  const day = ymd(Date.now()), tipo = ex.tipo === 'adiado' ? ex.orig : ex.tipo;
  if (tipo === 'dose' && action === 'tomei') { if (DB.S.locked) { await DB.setCfg('pendDoses', [...DB.getCfg('pendDoses', []), { medId: ex.medId, h: ex.h, day }]); } else { await applyDose(ex.medId, ex.h, day); toast('Dose registrada'); } return; }
  if (action === 'adiar') { await N.snooze(n, 15); toast('Lembrete adiado por 15 minutos'); return; }
  location.hash = '#' + ({ dose: 'remedios', pa: 'registrar-pa', peso: 'registrar-medidas', backup: 'config' }[tipo] || 'painel');
}
if (N.isNative) {
  N.setupNotifications(onNotif);
  N.setupApp({ onBack: () => { if (sheetOpen()) closeSheet(); else if (view !== 'painel') location.hash = '#painel'; else N.exitApp(); }, onResume: () => { lastSig = ''; render(); scheduleSoon(); } });
  setTimeout(() => checkUpdate(false), 4000);
  $('#cfgInstall').remove(); $('#getApk').remove();
}

/* ---------------- bloqueio ---------------- */
let idle = null;
function bump() { clearTimeout(idle); const min = +DB.getCfg('autolock', 15); if (DB.hasPassword() && !DB.S.locked && min) idle = setTimeout(lockNow, min * 60e3); }
['pointerdown', 'keydown'].forEach(ev => addEventListener(ev, bump, { passive: true }));
document.addEventListener('visibilitychange', () => { if (document.hidden) DB.setCfg('hiddenAt', Date.now()); else { const min = +DB.getCfg('autolock', 15), h = DB.getCfg('hiddenAt'); if (DB.hasPassword() && min && h && Date.now() - h > min * 60e3) lockNow(); } });
function lockNow() { DB.lock(); pfFilled = false; showLock(); }
function showLock() { $('#app').hidden = true; $('#lock').hidden = false; $('#lockErr').textContent = ''; $('#lockPw').value = ''; setTimeout(() => $('#lockPw').focus(), 60); }
$('#hlock').onclick = lockNow;
$('#lockF').onsubmit = async e => { e.preventDefault(); const b = e.submitter || $('#lockF button'); b.disabled = true; b.textContent = 'Verificando…';
  try { if (await DB.unlock($('#lockPw').value)) { $('#lock').hidden = true; $('#app').hidden = false; bump(); route(); DB.cleanOrphans(); flushPending(); scheduleSoon(); } else $('#lockErr').textContent = 'Senha incorreta.'; } finally { b.disabled = false; b.textContent = 'Desbloquear'; } };
$('#lockWipe').onclick = async () => { if (!await ask('Apagar este aparelho', 'Todos os dados deste aparelho serão apagados. Você poderá restaurar uma cópia de segurança depois.', 'Apagar', true)) return; await DB.wipe(); $('#lock').hidden = true; $('#app').hidden = false; location.hash = '#config'; route(); };

/* ---------------- início ---------------- */
(async () => {
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !N.isNative) navigator.serviceWorker.register('sw.js').catch(() => { });
  resetTimes();
  const st = await DB.init(); applyLook();
  if (st === 'locked') showLock(); else { route(); DB.cleanOrphans(); bump(); flushPending(); scheduleSoon(); if (N.isNative && DB.list('med').length && (await N.notifPermission(false)) === 'prompt') N.notifPermission(true).then(scheduleSoon); }
  if (DB.list().length > 0 || st === 'locked') DB.askPersist();
})();
