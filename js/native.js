/* Recursos nativos do Android (Capacitor). No navegador, tudo aqui vira "não disponível" e o app segue igual. */
const C = window.Capacitor;
export const isNative = !!(C && C.isNativePlatform && C.isNativePlatform());
const plug = n => { if (!isNative) return null; try { if (C.registerPlugin) return C.registerPlugin(n); } catch (e) { console.warn('plugin', n, e); } return C.Plugins?.[n] || null; };
export const LN = plug('LocalNotifications'), FS = plug('Filesystem'), SH = plug('Share'), APP = plug('App'), SB = plug('StatusBar'), SYS = plug('SystemSettings');
/* Registro de diagnóstico (últimos eventos das notificações), mostrado em Configurações. */
export const diag = [];
export function dlog(msg, data) { const d = new Date(); diag.unshift(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')} ${msg}${data !== undefined ? ' ' + (typeof data === 'string' ? data : JSON.stringify(data)).slice(0, 300) : ''}`); diag.length = Math.min(diag.length, 60); }
const errText = e => (e && (e.code ? e.code + ': ' : '') + (e.message || e)) || 'erro';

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
export async function sysStatus() { try { return await SYS.status(); } catch (e) { dlog('status do sistema falhou', errText(e)); return null; } }
export async function openNotifSettings() { try { await SYS.openNotificationSettings(); } catch (e) { dlog('abrir config. notificações', errText(e)); } }
export async function openBattery() { try { await SYS.requestBatteryUnrestricted(); } catch (e) { dlog('bateria', errText(e)); try { await SYS.openAppSettings(); } catch { } } }
export async function notifPermission(ask) {
  if (!LN) return 'indisponivel';
  try {
    let p = await LN.checkPermissions(); dlog('permissão atual', p);
    if (p.display !== 'granted' && ask) { p = await LN.requestPermissions(); dlog('pedido de permissão', p); }
    if (p.display !== 'granted') { const st = await sysStatus(); if (st?.notificationsEnabled) return 'granted'; }
    return p.display;
  } catch (e) { dlog('checar permissão falhou', errText(e)); const st = await sysStatus(); return st?.notificationsEnabled ? 'granted' : 'denied'; }
}
export async function exactAlarmStatus() { const st = await sysStatus(); if (st) return st.exactAlarms ? 'granted' : 'denied'; try { return (await LN.checkExactNotificationSetting()).exact_alarm; } catch { return 'granted'; } }
export async function openExactAlarmSettings() { try { await SYS.openExactAlarmSettings(); } catch { try { await LN.changeExactNotificationSetting(); } catch { } } }
let ready = null;
export function setupNotifications(onAction) {
  if (!LN) return Promise.resolve();
  return ready = ready || (async () => {
    const chans = [{ id: 'remedios', name: 'Remédios', description: 'Horários dos remédios', importance: 5, visibility: 1, vibration: true, lights: true, lightColor: '#FF7A5C' },
      { id: 'medidas', name: 'Medidas', description: 'Lembretes de pressão e peso', importance: 4, visibility: 1, vibration: true },
      { id: 'geral', name: 'Geral', description: 'Cópia de segurança e avisos', importance: 3, visibility: 1 }];
    for (const c of chans) { try { await LN.createChannel(c); } catch (e) { dlog('canal ' + c.id + ' falhou', errText(e)); } }
    try { await LN.registerActionTypes({ types: [{ id: 'DOSE', actions: [{ id: 'tomei', title: 'Tomei' }, { id: 'adiar', title: 'Adiar 15 min' }] }, { id: 'PA', actions: [{ id: 'medir', title: 'Medir agora' }] }] }); } catch (e) { dlog('ações falharam', errText(e)); }
    try { await LN.addListener('localNotificationActionPerformed', ev => { dlog('toque na notificação', ev.actionId); onAction(ev.actionId, ev.notification?.extra || {}, ev.notification); }); } catch (e) { dlog('listener falhou', errText(e)); }
    try { const l = await LN.listChannels(); dlog('canais', l.channels.map(c => c.id + ':' + c.importance).join(', ')); } catch { }
  })();
}
/* Reprograma tudo: remédios (diário em cada horário), pressão, pesagem semanal e lembrete de cópia. */
export async function reschedule({ meds, cfg, privacy }) {
  if (!LN) return { n: 0 };
  await ready;
  if ((await notifPermission(false)) !== 'granted') { dlog('agendamento pulado: notificações bloqueadas'); return { n: 0, perm: false }; }
  const exact = (await exactAlarmStatus()) === 'granted';
  const pend = await LN.getPending(); if (pend.notifications.length) await LN.cancel({ notifications: pend.notifications.filter(n => (n.extra?.tipo) !== 'adiado').map(n => ({ id: n.id })) });
  const list = [];
  for (const m of meds) for (const h of m.horarios || []) {
    const [hour, minute] = h.split(':').map(Number);
    list.push({ id: NOTIF_RANGE.dose + hash(m.id + h), channelId: 'remedios', actionTypeId: 'DOSE', title: privacy ? 'Hora do remédio' : `${m.nome}${m.concentracao ? ' ' + m.concentracao : ''}`, body: privacy ? `Horário das ${h}. Toque para ver.` : `${m.dose || 'Tomar agora'} · ${h}${m.obs ? ' · ' + m.obs : ''}`, schedule: { on: { hour, minute }, allowWhileIdle: true }, smallIcon: 'ic_stat_caderneta', extra: { tipo: 'dose', medId: m.id, h } });
  }
  (cfg.paTimes || []).forEach((h, i) => { const [hour, minute] = h.split(':').map(Number); list.push({ id: NOTIF_RANGE.pa + i, channelId: 'medidas', actionTypeId: 'PA', title: 'Medir a pressão', body: 'Sente-se, descanse 5 minutos e meça. Registre na Caderneta.', schedule: { on: { hour, minute }, allowWhileIdle: true }, smallIcon: 'ic_stat_caderneta', extra: { tipo: 'pa' } }); });
  if (cfg.pesoDia != null && cfg.pesoDia !== '') { const [hour, minute] = (cfg.pesoHora || '07:00').split(':').map(Number); list.push({ id: NOTIF_RANGE.peso, channelId: 'medidas', title: 'Dia de pesar', body: 'Em jejum, depois de ir ao banheiro. Meça também a cintura a cada 15 dias.', schedule: { on: { weekday: +cfg.pesoDia + 1, hour, minute }, allowWhileIdle: true }, smallIcon: 'ic_stat_caderneta', extra: { tipo: 'peso' } }); }
  if (cfg.backupDue) list.push({ id: NOTIF_RANGE.backup, channelId: 'geral', title: 'Cópia de segurança', body: 'Faz tempo que você não salva uma cópia da Caderneta. Toque para fazer agora.', schedule: { at: new Date(cfg.backupDue), allowWhileIdle: true }, smallIcon: 'ic_stat_caderneta', extra: { tipo: 'backup' } });
  list.forEach(n => n.isExactNotification = exact);
  let ok = 0; for (let i = 0; i < list.length; i += 40) { try { await LN.schedule({ notifications: list.slice(i, i + 40) }); ok += Math.min(40, list.length - i); } catch (e) { dlog('falha ao agendar', errText(e)); } }
  dlog(`agendados ${ok} de ${list.length}`, exact ? 'exatos' : 'aproximados');
  return { n: ok, perm: true, exact };
}
export async function snooze(n, min = 15) {
  if (!LN) return; await LN.schedule({ notifications: [{ ...n, id: NOTIF_RANGE.snooze + Math.floor(Math.random() * 40000), schedule: { at: new Date(Date.now() + min * 60e3), allowWhileIdle: true }, isExactNotification: (await exactAlarmStatus()) === 'granted', extra: { ...(n.extra || {}), tipo: 'adiado', orig: n.extra?.tipo } }] });
}
/* Teste imediato (sem alarme), para separar "notificação bloqueada" de "alarme atrasado". */
export async function testNotification() {
  if (!LN) return 'indisponivel'; await ready;
  try { await LN.schedule({ notifications: [{ id: 999999, channelId: 'remedios', title: 'Caderneta de saúde', body: 'As notificações estão funcionando.', smallIcon: 'ic_stat_caderneta' }] }); dlog('teste imediato enviado'); }
  catch (e) { dlog('teste falhou', errText(e)); throw e; }
  try { const exact = (await exactAlarmStatus()) === 'granted'; await LN.schedule({ notifications: [{ id: 999998, channelId: 'remedios', title: 'Teste de alarme', body: 'Lembrete programado para 1 minuto depois: os alarmes estão funcionando.', schedule: { at: new Date(Date.now() + 60e3), allowWhileIdle: true }, isExactNotification: exact, smallIcon: 'ic_stat_caderneta' }] }); dlog('teste de alarme em 1 min', exact ? 'exato' : 'aproximado'); }
  catch (e) { dlog('teste de alarme falhou', errText(e)); }
  return 'ok';
}
export async function pendingCount() { try { return (await LN.getPending()).notifications.length; } catch { return null; } }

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
