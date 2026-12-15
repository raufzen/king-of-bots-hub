'use strict';
// KING OF BOTS — Admin panel API (used by the "Admin" section of the website).
// Login: default password first time (changeable inside the panel) or Google sign-in (google.txt).
const fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib'), cp = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const multi = (() => { try { return require('./multiSession'); } catch (_) { return null; } })();

// ---- console ring buffer (last 400 lines, secrets masked)
const LOGS = [];
const mask = (t) => String(t).replace(/(NGROK_AUTHTOKEN\s*=\s*)\S+/gi, '$1***').replace(/\b[0-9A-Za-z]{2}[0-9A-Za-z_]{36,}\b/g, '***');
['log', 'info', 'warn', 'error'].forEach((k) => {
  const orig = console[k].bind(console);
  console[k] = (...a) => { try { LOGS.push(new Date().toISOString().slice(11, 19) + ' ' + (k === 'error' ? '! ' : '') + mask(a.map((x) => (typeof x === 'string' ? x : (x && x.message) || JSON.stringify(x))).join(' ')).slice(0, 400)); if (LOGS.length > 400) LOGS.shift(); } catch (_) {} orig(...a); };
});

// ---- password + signed tokens
// First time the password is the default below; the admin can change it inside the panel (stored hashed in data/admin.json).
// A password in admin.txt / env ADMIN_PASSWORD still overrides everything (advanced).
const DEFAULT_PASS = 'RaufMD1234';
const CRED = path.join(ROOT, 'data', 'admin.json');
function fixedPassword() { try { const f = fs.readFileSync(path.join(ROOT, 'admin.txt'), 'utf8').split(/\r?\n/)[0].trim(); if (f) return f; } catch (_) {} return process.env.ADMIN_PASSWORD ? String(process.env.ADMIN_PASSWORD) : ''; }
function readCred() { try { const j = JSON.parse(fs.readFileSync(CRED, 'utf8')); return j && j.hash && j.salt ? j : null; } catch (_) { return null; } }
const usingDefault = () => !fixedPassword() && !readCred();
function checkPassword(pw) {
  const fx = fixedPassword(); if (fx) return eq(pw, fx);
  const c = readCred(); if (!c) return eq(pw, DEFAULT_PASS);
  try { return eq(crypto.scryptSync(String(pw), Buffer.from(c.salt, 'hex'), 32).toString('hex'), c.hash); } catch (_) { return false; }
}
function savePassword(pw) { const salt = crypto.randomBytes(16); fs.mkdirSync(path.dirname(CRED), { recursive: true }); fs.writeFileSync(CRED, JSON.stringify({ salt: salt.toString('hex'), hash: crypto.scryptSync(String(pw), salt, 32).toString('hex'), at: Date.now() })); }
let KEY = crypto.randomBytes(32);
const eq = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };
const sign = (exp, via) => { const p = exp + '-' + via; return p + '.' + crypto.createHmac('sha256', KEY).update(p).digest('hex'); };
const parse = (t) => { const [p, h] = String(t || '').split('.'); if (!p || !h) return null; const [exp, via] = p.split('-'); if (+exp < Date.now() || !eq(h, crypto.createHmac('sha256', KEY).update(p).digest('hex'))) return null; return { via }; };
// ---- Google sign-in (optional): google.txt -> line 1 = OAuth Client ID, line 2 = allowed emails (comma separated)
function googleCfg() {
  let id = process.env.GOOGLE_CLIENT_ID || '', mails = process.env.ADMIN_EMAILS || '';
  try { const l = fs.readFileSync(path.join(ROOT, 'google.txt'), 'utf8').split(/\r?\n/).map((x) => x.trim()); id = id || l[0] || ''; mails = mails || l[1] || ''; } catch (_) {}
  return { id: id.trim(), mails: (mails || 'rauflabs123@gmail.com').toLowerCase().split(/[,\s]+/).filter(Boolean) };
}
const fails = new Map();

// ---- tiny zip reader (central directory, stored/deflate) — no dependency
function readZip(buf) {
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip');
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16); const out = [];
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad zip');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nl).toString('utf8'); p += 46 + nl + xl + cl;
    if (name.endsWith('/')) continue;
    const ln = buf.readUInt16LE(lo + 26), lx = buf.readUInt16LE(lo + 28), ds = lo + 30 + ln + lx, raw = buf.slice(ds, ds + csize);
    out.push({ name, data: method === 0 ? raw : zlib.inflateRawSync(raw) });
  }
  return out;
}
const PROTECT = [/^session\//, /^multi_sessions\//, /^node_modules\//, /^backups\//, /^admin\.txt$/, /^ngrok\.txt$/, /^\.env/, /^data\/admin\.json$/, /^google\.txt$/, /^package-lock\.json$/];
const state = { busy: false, msg: 'idle' };
function upgrade(buf) {
  const files = readZip(buf);
  const pk = files.find((f) => /(^|\/)package\.json$/.test(f.name) && f.name.split('/').length <= 2);
  if (!pk || !files.some((f) => /(^|\/)index\.js$/.test(f.name))) throw new Error('This zip does not look like a KING OF BOTS bot (package.json / index.js missing).');
  const prefix = pk.name.includes('/') ? pk.name.split('/')[0] + '/' : '';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-'), bk = path.join(ROOT, 'backups', stamp);
  let wrote = 0, oldPkg = ''; try { oldPkg = fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'); } catch (_) {}
  for (const f of files) {
    let rel = f.name.replace(/\\/g, '/'); if (prefix) { if (!rel.startsWith(prefix)) continue; rel = rel.slice(prefix.length); }
    if (!rel || rel.startsWith('/') || rel.split('/').includes('..') || PROTECT.some((r) => r.test(rel))) continue;
    const dest = path.join(ROOT, rel); if (!dest.startsWith(ROOT + path.sep)) continue;
    if (fs.existsSync(dest)) { try { fs.mkdirSync(path.dirname(path.join(bk, rel)), { recursive: true }); fs.copyFileSync(dest, path.join(bk, rel)); } catch (_) {} }
    fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, f.data); wrote++;
  }
  return { wrote, depsChanged: oldPkg !== pk.data.toString('utf8'), backup: 'backups/' + stamp };
}
function finish(depsChanged) {
  const restart = () => { state.msg = 'restarting…'; setTimeout(() => process.exit(0), 1500); };
  if (!depsChanged) return restart();
  state.msg = 'installing packages (can take a few minutes)…';
  const c = cp.spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: ROOT });
  const feed = (d) => String(d).split('\n').filter(Boolean).slice(-3).forEach((l) => console.log('[npm]', l.slice(0, 200)));
  c.stdout.on('data', feed); c.stderr.on('data', feed); c.on('error', () => { state.busy = false; state.msg = 'npm failed - restart manually'; });
  c.on('close', (code) => { console.log('[upgrade] npm install finished with code', code); restart(); });
}

function mount(app, express) {
  console.log('[admin] Admin panel ready at /admin' + (usingDefault() ? ' (still using the DEFAULT password - change it inside Admin > Security)' : ''));
  const sess = (req) => parse((req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  const auth = (req, res, next) => { const t = sess(req); if (!t) return res.status(401).json({ ok: false, error: 'Please log in again.' }); req.via = t.via; next(); };
  // upgrade / restart can replace the bot's code, so they stay locked while the well-known default password is still in use
  const strong = (req, res, next) => (req.via === 'g' || !usingDefault() ? next() : res.status(403).json({ ok: false, error: 'Change the default password first (Admin > Security), then upgrade.' }));
  const limited = (req, res) => { const f = (fails.get(req.ip) || []).filter((t) => Date.now() - t < 15 * 60e3); fails.set(req.ip, f); if (f.length >= 5) { res.status(429).json({ ok: false, error: 'Too many wrong attempts. Try again in 15 minutes.' }); return true; } return false; };
  const bad = (req) => { const f = fails.get(req.ip) || []; f.push(Date.now()); fails.set(req.ip, f); };
  app.get('/api/admin/config', (_q, res) => res.json({ ok: true, google: googleCfg().id || '' }));
  app.post('/api/admin/login', (req, res) => {
    if (limited(req, res)) return;
    if (!checkPassword(req.body?.password || '')) { bad(req); console.log('[admin] wrong password attempt'); return res.status(401).json({ ok: false, error: 'Wrong password.' }); }
    fails.delete(req.ip); res.json({ ok: true, token: sign(Date.now() + 12 * 3600e3, 'p'), defaultPassword: usingDefault() });
  });
  app.post('/api/admin/google', async (req, res) => {
    if (limited(req, res)) return;
    const g = googleCfg(); if (!g.id) return res.status(400).json({ ok: false, error: 'Google login is not set up yet.' });
    try {
      const credential = String(req.body?.credential || ''); if (credential.length < 100 || credential.length > 4000) throw new Error('bad token');
      const r = await require('axios').get('https://oauth2.googleapis.com/tokeninfo', { params: { id_token: credential }, timeout: 15000, validateStatus: () => true });
      const d = r.data || {};
      if (r.status !== 200 || d.aud !== g.id || String(d.email_verified) !== 'true' || !g.mails.includes(String(d.email || '').toLowerCase())) { bad(req); console.log('[admin] Google login refused for', String(d.email || '?').slice(0, 60)); return res.status(403).json({ ok: false, error: 'This Google account is not allowed.' }); }
      console.log('[admin] Google login:', d.email); fails.delete(req.ip);
      res.json({ ok: true, token: sign(Date.now() + 12 * 3600e3, 'g'), email: d.email, defaultPassword: usingDefault() });
    } catch (e) { res.status(400).json({ ok: false, error: 'Google sign-in failed. Try again.' }); }
  });
  app.post('/api/admin/password', auth, (req, res) => {
    const cur = String(req.body?.current || ''), nw = String(req.body?.next || '');
    if (fixedPassword()) return res.status(400).json({ ok: false, error: 'The password is set in admin.txt / ADMIN_PASSWORD. Change it there.' });
    if (req.via !== 'g' && !checkPassword(cur)) return res.status(401).json({ ok: false, error: 'Current password is wrong.' });
    if (nw.length < 8 || nw.length > 80) return res.status(400).json({ ok: false, error: 'New password must be 8 to 80 characters.' });
    if (nw === DEFAULT_PASS) return res.status(400).json({ ok: false, error: 'Choose a different password than the default.' });
    try { savePassword(nw); } catch (e) { return res.status(500).json({ ok: false, error: 'Could not save the password.' }); }
    KEY = crypto.randomBytes(32);           // every older login token stops working
    console.log('[admin] password changed'); res.json({ ok: true, token: sign(Date.now() + 12 * 3600e3, req.via || 'p') });
  });
  const CL = () => { try { return require('./cluster').get(); } catch (_) { return null; } };
  app.get('/api/admin/workers', auth, async (_q, res) => {
    const c = CL(); if (!c) return res.json({ ok: true, cluster: false });
    try { res.json({ ok: true, cluster: true, me: c.name, workers: await c.workers(), sessions: await c.listSessions() }); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e).slice(0, 100) }); }
  });
  app.get('/api/admin/overview', auth, async (_q, res) => {
    let version = '?'; try { version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version; } catch (_) {}
    let list = []; try { const dir = multi?.DATA_DIR || path.join(ROOT, 'multi_sessions'); list = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && /^\d{5,16}$/.test(d.name)).map((d) => ({ number: d.name, active: !!multi?.getSession(d.name), since: fs.statSync(path.join(dir, d.name)).mtime })); } catch (_) {}
    let cmds = 0; try { cmds = fs.readdirSync(path.join(ROOT, 'commands')).filter((f) => f.endsWith('.js')).length; } catch (_) {}
    if (CL()) { try { list = (await CL().listSessions()).map((x) => ({ number: x.number, active: x.active, since: x.since, worker: x.worker })); } catch (_) {} }
    res.json({ ok: true, version, node: process.version, uptime: Math.round(process.uptime()), memMB: Math.round(process.memoryUsage().rss / 1048576), platform: process.platform, commands: cmds, sessions: list, upgrade: state, defaultPassword: usingDefault(), google: !!googleCfg().id });
  });
  app.post('/api/admin/session/remove', auth, async (req, res) => {
    const n = String(req.body?.number || '').replace(/\D/g, ''); if (n.length < 5) return res.status(400).json({ ok: false, error: 'Bad number' });
    try { if (CL()) await CL().removeNumber(n); else await multi.removeSession(n); console.log('[admin] session removed:', n); res.json({ ok: true }); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e).slice(0, 100) }); }
  });
  // Console: a small, safe set of panel commands (no shell access)
  app.post('/api/admin/command', auth, async (req, res) => {
    const line = String(req.body?.cmd || '').replace(/^[.\/!]/, '').trim().slice(0, 200); if (!line) return res.status(400).json({ ok: false, error: 'Type a command.' });
    const [c0, ...rest] = line.split(/\s+/), cmd = c0.toLowerCase(), arg = rest.join(' ').trim(), out = [];
    console.log('[admin] > ' + line);
    try {
      const bc = require('./botConfig');
      if (cmd === 'help') out.push('help | status | sessions | prefix <symbol> | botname <name> | owner <name> | telegram <https link> | website <https link> | mode public|private | clearlogs | restart');
      else if (cmd === 'status') { let v = '?'; try { v = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version; } catch (_) {} out.push(`version ${v} | uptime ${Math.round(process.uptime() / 60)} min | memory ${Math.round(process.memoryUsage().rss / 1048576)} MB`); }
      else if (cmd === 'sessions') { const dir = multi?.DATA_DIR || path.join(ROOT, 'multi_sessions'); let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) {} const l = ents.filter((d) => d.isDirectory() && /^\d{5,16}$/.test(d.name)).map((d) => '+' + d.name + (multi?.getSession(d.name) ? ' online' : ' offline')); out.push(l.length ? l.join('\n') : 'No paired sessions.'); }
      else if (cmd === 'prefix' || cmd === 'botname' || cmd === 'owner' || cmd === 'telegram' || cmd === 'website') { const key = { prefix: 'prefix', botname: 'botName', owner: 'botOwner', telegram: 'telegramLink', website: 'websiteLink' }[cmd]; if (!arg) out.push(`${cmd}: ${require('../settings')[key] || '(not set)'}`); else { const r = bc.set(key, arg); out.push(`${cmd}: ${r.old} -> ${r.next}`); } }
      else if (cmd === 'mode') { if (!/^(public|private)$/i.test(arg)) throw new Error('Use: mode public  or  mode private'); const f = path.join(ROOT, 'data', 'messageCount.json'); let j = {}; try { j = JSON.parse(fs.readFileSync(f, 'utf8')) || {}; } catch (_) {} j.isPublic = arg.toLowerCase() === 'public'; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(j)); out.push('mode: ' + arg.toLowerCase()); }
      else if (cmd === 'clearlogs') { LOGS.length = 0; out.push('logs cleared'); }
      else if (cmd === 'restart') { if (!(req.via === 'g' || !usingDefault())) throw new Error('Change the default password first (Security tab).'); out.push('restarting…'); setTimeout(() => process.exit(0), 900); }
      else throw new Error('Unknown command. Type help.');
    } catch (e) { return res.status(400).json({ ok: false, error: String(e.message || e).slice(0, 160) }); }
    out.forEach((o) => console.log('[admin] ' + o)); res.json({ ok: true, out });
  });
  app.get('/api/admin/logs', auth, (_q, res) => res.json({ ok: true, lines: LOGS.slice(-250) }));
  app.post('/api/admin/restart', auth, strong, (_q, res) => { console.log('[admin] restart requested'); res.json({ ok: true }); setTimeout(() => process.exit(0), 900); });
  app.get('/api/admin/upgrade/status', auth, (_q, res) => res.json({ ok: true, ...state }));
  app.post('/api/admin/upgrade', auth, strong, express.raw({ type: () => true, limit: '90mb' }), (req, res) => {
    if (state.busy) return res.status(409).json({ ok: false, error: 'An upgrade is already running.' });
    try {
      if (!Buffer.isBuffer(req.body) || req.body.length < 1000) throw new Error('No zip received.');
      state.busy = true; state.msg = 'applying files…';
      const r = upgrade(req.body); console.log('[admin] upgrade applied:', r.wrote, 'files, backup in', r.backup);
      res.json({ ok: true, files: r.wrote, depsChanged: r.depsChanged, backup: r.backup }); finish(r.depsChanged);
    } catch (e) { state.busy = false; state.msg = 'idle'; res.status(400).json({ ok: false, error: String(e.message || e).slice(0, 150) }); }
  });
}
module.exports = { mount, readZip, upgrade };
