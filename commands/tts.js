const gTTS = require('gtts');
const fs = require('fs');
const path = require('path');
const knight = require('../lib/knightApi');

async function ttsCommand(sock, chatId, text, message, language = 'en') {
    if (!text) {
        await sock.sendMessage(chatId, { text: 'Please provide the text for TTS conversion.' });
        return;
    }

    // PRIMARY: KnightBot API
    try {
        const audio = await knight.tts(text, language, { timeout: 30000 });
        await sock.sendMessage(chatId, {
            audio: audio.buffer,
            mimetype: audio.contentType || 'audio/mpeg'
        }, { quoted: message });
        return;
    } catch (knightError) {
        console.error('[TTS] KnightBot primary failed, using gTTS fallback:', knightError.message);
    }

    // FALLBACK: gTTS
    const fileName = `tts-${Date.now()}.mp3`;
    const filePath = path.join(__dirname, '..', 'assets', fileName);

    const gtts = new gTTS(text, language);
    gtts.save(filePath, async function (err) {
        if (err) {
            await sock.sendMessage(chatId, { text: 'Error generating TTS audio.' });
            return;
        }

        await sock.sendMessage(chatId, {
            audio: { url: filePath },
            mimetype: 'audio/mpeg'
        }, { quoted: message });

        fs.unlinkSync(filePath);
    });
}

module.exports = ttsCommand;
