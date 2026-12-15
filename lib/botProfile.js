'use strict';
// Profile of a website-created bot ("Create your own bot"): name, owner, links, prefix, logo.
// Stored in the same per-session override file the owner commands use (data/sessions/<number>/botConfig.json),
// so the running bot, the menu and the .set* commands all see one source of truth.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), dns = require('dns').promises, net = require('net');
const sessionContext = require('./sessionContext');
const prefix = require('./prefix');
const dir = (n) => sessionContext.sessionDir(String(n));
const FILE = (n) => path.join(dir(n), 'botConfig.json');
const EDIT = (n) => path.join(dir(n), 'edit.json');
const KEYS = ['botName', 'botOwner', 'prefix', 'channelLink', 'telegramLink', 'websiteLink', 'logoUrl'];
const txt = (v, max, label) => { const s = String(v ?? '').replace(/[\r\n\t;\u200b]+/g, ' ').replace(/\s+/g, ' ').trim(); if (s.length > max) throw new Error(`${label} is too long (max ${max} characters).`); return s; };
const url = (v, label, re) => { const s = String(v ?? '').trim(); if (!s) return ''; if (s.length > 200 || !/^https:\/\/[^\s"'<>]+$/i.test(s)) throw new Error(`${label} must be a link starting with https://`); if (re && !re.test(s)) throw new Error(`${label} is not valid.`); return s; };
/** Validate a profile coming from the website / commands. Returns only the allowed keys. */
function clean(p = {}) {
  const o = {};
  if ('botName' in p) { o.botName = txt(p.botName, 30, 'Bot name'); if (!o.botName) throw new Error('Bot name cannot be empty.'); }
  if ('botOwner' in p) { o.botOwner = txt(p.botOwner, 30, 'Owner name'); if (!o.botOwner) throw new Error('Owner name cannot be empty.'); }
  if ('prefix' in p) { const x = String(p.prefix || '.').trim() || '.'; if (!prefix.valid(x)) throw new Error('Prefix must be 1 to 3 symbols, for example  .  !  #  /'); o.prefix = x; }
  if ('channelLink' in p) o.channelLink = url(p.channelLink, 'Channel link', /^https:\/\/whatsapp\.com\/channel\/[A-Za-z0-9_-]{10,}$/);
  if ('telegramLink' in p) o.telegramLink = url(p.telegramLink, 'Telegram link', /^https:\/\/(t\.me|telegram\.me)\/[A-Za-z0-9_+\/.-]+$/i);
  if ('websiteLink' in p) o.websiteLink = url(p.websiteLink, 'Website link');
  if ('logoUrl' in p) o.logoUrl = url(p.logoUrl, 'Logo link');
  return o;
}
const read = (n) => { try { return JSON.parse(fs.readFileSync(FILE(n), 'utf8')) || {}; } catch (_) { return {}; } };
// ---- logo: fetched once on the server, checked, and saved as the bot's menu image
const privateIp = (ip) => net.isIP(ip) === 4
  ? /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip)
  : /^(::1|fc|fd|fe80|::ffff:(10\.|127\.|192\.168\.|172\.|169\.254\.))/i.test(ip) || ip === '::';
async function fetchLogo(u) {
  const axios = require('axios'); let cur = u;
  for (let hop = 0; hop < 3; hop++) {
    const h = new URL(cur); if (h.protocol !== 'https:') throw new Error('Logo link must be https.');
    const ips = await dns.lookup(h.hostname, { all: true }); if (!ips.length || ips.some((x) => privateIp(x.address))) throw new Error('This logo link is not allowed.');
    const r = await axios.get(cur, { responseType: 'arraybuffer', timeout: 12000, maxRedirects: 0, maxContentLength: 4e6, validateStatus: (s) => s < 400 });
    if (r.status >= 300) { cur = new URL(r.headers.location, cur).href; continue; }
    const b = Buffer.from(r.data);
    if (!(b[0] === 0xff && b[1] === 0xd8) && !(b[0] === 0x89 && b[1] === 0x50) && !(b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP')) throw new Error('The logo link is not a JPG, PNG or WEBP image.');
    return b;
  }
  throw new Error('Too many redirects on the logo link.');
}
async function applyLogo(n, logoUrl) {
  const { fitJpeg } = require('./imageTools'); const b = await fetchLogo(logoUrl);
  const a = path.join(dir(n), 'assets'); fs.mkdirSync(a, { recursive: true });
  fs.writeFileSync(path.join(a, 'rauf-header.jpg'), await fitJpeg(b, 1280)); fs.writeFileSync(path.join(a, 'rauf-header-mini.jpg'), await fitJpeg(b, 720));
}
/** Save (merge) a profile for a number; updates the running bot too. Returns the merged profile. */
async function save(number, profile, { liveSession } = {}) {
  const n = String(number).replace(/\D/g, ''); const c = clean(profile); const old = read(n);
  const cfg = { ...old, ...c }; fs.mkdirSync(dir(n), { recursive: true }); fs.writeFileSync(FILE(n), JSON.stringify(cfg, null, 2));
  const ov = liveSession?.sock?.__sessionCtx?.overrides; if (ov) Object.assign(ov, c);          // the running bot changes immediately
  let logo = 'unchanged';
  if (c.logoUrl && c.logoUrl !== old.logoUrl) { try { await applyLogo(n, c.logoUrl); logo = 'updated'; } catch (e) { logo = 'failed: ' + e.message; cfg.logoUrl = old.logoUrl || ''; fs.writeFileSync(FILE(n), JSON.stringify(cfg, null, 2)); } }
  return { profile: cfg, logo };
}
// ---- edit key (shown once to the creator; needed to edit the bot later from the website)
function newKey(n) {
  const k = crypto.randomBytes(9).toString('base64').replace(/[^A-Za-z0-9]/g, 'k').slice(0, 12), salt = crypto.randomBytes(16);
  fs.mkdirSync(dir(n), { recursive: true }); fs.writeFileSync(EDIT(n), JSON.stringify({ salt: salt.toString('hex'), hash: crypto.scryptSync(k, salt, 32).toString('hex') })); return k;
}
function checkKey(n, k) {
  try { const j = JSON.parse(fs.readFileSync(EDIT(n), 'utf8')); const h = crypto.scryptSync(String(k || ''), Buffer.from(j.salt, 'hex'), 32); return crypto.timingSafeEqual(h, Buffer.from(j.hash, 'hex')); } catch (_) { return false; }
}
module.exports = { clean, read, save, newKey, checkKey, KEYS };
