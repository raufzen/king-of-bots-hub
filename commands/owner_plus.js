const settings = require('../settings');

async function ownerCommand(sock, from, msg) {
    const ownerText = `👤 *BOT OWNER:* ${settings.botOwner}\n` +
                    `📱 *NUMBER:* +${settings.ownerNumber}\n` +
                    `👑 *POWERED BY ${String(settings.botName || 'KING OF BOTS').toUpperCase()}*`;
    await sock.sendMessage(from, { text: ownerText }, { quoted: msg });
}

module.exports = ownerCommand;
