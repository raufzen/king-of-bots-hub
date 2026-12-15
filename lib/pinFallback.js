'use strict';
// Pinterest photo/video straight from the pin page (no third-party API). Used when the API providers fail.
const axios = require('axios');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const H = { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' };
const meta = (html, prop) => {
  const a = html.match(new RegExp('<meta[^>]+(?:property|name)=["\']' + prop + '["\'][^>]+content=["\']([^"\']+)', 'i'));
  const b = html.match(new RegExp('<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\']' + prop + '["\']', 'i'));
  const v = (a || b || [])[1]; return v ? v.replace(/&amp;/g, '&') : null;
};
async function grab(url, max) {
  const r = await axios.get(url, { responseType: 'arraybuffer', timeout: 60000, maxContentLength: max, headers: { 'User-Agent': UA, Referer: 'https://www.pinterest.com/' }, validateStatus: s => s >= 200 && s < 300 });
  return Buffer.from(r.data);
}
async function fetchPinMedia(pinUrl) {
  const r = await axios.get(pinUrl, { headers: H, maxRedirects: 8, timeout: 20000, validateStatus: s => s < 400 });
  const html = String(r.data || '');
  const video = meta(html, 'og:video') || meta(html, 'og:video:url') || (html.match(/"url":"(https:[^"]+?\.mp4)"/i) || [])[1];
  if (video) { try { return { type: 'video', buffer: await grab(video.replace(/\\u002F/g, '/').replace(/\\\//g, '/'), 120e6) }; } catch (_) {} }
  const base = meta(html, 'og:image') || (html.match(/"url":"(https:\/\/i\.pinimg\.com\/[^"]+)"/i) || [])[1];
  if (!base) throw new Error('no media found');
  const tries = [base.replace(/\/(?:\d+x\d*|originals)\//, '/originals/'), base.replace(/\/\d+x\d*\//, '/736x/'), base];
  for (const u of [...new Set(tries)]) { try { const b = await grab(u, 40e6); if (b.length > 2000) return { type: 'image', buffer: b }; } catch (_) {} }
  throw new Error('image download failed');
}
module.exports = { fetchPinMedia };
