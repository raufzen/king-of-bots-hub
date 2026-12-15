const card = require('../lib/cardStyle');
const fetch = require('node-fetch');
const knight = require('../lib/knightApi');

async function flirtCommand(sock, chatId, message) {
    try {
        let flirtMessage = '';
        // PRIMARY: KnightBot API
        try { flirtMessage = (await knight.fun('flirt')).text || ''; }
        catch (knightError) {
            console.error('[FLIRT] KnightBot primary failed, using shizoapi fallback:', knightError.message);
            const res = await fetch(`https://shizoapi.onrender.com/api/texts/flirt?apikey=shizo`);
            if (!res.ok) throw await res.text();
            flirtMessage = (await res.json()).result;
        }
        if (!flirtMessage) throw new Error('No flirt returned');

        // Send the flirt message
        await sock.sendMessage(chatId, { text: card.panel({ icon: '💘', title: 'Flirt', body: flirtMessage }) }, { quoted: message });
    } catch (error) {
        console.error('Error in flirt command:', error);
        await sock.sendMessage(chatId, { text: card.problem('Failed to get flirt message. Please try again later!') }, { quoted: message });
    }
}

module.exports = { flirtCommand }; 