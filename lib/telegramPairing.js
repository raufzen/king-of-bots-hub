'use strict';
// KING OF BOTS 💫 — public Telegram pairing bot
//  • PUBLIC: anyone can use it (set TELEGRAM_RESTRICT_TO_ALLOWED=true to limit to TELEGRAM_ALLOWED_USERS).
//  • UNLIMITED sessions per Telegram account: every /pair <number> creates its own separate session.
//    (optional cap: TELEGRAM_MAX_SESSIONS_PER_USER=5, 0 = unlimited)
//  • Layout on disk:  telegram_sessions/<telegramUserId>/<number>/   (old single-session folders auto-migrate)
require('dotenv').config({ quiet: true });
const fs = require('fs-extra');
const path = require('path');
const TelegramBot = require('node-telegram-bot-api');
const P = require('pino');
const {
  default: makeWASocketDefault, makeWASocket: makeWASocketNamed, useMultiFileAuthState, fetchLatestBaileysVersion, DisconnectReason, delay
} = require('@whiskeysockets/baileys');
const makeWASocket = makeWASocketDefault || makeWASocketNamed;
const { socketOptions, attachRuntime } = require('./botSession');

const DATA = path.resolve(process.env.TELEGRAM_SESSIONS_DIR || './telegram_sessions');
fs.ensureDirSync(DATA);
const token = process.env.TELEGRAM_BOT_TOKEN || '';
const restrict = String(process.env.TELEGRAM_RESTRICT_TO_ALLOWED || '').toLowerCase() === 'true';
const allow = new Set(String(process.env.TELEGRAM_ALLOWED_USERS || '').split(',').map(s => s.trim()).filter(Boolean));
const MAX_PER_USER = Math.max(0, parseInt(process.env.TELEGRAM_MAX_SESSIONS_PER_USER || '0', 10) || 0);
const isAllowed = id => !restrict || allow.has(String(id));

const sessions = new Map();            // `${tgId}:${number}` -> { sock, connecting, authDir, number, tgId }
let tg;
const skey = (tgId, number) => `${tgId}:${number}`;
const send = (chatId, text, extra) => tg.sendMessage(chatId, text, { disable_web_page_preview: true, ...(extra || {}) });
const pairCard = require('./pairCard');

async function listUserNumbers(tgId) {
  const dir = path.join(DATA, String(tgId));
  try {
    const out = [];
    for (const n of await fs.readdir(dir)) if (/^\d{8,15}$/.test(n) && (await fs.stat(path.join(dir, n))).isDirectory()) out.push(n);
    return out;
  } catch { return []; }
}
async function ownerOfNumber(number) {
  try {
    for (const tgId of await fs.readdir(DATA)) {
      if (await fs.pathExists(path.join(DATA, tgId, number, 'session.json'))) return tgId;
    }
  } catch {}
  return null;
}

// old layout (telegram_sessions/<id>/creds.json) -> telegram_sessions/<id>/<number>/
async function migrateLegacy() {
  try {
    for (const tgId of await fs.readdir(DATA)) {
      const dir = path.join(DATA, tgId);
      if (!(await fs.stat(dir)).isDirectory()) continue;
      const meta = path.join(dir, 'session.json');
      if (!(await fs.pathExists(meta))) continue;
      const m = await fs.readJson(meta).catch(() => null);
      const number = String(m?.number || '').replace(/\D/g, '');
      if (!number) continue;
      const target = path.join(dir, number);
      await fs.ensureDir(target);
      for (const f of await fs.readdir(dir)) {
        if (f === number) continue;
        const src = path.join(dir, f);
        if ((await fs.stat(src)).isDirectory() && /^\d{8,15}$/.test(f)) continue;
        await fs.move(src, path.join(target, f), { overwrite: true });
      }
      console.log(`[Telegram pairing] migrated legacy session ${tgId} -> ${number}`);
    }
  } catch (e) { console.error('[Telegram migrate]', e.message); }
}

async function connectSession(tgId, chatId, number, isReconnect = false) {
  const key = skey(tgId, number);
  let session = sessions.get(key);
  if (session?.connecting) return send(chatId, `⏳ +${number}: pairing is already being prepared. Please wait.`);
  if (session?.sock) { try { session.sock.end(undefined); } catch {} }

  const authDir = path.join(DATA, String(tgId), number);
  fs.ensureDirSync(authDir);
  await fs.writeJson(path.join(authDir, 'session.json'), { telegramUserId: String(tgId), number, chatId }, { spaces: 2 });
  session = { sock: null, connecting: true, authDir, number, tgId: String(tgId) };
  sessions.set(key, session);

  try {
    const { version } = await (typeof fetchLatestBaileysVersion === 'function' ? fetchLatestBaileysVersion() : Promise.resolve({})).catch(() => ({}));
    const { state, saveCreds } = await useMultiFileAuthState(authDir);

    // Reconnect of a never-completed pairing = the code expired. Don't spam new codes.
    if (isReconnect && !state.creds.registered) {
      sessions.delete(key);
      try { await fs.remove(authDir); } catch {}
      await send(chatId, `⌛ Pairing code for +${number} expired. Send /pair ${number} to get a new one.`).catch(() => {});
      return false;
    }

    // Full bot runtime (same commands as the main bot, own settings per number) — see lib/botSession.js
    const sock = makeWASocket(socketOptions({ version, state, number }));
    attachRuntime(sock, { number });
    session.sock = sock; session.connecting = false;
    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async u => {
      if (u.connection === 'open') {
        session.opened = true;
        await send(chatId, `✅ KING OF BOTS connected for +${number}. This is a separate session — you can /pair more numbers.`).catch(() => {});
      }
      if (u.connection === 'close') {
        const code = u.lastDisconnect?.error?.output?.statusCode;
        if (sessions.get(key) !== session) return;           // replaced / deleted on purpose
        if (code === DisconnectReason.loggedOut) {
          sessions.delete(key);
          try { await fs.remove(authDir); } catch {}
          await send(chatId, `🔌 +${number} was logged out from WhatsApp, session removed. /pair ${number} to link again.`).catch(() => {});
        } else {
          setTimeout(() => connectSession(tgId, chatId, number, true).catch(e => console.error('[TG reconnect]', e.message)), 5000);
        }
      }
    });

    if (!state.creds.registered) {
      await delay(1800);
      const rawCustom = String(process.env.CUSTOM_PAIRING_CODE || '').trim().toUpperCase();
      const customCode = /^[A-Z0-9]{8}$/.test(rawCustom) ? rawCustom : undefined;
      const code = await sock.requestPairingCode(number, customCode);
      await send(chatId, pairCard.tg(`🔐 WhatsApp pairing code for +${number}:\n\n${String(code).match(/.{1,4}/g)?.join('-') || code}\n\nEnter it within 60 seconds: WhatsApp → Settings → Linked Devices → Link a Device → Link with phone number instead.\n\nKeep this code private. It links that WhatsApp account to this bot.`), pairCard.tgButtons());
    }
    return true;
  } catch (e) {
    session.connecting = false; sessions.delete(key);
    await send(chatId, `❌ Pairing failed for +${number}: ${e.message}`).catch(() => {});
    throw e;
  }
}

async function removeSession(tgId, number) {
  const key = skey(tgId, number);
  const s = sessions.get(key);
  sessions.delete(key);                                    // mark as intentional first
  if (s?.sock) { try { await s.sock.logout(); } catch { try { s.sock.end(undefined); } catch {} } }
  try { await fs.remove(path.join(DATA, String(tgId), number)); } catch {}
  try { await fs.remove(require('./sessionContext').sessionDir(number)); } catch {}      // its own settings too
}

function startTelegramPairing() {
  if (global.__kobTelegramPairing) return global.__kobTelegramPairing;   // the main socket reconnects now and then — start polling only once
  if (!token) { console.log('[Telegram pairing] Disabled: TELEGRAM_BOT_TOKEN is not configured.'); return null; }
  tg = new TelegramBot(token, { polling: true });
  global.__kobTelegramPairing = tg;
  tg.on('polling_error', e => console.error('[Telegram polling]', e.message));

  const HELP = 'KING OF BOTS pairing 👑 (public)\n\n' +
    '/pair 919XXXXXXXXX — link a WhatsApp number (you can pair as many numbers as you like)\n' +
    '/sessions — list all your sessions\n' +
    '/session 919XXXXXXXXX — status of one session\n' +
    '/deletesession 919XXXXXXXXX — unlink & remove that session';

  tg.on('message', async msg => {
    const chatId = msg.chat.id, id = String(msg.from?.id || '');
    const text = String(msg.text || '').trim();
    if (msg.chat.type !== 'private' || !text.startsWith('/')) return;
    if (!isAllowed(id)) { await send(chatId, '⛔ This bot is restricted to approved users.').catch(() => {}); return; }

    const [cmdRaw, ...rest] = text.split(/\s+/);
    const cmd = cmdRaw.toLowerCase().replace(/@\w+$/, '');
    const arg = rest.join('').replace(/\D/g, '');

    if (cmd === '/start' || cmd === '/help') return void send(chatId, HELP);

    if (cmd === '/sessions' || cmd === '/list') {
      const nums = await listUserNumbers(id);
      if (!nums.length) return void send(chatId, 'You have no sessions yet. Use /pair 919XXXXXXXXX');
      const lines = nums.map(n => `${sessions.get(skey(id, n))?.sock?.user ? '✅' : '⏳'} +${n}`);
      return void send(chatId, `Your sessions (${nums.length}):\n${lines.join('\n')}`);
    }

    if (cmd === '/session' || cmd === '/status') {
      const nums = await listUserNumbers(id);
      const n = arg || (nums.length === 1 ? nums[0] : '');
      if (!n) return void send(chatId, nums.length ? 'Which one? /session 919XXXXXXXXX\n\n' + nums.map(x => '+' + x).join('\n') : 'No sessions yet. Use /pair 919XXXXXXXXX');
      const s = sessions.get(skey(id, n));
      return void send(chatId, s?.sock?.user ? `✅ +${n} connected: ${s.sock.user.id}` : `⏳ +${n}: not connected right now (saved sessions reconnect automatically).`);
    }

    if (cmd === '/deletesession' || cmd === '/logout') {
      const nums = await listUserNumbers(id);
      const n = arg || (nums.length === 1 ? nums[0] : '');
      if (!n) return void send(chatId, nums.length ? 'Which one? /deletesession 919XXXXXXXXX\n\n' + nums.map(x => '+' + x).join('\n') : 'You have no sessions.');
      if (!nums.includes(n)) return void send(chatId, `+${n} is not one of your sessions.`);
      await removeSession(id, n);
      return void send(chatId, `🗑️ Session +${n} logged out and removed.`);
    }

    if (cmd === '/pair') {
      const number = arg;
      if (!number) return void send(chatId, pairCard.tg('Use: /pair 919XXXXXXXXX (country code + number)', 'Pair a Number'), pairCard.tgButtons());
      if (number.length < 8 || number.length > 15) return void send(chatId, 'Enter a valid international phone number including country code.');
      const owner = await ownerOfNumber(number);
      if (owner && owner !== id) return void send(chatId, `⛔ +${number} is already linked by another Telegram account.`);
      const mine = await listUserNumbers(id);
      if (MAX_PER_USER && !mine.includes(number) && mine.length >= MAX_PER_USER) return void send(chatId, `Session limit reached (${MAX_PER_USER}). Delete one with /deletesession <number>.`);
      await connectSession(id, chatId, number).catch(() => {});
      return;
    }
  });

  console.log(`[Telegram pairing] Polling enabled — ${restrict ? 'restricted to ' + allow.size + ' user(s)' : 'PUBLIC, unlimited sessions per user'}.`);

  // Restore every saved session (staggered so we don't hit WhatsApp all at once).
  (async () => {
    await migrateLegacy();
    try {
      for (const tgId of await fs.readdir(DATA)) {
        for (const number of await listUserNumbers(tgId)) {
          const dir = path.join(DATA, tgId, number);
          if (!(await fs.pathExists(path.join(dir, 'creds.json')))) { await fs.remove(dir).catch(() => {}); continue; }
          const meta = await fs.readJson(path.join(dir, 'session.json')).catch(() => ({}));
          connectSession(tgId, meta.chatId || Number(tgId), number, true).catch(e => console.error('[Telegram restore]', e.message));
          await delay(1500);
        }
      }
    } catch (e) { console.error('[Telegram restore scan]', e.message); }
  })();
  return tg;
}
module.exports = { startTelegramPairing };
