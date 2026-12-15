import axios from 'axios'
import { MESSAGES } from './france/index.js'
import { t, translate, translateAIResponse, getUserLang } from './france/translator.js'
import knight from '../../lib/knightApi.js'

export const commands = [
{
  name: 'lyrics',
  aliases: ['lyric','songlyrics'],
  description: 'Get song lyrics',
  category: 'Search',

  execute: async ({ sock, from, text, msg, config }) => {

    const botName = config.BOT_NAME || 'KING OF BOTS'
    const botVersion = config.BOT_VERSION || '3.0.0'

    if (!text) {
      const noQueryMsg = await t(from, 'lyrics', 'noQuery')
      return sock.sendMessage(from,{
        text: noQueryMsg
          .replace('{botName}',botName)
          .replace('{botVersion}',botVersion)
      },{ quoted: msg })
    }

    try {

      let song = null
      // PRIMARY: KnightBot API
      try {
        const k = await knight.lyrics(text, { timeout: 25000 })
        if (k && k.lyrics) song = { title: k.title || text, artist: k.artist || 'Unknown', lyrics: k.lyrics, url: k.url || '', image: k.thumbnail || 'https://i.imgur.com/0Z8SYwm.png' }
      } catch (knightError) {
        console.error('[flashmd] KnightBot lyrics failed, using popcat fallback:', knightError.message)
      }
      if (!song) {
        const url = `https://api.popcat.xyz/v2/lyrics?song=${encodeURIComponent(text)}`
        const { data } = await axios.get(url)
        if (data.error || !data.message) {
          const notFoundMsg = await t(from, 'lyrics', 'notFound')
          return sock.sendMessage(from,{
            text: notFoundMsg
          },{ quoted: msg })
        }
        song = data.message
      }
      const userLang = getUserLang(from)

      const translatedTitle = await translate(song.title, userLang)
      const translatedArtist = await translate(song.artist, userLang)
      const translatedLyrics = await translate(song.lyrics.slice(0,3500), userLang)

      const resultTemplate = await t(from, 'lyrics', 'result')
      const caption = resultTemplate
        .replace('{title}', translatedTitle)
        .replace('{artist}', translatedArtist)
        .replace('{lyrics}', translatedLyrics)
        .replace('{url}', song.url)

      await sock.sendMessage(from,{
        image:{ url: song.image },
        caption
      },{ quoted: msg })

    } catch (err) {

      const errorMsg = await t(from, 'lyrics', 'error')
      sock.sendMessage(from,{
        text: errorMsg
          .replace('{botName}',botName)
          .replace('{botVersion}',botVersion)
      },{ quoted: msg })

    }

  }
}
]
