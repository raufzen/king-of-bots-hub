const settings = require('../settings');
const { isSudo } = require('./index');

function normalizeJid(value) {
  return String(value || '').trim().toLowerCase().replace(/:\d+(?=@)/g, '');
}
function phoneDigits(value) {
  const jid = normalizeJid(value);
  if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@c.us')) return '';
  return jid.slice(0, jid.indexOf('@')).replace(/\D/g, '');
}
function ownerNumberFor(sock) {
  // Explicit configured/pairing number is the source of truth; never infer it from an LID.
  return String(sock?.__ownerNumber || process.env.PAIRING_NUMBER || process.env.OWNER_NUMBER || settings.ownerNumber || '').replace(/\D/g, '');
}
async function mappedPhoneForLid(sock, lidJid) {
  if (!sock || !normalizeJid(lidJid).endsWith('@lid')) return '';
  try {
    const mapped = await sock.signalRepository?.lidMapping?.getPNForLID?.(normalizeJid(lidJid));
    return phoneDigits(mapped);
  } catch (e) {
    console.error('[owner lookup] LID mapping unavailable:', e?.message || e);
    return '';
  }
}
async function isOwnerOrSudo(senderId, sock = null, chatId = null) {
  const sender = normalizeJid(senderId);
  const configuredOwner = ownerNumberFor(sock);
  const senderPhone = phoneDigits(sender);

  // Owner's configured full phone number, compared exactly (never suffix/partial matching).
  if (configuredOwner && senderPhone && senderPhone === configuredOwner) return true;

  // Never grant owner privileges merely because an identifier matches the paired account's LID.
  // The configured full phone number (or an explicit Baileys LID->phone mapping) is authoritative.

  // For an incoming LID, ask Baileys for the explicit LID -> phone-number mapping.
  if (configuredOwner && sender.endsWith('@lid')) {
    const mappedPhone = await mappedPhoneForLid(sock, sender);
    if (mappedPhone && mappedPhone === configuredOwner) return true;
  }

  // Some group metadata versions expose both a LID and its phone JID on one participant.
  if (configuredOwner && sock && String(chatId || '').endsWith('@g.us')) {
    try {
      const metadata = await sock.groupMetadata(chatId);
      for (const participant of metadata?.participants || []) {
        const ids = [participant?.id, participant?.jid, participant?.lid].filter(Boolean).map(normalizeJid);
        const phone = phoneDigits(participant?.phoneNumber) || ids.map(phoneDigits).find(Boolean) || '';
        if (phone === configuredOwner && ids.includes(sender)) return true;
        if (sender.endsWith('@lid') && ids.includes(sender) && phone === configuredOwner) return true;
      }
    } catch (e) {
      console.error('[owner lookup] group metadata unavailable:', e?.message || e);
    }
  }

  try {
    // Sudo is also exact-ID only; do not use partial number matching.
    const sudo = await isSudo(sender);
    if (sudo) return true;
    const rawSudo = await isSudo(senderId);
    if (rawSudo) return true;
  } catch {}
  return false;
}

module.exports = isOwnerOrSudo;
