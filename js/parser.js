/* Leitor de laudos laboratoriais em PDF (formato tabular comum em laboratórios brasileiros). */
export function toNum(s){s=String(s).trim();if(s.includes(','))return parseFloat(s.replace(/\./g,'').replace(',','.'));if(/^\d{1,3}(\.\d{3})+$/.test(s))return parseFloat(s.replace(/\./g,''));return parseFloat(s)}
export function pdDate(s){const m=String(s).match(/(\d{2})\/(\d{2})\/(\d{4})/);return m?`${m[3]}-${m[2]}-${m[1]}`:null}
const CANON=[[/^GLICOSE M[ÉE]DIA/,null],[/^GLICOSE/,'Glicose'],[/HEMOGLOBINA GLICADA|HBA1C/,'Hemoglobina glicada (HbA1c)'],[/^INSULINA/,'Insulina'],[/TRIGLIC/,'Triglicerídeos'],[/COLESTEROL TOTAL/,'Colesterol total'],[/COLESTEROL HDL|^HDL/,'HDL'],[/COLESTEROL LDL|^LDL/,'LDL'],[/COLESTEROL VLDL|^VLDL/,'VLDL'],[/LIPOPROTE[ÍI]NA\s*"?\(?A/,'Lipoproteína (a)'],[/CREATININA/,'Creatinina'],[/^UR[ÉE]IA/,'Ureia'],[/TGO|ASPARTATO/,'TGO'],[/TGP|ALANINO/,'TGP'],[/LDH|LACTICA|LÁCTICA/,'LDH'],[/FERRITINA/,'Ferritina'],[/TESTOSTERONA LIVRE/,'Testosterona livre'],[/TESTOSTERONA/,'Testosterona total'],[/SHBG/,'SHBG'],[/T4 LIVRE/,'T4 livre'],[/^TSH/,'TSH'],[/ALBUMINA/,'Albumina'],[/PSA LIVRE/,'PSA livre'],[/PSA|PROST[ÁA]TICO/,'PSA total'],[/CPK|CREATINOFOSFO/,'CPK'],[/B-?12/,'Vitamina B12'],[/VITAMINA D|HIDROXIVITAMINA/,'Vitamina D'],[/[ÁA]CIDO [ÚU]RICO/,'Ácido úrico'],[/GAMA|GGT/,'GGT'],[/PCR|PROTE[ÍI]NA C/,'PCR'],[/HEM[ÁA]CIAS/,'Hemácias'],[/^HEMOGLOBINA/,'Hemoglobina'],[/HEMAT[ÓO]CRITO/,'Hematócrito'],[/^V\.?C\.?M/,'VCM'],[/^H\.?C\.?M/,'HCM'],[/^C\.?H\.?C\.?M/,'CHCM'],[/^R\.?D\.?W/,'RDW'],[/LEUC[ÓO]CITOS/,'Leucócitos'],[/PLAQUETAS/,'Plaquetas'],[/^M\.?P\.?V/,'VPM (MPV)']];
export function canon(raw){const u=raw.toUpperCase().trim();for(const[re,n]of CANON)if(re.test(u))return n;const t=raw.trim().toLowerCase();return t.charAt(0).toUpperCase()+t.slice(1)}
export function normRef(txt,age){if(!txt||!/\d/.test(txt))return'';let t=txt.replace(/\s+/g,' ').trim();
  const sup=t.match(/superior\s+([\d.,]+)\s*a\s*([\d.,]+)/i);if(sup)return `${sup[1]} a ${sup[2]}`;
  const ag=[...t.matchAll(/(AT[ÉE]\s*(\d+)\s*ANOS|ACIMA DE\s*(\d+)\s*ANOS)\s*DE\s*([\d.,]+)\s*A\s*([\d.,]+)/gi)];
  if(ag.length){const pick=ag.find(m=>m[2]?(age??40)<=+m[2]:(age??40)>+m[3])||ag[0];return `${pick[4]} a ${pick[5]}`}
  const ad=t.match(/adultos?\s*:?\s*([\d.,]+)\s*(?:a|-|–)\s*([\d.,]+)/i);if(ad)return `${ad[1]} a ${ad[2]}`;
  let m=t.match(/inferior\s+a\s*([\d.,]+)/i);if(m)return '< '+m[1];
  m=t.match(/superior\s+a\s*([\d.,]+)/i);if(m)return '> '+m[1];
  m=t.match(/([\d.,]+)\s*(?:a|-|–)\s*([\d.,]+)/i);const op=t.match(/([<>]=?)\s*([\d.,]+)/),ate=t.match(/at[ée]\s*([\d.,]+)\s*(?![\d.,]*\s*anos)/i);
  const idx=x=>x?x.index:1e9;const c=[[m,idx(m)],[op,idx(op)],[ate,idx(ate)]].filter(x=>x[0]).sort((a,b)=>a[1]-b[1]);
  if(!c.length)return t.slice(0,60);const w=c[0][0];if(w===m)return `${m[1]} a ${m[2]}`;if(w===op)return `${op[1]} ${op[2]}`;return '< '+ate[1]}
const STOP=/^(Nota|Anteriores|Assinatura|Observa|Informa|Comunicado|NOTAS|Importante|Material|Executado|Paciente|Exame assinado|Risco|Diretriz|\*)/i;
export function parseLab(lines,age){const out=[];let cur=null,inHemo=false,coleta=null,patient={};
  const isUp=s=>{const l=s.replace(/"[^"]*"/g,'').replace(/[^A-Za-zÀ-ÿ]/g,'');return l.length>=3&&l===l.toUpperCase()};
  const push=(name,v,un)=>{const n=canon(name);if(!n||isNaN(v))return null;cur={nome:n,v,un:(un||'').replace('µ','µ'),ref:'',data:coleta,prev:[]};out.push(cur);return cur};
  for(let i=0;i<lines.length;i++){const L=lines[i].trim();if(!L)continue;
    let m;
    if(m=L.match(/Data Nasc\.?\s*:\s*(\d{2}\/\d{2}\/\d{4})/))patient.nasc=pdDate(m[1]);
    if(m=L.match(/Coleta\s*:\s*(\d{2}\/\d{2}\/\d{4})/)){coleta=pdDate(m[1]);if(cur&&!cur.data)cur.data=coleta;out.forEach(r=>{if(!r.data)r.data=coleta})}
    if(/^HEMOGRAMA/i.test(L)){inHemo=true;cur=null;continue}
    if(/^(Paciente|Data Nasc|Solicitante|Conv[êe]nio|Local Coleta|P[áa]gina|Executado|Exame assinado|Assinatura)/i.test(L)){if(/^Assinatura/i.test(L))inHemo=false;continue}
    if(m=L.match(/^Valor referencial\s*:?\s*(.*)$/i)){if(inHemo)continue;let txt=m[1];let j=i+1;while(j<lines.length&&!STOP.test(lines[j].trim())&&j<i+18){txt+=' '+lines[j];j++}
      if(cur&&!cur.ref)cur.ref=normRef(txt,age);i=j-1;continue}
    if(m=L.match(/^Anteriores\s*:\s*(.*)$/i)){if(cur&&!/^Glicose média/i.test(cur.nome)&&!cur._skipPrev){for(const p of m[1].split('|')){const q=p.match(/(\d{2}\/\d{2}\/\d{4})\s*-\s*([\d.,]+)/);if(q)cur.prev.push({data:pdDate(q[1]),v:toNum(q[2])})}}continue}
    if(inHemo){m=L.match(/^([A-Za-zÀ-ÿ.\s]+?)\s*:\s*([\d.,]+)\s*(%|[A-Za-zµμ\/]+)\s*(.*)$/);
      if(m){const n=canon(m[1]);if(['Hemácias','Hemoglobina','Hematócrito','VCM','HCM','CHCM','RDW','Leucócitos','Plaquetas','VPM (MPV)'].includes(n)){const r=m[4].match(/([\d.,]+)\s*a\s*([\d.,]+)/);out.push({nome:n,v:toNum(m[2]),un:m[3],ref:r?`${r[1]} a ${r[2]}`:'',data:coleta,prev:[]})}}continue}
    if(m=L.match(/^Resultado\s*\(([^)]+)\)\s*:\s*([\d.,]+)\s*(\S*)/i)){if(cur&&cur._pending){cur.v=toNum(m[2]);cur.un=m[3];delete cur._pending}continue}
    if(m=L.match(/^Glicose M[ée]dia Estimada/i)){cur={_skipPrev:true,prev:[]};continue}
    if(m=L.match(/^([^:]+?)\s*:\s*([\d.,]+)\s*(\S*)$/)){if(cur&&cur._pending&&canon(m[1])===cur.nome){cur.v=toNum(m[2]);cur.un=m[3];delete cur._pending}continue}
    if(m=L.match(/^(.+?)\s+([\d][\d.,]*)\s+([^\s\d][^\s]*)$/)){if(isUp(m[1])){inHemo=false;push(m[1],toNum(m[2]),m[3]);continue}}
    if(isUp(L)&&!/[:|]/.test(L)&&L.length<70&&!/^(LEUCOGRAMA|ERITROGRAMA|PLAQUETOGRAMA|NOTAS|IDADE)/.test(L)&&!/\d{2}\/\d{2}/.test(L)&&!/ANOS/.test(L)){
      const n=canon(L);if(n){cur={nome:n,v:NaN,un:'',ref:'',data:coleta,prev:[],_pending:true};out.push(cur)}}
  }
  return{results:out.filter(r=>r.nome&&!isNaN(r.v)&&!r._pending&&r.data!==undefined),patient}}

let pdfLib = null;
function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('script')); document.head.appendChild(s); }); }
export async function getPdf() {
  if (pdfLib) return pdfLib;
  await loadScript('vendor/pdf.min.js'); pdfLib = window.pdfjsLib; pdfLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js'; return pdfLib;
}
export async function pdfLines(blob) {
  const lib = await getPdf(); const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise; const all = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const pg = await doc.getPage(p), tc = await pg.getTextContent(), rows = [];
    for (const it of tc.items) { if (!it.str || !it.str.trim()) continue; const y = it.transform[5], x = it.transform[4]; let r = rows.find(r => Math.abs(r.y - y) < 2.5); if (!r) { r = { y, items: [] }; rows.push(r); } r.items.push({ x, s: it.str }); }
    rows.sort((a, b) => b.y - a.y); for (const r of rows) { r.items.sort((a, b) => a.x - b.x); all.push(r.items.map(i => i.s.trim()).join(' ').replace(/\s+/g, ' ')); }
  }
  return all;
}
export async function pdfThumb(blob, width = 600) {
  const lib = await getPdf(); const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
  const pg = await doc.getPage(1), vp0 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: width / vp0.width });
  const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; return c;
}
