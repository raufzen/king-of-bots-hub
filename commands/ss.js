const fetch = require('node-fetch');
const knight = require('../lib/knightApi');

async function handleSsCommand(sock, chatId, message, match) {
    if (!match) {
        await sock.sendMessage(chatId, {
            text: `*SCREENSHOT TOOL*\n\n*.ss <url>*\n*.ssweb <url>*\n*.screenshot <url>*\n\nTake a screenshot of any website\n\nExample:\n.ss https://google.com\n.ssweb https://google.com\n.screenshot https://google.com`,
            quoted: message
        });
        return;
    }

    try {
        // Show typing indicator
        await sock.presenceSubscribe(chatId);
        await sock.sendPresenceUpdate('composing', chatId);

        // Extract URL from command
        const url = match.trim();
        
        // Validate URL
        if (!url.startsWith('http://') && !url.startsWith('https://')) {
            return sock.sendMessage(chatId, {
                text: '❌ Please provide a valid URL starting with http:// or https://',
                quoted: message
            });
        }

        let imageBuffer = null;
        // PRIMARY: KnightBot API
        try {
            const shot = await knight.screenshot(url, { timeout: 45000 });
            if (shot && shot.buffer && shot.buffer.length) imageBuffer = shot.buffer;
        } catch (knightError) {
            console.error('[SS] KnightBot primary failed, using siputzx fallback:', knightError.message);
        }
        // FALLBACK: Siputzx API
        if (!imageBuffer) {
            const apiUrl = `https://api.siputzx.my.id/api/tools/ssweb?url=${encodeURIComponent(url)}&theme=light&device=desktop`;
            const response = await fetch(apiUrl, { headers: { 'accept': '*/*' } });
            if (!response.ok) {
                throw new Error(`API responded with status: ${response.status}`);
            }
            imageBuffer = await response.buffer();
        }
        if (!imageBuffer || !imageBuffer.length) throw new Error('No screenshot image returned');

        // Send the screenshot
        await sock.sendMessage(chatId, {
            image: imageBuffer,
        }, {
            quoted: message
        });

    } catch (error) {
        console.error('❌ Error in ss command:', error);
        await sock.sendMessage(chatId, {
            text: '❌ Failed to take screenshot. Please try again in a few minutes.\n\nPossible reasons:\n• Invalid URL\n• Website is blocking screenshots\n• Website is down\n• API service is temporarily unavailable',
            quoted: message
        });
    }
}

module.exports = {
    handleSsCommand
}; 