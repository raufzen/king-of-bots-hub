const fetch = require('node-fetch');
const knight = require('../lib/knightApi');

async function lyricsCommand(sock, chatId, songTitle, message) {
    if (!songTitle) {
        await sock.sendMessage(chatId, { 
            text: '🔍 Please enter the song name to get the lyrics! Usage: *lyrics <song name>*'
        },{ quoted: message });
        return;
    }

    try {
        let lyrics = null;
        // PRIMARY: KnightBot API
        try {
            const k = await knight.lyrics(songTitle, { timeout: 25000 });
            if (k && k.lyrics) lyrics = k.lyrics;
        } catch (knightError) {
            console.error('[LYRICS] KnightBot primary failed, using lyricsapi fallback:', knightError.message);
        }
        // FALLBACK: lyricsapi.fly.dev
        if (!lyrics) {
            const apiUrl = `https://lyricsapi.fly.dev/api/lyrics?q=${encodeURIComponent(songTitle)}`;
            const res = await fetch(apiUrl);
            if (!res.ok) {
                const errText = await res.text();
                throw errText;
            }
            const data = await res.json();
            lyrics = data && data.result && data.result.lyrics ? data.result.lyrics : null;
        }
        if (!lyrics) {
            await sock.sendMessage(chatId, {
                text: `❌ Sorry, I couldn't find any lyrics for "${songTitle}".`
            },{ quoted: message });
            return;
        }

        const maxChars = 4096;
        const output = lyrics.length > maxChars ? lyrics.slice(0, maxChars - 3) + '...' : lyrics;

        await sock.sendMessage(chatId, { text: output }, { quoted: message });
    } catch (error) {
        console.error('Error in lyrics command:', error);
        await sock.sendMessage(chatId, { 
            text: `❌ An error occurred while fetching the lyrics for "${songTitle}".`
        },{ quoted: message });
    }
}

module.exports = { lyricsCommand };
