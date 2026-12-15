import { 
  geminiVision2, 
  intelQuery,
  callGeminiAPI,
  callLlamaAPI,
  getRandomWallpaper,
  generatePairCode,
  getRandomJoke,
  getRandomAdvice,
  getRandomTrivia,
  getRandomQuote,
  formatPhoneNumber,
  truncateMessage,
  formatError,
  isValidPhoneNumber,
  getSenderJid,
  delay,
  MESSAGES,
  LIMITS,
  gpt41Nano,
  gpt41Mini,
  gpt41,
  o4Mini,
  deepseekR1,
  deepseekV3,
  claude37,
  gemini20,
  grok3Mini,
  qwenQwq32b,
  gpt4o,
  o3,
  gpt4oMini,
  llama33
} from './france/index.js';
import { t, translate, translateAIResponse, getUserLang } from './france/translator.js';
import axios from 'axios';
import knight from '../../lib/knightApi.js';

export const commands = [
  {
    name: 'deepseek',
    aliases: ['intel', 'findout'],
    description: 'Conducts an AI-powered investigation and returns summarized insights.',
    category: 'AI',
    execute: async ({ sock, from, text, msg }) => {
      const inputQuery = text.trim();

      if (!inputQuery) {
        const msgText = await t(from, 'deepseek', 'noQuery');
        return sock.sendMessage(from, { text: msgText });
      }

      try {
        const gatheringMsg = await t(from, 'deepseek', 'gathering');
        await sock.sendMessage(from, { text: gatheringMsg });
        const data = await intelQuery(inputQuery);

        let summary = data.summary?.trim() || '_No summary available._';
        summary = await translateAIResponse(from, summary);
        
        const references = data.references?.length
          ? '\n🌍 *References:*\n' + data.references.map((url, idx) => `${idx + 1}. ${url}`).join('\n')
          : '';
        const cost = data.stats?.cost ? `\n💰 *Estimated Cost:* $${data.stats.cost.toFixed(2)}` : '';
        const agent = data.stats?.engine ? `\n🤖 *Agent Type:* ${data.stats.engine}` : '';
        const stats = `\n📑 *Pages:* ${data.stats.pages} | 🖼 *Images:* ${data.stats.images}`;

        const messageBody = `🧾 *Intel Report:*\n\n${summary}${references}${cost}${agent}${stats}`;
        const output = truncateMessage(messageBody);

        await sock.sendMessage(from, { text: output });
      } catch (err) {
        const errorMsg = await t(from, 'deepseek', 'error');
        await sock.sendMessage(from, { text: formatError(err, errorMsg) });
      }
    }
  },
  {
    name: 'imagine',
    aliases: ['draw', 'generate'],
    description: 'Generate an image using AI API.',
    category: 'AI',
    execute: async ({ sock, from, text, msg }) => {
      const imagePrompt = text?.trim();

      if (!imagePrompt) {
        const noPromptMsg = await t(from, 'imagine', 'noPrompt');
        return sock.sendMessage(from, {
          text: noPromptMsg
        });
      }

      try {
        const generatingMsg = await t(from, 'imagine', 'generating');
        await sock.sendMessage(from, {
          text: generatingMsg
        });

        const enhancedPrompt = `${imagePrompt}, ultra realistic, 4k, cinematic lighting, highly detailed`;
        let buffer;
        // PRIMARY: KnightBot AI image
        try {
          const img = await knight.aiImage(enhancedPrompt, { timeout: 90000 });
          buffer = img.buffer;
        } catch (knightError) {
          console.error('[flashmd] KnightBot image failed, using shizoapi fallback:', knightError.message);
          const url = `https://shizoapi.onrender.com/api/ai/imagine?apikey=shizo&query=${encodeURIComponent(enhancedPrompt)}`;
          const res = await axios.get(url, { responseType: 'arraybuffer' });
          buffer = Buffer.from(res.data);
        }
        const captionMsg = await t(from, 'imagine', 'caption');

        await sock.sendMessage(from, {
          image: buffer,
          caption: `${captionMsg} ${imagePrompt}`
        });

      } catch (err) {
        console.error('Imagine Error:', err);
        const errorMsg = await t(from, 'imagine', 'error');
        await sock.sendMessage(from, {
          text: errorMsg
        });
      }
    }
  }, 
  {
    name: 'gemini',
    aliases: [],
    description: 'Ask anything using Gemini AI.',
    category: 'AI',
    execute: async ({ sock, from, text, msg }) => {
      if (!text) {
        const msgText = await t(from, 'gemini', 'noQuestion');
        return sock.sendMessage(from, { text: msgText });
      }

      const prompt = text.trim();

      try {
        const response = await callGeminiAPI(prompt);
        const translatedResponse = await translateAIResponse(from, response || 'No response from AI.');
        await sock.sendMessage(from, {
          text: translatedResponse
        });
      } catch (err) {
        console.error('AI API Error:', err.message);
        const errorMsg = await t(from, 'gemini', 'error');
        await sock.sendMessage(from, { text: errorMsg });
      }
    }
  },
  {
    name: 'llama',
    aliases: [],
    description: 'Ask LLaMA AI a question or prompt.',
    category: 'AI',
    execute: async ({ sock, from, text, msg }) => {
      if (!text) {
        const msgText = await t(from, 'llama', 'noQuestion');
        return sock.sendMessage(from, { text: msgText });
      }

      const prompt = text;

      try {
        const response = await callLlamaAPI(prompt);
        if (!response) {
          const noResponseMsg = await t(from, 'llama', 'noResponse');
          return sock.sendMessage(from, { text: noResponseMsg });
        }

        const translatedResponse = await translateAIResponse(from, response);
        await sock.sendMessage(from, {
          text: `*LLaMA says:*\n\n${translatedResponse}`
        });
      } catch (error) {
        console.error('LLaMA API Error:', error);
        const errorMsg = await t(from, 'llama', 'error');
        sock.sendMessage(from, { text: errorMsg });
      }
    }
  },
  {
    name: 'gpt',
    aliases: [],
    description: 'Ask anything using GPT AI.',
    category: 'AI',
    execute: async ({ sock, from, text, msg }) => {
      if (!text) {
        const msgText = await t(from, 'gpt', 'noPrompt');
        return sock.sendMessage(from, { text: msgText });
      }

      const prompt = text.trim();

      try {
        await sock.sendMessage(from, { text: '🤖 *GPT is thinking...*' });
        
        const response = await gpt4o(prompt);
        const translatedResponse = await translateAIResponse(from, response);
        
        await sock.sendMessage(from, {
          text: `*🤖 GPT says:*\n\n${translatedResponse}`
        });
      } catch (error) {
        console.error('GPT API Error:', error);
        const errorMsg = await t(from, 'gpt', 'error');
        sock.sendMessage(from, { text: errorMsg });
      }
    }
  },
  {
    name: 'jokes',
    aliases: [],
    description: 'Get a random joke.',
    category: 'Fun',
    execute: async ({ sock, from, text, msg }) => {
      try {
        const joke = await getRandomJoke();
        const userLang = getUserLang(from);
        const translatedJoke = await translate(joke, userLang);
        await sock.sendMessage(from, { text: translatedJoke });
      } catch (error) {
        console.error('Error fetching joke:', error.message);
        const errorMsg = await t(from, 'jokes', 'error');
        await sock.sendMessage(from, { text: errorMsg });
      }
    }
  },
  {
    name: 'advice',
    aliases: [],
    description: 'Get a random piece of advice.',
    category: 'Fun',
    execute: async ({ sock, from, text, msg }) => {
      try {
        const advice = await getRandomAdvice();
        const userLang = getUserLang(from);
        const translatedAdvice = await translate(advice, userLang);
        const headerMsg = await translate('Here is some advice for you:', userLang);
        await sock.sendMessage(from, {
          text: `*${headerMsg}* \n${translatedAdvice}`
        });
      } catch (error) {
        console.error('Error:', error.message || 'An error occurred');
        const errorMsg = await t(from, 'advice', 'error');
        await sock.sendMessage(from, { text: errorMsg });
      }
    }
  },
  {
    name: 'trivia',
    aliases: [],
    description: 'Get a random trivia question.',
    category: 'Fun',
    execute: async ({ sock, from, text, msg }) => {
      try {
        const trivia = await getRandomTrivia();
        const userLang = getUserLang(from);
        
        const question = await translate(trivia.question, userLang);
        const correctAnswer = trivia.correct_answer;
        
        const translatedAnswers = await Promise.all(
          [...trivia.incorrect_answers, correctAnswer].map(ans => translate(ans, userLang))
        );
        const sortedAnswers = translatedAnswers.sort();
        const answers = sortedAnswers.map((ans, i) => `${i + 1}. ${ans}`).join('\n');
        
        const triviaHeader = await translate('Trivia Time!', userLang);
        const revealMsg = await translate("I'll reveal the correct answer in 10 seconds...", userLang);
        
        await sock.sendMessage(from, {
          text: `🤔 *${triviaHeader}*\n\n${question}\n\n${answers}\n\n_${revealMsg}_`
        });

        await delay(10000);
        
        const correctMsg = await translate('Correct Answer:', userLang);
        const translatedCorrect = await translate(correctAnswer, userLang);
        await sock.sendMessage(from, {
          text: `✅ *${correctMsg}* ${translatedCorrect}`
        });
      } catch (error) {
        console.error('Trivia Error:', error.message);
        const errorMsg = await t(from, 'trivia', 'error');
        await sock.sendMessage(from, { text: errorMsg });
      }
    }
  },
  {
    name: 'inspire',
    aliases: [],
    description: 'Get an inspirational quote.',
    category: 'General',
    execute: async ({ sock, from, text, msg }) => {
      try {
        const quote = await getRandomQuote();
        const userLang = getUserLang(from);
        
        const translatedText = await translate(quote.text, userLang);
        const author = quote.author || "Unknown";
        const translatedAuthor = author !== "Unknown" ? await translate(author, userLang) : "Unknown";
        const headerMsg = await translate('Inspirational Quote:', userLang);
        
        await sock.sendMessage(from, {
          text: `✨ *${headerMsg}*\n"${translatedText}"\n— ${translatedAuthor}`
        });
      } catch (error) {
        console.error('Inspire Error:', error.message);
        const errorMsg = await t(from, 'inspire', 'error');
        await sock.sendMessage(from, { text: errorMsg });
      }
    }
  },
  {
    name: 'pair',
    description: 'Creates your own real, separate linked WhatsApp session with a pairing code.',
    category: 'General',
    execute: async ({ sock, from, text, msg }) => {
      const number = (text || '').trim().replace(/\D/g, '');
      if (!number) {
        const { createRequire: cr0 } = await import('module');
        const card0 = cr0(import.meta.url)('../../lib/pairCard.js');
        return sock.sendMessage(from, {
          text: card0.wa('📲 Please provide the number you want to pair, with its country code.\nExample: .pair 919876543210\n(India = 91, Pakistan = 92, and so on — country code first, then the number, no + or spaces.)', 'Pair a Number')
        }, { quoted: msg });
      }
      if (!isValidPhoneNumber(number)) {
        return sock.sendMessage(from, { text: '❌ That does not look like a valid number. Include the country code, digits only (e.g. 919876543210).' }, { quoted: msg });
      }

      const formattedNumber = formatPhoneNumber(number);
      const ownerId = getSenderJid(msg);
      await sock.sendMessage(from, { text: `⏳ Creating your own separate linked session for +${formattedNumber}...` }, { quoted: msg });

      try {
        const { createRequire } = await import('module');
        const nodeRequire = createRequire(import.meta.url);
        const { createPairedSession } = nodeRequire('../../lib/multiSession.js');
        await createPairedSession(ownerId, number, {
          onCode: async (code) => {
            const card = nodeRequire('../../lib/pairCard.js');
            await sock.sendMessage(from, {
              text: card.wa(`🔐 Your pairing code: *${code}*\n\nOpen WhatsApp on the device for +${formattedNumber} → Settings → Linked Devices → Link a Device → "Link with phone number instead" → enter this code within 60 seconds.\n\nThis links a brand-new, separate session — it will not affect this bot's own connection.`)
            }, { quoted: msg });
          },
          onConnected: async () => {
            await sock.sendMessage(from, { text: `✅ +${formattedNumber} is now linked and connected as its own session.` }, { quoted: msg });
          },
          onError: async (e) => {
            await sock.sendMessage(from, { text: `❌ Pairing failed: ${e.message}` }, { quoted: msg });
          }
        });
      } catch (error) {
        console.error('Pairing Code Error:', error);
        await sock.sendMessage(from, { text: `❌ Pairing failed: ${error.message}` }, { quoted: msg });
      }
    }
  },
  {
    name: 'best-wallp',
    aliases: ['bestwal', 'best', 'bw'],
    description: 'Sends a high-quality random wallpaper.',
    category: 'FLASH PICS',
    execute: async ({ sock, from, text, msg }) => {
      try {
        const url = await getRandomWallpaper();
        if (!url) {
          const errorMsg = await t(from, 'wallpaper', 'error');
          return sock.sendMessage(from, { text: errorMsg });
        }
        const captionMsg = await t(from, 'wallpaper', 'caption');
        await sock.sendMessage(from, {
          image: { url },
          caption: captionMsg
        });
      } catch (error) {
        console.error('Wallpaper Error:', error);
        const errorMsg = await t(from, 'wallpaper', 'error');
        await sock.sendMessage(from, { text: errorMsg });
      }
    }
  },
  {
    name: 'random',
    aliases: [],
    description: 'Sends a random wallpaper from Unsplash.',
    category: 'FLASH PICS',
    execute: async ({ sock, from, text, msg }) => {
      try {
        const url = await getRandomWallpaper();
        if (!url) {
          const errorMsg = await t(from, 'wallpaper', 'error');
          return sock.sendMessage(from, { text: errorMsg });
        }
        const captionMsg = await t(from, 'wallpaper', 'caption');
        await sock.sendMessage(from, {
          image: { url },
          caption: captionMsg
        });
      } catch (error) {
        console.error('Random Wallpaper Error:', error);
        const errorMsg = await t(from, 'wallpaper', 'error');
        await sock.sendMessage(from, { text: errorMsg });
      }
    }
  }
];
