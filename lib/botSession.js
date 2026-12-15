'use strict';
// KING OF BOTS 💫 — one place that turns a bare Baileys socket into a FULL bot session.
// Used for every paired number (Telegram /pair and the in-chat .pair command), so each of them
// runs exactly the same command code as the main bot: .menu, owner commands, antilink, welcome ...
//
//   const sock = makeWASocket(socketOptions({ version, state, number }));
//   attachRuntime(sock, { number });          // <- must run BEFORE any sock.ev.on(...)
//
// What the old paired sessions were missing (and why .menu / many commands failed there):
//   • sock.decodeJid / getName / serializeM helpers that commands call,
//   • getMessage + message store (needed to decrypt retries and for quoted media),
//   • the group, call, status and reaction handlers,
//   • their own settings: mode / antilink / bot name ... now isolated per number (lib/sessionContext.js).
const NodeCache = require('node-cache');
const pino = require('pino');
const PhoneNumber = require('awesome-phonenumber');
const {
  makeCacheableSignalKeyStore, jidNormalizedUser, jidDecode
} = require('@whiskeysockets/baileys');

const sessionContext = require('./sessionContext');
const botConfig = require('./botConfig');
const onlineMode = require('./onlineMode');
const store = require('./lightweight_store');
const { patch: patchMediaTransport } = require('./mediaTransport');
const { patch: patchGlobalCard } = require('./globalCard');

function socketOptions({ version, state, number }) {
  return {
    version,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['Ubuntu', 'Chrome', '20.0.04'],
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'fatal' })) },
    markOnlineOnConnect: onlineMode.isEnabled(String(number)),
    generateHighQualityLinkPreview: true,
    syncFullHistory: false,
    getMessage: async (key) => {
      try { const msg = await store.loadMessage(jidNormalizedUser(key.remoteJid), key.id); return msg?.message || undefined; }
      catch { return undefined; }
    },
    msgRetryCounterCache: new NodeCache(),
    maxMsgRetryCount: 5,
    retryRequestDelayMs: 250,
    defaultQueryTimeoutMs: 60000,
    connectTimeoutMs: 60000,
    keepAliveIntervalMs: 10000
  };
}

// Same flow as the main bot's messages.upsert handler (index.js) — minus the owner DM intro,
// which says "connected with RAUF" and would be wrong in somebody else's inbox.
async function handleUpsert(sock, chatUpdate) {
  const { handleMessages, handleStatus } = require('../main');
  for (const mek of (Array.isArray(chatUpdate?.messages) ? chatUpdate.messages : [])) {
    if (!mek?.message || !mek.key?.remoteJid) continue;
    mek.message = (Object.keys(mek.message)[0] === 'ephemeralMessage') ? mek.message.ephemeralMessage.message : mek.message;
    if (mek.key.remoteJid === 'status@broadcast') { await handleStatus(sock, chatUpdate); continue; }
    if (typeof mek.key.id === 'string' && mek.key.id.startsWith('BAE5') && mek.key.id.length === 16) continue;
    try {
      await handleMessages(sock, { ...chatUpdate, messages: [mek] }, true);
    } catch (err) {
      console.error(`[session ${sock.__sessionKey}] handleMessages:`, err?.message || err);
      try { await sock.sendMessage(mek.key.remoteJid, { text: '❌ An error occurred while processing your message.' }); } catch (_) {}
    }
  }
}

const antiCallNotified = new Set();
async function handleCall(sock, calls) {
  try {
    const state = require('../commands/anticall').readState();
    if (!state.enabled) return;
    for (const call of calls) {
      const callerJid = call.from || call.peerJid || call.chatId;
      if (!callerJid) continue;
      try {
        try {
          if (typeof sock.rejectCall === 'function' && call.id) await sock.rejectCall(call.id, callerJid);
        } catch (_) {}
        if (!antiCallNotified.has(callerJid)) {
          antiCallNotified.add(callerJid);
          setTimeout(() => antiCallNotified.delete(callerJid), 60000);
          await sock.sendMessage(callerJid, { text: '📵 Anticall is enabled. Your call was rejected and you will be blocked.' });
        }
      } catch (_) {}
      setTimeout(async () => { try { await sock.updateBlockStatus(callerJid, 'block'); } catch (_) {} }, 800);
    }
  } catch (_) {}
}

function attachRuntime(sock, { number }) {
  number = String(number);
  sock.__ownerNumber = number;          // lib/isOwner.js: the paired person is THIS bot's owner (not RAUF)
  sock.__sessionKey = number;
  const ctx = { key: number, overrides: botConfig.loadSessionOverrides(number) };
  sock.__sessionCtx = ctx;

  // Every listener registered from now on runs inside this session's context (own data files + settings).
  const origOn = sock.ev.on.bind(sock.ev);
  sock.ev.on = (event, listener) => origOn(event, (...args) => sessionContext.run(ctx, () => listener(...args)));

  patchMediaTransport(sock);
  patchGlobalCard(sock);

  // helpers the command code expects on the socket
  sock.decodeJid = (jid) => {
    if (!jid) return jid;
    if (/:\d+@/gi.test(jid)) { const d = jidDecode(jid) || {}; return (d.user && d.server && d.user + '@' + d.server) || jid; }
    return jid;
  };
  sock.getName = (jid, withoutContact = false) => {
    const id = sock.decodeJid(jid);
    withoutContact = sock.withoutContact || withoutContact;
    let v;
    if (id.endsWith('@g.us')) return new Promise(async (resolve) => {
      v = store.contacts[id] || {};
      if (!(v.name || v.subject)) { try { v = (await sock.groupMetadata(id)) || {}; } catch { v = {}; } }
      resolve(v.name || v.subject || PhoneNumber('+' + id.replace('@s.whatsapp.net', '')).getNumber('international'));
    });
    v = id === '0@s.whatsapp.net' ? { id, name: 'WhatsApp' }
      : id === sock.decodeJid(sock.user?.id) ? sock.user
      : (store.contacts[id] || {});
    return (withoutContact ? '' : v.name) || v.subject || v.verifiedName || PhoneNumber('+' + String(jid).replace('@s.whatsapp.net', '')).getNumber('international');
  };
  sock.public = true;
  try { const { smsg } = require('./myfunc'); sock.serializeM = (m) => smsg(sock, m, store); } catch (_) {}

  try { store.bind(sock.ev); } catch (_) {}
  sock.ev.on('contacts.update', (update) => {
    for (const c of update) { const id = sock.decodeJid(c.id); if (store?.contacts) store.contacts[id] = { id, name: c.notify }; }
  });

  sock.ev.on('messages.upsert', (u) => handleUpsert(sock, u).catch(e => console.error('[session upsert]', e?.message || e)));
  sock.ev.on('call', (calls) => handleCall(sock, calls));
  sock.ev.on('group-participants.update', async (u) => {
    try { await require('../main').handleGroupParticipantUpdate(sock, u); } catch (e) { console.error('[session group update]', e?.message || e); }
  });
  sock.ev.on('groups.upsert', (g) => require('./groupIntro').onGroupsUpsert(sock, g).catch(() => {}));
  sock.ev.on('status.update', async (s) => { try { await require('../main').handleStatus(sock, s); } catch (_) {} });
  sock.ev.on('messages.reaction', async (s) => { try { await require('../main').handleStatus(sock, s); } catch (_) {} });
  sock.ev.on('connection.update', (u) => { if (u.connection === 'open') { try { onlineMode.register(sock); } catch (_) {} } });
  return sock;
}

module.exports = { socketOptions, attachRuntime, handleUpsert };
