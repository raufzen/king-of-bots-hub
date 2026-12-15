const card = require('../lib/cardStyle');
const fetch = require('node-fetch');
const knight = require('../lib/knightApi');

async function dareCommand(sock, chatId, message) {
    try {
        let dareMessage = '';
        // PRIMARY: KnightBot API
        try { const r = await knight.game('dare'); dareMessage = r.text || r.dare || ''; }
        catch (knightError) {
            console.error('[DARE] KnightBot primary failed, using shizoapi fallback:', knightError.message);
            const res = await fetch(`https://shizoapi.onrender.com/api/texts/dare?apikey=shizo`);
            if (!res.ok) throw await res.text();
            dareMessage = (await res.json()).result;
        }
        if (!dareMessage) throw new Error('No dare returned');

        // Send the dare message
        await sock.sendMessage(chatId, { text: card.panel({ icon: '🎯', title: 'Dare', body: dareMessage }) }, { quoted: message });
    } catch (error) {
        console.error('Error in dare command:', error);
        await sock.sendMessage(chatId, { text: card.problem('Failed to get dare. Please try again later!') }, { quoted: message });
    }
}

module.exports = { dareCommand };
