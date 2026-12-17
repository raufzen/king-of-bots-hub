<div align="center">

<img src="assets/banner.svg" alt="KING OF BOTS — HUB STABLE" width="100%" />

# 👑 KING OF BOTS — HUB STABLE

**A stylish, production-ready WhatsApp bot powered by Baileys & KnightBot API.**
AI chat • Downloaders • Utilities • Fun & Games • Hub / Cluster panel — all in one build.

<br />

[![WhatsApp](https://img.shields.io/badge/WhatsApp-Bot-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)](https://whatsapp.com/channel/0029Vb8cNk517EmmKv2wW41n)
[![Baileys](https://img.shields.io/badge/Baileys-7.x-FFB347?style=for-the-badge&logo=whatsapp&logoColor=black)](https://github.com/WhiskeySockets/Baileys)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A520.19-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![KnightBot API](https://img.shields.io/badge/KnightBot_API-Primary-7C3AED?style=for-the-badge&logo=lightning&logoColor=white)](https://knightbotapi.stream)
[![Status](https://img.shields.io/badge/Status-STABLE-22C55E?style=for-the-badge&logo=checkmarx&logoColor=white)](#)

[![Repo](https://img.shields.io/badge/GitHub-raufzen%2Fking--of--bots--hub-181717?style=flat-square&logo=github)](https://github.com/raufzen/king-of-bots-hub)
[![Live Site](https://img.shields.io/badge/Live%20Site-raufzenmd--bot.vercel.app-10B981?style=flat-square&logo=vercel&logoColor=white)](https://raufzenmd-bot.vercel.app/)
[![KnightBot API Repo](https://img.shields.io/badge/KnightBot_API-113%20Endpoints-f7b733?style=flat-square&logo=github)](https://github.com/raufzen/knightbot-api)
[![Version](https://img.shields.io/badge/Version-3.0.0%20STABLE-orange?style=flat-square)](#)

</div>

---

## 🌐 Live Website

Try the hosted panel at **https://raufzenmd-bot.vercel.app/** — get a WhatsApp bot pairing code, browse 500+ commands, read the WhatsApp MD bot guides and manage your bot.

- [Link WhatsApp with a pairing code](https://raufzenmd-bot.vercel.app/pair)
- [How to link a WhatsApp bot with a pairing code](https://raufzenmd-bot.vercel.app/how-to-link-whatsapp-bot)
- [WhatsApp bot commands](https://raufzenmd-bot.vercel.app/commands)
- [What is a WhatsApp MD bot?](https://raufzenmd-bot.vercel.app/whatsapp-md-bot)
- [WhatsApp group bot commands](https://raufzenmd-bot.vercel.app/whatsapp-group-bot-commands)

---

## ✨ What's New in v3

> **KnightBot API (`knightbotapi.stream`) is now the PRIMARY provider** for AI, downloaders, utilities and fun — with **automatic fallback** to the existing providers so the bot stays alive even if one API goes down.

| Area | Primary | Fallback |
| --- | --- | --- |
| 🧠 AI Chat | KnightBot `/api/ai/chat`, `/api/ai/gpt`, `/api/ai/gemini` | EliteProTech, AIS chain |
| 🎨 Image Generation | KnightBot `/api/ai/image` | ShizoAPI Imagine, EliteProTech |
| 🎵 YouTube Audio / Video | KnightBot YouTube downloader | EliteProTech → Yupra → Okatsu → Adeel-XTech |
| 📥 Social Downloaders | KnightBot TikTok / IG / FB / X / Pinterest / Spotify | Siputzx, TikWM, EliteProTech, Adeel-XTech |
| 🌤 Utilities | KnightBot Weather / Translate / Lyrics / TTS / Screenshot | OpenWeather, Google, PopCat, gTTS, Siputzx |
| 🎮 Fun & Games | KnightBot Joke / Truth / Dare / Flirt / Insult / Compliment / Trivia / Anime / GIF | ShizoAPI, OpenTDB, Some-Random-API, Giphy |
| 🖼 Card Tools | KnightBot Fake Tweet & YT Comment cards | Some-Random-API |

All API calls flow through one clean central client: **`lib/knightApi.js`**.

---

## 🚀 Quick Start

### 1️⃣ Upload & Install
Upload the bot ZIP into your Node.js hosting panel (Pterodactyl / Bot-Hosting / Replit / VPS) and extract it in the app root where `index.js` lives.

```bash
npm install --legacy-peer-deps --no-audit --no-fund
```

### 2️⃣ Configure `.env`
Copy `.env.example` to `.env` and set your values:

```bash
cp .env.example .env
```

```env
OWNER_NUMBER=919XXXXXXXXX
PAIRING_NUMBER=919XXXXXXXXX
CUSTOM_PAIRING_CODE=RAUF1234
KNIGHTBOT_API_KEY=knight
```

> ⚠️ Never upload your `.env`, `session/`, `ngrok.txt` or `data/admin.json` publicly.

### 3️⃣ Start the Bot
```bash
npm start
```

The pairing code is printed in the console. Link it from **WhatsApp → Linked Devices → Link with phone number**.

### 🧪 Run Checks
```bash
npm test
```
Runs full JavaScript syntax checks (`scripts/check.js`) + startup smoke test (`scripts/smoke.js`).

---

## 🧠 KnightBot API Integration

- **Base URL:** `https://knightbotapi.stream`
- **Auth:** `apikey=knight` query param or `X-API-Key` header
- **Override key:** set `KNIGHTBOT_API_KEY` in `.env`
- **Full API catalog (113 endpoints):** [raufzen/knightbot-api](https://github.com/raufzen/knightbot-api)

```js
const knight = require('./lib/knightApi');

// Primary: KnightBot AI with automatic fallback inside provider layers
const reply = await knight.aiChat('Hello King of Bots!');
const weather = await knight.weather('Mumbai');
const song = await knight.youtubeAudio('https://youtu.be/...', '128kbps');
```

Every provider layer follows the same pattern:
**try KnightBot → validate response → on failure, log and continue with the existing fallback chain.**

---

## 📦 Feature Highlights

<table>
<tr>
<td width="50%" valign="top">

### 🤖 AI & Chat
- `.gpt` `.gemini` `.deepseek` `.asyntai` `.talkai`
- `.notegpt` `.zonerai` `.pollinationai` `.mathgpt`
- `.imagine` / `.imageai` — AI image generation
- `.story` — AI story writer
- Auto-reply & web preview AI chat

</td>
<td width="50%" valign="top">

### 📥 Downloaders
- `.play` `.song` `.video` `.ytmp3` `.ytmp4`
- `.tiktok` `.instagram` `.facebook` `.spotify`
- `.twitter` / X, Pinterest, SoundCloud
- `.aio3download`, `.spotifydl`, `.facebookdl`, `.xdownload`

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🛠 Utilities
- `.weather` — live weather reports
- `.translate` / `.trt` — multi-language translation
- `.lyrics` — song lyrics search
- `.tts` — text-to-speech voice notes
- `.ss` — website screenshot
- `.qr`, `.calc`, `.shorturl`, `.define`
- Fake Tweet & YouTube Comment cards

</td>
<td width="50%" valign="top">

### 🎮 Fun & Games
- `.joke` `.truth` `.dare` `.flirt`
- `.compliment` `.insult` `.trivia`
- `.anime` — anime reactions & stickers
- `.gif` — reaction GIFs
- Group games: `.hangman`, `.tictactoe`, `.eightball`

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 👑 Group & Admin
- Anti-link, anti-badword, anti-delete, anti-call
- Welcome / Goodbye cards, promote / demote
- Warn, kick, mute, tagall, hidetag
- Group stats, rules, poll, slowmode, locks

</td>
<td width="50%" valign="top">

### 🖥 Hub & Website Panel
- Built-in web panel (`public/`) with live preview & pairing page
- Telegram / WhatsApp pairing support
- MongoDB-powered Hub + Worker cluster mode
- Optional ngrok tunnel

</td>
</tr>
</table>

---

## 🗂 Project Structure

```text
king-of-bots-hub/
├── index.js               # Main entry — Baileys socket, pairing, panel boot
├── main.js                # Message router & command dispatcher
├── settings.js            # Branding & bot configuration
├── config.js              # Global API config
├── lib/
│   ├── knightApi.js       # ⭐ KnightBot API client (primary provider)
│   ├── kingApiClient.js   # KnightBot primary + EliteProTech fallback dispatcher
│   ├── aiChat.js          # AI provider chain (KnightBot first)
│   ├── autoReply.js       # Auto-reply AI chain
│   ├── cleanApiResponse.js# Smart API response formatter
│   └── ...                # Session, media, cards, cluster & helpers
├── commands/              # 150+ command modules (+ flashmd extra pack)
├── features/Plugins/      # Legacy ESM plugins (downloaders, TTS, search)
├── public/                # Stylish web dashboard / pairing site
├── assets/                # Banner, header & menu assets
├── data/                  # Runtime settings & JSON defaults
├── scripts/               # check.js + smoke.js test scripts
├── .env.example           # Environment template
└── package.json
```

---

## 🔐 Environment Variables

| Variable | Required | Description |
| --- | :---: | --- |
| `OWNER_NUMBER` | ✅ | Owner WhatsApp number with country code (digits only) |
| `PAIRING_NUMBER` | ✅ | Default number used for pairing |
| `CUSTOM_PAIRING_CODE` | ❌ | 8-character custom pairing code (letters/digits) |
| `KNIGHTBOT_API_KEY` | ❌ | KnightBot API key (default: `knight`) |
| `GROUP_LINK` | ❌ | Official group invite link |
| `TENOR_API_KEY` | ❌ | Tenor GIF search key |
| `ADMIN_PASSWORD` | ❌ | Web panel admin password |
| `TELEGRAM_BOT_TOKEN` | ❌ | Telegram bot token for Telegram pairing |
| `TELEGRAM_ALLOWED_USERS` | ❌ | Comma-separated Telegram user IDs allowed to pair |
| `MONGODB_URI` | ❌ | MongoDB connection string (Hub / Cluster mode only) |
| `ROLE` | ❌ | `hub` or `worker` (cluster mode) |
| `NGROK_AUTHTOKEN` | ❌ | ngrok auth token (optional public tunnel) |
| `NGROK_DOMAIN` | ❌ | ngrok static domain |

---

## 🧩 Requirements

- **Node.js** `>= 20.19.0`
- npm / yarn
- FFmpeg (bundled via `ffmpeg-static` / host panel may also provide it)
- A WhatsApp account to pair

---

## 🌐 Links

- 📢 **WhatsApp Channel:** [KING OF BOTS](https://whatsapp.com/channel/0029Vb8cNk517EmmKv2wW41n)
- ⚡ **KnightBot API:** [knightbotapi.stream](https://knightbotapi.stream) • [GitHub Catalog](https://github.com/raufzen/knightbot-api)
- 💻 **Repository:** [raufzen/king-of-bots-hub](https://github.com/raufzen/king-of-bots-hub)

---

## ⚠️ Notes & Disclaimer

- Some download/search commands depend on third-party providers and may temporarily fail on rate limits or provider changes. KnightBot primary + fallback chain is designed to minimize downtime.
- Live WhatsApp delivery and external API availability should be tested in your hosting environment.
- `.define` is served from fallback because KnightBot `/api/tools/define` is currently unstable (HTTP 502).
- **Never** commit your `.env`, session files, tokens, or credentials. Use `.env.example` as a template.
- This project is for educational / personal automation use. Respect WhatsApp's Terms of Service and applicable laws.

---

<div align="center">

### 👑 Built with ❤️ by **RAUF** • KING OF BOTS

**If this project helped you, drop a ⭐ on the repo!**

</div>
