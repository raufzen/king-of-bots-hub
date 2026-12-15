const axios = require('axios');
const settings = require('../settings'); // Assuming the API key is stored here
const knight = require('../lib/knightApi');

async function gifCommand(sock, chatId, query) {
    const apiKey = settings.giphyApiKey; // Replace with your Giphy API Key

    if (!query) {
        await sock.sendMessage(chatId, { text: 'Please provide a search term for the GIF.' });
        return;
    }

    try {
        // PRIMARY: KnightBot reaction GIFs (when query matches a known reaction)
        const reactions = ['hug','slap','kiss','pat','cuddle','poke','dance','cry','bite','blush','bonk','wave','wink','smile','smug','tickle','highfive','handhold','yeet','punch','feed','happy','bored','angry','confused','facepalm','shrug','sleep','laugh'];
        const q = String(query || '').trim().toLowerCase().replace(/[\s_-]/g, '');
        if (reactions.includes(q)) {
            try {
                const g = await knight.gif(q);
                await sock.sendMessage(chatId, { video: { url: g.url }, caption: `Here is your GIF for "${query}"` });
                return;
            } catch (knightError) {
                console.error('[GIF] KnightBot primary failed, using Giphy fallback:', knightError.message);
            }
        }
        const response = await axios.get(`https://api.giphy.com/v1/gifs/search`, {
            params: {
                api_key: apiKey,
                q: query,
                limit: 1,
                rating: 'g'
            }
        });

        const gifUrl = response.data.data[0]?.images?.downsized_medium?.url;

        if (gifUrl) {
            await sock.sendMessage(chatId, { video: { url: gifUrl }, caption: `Here is your GIF for "${query}"` });
        } else {
            await sock.sendMessage(chatId, { text: 'No GIFs found for your search term.' });
        }
    } catch (error) {
        console.error('Error fetching GIF:', error);
        await sock.sendMessage(chatId, { text: 'Failed to fetch GIF. Please try again later.' });
    }
}

module.exports = gifCommand;
