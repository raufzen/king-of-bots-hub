'use strict';
// KING OF BOTS - cluster storage. One shared place (MongoDB) where every panel (hub + workers) meets:
//   workers   : who is alive and how busy                 (heartbeat)
//   leases    : which worker is running which number       (one owner at a time)
//   sessions  : one small record per linked number
//   files     : the session files of every number (login keys + settings), one record per file
//   jobs      : "create a pairing code" / "remove this number" requests from the website or admin panel
// MemoryStore has the same methods and is used by the self-test; MongoStore is the real thing.

const COL = { workers: 'kob_workers', leases: 'kob_leases', sessions: 'kob_sessions', files: 'kob_files', jobs: 'kob_jobs' };

class MemoryStore {
  constructor() { this.w = new Map(); this.l = new Map(); this.s = new Map(); this.f = new Map(); this.j = new Map(); this.seq = 0; }
  async init() {}
  async close() {}
  async workerBeat(name, doc) { this.w.set(name, { _id: name, ...doc }); }
  async workersAll() { return [...this.w.values()].map((x) => ({ ...x })); }
  async workerDelete(name) { this.w.delete(name); }
  async leaseClaim(n, owner, ttl, extra = {}) {
    const now = Date.now(), cur = this.l.get(n);
    if (cur && cur.owner !== owner && cur.expires >= now) return false;
    this.l.set(n, { _id: n, owner, expires: now + ttl, ...extra }); return true;
  }
  async leaseRenew(n, owner, ttl, extra = {}) {
    const cur = this.l.get(n); if (!cur || cur.owner !== owner) return false;
    this.l.set(n, { ...cur, expires: Date.now() + ttl, ...extra }); return true;
  }
  async leaseRelease(n, owner) { const c = this.l.get(n); if (c && c.owner === owner) this.l.delete(n); }
  async leaseGet(n) { const c = this.l.get(n); return c ? { ...c } : null; }
  async leasesAll() { return [...this.l.values()].map((x) => ({ ...x })); }
  async sessionUpsert(n, patch) { this.s.set(n, { ...(this.s.get(n) || { _id: n }), ...patch }); }
  async sessionGet(n) { const c = this.s.get(n); return c ? { ...c } : null; }
  async sessionsAll() { return [...this.s.values()].map((x) => ({ ...x })); }
  async sessionDelete(n) { this.s.delete(n); }
  async filePut(d) { this.f.set(d.number + '|' + d.rel, { ...d }); }
  async fileMetas(n) { return [...this.f.values()].filter((x) => x.number === n).map((x) => ({ rel: x.rel, size: x.size, mtime: x.mtime })); }
  async fileGet(n, rel) { const c = this.f.get(n + '|' + rel); return c ? { ...c } : null; }
  async fileDelete(n, rel) { this.f.delete(n + '|' + rel); }
  async filesDelete(n) { for (const k of [...this.f.keys()]) if (this.f.get(k).number === n) this.f.delete(k); }
  async jobCreate(doc) { const id = 'j' + (++this.seq); this.j.set(id, { _id: id, createdAt: Date.now(), ...doc }); return id; }
  async jobGet(id) { const c = this.j.get(id); return c ? { ...c } : null; }
  async jobUpdate(id, patch) { const c = this.j.get(id); if (c) this.j.set(id, { ...c, ...patch }); }
  async jobClaim(type, worker) {
    const c = [...this.j.values()].filter((x) => x.type === type && x.status === 'queued').sort((a, b) => a.createdAt - b.createdAt)[0];
    if (!c) return null; c.status = 'claimed'; c.worker = worker; c.claimedAt = Date.now(); return { ...c };
  }
  async jobClaimRemove(numbers, worker) {
    const out = [];
    for (const c of this.j.values()) if (c.type === 'remove' && c.status === 'queued' && numbers.includes(c.number)) { c.status = 'claimed'; c.worker = worker; out.push({ ...c }); }
    return out;
  }
  async jobsCleanup(ms) { const t = Date.now() - ms; for (const [k, v] of this.j) if (v.createdAt < t) this.j.delete(k); }
}

class MongoStore {
  constructor(uri, dbName) { this.uri = uri; this.dbName = dbName || 'kingofbots'; }
  async init() {
    const { MongoClient } = require('mongodb');
    this.client = new MongoClient(this.uri, { serverSelectionTimeoutMS: 15000, maxPoolSize: 8 });
    await this.client.connect();
    const db = this.client.db(this.dbName);
    this.c = {}; for (const k of Object.keys(COL)) this.c[k] = db.collection(COL[k]);
    await this.c.files.createIndex({ number: 1 }).catch(() => {});
    await this.c.jobs.createIndex({ type: 1, status: 1, createdAt: 1 }).catch(() => {});
    await this.c.jobs.createIndex({ createdAt: 1 }, { expireAfterSeconds: 3600 }).catch(() => {});   // old jobs vanish by themselves (createdAt is a Date)
  }
  async close() { try { await this.client.close(); } catch (_) {} }
  async workerBeat(name, doc) { await this.c.workers.updateOne({ _id: name }, { $set: doc }, { upsert: true }); }
  async workersAll() { return this.c.workers.find({}).toArray(); }
  async workerDelete(name) { await this.c.workers.deleteOne({ _id: name }); }
  async leaseClaim(n, owner, ttl, extra = {}) {
    const now = Date.now();
    try {
      const r = await this.c.leases.findOneAndUpdate({ _id: n, $or: [{ owner }, { expires: { $lt: now } }] }, { $set: { owner, expires: now + ttl, ...extra } }, { upsert: true, returnDocument: 'after' });
      const doc = r && r.value !== undefined ? r.value : r;
      return !!doc && doc.owner === owner;
    } catch (e) { if (e && e.code === 11000) return false; throw e; }
  }
  async leaseRenew(n, owner, ttl, extra = {}) { const r = await this.c.leases.updateOne({ _id: n, owner }, { $set: { expires: Date.now() + ttl, ...extra } }); return r.matchedCount === 1; }
  async leaseRelease(n, owner) { await this.c.leases.deleteOne({ _id: n, owner }); }
  async leaseGet(n) { return this.c.leases.findOne({ _id: n }); }
  async leasesAll() { return this.c.leases.find({}).toArray(); }
  async sessionUpsert(n, patch) { await this.c.sessions.updateOne({ _id: n }, { $set: patch }, { upsert: true }); }
  async sessionGet(n) { return this.c.sessions.findOne({ _id: n }); }
  async sessionsAll() { return this.c.sessions.find({}).toArray(); }
  async sessionDelete(n) { await this.c.sessions.deleteOne({ _id: n }); }
  async filePut(d) { await this.c.files.updateOne({ _id: d.number + '|' + d.rel }, { $set: d }, { upsert: true }); }
  async fileMetas(n) { return this.c.files.find({ number: n }, { projection: { rel: 1, size: 1, mtime: 1 } }).toArray(); }
  async fileGet(n, rel) { return this.c.files.findOne({ _id: n + '|' + rel }); }
  async fileDelete(n, rel) { await this.c.files.deleteOne({ _id: n + '|' + rel }); }
  async filesDelete(n) { await this.c.files.deleteMany({ number: n }); }
  async jobCreate(doc) { const r = await this.c.jobs.insertOne({ ...doc, createdAt: new Date(), ts: Date.now() }); return String(r.insertedId); }
  async jobGet(id) { const { ObjectId } = require('mongodb'); return this.c.jobs.findOne({ _id: new ObjectId(id) }); }
  async jobUpdate(id, patch) { const { ObjectId } = require('mongodb'); await this.c.jobs.updateOne({ _id: new ObjectId(id) }, { $set: patch }); }
  async jobClaim(type, worker) {
    const r = await this.c.jobs.findOneAndUpdate({ type, status: 'queued' }, { $set: { status: 'claimed', worker, claimedAt: Date.now() } }, { sort: { ts: 1 }, returnDocument: 'after' });
    const doc = r && r.value !== undefined ? r.value : r;
    return doc ? { ...doc, _id: String(doc._id) } : null;
  }
  async jobClaimRemove(numbers, worker) {
    const out = [];
    for (let i = 0; i < 10; i++) {
      const r = await this.c.jobs.findOneAndUpdate({ type: 'remove', status: 'queued', number: { $in: numbers } }, { $set: { status: 'claimed', worker, claimedAt: Date.now() } }, { returnDocument: 'after' });
      const doc = r && r.value !== undefined ? r.value : r; if (!doc) break; out.push({ ...doc, _id: String(doc._id) });
    }
    return out;
  }
  async jobsCleanup() {}
}

module.exports = { MemoryStore, MongoStore };
