'use strict';
// KING OF BOTS x KnightBot API — primary/fallback provider layer
// API: https://knightbotapi.stream  (GET only, apikey query or X-API-Key header)
// Every helper here is used as PRIMARY where available, with the bot's existing
// providers kept as automatic fallback by each command/module.

const axios = require('axios');
const { extractText } = require('./cleanApiResponse');

const BASE = 'https://knightbotapi.stream';
const DEFAULT_KEY = 'knight';
const UA = 'KING-OF-BOTS-KNIGHT/1.0';
const MAX_BYTES = 150 * 1024 * 1024;

function apiKey() {
  return process.env.KNIGHTBOT_API_KEY || DEFAULT_KEY;
}

function cleanParams(params) {
  const out = {};
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null || v === '') continue;
    out[k] = v;
  }
  return out;
}

async function request(path, params = {}, options = {}) {
  const key = options.apikey || apiKey();
  const timeout = options.timeout || 30000;
  const responseType = options.responseType || 'json';
  const query = { apikey: key, ...cleanParams(params) };
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await axios.get(BASE + path, {
        params: query,
        timeout,
        responseType,
        maxContentLength: options.maxBytes || MAX_BYTES,
        maxBodyLength: options.maxBytes || MAX_BYTES,
        decompress: true,
        validateStatus: () => true,
        headers: {
          'User-Agent': UA,
          'Accept': '*/*',
          'X-API-Key': key,
          ...(options.headers || {})
        }
      });
      if (res.status >= 200 && res.status < 300) return res;
      const data = res.data;
      let msg = `HTTP ${res.status}`;
      if (data && typeof data === 'object') {
        msg += ': ' + (data?.result?.error || data.message || data.error || JSON.stringify(data).slice(0, 160));
      }
      const err = new Error(`KnightBot ${path} -> ${msg}`);
      err.status = res.status;
      err.data = data;
      // 4xx (incl. 429 rate-limit) will not improve by retrying; let caller fallback.
      if (res.status >= 400 && res.status < 500) { err.noRetry = true; throw err; }
      throw err;
    } catch (e) {
      lastError = e;
      if (e.noRetry || attempt >= 2) break;
      await new Promise(r => setTimeout(r, 500));
    }
  }
  throw lastError || new Error('KnightBot API unavailable');
}

async function getJson(path, params = {}, options = {}) {
  const res = await request(path, params, { ...options, responseType: 'json' });
  const data = res.data;
  if (data && typeof data === 'object') {
    if (data.success === false || data.status === false || (typeof data.status === 'number' && data.status >= 400 && data.status !== 200)) {
      const err = new Error(`KnightBot ${path} -> ${data?.result?.error || data.message || data.error || 'provider failure'}`);
      err.status = typeof data.status === 'number' ? data.status : 502;
      err.data = data;
      throw err;
    }
  }
  return data;
}

// KnightBot downloaders return `{ result: {...} }` for most routes, but search-style
// routes (/api/ytmp3?query=, /api/ytmp4?query=) return the media object at top-level.
function unwrap(data) {
  if (!data || typeof data !== 'object') return data;
  if (data.result !== undefined && data.result !== null) return data.result;
  return data;
}

function mediaUrl(data) {
  const r = unwrap(data);
  if (typeof r === 'string') return /^https?:\/\//i.test(r) ? r : '';
  if (!r || typeof r !== 'object') return '';
  const direct = r.download || r.dl_url || r.dl || r.video || r.audio || r.mp4 || r.mp3 || r.url;
  if (typeof direct === 'string' && /^https?:\/\//i.test(direct)) return direct;
  if (Array.isArray(r.images) && r.images[0]) return r.images[0];
  return '';
}

async function downloadBuffer(url, options = {}) {
  if (!url || !/^https?:\/\//i.test(String(url))) throw new Error('Invalid media URL');
  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: options.timeout || 90000,
    maxContentLength: options.maxBytes || MAX_BYTES,
    maxBodyLength: options.maxBytes || MAX_BYTES,
    decompress: true,
    validateStatus: s => s >= 200 && s < 400,
    headers: {
      'User-Agent': options.userAgent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36',
      'Accept': '*/*',
      'Accept-Encoding': 'identity',
      ...(options.headers || {})
    }
  });
  const buffer = Buffer.from(res.data);
  if (!buffer.length) throw new Error('KnightBot media download was empty');
  return { buffer, contentType: res.headers?.['content-type'] || '' };
}

async function fetchMedia(url, options = {}) {
  const { buffer, contentType } = await downloadBuffer(url, options);
  return { buffer, contentType };
}

// ───────────────────────────── AI ─────────────────────────────
function aiOutput(data) {
  const text = (extractText(data, { allowUrl: false }) || (typeof data === 'string' ? data : '')).trim();
  if (!text || /^<!doctype html|^<html\b/i.test(text)) throw new Error('KnightBot AI returned an empty/unreadable reply');
  return text;
}

async function aiChat(prompt, options = {}) {
  let q = String(prompt || '').trim();
  if (!q) throw new Error('KnightBot AI: empty prompt');
  // GET endpoint: keep the prompt URL-safe for long chat histories / system prompts.
  const limit = options.maxChars || 4000;
  if (q.length > limit) q = q.slice(q.length - limit);
  const data = await getJson('/api/ai/chat', { q }, { timeout: options.timeout || 40000 });
  return aiOutput(data);
}

async function aiTextModel(prompt, model = 'chat', options = {}) {
  let q = String(prompt || '').trim();
  if (!q) throw new Error('KnightBot AI: empty prompt');
  const limit = options.maxChars || 4000;
  if (q.length > limit) q = q.slice(q.length - limit);
  const safeModel = ['chat', 'gpt', 'gemini', 'mistral'].includes(String(model).toLowerCase()) ? String(model).toLowerCase() : 'chat';
  const data = await getJson(`/api/ai/${safeModel}`, { q }, { timeout: options.timeout || 40000 });
  return aiOutput(data);
}

async function aiImage(prompt, options = {}) {
  const p = String(prompt || '').trim();
  if (!p) throw new Error('KnightBot AI image: empty prompt');
  const res = await request('/api/ai/image', { prompt: p }, {
    responseType: 'arraybuffer',
    timeout: options.timeout || 90000
  });
  const contentType = String(res.headers?.['content-type'] || '').toLowerCase();
  const buffer = Buffer.from(res.data || []);
  if (contentType.includes('application/json')) {
    let data;
    try { data = JSON.parse(buffer.toString('utf8')); } catch (_) { data = null; }
    const url = data ? mediaUrl(data) : '';
    if (!url) throw new Error('KnightBot AI image returned no image');
    const dl = await downloadBuffer(url, { timeout: 90000 });
    return { buffer: dl.buffer, contentType: dl.contentType || 'image/jpeg' };
  }
  if (!buffer.length || !contentType.startsWith('image/')) {
    const magic = buffer.slice(0, 4);
    const isImg = (magic[0] === 0xff && magic[1] === 0xd8) || buffer.slice(0, 4).toString('ascii') === '\x89PNG' || buffer.slice(0, 4).toString('ascii') === 'RIFF';
    if (!isImg) throw new Error(`KnightBot AI image returned invalid data (${contentType || 'unknown content-type'})`);
  }
  return { buffer, contentType: contentType || 'image/jpeg' };
}

// ─────────────────────────── Downloaders ───────────────────────────
async function youtubeAudio(input, format = '128kbps', options = {}) {
  const value = String(input || '').trim();
  if (!value) throw new Error('YouTube URL or query required');
  const isUrl = /^https?:\/\//i.test(value);
  const data = isUrl
    ? await getJson('/api/download/ytaudio', { url: value, format }, { timeout: options.timeout || 45000 })
    : await getJson('/api/ytmp3', { query: value }, { timeout: options.timeout || 45000 });
  const r = unwrap(data) || {};
  const download = mediaUrl(data);
  if (!download) throw new Error('KnightBot YouTube downloader returned no audio URL');
  return {
    download,
    title: r.title || data.title || value,
    thumbnail: r.thumbnail || r.thumb || data.thumbnail || null,
    duration: r.duration || data.duration || null,
    format: r.format || format,
    raw: data
  };
}

async function youtubeVideo(input, format = '480p', options = {}) {
  const value = String(input || '').trim();
  if (!value) throw new Error('YouTube URL or query required');
  const isUrl = /^https?:\/\//i.test(value);
  const data = isUrl
    ? await getJson('/api/download/ytmp4', { url: value, format }, { timeout: options.timeout || 60000 })
    : await getJson('/api/ytmp4', { query: value }, { timeout: options.timeout || 60000 });
  const r = unwrap(data) || {};
  const download = mediaUrl(data);
  if (!download) throw new Error('KnightBot YouTube downloader returned no video URL');
  return {
    download,
    title: r.title || data.title || value,
    thumbnail: r.thumbnail || r.thumb || data.thumbnail || null,
    duration: r.duration || data.duration || null,
    format: r.format || format,
    raw: data
  };
}

async function youtubeSearch(query, options = {}) {
  const q = String(query || '').trim();
  if (!q) throw new Error('Search query required');
  const data = await getJson('/api/download/ytsearch', { query: q }, { timeout: options.timeout || 30000 });
  const r = unwrap(data) || {};
  const list = Array.isArray(r) ? r : (r.results || r.videos || r.data || []);
  if (!Array.isArray(list) || !list.length) throw new Error('KnightBot YouTube search returned no results');
  return list.map(v => ({
    title: v.title || v.name || q,
    url: v.url || v.link || v.videoUrl || (v.id ? `https://www.youtube.com/watch?v=${v.id}` : ''),
    thumbnail: v.thumbnail || v.thumb || v.image || null,
    duration: v.duration || v.timestamp || null,
    views: v.views || null,
    author: v.author || v.channel || null
  })).filter(v => v.url);
}

async function youtubeInfo(url, options = {}) {
  const data = await getJson('/api/youtube/info', { url }, { timeout: options.timeout || 30000 });
  return unwrap(data);
}

async function universal(url, type = 'mp4', options = {}) {
  const data = await getJson('/api/download', { url, type }, { timeout: options.timeout || 60000 });
  return normalizeDownload(data, url);
}

function normalizeDownload(data, fallbackTitle = '') {
  const r = unwrap(data) || {};
  const download = mediaUrl(data);
  if (!download) throw new Error('KnightBot downloader returned no media URL');
  return {
    download,
    title: r.title || data.title || fallbackTitle,
    thumbnail: r.thumbnail || r.thumb || data.thumbnail || null,
    type: r.type || r.kind || data.type || 'video',
    images: Array.isArray(r.images) ? r.images : (Array.isArray(data.images) ? data.images : []),
    media: r.media || null,
    raw: data
  };
}

async function tiktok(url, options = {}) {
  const data = await getJson('/api/download/tiktok', { url }, { timeout: options.timeout || 45000 });
  return normalizeDownload(data, 'TikTok Video');
}

async function instagram(url, options = {}) {
  const data = await getJson('/api/download/instagram', { url }, { timeout: options.timeout || 45000 });
  return normalizeDownload(data, 'Instagram Media');
}

async function facebook(url, options = {}) {
  const data = await getJson('/api/download/facebook', { url }, { timeout: options.timeout || 45000 });
  return normalizeDownload(data, 'Facebook Video');
}

async function twitter(url, options = {}) {
  const data = await getJson('/api/download/twitter', { url }, { timeout: options.timeout || 45000 });
  return normalizeDownload(data, 'Twitter Media');
}

async function pinterest(url, options = {}) {
  const data = await getJson('/api/download/pinterest', { url }, { timeout: options.timeout || 45000 });
  return normalizeDownload(data, 'Pinterest Media');
}

async function spotify(url, options = {}) {
  const value = String(url || '').trim();
  if (!/^https?:\/\/(?:open\.)?spotify\.com\//i.test(value)) throw new Error('KnightBot Spotify needs a Spotify track URL');
  const data = await getJson('/api/spotify', { url: value }, { timeout: options.timeout || 45000 });
  const r = unwrap(data) || {};
  const download = mediaUrl(data);
  if (!download) throw new Error('KnightBot Spotify returned no audio URL');
  return {
    download,
    title: r.title || r.name || data.title || 'Spotify Track',
    artist: r.artist || r.artists || '',
    duration: r.duration || '',
    thumbnail: r.thumbnail || r.thumb || null,
    url: r.spotifyUrl || value,
    raw: data
  };
}

// ─────────────────────────── Utilities ───────────────────────────
async function lyrics(query, options = {}) {
  const data = await getJson('/api/lyrics', { query }, { timeout: options.timeout || 25000 });
  const r = unwrap(data) || {};
  if (!r.lyrics) throw new Error('KnightBot lyrics returned no lyrics');
  return { title: r.title || query, artist: r.artist || '', lyrics: r.lyrics, thumbnail: r.thumbnail || null };
}

async function weather(city, options = {}) {
  const data = await getJson('/api/tools/weather', { city }, { timeout: options.timeout || 20000 });
  const r = unwrap(data) || {};
  if (!r.city && r.temperature === undefined) throw new Error('KnightBot weather returned no data');
  return r;
}

async function translate(text, to, options = {}) {
  const data = await getJson('/api/tools/translate', { text, to }, { timeout: options.timeout || 25000 });
  const r = unwrap(data) || {};
  if (!r.translated) throw new Error('KnightBot translate returned no text');
  return r;
}

async function define(word, options = {}) {
  const data = await getJson('/api/tools/define', { word }, { timeout: options.timeout || 20000 });
  return unwrap(data);
}

async function wiki(query, lang = 'en', options = {}) {
  const data = await getJson('/api/tools/wiki', { q: query, lang }, { timeout: options.timeout || 20000 });
  return unwrap(data) || {};
}

async function currency(amount, from, to, options = {}) {
  const data = await getJson('/api/tools/currency', { amount, from, to }, { timeout: options.timeout || 20000 });
  return unwrap(data) || {};
}

async function calc(expr, options = {}) {
  const data = await getJson('/api/tools/calc', { expr }, { timeout: options.timeout || 15000 });
  return unwrap(data);
}

async function country(name, options = {}) {
  const data = await getJson('/api/tools/country', { name }, { timeout: options.timeout || 20000 });
  return unwrap(data) || {};
}

async function time(tz, options = {}) {
  const data = await getJson('/api/tools/time', { tz }, { timeout: options.timeout || 20000 });
  return unwrap(data) || {};
}

async function npm(q, options = {}) {
  const data = await getJson('/api/tools/npm', { q }, { timeout: options.timeout || 20000 });
  return unwrap(data);
}

async function shorturl(url, options = {}) {
  const data = await getJson('/api/tools/shorturl', { url }, { timeout: options.timeout || 20000 });
  return unwrap(data) || {};
}

async function quran(params = {}, options = {}) {
  const data = await getJson('/api/religion/quran', params, { timeout: options.timeout || 20000 });
  return unwrap(data) || {};
}

async function bible(ref, options = {}) {
  const data = await getJson('/api/religion/bible', { ref }, { timeout: options.timeout || 20000 });
  return unwrap(data) || {};
}

async function qr(text, options = {}) {
  const data = await getJson('/api/qr', { text }, { timeout: options.timeout || 20000 });
  const r = unwrap(data) || {};
  if (!r.download) throw new Error('KnightBot QR returned no image');
  const dl = await downloadBuffer(r.download, { timeout: 30000 });
  return { buffer: dl.buffer, contentType: dl.contentType || 'image/png' };
}

async function tts(text, lang = 'en', options = {}) {
  const data = await getJson('/api/tts', { text, lang }, { timeout: options.timeout || 30000 });
  const r = unwrap(data) || {};
  const url = r.download || r.url;
  if (!url) throw new Error('KnightBot TTS returned no audio URL');
  const dl = await downloadBuffer(url, { timeout: 45000 });
  return { buffer: dl.buffer, contentType: dl.contentType || 'audio/mpeg' };
}

async function screenshot(url, options = {}) {
  const data = await getJson('/api/ssweb', { url, json: 1 }, { timeout: options.timeout || 40000 });
  const r = unwrap(data) || {};
  const link = r.download || mediaUrl(data);
  if (!link) throw new Error('KnightBot screenshot returned no image');
  const dl = await downloadBuffer(link, { timeout: options.timeout || 60000 });
  return { buffer: dl.buffer, contentType: dl.contentType || 'image/png' };
}

async function upload(url, options = {}) {
  const data = await getJson('/api/tools/upload', { url }, { timeout: options.timeout || 30000 });
  return unwrap(data) || {};
}

async function nsfw(url, options = {}) {
  const data = await getJson('/api/tools/nsfw', { url }, { timeout: options.timeout || 20000 });
  return unwrap(data) || {};
}

// ─────────────────────────── Fun / Games ───────────────────────────
async function fun(kind, options = {}) {
  const allowed = ['joke', 'roast', 'insult', 'compliment', 'flirt'];
  const k = String(kind || '').toLowerCase();
  if (!allowed.includes(k)) throw new Error(`KnightBot fun endpoint unsupported: ${kind}`);
  const data = await getJson(`/api/fun/${k}`, {}, { timeout: options.timeout || 20000 });
  const r = unwrap(data);
  const text = typeof r === 'string' ? r : (r?.text || r?.joke || r?.message || r?.result);
  if (!text) throw new Error(`KnightBot ${k} returned no text`);
  return { type: r?.type || k, text: String(text) };
}

async function game(kind, params = {}, options = {}) {
  const k = String(kind || '').toLowerCase();
  if (!['truth', 'dare', 'trivia', 'riddle'].includes(k)) throw new Error(`KnightBot game endpoint unsupported: ${kind}`);
  const data = await getJson(`/api/game/${k}`, params, { timeout: options.timeout || 20000 });
  const r = unwrap(data);
  if (!r) throw new Error(`KnightBot ${k} returned no data`);
  return r;
}

async function anime(kind, options = {}) {
  const k = String(kind || 'neko').toLowerCase();
  const data = await getJson(`/api/anime/${k}`, {}, { timeout: options.timeout || 20000 });
  return unwrap(data) || {};
}

async function gif(kind = 'hug', options = {}) {
  const k = String(kind || 'hug').toLowerCase();
  const data = await getJson(`/api/gif/${k}`, {}, { timeout: options.timeout || 20000 });
  const r = unwrap(data) || {};
  const url = r.url || r.image || r.download;
  if (!url) throw new Error('KnightBot GIF returned no URL');
  return { url, raw: r };
}

async function animeQuotes(options = {}) {
  const data = await getJson('/api/anime/quotes', {}, { timeout: options.timeout || 20000 });
  return unwrap(data) || {};
}

// ─────────────────────── Cards / Image effects ───────────────────────
async function cardBuffer(path, params = {}, options = {}) {
  const data = await getJson(path, { ...params, json: 1 }, { timeout: options.timeout || 40000 });
  const r = unwrap(data) || {};
  const link = r.download || r.url || mediaUrl(data);
  if (!link) throw new Error(`KnightBot ${path} returned no image URL`);
  const dl = await downloadBuffer(link, { timeout: 45000 });
  return { buffer: dl.buffer, contentType: dl.contentType || 'image/png' };
}

async function fakeTweet(params = {}, options = {}) {
  return cardBuffer('/api/fake/tweet', params, options);
}

async function fakeYtComment(params = {}, options = {}) {
  return cardBuffer('/api/fake/ytcomment', params, options);
}

async function imageEffect(kind, params = {}, options = {}) {
  const k = String(kind || '').toLowerCase();
  const allowed = ['blur', 'pixelate', 'grayscale', 'circle', 'upscale', 'meme', 'ascii', 'colors', 'removebg'];
  if (!allowed.includes(k)) throw new Error(`KnightBot image effect unsupported: ${kind}`);
  if (k === 'ascii' || k === 'colors') {
    const data = await getJson(`/api/img/${k}`, params, { timeout: options.timeout || 30000 });
    return unwrap(data);
  }
  return cardBuffer(`/api/img/${k}`, params, options);
}

// ─────────────────────────── Meta ───────────────────────────
async function usage(options = {}) {
  return getJson('/api/usage', {}, { timeout: options.timeout || 15000 });
}
async function traffic(options = {}) {
  return getJson('/api/traffic', {}, { timeout: options.timeout || 15000 });
}

module.exports = {
  BASE, apiKey, request, getJson, unwrap, mediaUrl, downloadBuffer, fetchMedia,
  // AI
  aiChat, aiTextModel, aiImage,
  // downloaders
  youtubeAudio, youtubeVideo, youtubeSearch, youtubeInfo, universal,
  tiktok, instagram, facebook, twitter, pinterest, spotify,
  // utilities
  lyrics, weather, translate, define, wiki, currency, calc, country, time, npm, shorturl,
  quran, bible, qr, tts, screenshot, upload, nsfw,
  // fun / games
  fun, game, anime, gif, animeQuotes,
  // cards / effects
  cardBuffer, fakeTweet, fakeYtComment, imageEffect,
  // meta
  usage, traffic
};
