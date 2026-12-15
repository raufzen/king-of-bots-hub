'use strict';
// KING OF BOTS - hub + workers.
//
//   MONGODB_URI   shared database (same value on every panel). Leave it empty = normal single-panel bot, nothing changes.
//   ROLE          hub    : the panel that has the website, admin panel, Telegram and the main bot (default when MONGODB_URI is set)
//                 worker : extra panel that only runs linked numbers (no website, no main bot)
//   WORKER_NAME   a short unique name for this panel, e.g. panel2 (default: hostname)
//   CLUSTER_CAP   how many linked numbers this panel may run (default 20 on a worker, 10 on the hub; 0 on the hub = hub runs none)
//
// Every linked number is run by exactly ONE panel at a time (a "lease" that is renewed every few seconds). If a panel stops, its numbers
// move to another panel within about 45 seconds. Session files are kept in the shared database, so any panel can continue them.
const fs = require('fs-extra');
const path = require('path');
const os = require('os');

const TTL = 40000, TICK = 4000, PUSH_EVERY = 20000, ALIVE = 20000, MAXF = 1.5 * 1024 * 1024;

function create(opts) {
  const { store, multi, name, role } = opts;
  const cap = Math.max(0, Number(opts.cap) || 0);
  const authRoot = opts.authRoot, dataRoot = opts.dataRoot;
  const log = opts.log || ((...a) => console.log('[cluster]', ...a));
  const owned = new Map();            // number -> { sig: Map(rel -> "size:mtime"), since, rev }
  const backoff = new Map();          // number -> time until which we do not try again
  const started = Date.now();
  let timer = null, ticking = false, lastPush = 0, stopped = false;

  const authDir = (n) => path.join(authRoot, n), dataDir = (n) => path.join(dataRoot, n);
  const jid = (n) => n;

  function walk(dir, prefix) {
    const out = [];
    (function go(d, rel) {
      let list = []; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
      for (const e of list) {
        const abs = path.join(d, e.name), r = rel ? rel + '/' + e.name : e.name;
        if (e.isDirectory()) go(abs, r);
        else if (e.isFile()) { try { const st = fs.statSync(abs); if (st.size <= MAXF && !/\.tmp$/.test(e.name)) out.push({ rel: prefix + r, abs, size: st.size, mtime: Math.round(st.mtimeMs) }); } catch (_) {} }
      }
    })(dir, '');
    return out;
  }
  function target(n, rel) {
    const clean = rel.slice(2).split('/').filter((x) => x && x !== '..' && x !== '.').join(path.sep);
    return path.join(rel.startsWith('a/') ? authDir(n) : dataDir(n), clean);
  }
  function registered(n) { try { return !!fs.readJsonSync(path.join(authDir(n), 'creds.json')).registered; } catch (_) { return false; } }
  function ownerOf(n) { try { return fs.readJsonSync(path.join(authDir(n), 'session.json')).ownerId; } catch (_) { return undefined; } }
  const load = () => owned.size;

  /* ---------- files <-> database ---------- */
  async function pushNumber(n) {
    const st = owned.get(n); if (!st) return;
    const all = walk(authDir(n), 'a/').concat(walk(dataDir(n), 'd/')), seen = new Set();
    const isReg = registered(n);
    for (const f of all) {
      seen.add(f.rel);
      if (!isReg && f.rel.startsWith('a/')) continue;                 // a code that was never entered must not be saved
      const sig = f.size + ':' + f.mtime; if (st.sig.get(f.rel) === sig) continue;
      await store.filePut({ number: n, rel: f.rel, b64: fs.readFileSync(f.abs).toString('base64'), size: f.size, mtime: f.mtime, by: name });
      st.sig.set(f.rel, sig);
    }
    for (const rel of [...st.sig.keys()]) if (!seen.has(rel)) { await store.fileDelete(n, rel); st.sig.delete(rel); }
    if (isReg) await store.sessionUpsert(n, { registered: true, ownerId: ownerOf(n) || n, updatedAt: Date.now(), by: name });
  }
  async function pullFiles(n, onlyData, wipeAuth) {
    const metas = await store.fileMetas(n), st = owned.get(n);
    if (wipeAuth && !onlyData) { try { await fs.remove(authDir(n)); } catch (_) {} }
    const todo = metas.filter((m) => (onlyData ? m.rel.startsWith('d/') : true));
    for (let i = 0; i < todo.length; i += 16) {
      await Promise.all(todo.slice(i, i + 16).map(async (m) => {
        const dst = target(n, m.rel);
        if (m.rel.startsWith('d/')) { try { if (Math.round(fs.statSync(dst).mtimeMs) >= m.mtime) { if (st) st.sig.set(m.rel, m.size + ':' + Math.round(fs.statSync(dst).mtimeMs)); return; } } catch (_) {} }
        const d = await store.fileGet(n, m.rel); if (!d) return;
        await fs.ensureDir(path.dirname(dst)); await fs.writeFile(dst, Buffer.from(d.b64, 'base64'));
        try { const t = new Date(m.mtime); fs.utimesSync(dst, t, t); } catch (_) {}
        if (st) st.sig.set(m.rel, m.size + ':' + m.mtime);
      }));
    }
  }
  /** website saved a bot profile on the hub -> make the files available to whichever panel runs this number */
  async function pushProfile(n) {
    n = String(n);
    const remote = new Map((await store.fileMetas(n)).map((m) => [m.rel, m.mtime]));
    for (const f of walk(dataDir(n), 'd/')) {
      if (!/^d\/(botConfig\.json|edit\.json|assets\/.+)$/.test(f.rel)) continue;
      if ((remote.get(f.rel) || 0) >= f.mtime) continue;
      await store.filePut({ number: n, rel: f.rel, b64: fs.readFileSync(f.abs).toString('base64'), size: f.size, mtime: f.mtime, by: name });
    }
    await store.sessionUpsert(n, { dataRev: Date.now(), dataBy: name });
  }

  /* ---------- starting / stopping numbers ---------- */
  async function acquire(n, extra) {
    const ok = await store.leaseClaim(jid(n), name, TTL, extra || { connected: false });
    if (ok) owned.set(n, { sig: new Map(), since: Date.now(), rev: 0 });
    return ok;
  }
  async function drop(n, deleteAll) {
    owned.delete(n);
    try { await store.leaseRelease(jid(n), name); } catch (_) {}
    if (deleteAll) { try { await store.filesDelete(n); await store.sessionDelete(n); } catch (_) {} }
  }
  async function startOwned(n, ownerId, handlers, reconnect) {
    try { await multi.createPairedSession(ownerId || n, n, handlers || {}, reconnect); }
    catch (e) { log('start failed', n, e && e.message); await drop(n, false); backoff.set(n, Date.now() + 60000); throw e; }
  }

  /* ---------- the periodic loop ---------- */
  function liveWorkers(ws) { const now = Date.now(); return ws.filter((w) => now - w.at < ALIVE); }
  async function tick() {
    if (ticking || stopped) return; ticking = true;
    try {
      const now = Date.now();
      // 1. renew what we own; give up on what we lost or what no longer runs
      for (const [n, st] of [...owned]) {
        const s = multi.getSession(n);
        if (!s && now - st.since > 25000) {
          const gone = !fs.existsSync(authDir(n));
          await drop(n, gone); log('released', n, gone ? '(removed)' : ''); continue;
        }
        const ok = await store.leaseRenew(jid(n), name, TTL, { connected: !!(s && s.sock && s.sock.user), at: now });
        if (!ok) { log('lost', n, '- stopping here'); owned.delete(n); try { multi.stopLocal(n); } catch (_) {} }
      }
      // 2. numbers started here by other means (.pair, Telegram, old sessions) join the cluster
      for (const n of multi.listNumbers()) {
        if (owned.has(n)) continue;
        if (!(await acquire(n))) { log('conflict', n, '- another panel owns it, stopping here'); try { multi.stopLocal(n); } catch (_) {} }
      }
      // 3. heartbeat
      const ws = await store.workersAll();
      await store.workerBeat(name, { at: now, role, cap, load: load(), started, uptime: Math.round(process.uptime()), memMB: Math.round(process.memoryUsage().rss / 1048576), host: os.hostname(), numbers: [...owned.keys()].slice(0, 200) });
      // 4. remove requests for numbers we run
      if (owned.size) for (const j of await store.jobClaimRemove([...owned.keys()], name)) {
        try { await multi.removeSession(j.number); await store.jobUpdate(j._id, { status: 'done' }); } catch (e) { await store.jobUpdate(j._id, { status: 'error', error: String(e && e.message).slice(0, 100) }); }
      }
      // 5. save changed files
      if (now - lastPush >= PUSH_EVERY) { lastPush = now; for (const n of [...owned.keys()]) { try { await pushNumber(n); } catch (e) { log('save failed', n, e && e.message); } } }
      // 6. settings changed on the hub (website "edit my bot") -> apply to numbers we run
      if (owned.size) {
        const metas = new Map((await store.sessionsAll()).map((m) => [m._id, m]));
        for (const [n, st] of owned) { const m = metas.get(n); if (m && m.dataRev && m.dataBy !== name && m.dataRev !== st.rev) { st.rev = m.dataRev; try { await pullFiles(n, true, false); } catch (_) {} } }
      }
      // 7. take new work when we have room and are among the least busy
      if (load() < cap) {
        const lw = liveWorkers(ws).filter((w) => w._id !== name), minLoad = Math.min(load(), ...lw.filter((w) => w.cap > w.load).map((w) => w.load));
        if (load() <= minLoad) {
          const job = await store.jobClaim('pair', name);
          if (job) await runPairJob(job);
          else await adoptOrphans(1);
        }
      }
    } catch (e) { log('tick error:', e && e.message); }
    ticking = false;
  }
  async function adoptOrphans(max) {
    const now = Date.now(), leases = new Map((await store.leasesAll()).map((l) => [l._id, l]));
    const list = (await store.sessionsAll()).filter((m) => m.registered && !owned.has(m._id) && !((leases.get(m._id) || {}).expires >= now) && !(backoff.get(m._id) > now));
    list.sort(() => Math.random() - 0.5);
    for (const m of list.slice(0, max)) {
      if (load() >= cap) return;
      const n = m._id;
      if (!(await acquire(n))) continue;
      try {
        await pullFiles(n, false, true); owned.get(n).rev = m.dataRev || 0;
        log('taking over', n);
        await startOwned(n, m.ownerId, { onError: (e) => log('number', n, e && e.message) }, true);
      } catch (_) { /* startOwned already released it */ }
    }
  }
  async function runPairJob(job) {
    const n = String(job.number);
    const fail = (msg) => store.jobUpdate(job._id, { status: 'error', error: msg });
    try {
      const l = await store.leaseGet(jid(n));
      if (l && l.expires >= Date.now() && l.owner !== name) { return l.connected ? store.jobUpdate(job._id, { status: 'done', alreadyLinked: true }) : fail('This number is being prepared. Please wait a moment.'); }
      if (!owned.has(n) && !(await acquire(n))) return fail('This number is being prepared. Please wait a moment.');
      try { await pullFiles(n, true, false); } catch (_) {}
      let finished = false;
      await multi.createPairedSession(job.ownerId || ('web:' + n), n, {
        onCode: (code) => { finished = true; store.jobUpdate(job._id, { status: 'code', code }).catch(() => {}); },
        onConnected: () => {},
        onError: (e) => { if (!finished) { finished = true; fail(String((e && e.message) || 'Could not create the code.').slice(0, 160)); } }
      });
    } catch (e) { await fail(String((e && e.message) || 'Could not create the code.').slice(0, 160)); if (!multi.getSession(n)) await drop(n, false); }
  }

  /* ---------- API used by the hub (website + admin) ---------- */
  async function requestCode(number, ownerId) {
    const ws = liveWorkers(await store.workersAll()).filter((w) => w.cap > w.load);
    if (!ws.length) throw new Error('No bot server has free space right now. Please try again in a little while.');
    const id = await store.jobCreate({ type: 'pair', number, ownerId: ownerId || ('web:' + number), status: 'queued' });
    const end = Date.now() + 50000;
    while (Date.now() < end) {
      await new Promise((r) => setTimeout(r, 700));
      const j = await store.jobGet(id); if (!j) continue;
      if (j.status === 'code') return { code: j.code };
      if (j.status === 'done' && j.alreadyLinked) return { alreadyLinked: true };
      if (j.status === 'error') throw new Error(j.error || 'Could not create the code.');
    }
    await store.jobUpdate(id, { status: 'expired' }).catch(() => {});
    throw new Error('No bot server answered in time. Please try again.');
  }
  async function isLinked(number) { const l = await store.leaseGet(jid(number)); return !!(l && l.expires >= Date.now() && l.connected); }
  async function removeNumber(number) {
    const n = String(number), l = await store.leaseGet(jid(n));
    if (owned.has(n) || !l || l.expires < Date.now()) { try { await multi.removeSession(n); } catch (_) {} await drop(n, true); return { local: true }; }
    const id = await store.jobCreate({ type: 'remove', number: n, status: 'queued' });
    const end = Date.now() + 20000;
    while (Date.now() < end) { await new Promise((r) => setTimeout(r, 700)); const j = await store.jobGet(id); if (j && j.status === 'done') return { remote: l.owner }; if (j && j.status === 'error') throw new Error(j.error); }
    throw new Error('The panel running this number did not answer. Try again in a moment.');
  }
  async function listSessions() {
    const now = Date.now(), leases = new Map((await store.leasesAll()).map((l) => [l._id, l])), out = [];
    for (const m of await store.sessionsAll()) { const l = leases.get(m._id); out.push({ number: m._id, active: !!(l && l.expires >= now && l.connected), worker: l && l.expires >= now ? l.owner : null, since: m.updatedAt }); }
    return out;
  }
  async function workers() {
    const now = Date.now(), leases = await store.leasesAll();
    return (await store.workersAll()).map((w) => ({ name: w._id, role: w.role, alive: now - w.at < ALIVE, ageSec: Math.round((now - w.at) / 1000), cap: w.cap, load: w.load, uptime: w.uptime, memMB: w.memMB, host: w.host, numbers: leases.filter((l) => l.owner === w._id && l.expires >= now).map((l) => l._id) }));
  }
  /** called by multiSession when a number was logged out / removed on purpose */
  function onRemoved(n) { n = String(n); if (owned.has(n)) drop(n, true).catch(() => {}); else store.filesDelete(n).then(() => store.sessionDelete(n)).catch(() => {}); }

  function start() {
    if (timer) return; stopped = false; timer = setInterval(tick, TICK); timer.unref && timer.unref(); setTimeout(tick, 800);
    log(`${role} "${name}" is up (can run ${cap} number${cap === 1 ? '' : 's'})`);
  }
  async function stop() { stopped = true; clearInterval(timer); timer = null; try { await store.workerDelete(name); } catch (_) {} for (const n of [...owned.keys()]) { try { await store.leaseRelease(jid(n), name); } catch (_) {} } }
  async function flush() { for (const n of [...owned.keys()]) await pushNumber(n); }
  return { start, stop, tick, flush, requestCode, isLinked, removeNumber, listSessions, workers, onRemoved, pushProfile, owned, name, role, cap, store };
}

/* ---------- the real instance, built from the panel's environment ---------- */
let inst = null;
function enabled() { return !!String(process.env.MONGODB_URI || '').trim(); }
function role() { if (!enabled()) return 'single'; return String(process.env.ROLE || 'hub').toLowerCase() === 'worker' ? 'worker' : 'hub'; }
// A panel needs its OWN name. If WORKER_NAME is not set, a random one is made once and remembered (data/panel_id.txt).
function panelName(r) {
  const clean = (x) => String(x || '').replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 30);
  if (clean(process.env.WORKER_NAME)) return clean(process.env.WORKER_NAME);
  const file = path.resolve(process.cwd(), 'data', 'panel_id.txt');
  try { const v = clean(fs.readFileSync(file, 'utf8')); if (v) return v; } catch (_) {}
  const v = (r === 'hub' ? 'hub-' : 'worker-') + Math.random().toString(36).slice(2, 7);
  try { fs.ensureDirSync(path.dirname(file)); fs.writeFileSync(file, v); } catch (_) {}
  return v;
}
async function init() {
  if (inst || !enabled()) return inst;
  const { MongoStore } = require('./clusterStore');
  const store = new MongoStore(process.env.MONGODB_URI, process.env.MONGODB_DB);
  await store.init();
  const multi = require('./multiSession'), r = role();
  const capEnv = process.env.CLUSTER_CAP;
  const cap = capEnv !== undefined && capEnv !== '' ? Number(capEnv) : (r === 'worker' ? 20 : 10);
  inst = create({ store, multi, role: r, name: panelName(r), cap, authRoot: multi.DATA_DIR, dataRoot: path.resolve(process.cwd(), 'data', 'sessions') });
  inst.start();
  process.on('SIGTERM', () => { inst.stop().finally(() => process.exit(0)); });
  return inst;
}
function get() { return inst; }

/** worker panels: no website / main bot - only this loop (plus a tiny health page so panels that expect a port stay happy) */
async function bootWorker() {
  await init();
  const port = Number(process.env.PORT || process.env.SERVER_PORT || 0);
  if (port) require('http').createServer((q, s) => { s.setHeader('content-type', 'application/json'); s.end(JSON.stringify({ ok: true, role: 'worker', name: inst.name, load: inst.owned.size, cap: inst.cap })); }).listen(port, '0.0.0.0').on('error', () => {});
}

module.exports = { create, enabled, role, init, get, bootWorker };
