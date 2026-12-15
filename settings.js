const settings = {
  packname: 'KING OF BOTS',
  author: 'RAUF',
  botName: "KING OF BOTS",
  prefix: ".",
  telegramLink: "",
  websiteLink: "",
  botOwner: 'RAUF', // Your name
  ownerNumber: process.env.OWNER_NUMBER || '919103902586', // Country code + number, digits only
  giphyApiKey: 'qnl7ssQChTdPjsKta2Ax2LMaGXz303tq',
  commandMode: "public",
  maxStoreMessages: 20, 
  storeWriteInterval: 10000,
  description: "KING OF BOTS — By Rauf | Team Rauf Legacy | WhatsApp Bot",
  channelLink: "https://whatsapp.com/channel/0029Vb8cNk517EmmKv2wW41n",
  groupLink: process.env.GROUP_LINK || "https://chat.whatsapp.com/KyWjnPbDwXuKlft3plgIIP",
  menuImage: './assets/rauf-header.jpg',
  menuAudio: './assets/menu-voice.ogg',
  menuAudioUrl: '',
  version: '3.0.0 STABLE ⚡',
  build: '2026-12-15.1',                    // shown in the startup log and .settings — confirms which zip is really running
  updateZipUrl: "",
};

// Owner-command overrides (.setownername / .setbotname / .setpackname / .setauthor) survive restarts.
try { require('./lib/botConfig').applyOverrides(settings); } catch (_) {}

// Expose consistent brand/config globals for legacy ESM plugins.
global.botName = settings.botName;
global.botname = settings.botName;
global.tenorApiKey = process.env.TENOR_API_KEY || '';
global.suppL = settings.groupLink || settings.channelLink;
global.channelLink = settings.channelLink;
global.groupLink = settings.groupLink;
global.packname = settings.packname;
global.author = settings.author;
global.botPhotoUrl = './assets/rauf-header.jpg';
global.botImage1 = global.botImage2 = global.botImage3 = global.botImage4 = './assets/rauf-header.jpg';
global.botName = settings.botName;
global.botname = settings.botName;

// Paired bots (Telegram /pair, .pair) can change bot name / pack name / author / channel link for THEIR session only.
// Inside a session the Proxy returns that session's value; the main bot (no session) sees the normal values.
const sessionContext = require('./lib/sessionContext');
module.exports = new Proxy(settings, {
  get(target, prop, receiver) {
    if (typeof prop === 'string') { const o = sessionContext.override(prop); if (o !== undefined) return o; }
    return Reflect.get(target, prop, receiver);
  }
});
