/* Utilitários de interface. */
import { isNative, nativeShare, dlog } from './native.js';
export const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const pad = n => String(n).padStart(2, '0');
export const DAY = 864e5;
export const ymd = ts => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const tsOf = d => new Date(d + 'T12:00').getTime();
export const nowLocal = () => { const d = new Date(); return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const fmtD = ts => { const d = new Date(ts); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
export const fmtDT = ts => { const d = new Date(ts); return `${fmtD(ts)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const nf = (v, dg = 0) => v == null || v === '' || isNaN(v) ? '—' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: dg, maximumFractionDigits: dg });
export const dg = v => Math.abs(v) >= 100 || Number.isInteger(+v) ? 0 : Math.abs(v) >= 10 ? 1 : 2;
export const num = v => v === '' || v == null ? null : (isNaN(+String(v).replace(',', '.')) ? null : +String(v).replace(',', '.'));
export const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
export const bytes = b => b > 1e9 ? nf(b / 1e9, 1) + ' GB' : b > 1e6 ? nf(b / 1e6, 1) + ' MB' : nf(b / 1e3, 0) + ' KB';
export const pill = ([t, c]) => `<span class="pill p-${c}">${esc(t)}</span>`;

export function toast(msg, undo) {
  const t = $('#toast'); $('#toastT').textContent = msg; const u = $('#toastU'); u.hidden = !undo; u.onclick = () => { t.classList.remove('on'); undo && undo(); };
  t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), undo ? 7000 : 3200);
}
/* Folha de diálogo (bottom sheet no celular, janela no computador). */
export function sheet(title, html, { wide } = {}) {
  const d = $('#sheet'); $('#sheetT').textContent = title; $('#sheetB').innerHTML = html; d.classList.toggle('wide', !!wide);
  if (!d.open) d.showModal(); return d;
}
export const sheetOpen = () => $('#sheet').open;
export function closeSheet() { const d = $('#sheet'); if (d.open) d.close(); $('#sheetB').innerHTML = ''; $('#sheetB').onclick = null; }
export function ask(title, msg, ok = 'Confirmar', danger) {
  return new Promise(res => {
    sheet(title, `<p>${esc(msg)}</p><div class="acts"><button class="btn ${danger ? 'danger' : ''}" id="askOk">${esc(ok)}</button><button id="askNo">Cancelar</button></div>`);
    $('#askOk').onclick = () => { closeSheet(); res(true); }; $('#askNo').onclick = () => { closeSheet(); res(false); };
    $('#sheet').addEventListener('close', () => res(false), { once: true });
  });
}

/* Gráfico de linhas em SVG, desenhado no tamanho real. */
export function chart(box, series, opt = {}) {
  const s = box.querySelector('svg'), W = s.clientWidth, H = s.clientHeight; if (!W) return;
  const pts = series.flatMap(x => x.pts); if (!pts.length) { s.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" class="ax" font-size="14">${esc(opt.empty || 'Sem dados no período')}</text>`; return; }
  const L = 40, R = series.some(x => x.right) ? 40 : 12, T = 12, B = 26;
  const t0 = Math.min(...pts.map(p => p.t)), t1 = Math.max(...pts.map(p => p.t)), span = Math.max(t1 - t0, DAY), X = t => L + (t - t0) / span * (W - L - R);
  const axis = (sr, band) => { const vs = sr.flatMap(x => x.pts.map(p => p.v)).concat(band || []); let lo = Math.min(...vs), hi = Math.max(...vs); const p = (hi - lo) * .15 || 5; lo = Math.floor(lo - p); hi = Math.ceil(hi + p); return { lo, hi, Y: v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B) }; };
  const lS = series.filter(x => !x.right), rS = series.filter(x => x.right), la = axis(lS.length ? lS : series, opt.band), ra = rS.length ? axis(rS) : null;
  let o = '';
  if (opt.band) { const y1 = la.Y(opt.band[1]), y0 = la.Y(opt.band[0]); o += `<rect x="${L}" y="${y1}" width="${W - L - R}" height="${Math.max(0, y0 - y1)}" class="band"/>`; }
  for (let i = 0; i <= 4; i++) { const v = la.lo + (la.hi - la.lo) * i / 4, y = la.Y(v); o += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" class="grid"/><text x="${L - 6}" y="${y + 4}" text-anchor="end" class="ax">${Math.round(v)}</text>`; if (ra) { const rv = ra.lo + (ra.hi - ra.lo) * i / 4; o += `<text x="${W - R + 6}" y="${ra.Y(rv) + 4}" class="ax">${Math.round(rv)}</text>`; } }
  (opt.lines || []).forEach(([v, c]) => { if (v < la.lo || v > la.hi) return; const y = la.Y(v); o += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" style="stroke:${c}" stroke-dasharray="4 4"/>`; });
  o += `<text x="${L}" y="${H - 6}" class="ax">${fmtD(t0)}</text><text x="${W - R}" y="${H - 6}" text-anchor="end" class="ax">${fmtD(t1)}</text>`;
  series.forEach(x => { const Y = x.right ? ra.Y : la.Y, p = [...x.pts].sort((a, b) => a.t - b.t);
    if (p.length > 1) o += `<polyline fill="none" style="stroke:${x.c}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" points="${p.map(q => X(q.t).toFixed(1) + ',' + Y(q.v).toFixed(1)).join(' ')}"/>`;
    if (p.length <= 80) o += p.map(q => `<circle cx="${X(q.t).toFixed(1)}" cy="${Y(q.v).toFixed(1)}" r="3.4" style="fill:var(--card);stroke:${x.c}" stroke-width="2"><title>${fmtD(q.t)}: ${q.v}</title></circle>`).join(''); });
  s.innerHTML = o;
}
export function spark(arr) {
  const p = [...arr].sort((a, b) => a.t - b.t).slice(-8); if (p.length < 2) return ''; const vs = p.map(x => x.v), lo = Math.min(...vs), hi = Math.max(...vs), w = 72, h = 22;
  return `<svg width="${w}" height="${h}" aria-hidden="true" style="vertical-align:middle;overflow:visible"><polyline points="${p.map((x, i) => `${(i / (p.length - 1) * w).toFixed(1)},${(h - 3 - (hi === lo ? .5 : (x.v - lo) / (hi - lo)) * (h - 6)).toFixed(1)}`).join(' ')}" fill="none" style="stroke:var(--pri)" stroke-width="2"/></svg>`;
}
export function download(blob, name) { if (isNative) return nativeShare(blob, name, 'Salvar ou enviar').catch(e => dlog('salvar falhou', e?.message || String(e))); const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000); }
export async function share(blob, name, text) {
  if (isNative) { try { await nativeShare(blob, name, text); return 'shared'; } catch (e) { return /cancel/i.test(e?.message || '') ? 'cancel' : (dlog('compartilhar falhou', (e?.code ? e.code + ': ' : '') + (e?.message || e)), 'error'); } }
  const f = new File([blob], name, { type: blob.type || 'application/zip' });
  if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: name, text }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return 'cancel'; } }
  download(blob, name); return 'downloaded';
}
