async function anticallCommand(sock, from, msg, isAdmin, botData, saveBotData, userId, args) {
    // ✅ Owner check
    if (!isAdmin) {
        return await sock.sendMessage(from, { 
            text: "❌ Only owner can use this command." 
        }, { quoted: msg });
    }

    // ✅ Safe init
    if (!botData.antiCall) botData.antiCall = {};

    const action = args[0]?.toLowerCase();

    // ✅ Status check
    if (!action) {
        const status = botData.antiCall[userId] ? '✅ ON' : '❌ OFF';
        return await sock.sendMessage(from, { 
            text: `📊 *Anti-Call Status:* ${status}\n\n*Usage:*\n.anticall on\n.anticall off` 
        }, { quoted: msg });
    }

    if (action === 'on') {
        // ✅ Loading reaction
        await sock.sendMessage(from, { 
            react: { text: '📵', key: msg.key } 
        });

        botData.antiCall[userId] = true;
        saveBotData();

        await sock.sendMessage(from, { 
            text: "✅ *Anti-Call Enabled!*\n\n> All incoming calls will be automatically rejected.\n\n> Powered by KING OF BOTS" 
        }, { quoted: msg });

    } else if (action === 'off') {
        // ✅ Loading reaction
        await sock.sendMessage(from, { 
            react: { text: '📞', key: msg.key } 
        });

        botData.antiCall[userId] = false;
        saveBotData();

        await sock.sendMessage(from, { 
            text: "❌ *Anti-Call Disabled!*" 
        }, { quoted: msg });

    } else {
        await sock.sendMessage(from, { 
            text: "❌ *Usage:* `.anticall on` ya `.anticall off`" 
        }, { quoted: msg });
    }
}

module.exports = anticallCommand;