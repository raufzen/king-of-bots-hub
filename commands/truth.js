const card = require('../lib/cardStyle');
const fetch = require('node-fetch');
const knight = require('../lib/knightApi');

async function truthCommand(sock, chatId, message) {
    try {
        let truthMessage = '';
        // PRIMARY: KnightBot API
        try { const r = await knight.game('truth'); truthMessage = r.text || r.question || ''; }
        catch (knightError) {
            console.error('[TRUTH] KnightBot primary failed, using shizoapi fallback:', knightError.message);
            const res = await fetch(`https://shizoapi.onrender.com/api/texts/truth?apikey=shizo`);
            if (!res.ok) throw await res.text();
            truthMessage = (await res.json()).result;
        }
        if (!truthMessage) throw new Error('No truth returned');

        // Send the truth message
        await sock.sendMessage(chatId, { text: card.panel({ icon: '🤔', title: 'Truth', body: truthMessage }) }, { quoted: message });
    } catch (error) {
        console.error('Error in truth command:', error);
        await sock.sendMessage(chatId, { text: card.problem('Failed to get truth. Please try again later!') }, { quoted: message });
    }
}

module.exports = { truthCommand };
