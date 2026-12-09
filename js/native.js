/* Recursos nativos do Android (Capacitor). No navegador, tudo aqui vira "não disponível" e o app segue igual. */
const C = window.Capacitor;
export const isNative = !!(C && C.isNativePlatform && C.isNativePlatform());
const plug = n => (isNative && C.registerPlugin ? C.registerPlugin(n) : null);
export const LN = plug('LocalNotifications'), FS = plug('Filesystem'), SH = plug('Share'), APP = plug('App'), SB = plug('StatusBar');

const toB64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
const safe = n => n.replace(/[^\w.\-]+/g, '_');

/* Grava no cache do app e abre o menu de compartilhar do Android (Drive, WhatsApp, e-mail, Arquivos…). */
export async function nativeShare(blob, name, title) {
  const path = 'compartilhar/' + safe(name);
  const w = await FS.writeFile({ path, data: await toB64(blob), directory: 'CACHE', recursive: true });
  await SH.share({ title: title || name, files: [w.uri], dialogTitle: title || 'Enviar para…' });
}
/* Abre um anexo (PDF, foto) no app escolhido pelo usuário. */
export async function nativeOpen(blob, name) { return nativeShare(blob, name, 'Abrir com…'); }

/* ---------- notificações ---------- */
export const NOTIF_RANGE = { dose: 100000, pa: 900000, peso: 910000, backup: 920000, snooze: 950000 };
const hash = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h) % 800000; };
export async function notifPermission(ask) {
  if (!LN) return 'indisponivel';
  let p = await LN.checkPermissions(); if (p.display !== 'granted' && ask) p = await LN.requestPermissions();
  return p.display;
}
export async function exactAlarmStatus() { try { return (await LN.checkExactNotificationSetting()).exact_alarm; } catch { return 'granted'; } }
export async function openExactAlarmSettings() { try { await LN.changeExactNotificationSetting(); } catch { } }
export async function setupNotifications(onAction) {
  if (!LN) return;
  try {
    await LN.createChannel({ id: 'remedios', name: 'Remédios', description: 'Horários dos remédios', importance: 5, visibility: 0, vibration: true, lights: true, lightColor: '#FF7A5C' });
    await LN.createChannel({ id: 'medidas', name: 'Medidas', description: 'Lembretes de pressão e peso', importance: 4, visibility: 0, vibration: true });
    await LN.createChannel({ id: 'geral', name: 'Geral', description: 'Cópia de segurança e avisos', importance: 3, visibility: 0 });
    await LN.registerActionTypes({ types: [{ id: 'DOSE', actions: [{ id: 'tomei', title: 'Tomei' }, { id: 'adiar', title: 'Adiar 15 min' }] }, { id: 'PA', actions: [{ id: 'medir', title: 'Medir agora' }] }] });
  } catch (e) { console.warn(e); }
  LN.addListener('localNotificationActionPerformed', ev => onAction(ev.actionId, ev.notification?.extra || {}, ev.notification));
}
/* Reprograma tudo: remédios (diário em cada horário), pressão, pesagem semanal e lembrete de cópia. */
export async function reschedule({ meds, cfg, privacy }) {
  if (!LN) return { n: 0 };
  if ((await notifPermission(false)) !== 'granted') return { n: 0, perm: false };
  const pend = await LN.getPending(); if (pend.notifications.length) await LN.cancel({ notifications: pend.notifications.filter(n => (n.extra?.tipo) !== 'adiado').map(n => ({ id: n.id })) });
  const list = [];
  for (const m of meds) for (const h of m.horarios || []) {
    const [hour, minute] = h.split(':').map(Number);
    list.push({ id: NOTIF_RANGE.dose + hash(m.id + h), channelId: 'remedios', actionTypeId: 'DOSE', title: privacy ? 'Hora do remédio' : `${m.nome}${m.concentracao ? ' ' + m.concentracao : ''}`, body: privacy ? `Horário das ${h}. Toque para ver.` : `${m.dose || 'Tomar agora'} · ${h}${m.obs ? ' · ' + m.obs : ''}`, schedule: { on: { hour, minute }, allowWhileIdle: true }, smallIcon: 'ic_stat_caderneta', extra: { tipo: 'dose', medId: m.id, h } });
  }
  (cfg.paTimes || []).forEach((h, i) => { const [hour, minute] = h.split(':').map(Number); list.push({ id: NOTIF_RANGE.pa + i, channelId: 'medidas', actionTypeId: 'PA', title: 'Medir a pressão', body: 'Sente-se, descanse 5 minutos e meça. Registre na Caderneta.', schedule: { on: { hour, minute }, allowWhileIdle: true }, smallIcon: 'ic_stat_caderneta', extra: { tipo: 'pa' } }); });
  if (cfg.pesoDia != null && cfg.pesoDia !== '') { const [hour, minute] = (cfg.pesoHora || '07:00').split(':').map(Number); list.push({ id: NOTIF_RANGE.peso, channelId: 'medidas', title: 'Dia de pesar', body: 'Em jejum, depois de ir ao banheiro. Meça também a cintura a cada 15 dias.', schedule: { on: { weekday: +cfg.pesoDia + 1, hour, minute }, allowWhileIdle: true }, smallIcon: 'ic_stat_caderneta', extra: { tipo: 'peso' } }); }
  if (cfg.backupDue) list.push({ id: NOTIF_RANGE.backup, channelId: 'geral', title: 'Cópia de segurança', body: 'Faz tempo que você não salva uma cópia da Caderneta. Toque para fazer agora.', schedule: { at: new Date(cfg.backupDue), allowWhileIdle: true }, smallIcon: 'ic_stat_caderneta', extra: { tipo: 'backup' } });
  for (let i = 0; i < list.length; i += 40) await LN.schedule({ notifications: list.slice(i, i + 40) });
  return { n: list.length, perm: true };
}
export async function snooze(n, min = 15) {
  if (!LN) return; await LN.schedule({ notifications: [{ ...n, id: NOTIF_RANGE.snooze + Math.floor(Math.random() * 40000), schedule: { at: new Date(Date.now() + min * 60e3), allowWhileIdle: true }, extra: { ...(n.extra || {}), tipo: 'adiado', orig: n.extra?.tipo } }] });
}
export async function testNotification() { if (!LN) return; await LN.schedule({ notifications: [{ id: 999999, channelId: 'geral', title: 'Caderneta de saúde', body: 'As notificações estão funcionando.', schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true }, smallIcon: 'ic_stat_caderneta' }] }); }

/* ---------- integração com o sistema ---------- */
export function setupApp({ onBack, onResume, onUrl }) {
  if (!APP) return;
  APP.addListener('backButton', () => onBack());
  APP.addListener('resume', () => onResume());
  APP.addListener('appUrlOpen', e => onUrl?.(e.url));
  try { SB.setBackgroundColor({ color: '#0b5d6e' }); SB.setStyle({ style: 'DARK' }); } catch { }
}
export const exitApp = () => APP?.exitApp();
export async function appInfo() { try { return await APP.getInfo(); } catch { return null; } }
