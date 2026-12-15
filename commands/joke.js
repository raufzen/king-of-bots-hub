const card = require('../lib/cardStyle');
const axios = require('axios');
const knight = require('../lib/knightApi');

module.exports = async function (sock, chatId) {
    try {
        let joke = '';
        // PRIMARY: KnightBot API
        try { joke = (await knight.fun('joke')).text; }
        catch (knightError) {
            console.error('[JOKE] KnightBot primary failed, using icanhazdadjoke fallback:', knightError.message);
            const response = await axios.get('https://icanhazdadjoke.com/', { headers: { Accept: 'application/json' } });
            joke = response.data.joke;
        }
        await sock.sendMessage(chatId, { text: card.panel({ icon: '😂', title: 'Joke', body: joke }) });
    } catch (error) {
        console.error('Error fetching joke:', error);
        await sock.sendMessage(chatId, { text: card.problem('Sorry, I could not fetch a joke right now.') });
    }
};
