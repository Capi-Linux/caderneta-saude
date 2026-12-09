/* Banco de dados local (IndexedDB) com criptografia opcional, anexos e cópia de segurança mesclável. */
const DBN = 'caderneta-pwa', ITER = 310000;
const te = new TextEncoder(), td = new TextDecoder();
const b64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const ub64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const uid = k => k + '-' + Date.now().toString(36) + '-' + crypto.getRandomValues(new Uint32Array(1))[0].toString(36);

let idb = null, key = null, sec = null, cfg = {};
export const S = { recs: new Map(), listeners: new Set(), locked: false };
const notify = () => S.listeners.forEach(f => { try { f() } catch (e) { console.error(e) } });

function open() {
  if (idb) return Promise.resolve(idb);
  return new Promise((res, rej) => {
    const r = indexedDB.open(DBN, 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('recs', { keyPath: 'id' }); d.createObjectStore('files', { keyPath: 'id' }); d.createObjectStore('meta', { keyPath: 'k' }); };
    r.onsuccess = () => { idb = r.result; res(idb); }; r.onerror = () => rej(r.error);
  });
}
function tx(store, mode, fn) {
  return open().then(d => new Promise((res, rej) => {
    const t = d.transaction(store, mode), st = t.objectStore(store); let out;
    const q = fn(st); if (q) q.onsuccess = () => { out = q.result; };
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  }));
}
const get = (s, k) => tx(s, 'readonly', st => st.get(k));
const all = s => tx(s, 'readonly', st => st.getAll());
const put = (s, v) => tx(s, 'readwrite', st => st.put(v));
const del = (s, k) => tx(s, 'readwrite', st => st.delete(k));
function putMany(s, list) { return open().then(d => new Promise((res, rej) => { const t = d.transaction(s, 'readwrite'), st = t.objectStore(s); list.forEach(v => st.put(v)); t.oncomplete = res; t.onerror = () => rej(t.error); })); }

/* ---- criptografia ---- */
async function derive(pw, salt, iter = ITER) {
  const base = await crypto.subtle.importKey('raw', te.encode(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function encBytes(k, bytes) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, bytes); return { iv: b64(iv), ct }; }
async function decBytes(k, iv, ct) { return crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(iv) }, k, ct); }
async function encJSON(k, obj) { const r = await encBytes(k, te.encode(JSON.stringify(obj))); return { iv: r.iv, ct: b64(r.ct) }; }
async function decJSON(k, box) { return JSON.parse(td.decode(await decBytes(k, box.iv, ub64(box.ct)))); }
const CHECK = 'caderneta-ok';

/* ---- ciclo de vida ---- */
export async function init() {
  await open();
  cfg = (await get('meta', 'cfg'))?.v || {};
  sec = (await get('meta', 'sec'))?.v || null;
  if (sec) { S.locked = true; return 'locked'; }
  await loadAll(); return 'open';
}
export const hasPassword = () => !!sec;
export async function unlock(pw) {
  const k = await derive(pw, ub64(sec.salt), sec.iter);
  try { if (await decJSON(k, sec.check) !== CHECK) throw 0; } catch { return false; }
  key = k; S.locked = false; await loadAll(); return true;
}
export function lock() { if (!sec) return; key = null; S.locked = true; S.recs.clear(); notify(); }
async function loadAll() {
  const rows = await all('recs'); S.recs.clear();
  for (const r of rows) { try { S.recs.set(r.id, r.box ? await decJSON(key, r.box) : r.data); } catch (e) { console.warn('registro ilegível', r.id); } }
  notify();
}
async function rowOf(rec) { return key ? { id: rec.id, box: await encJSON(key, rec) } : { id: rec.id, data: rec }; }

/* ---- registros ---- */
export const list = kind => [...S.recs.values()].filter(r => !r.del && (!kind || r.kind === kind));
export const getRec = id => { const r = S.recs.get(id); return r && !r.del ? r : null; };
export async function save(rec, keepUpd) {
  if (S.locked) throw new Error('bloqueado');
  rec = { ...rec, id: rec.id || uid(rec.kind) }; if (!keepUpd) rec.upd = Date.now();
  await put('recs', await rowOf(rec)); S.recs.set(rec.id, rec); notify(); return rec;
}
export async function saveMany(recs, keepUpd) {
  const rows = [];
  for (let r of recs) { r = { ...r, id: r.id || uid(r.kind) }; if (!keepUpd) r.upd = Date.now(); rows.push(await rowOf(r)); S.recs.set(r.id, r); }
  await putMany('recs', rows); notify();
}
export async function remove(id) {
  const r = S.recs.get(id); if (!r) return null;
  await save({ id, kind: r.kind, del: true }); return r; // anexos órfãos são limpos depois (permite desfazer)
}
export async function restore(rec) { await save(rec); }

/* ---- anexos (fotos e PDFs) ---- */
export async function saveFile(blob, name) {
  const id = uid('f'), meta = { id, name: name || 'arquivo', type: blob.type || 'application/octet-stream', size: blob.size, t: Date.now() };
  if (key) { const r = await encBytes(key, await blob.arrayBuffer()); await put('files', { id, box: await encJSON(key, meta), iv: r.iv, ct: r.ct }); }
  else await put('files', { ...meta, blob });
  return meta;
}
export async function getFile(id) {
  const row = await get('files', id); if (!row) return null;
  if (row.box) { const m = await decJSON(key, row.box); return new Blob([await decBytes(key, row.iv, row.ct)], { type: m.type }); }
  return row.blob;
}
async function allFilesPlain() {
  const rows = await all('files'), out = [];
  for (const row of rows) {
    try { if (row.box) { const m = await decJSON(key, row.box); out.push({ ...m, data: await decBytes(key, row.iv, row.ct) }); }
      else out.push({ id: row.id, name: row.name, type: row.type, size: row.size, t: row.t, data: await row.blob.arrayBuffer() }); } catch { }
  }
  return out;
}
async function writeFilePlain(f, k = key) {
  if (k) { const r = await encBytes(k, f.data); await put('files', { id: f.id, box: await encJSON(k, { id: f.id, name: f.name, type: f.type, size: f.size, t: f.t }), iv: r.iv, ct: r.ct }); }
  else await put('files', { id: f.id, name: f.name, type: f.type, size: f.size, t: f.t, blob: new Blob([f.data], { type: f.type }) });
}
export async function cleanOrphans() {
  const used = new Set(); for (const r of S.recs.values()) (r.files || []).forEach(f => used.add(f.id));
  const rows = await all('files'); let n = 0; for (const r of rows) if (!used.has(r.id)) { await del('files', r.id); n++; } return n;
}

/* ---- imagem otimizada ---- */
export async function optimizeImage(file, max = 2000, q = 0.82) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(bmp, 0, 0, w, h); bmp.close?.();
    const out = await new Promise(r => c.toBlob(r, 'image/webp', q)) || await new Promise(r => c.toBlob(r, 'image/jpeg', q));
    return out && out.size < file.size ? out : file;
  } catch { return file; }
}

/* ---- senha ---- */
export async function setPassword(newPw, curPw) {
  if (sec && !(await verify(curPw))) return false;
  const files = await allFilesPlain(), recs = [...S.recs.values()];
  const salt = crypto.getRandomValues(new Uint8Array(16)), k = newPw ? await derive(newPw, salt) : null;
  const secrets = {}; for (const n of ['apiKey', 'hordeKey']) secrets[n] = await getSecret(n);
  key = k; sec = k ? { salt: b64(salt), iter: ITER, check: await encJSON(k, CHECK) } : null;
  const rows = []; for (const r of recs) rows.push(await rowOf(r));
  await tx('recs', 'readwrite', st => st.clear()); await putMany('recs', rows);
  await tx('files', 'readwrite', st => st.clear()); for (const f of files) await writeFilePlain(f, k);
  if (sec) await put('meta', { k: 'sec', v: sec }); else await del('meta', 'sec');
  for (const [n, v] of Object.entries(secrets)) if (v) await setSecret(n, v);
  notify(); return true;
}
export async function verify(pw) { if (!sec) return true; try { const k = await derive(pw || '', ub64(sec.salt), sec.iter); return (await decJSON(k, sec.check)) === CHECK; } catch { return false; } }

/* ---- configurações do aparelho ---- */
export const getCfg = (k, d) => (cfg[k] ?? d);
export async function setCfg(k, v) { cfg[k] = v; await put('meta', { k: 'cfg', v: cfg }); }
export async function setSecret(name, value) { const v = value ? (key ? { box: await encJSON(key, value) } : { plain: value }) : null; await setCfg('secret_' + name, v); }
export async function getSecret(name) { const v = cfg['secret_' + name]; if (!v) return ''; if (v.plain) return v.plain; try { return key ? await decJSON(key, v.box) : ''; } catch { return ''; } }

/* ---- armazenamento ---- */
export async function storageInfo() {
  let est = {}; try { est = await navigator.storage.estimate(); } catch { }
  let persisted = false; try { persisted = await navigator.storage.persisted(); } catch { }
  const rows = await all('files'); let fbytes = 0; rows.forEach(r => fbytes += r.size || r.ct?.byteLength || 0);
  return { usage: est.usage || 0, quota: est.quota || 0, persisted, nFiles: rows.length, fbytes, nRecs: list().length };
}
export async function askPersist() { try { return await navigator.storage.persist(); } catch { return false; } }

/* ---- cópia de segurança (.zip) ---- */
export async function exportZip(onStep) {
  const zip = new JSZip(), recs = [...S.recs.values()], files = await allFilesPlain();
  const man = { app: 'caderneta-saude', format: 2, exportedAt: new Date().toISOString(), device: navigator.userAgent.slice(0, 120), nRecs: recs.length, nFiles: files.length, enc: !!key };
  if (key) {
    man.salt = sec.salt; man.iter = sec.iter; man.check = sec.check;
    zip.file('registros.enc', JSON.stringify(await encJSON(key, recs)));
    const idx = []; let i = 0;
    for (const f of files) { const r = await encBytes(key, f.data); zip.file('anexos/' + f.id + '.bin', r.ct); idx.push({ id: f.id, iv: r.iv, meta: await encJSON(key, { name: f.name, type: f.type, size: f.size, t: f.t }) }); onStep?.(++i, files.length); }
    zip.file('anexos.json', JSON.stringify(idx));
  } else {
    zip.file('registros.json', JSON.stringify(recs));
    zip.file('anexos.json', JSON.stringify(files.map(f => ({ id: f.id, name: f.name, type: f.type, size: f.size, t: f.t }))));
    let i = 0; for (const f of files) { zip.file('anexos/' + f.id, f.data); onStep?.(++i, files.length); }
  }
  zip.file('manifesto.json', JSON.stringify(man, null, 1));
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  await setCfg('lastBackup', Date.now());
  return blob;
}
export async function readBackup(file) {
  if (/\.json$/i.test(file.name) || file.type === 'application/json') { const j = JSON.parse(await file.text()); return { legacy: true, j, enc: !!j.enc }; }
  const zip = await JSZip.loadAsync(file); const man = JSON.parse(await zip.file('manifesto.json').async('string'));
  if (man.app !== 'caderneta-saude') throw new Error('Arquivo não é uma cópia da Caderneta.');
  return { zip, man, enc: man.enc };
}
export async function importBackup(bk, pw, onStep) {
  let recs = [], files = [];
  if (bk.legacy) {
    let j = bk.j;
    if (j.enc) { const k = await derive(pw || '', ub64(j.salt), j.iter || 250000); try { j = JSON.parse(td.decode(await decBytes(k, j.iv, ub64(j.ct)))); } catch { throw new Error('Senha do arquivo incorreta.'); } }
    if (j.app !== 'caderneta-saude' || !Array.isArray(j.registros)) throw new Error('Arquivo não é uma cópia da Caderneta.');
    recs = j.registros.filter(r => r && r.id && r.kind && r.id !== 'seguranca').map(r => ({ ...r, upd: r.upd || r.t || 1 }));
  } else {
    const { zip, man } = bk;
    if (man.enc) {
      const k = await derive(pw || '', ub64(man.salt), man.iter);
      try { if (await decJSON(k, man.check) !== CHECK) throw 0; } catch { throw new Error('Senha do arquivo incorreta.'); }
      recs = await decJSON(k, JSON.parse(await zip.file('registros.enc').async('string')));
      const idx = JSON.parse(await zip.file('anexos.json').async('string'));
      for (const e of idx) { const ct = await zip.file('anexos/' + e.id + '.bin')?.async('arraybuffer'); if (!ct) continue; files.push({ id: e.id, ...(await decJSON(k, e.meta)), data: await decBytes(k, e.iv, ct) }); }
    } else {
      recs = JSON.parse(await zip.file('registros.json').async('string'));
      const idx = JSON.parse(await zip.file('anexos.json').async('string'));
      for (const e of idx) { const d = await zip.file('anexos/' + e.id)?.async('arraybuffer'); if (d) files.push({ ...e, data: d }); }
    }
  }
  // mescla: fica a versão mais recente de cada registro; exclusões também viajam
  let added = 0, updated = 0, nf = 0; const up = [];
  for (const r of recs) { const l = S.recs.get(r.id); if (!l) { up.push(r); if (!r.del) added++; } else if ((r.upd || 0) > (l.upd || 0)) { up.push(r); updated++; } }
  const have = new Set((await all('files')).map(x => x.id)); let i = 0;
  for (const f of files) { if (!have.has(f.id)) { await writeFilePlain(f); nf++; } onStep?.(++i, files.length); }
  await saveMany(up, true);
  return { added, updated, files: nf, total: recs.length };
}
export async function wipe() { await tx('recs', 'readwrite', s => s.clear()); await tx('files', 'readwrite', s => s.clear()); await del('meta', 'sec'); sec = null; key = null; S.locked = false; S.recs.clear(); notify(); }
