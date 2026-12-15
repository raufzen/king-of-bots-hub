const axios = require('axios');
const knight = require('../lib/knightApi');

let triviaGames = {};

async function startTrivia(sock, chatId) {
    if (triviaGames[chatId]) {
        sock.sendMessage(chatId, { text: 'A trivia game is already in progress!' });
        return;
    }

    try {
        let questionData = null;
        // PRIMARY: KnightBot API
        try {
            const r = await knight.game('trivia', { difficulty: 'medium' });
            if (r && r.question && r.answer && Array.isArray(r.options)) {
                questionData = { question: r.question, correct_answer: r.answer, options: r.options };
            }
        } catch (knightError) {
            console.error('[TRIVIA] KnightBot primary failed, using OpenTDB fallback:', knightError.message);
        }
        // FALLBACK: OpenTDB
        if (!questionData) {
            const response = await axios.get('https://opentdb.com/api.php?amount=1&type=multiple');
            const td = response.data.results[0];
            questionData = {
                question: td.question,
                correct_answer: td.correct_answer,
                options: [...td.incorrect_answers, td.correct_answer].sort()
            };
        }

        triviaGames[chatId] = {
            question: questionData.question,
            correctAnswer: questionData.correct_answer,
            options: questionData.options.slice(),
        };

        sock.sendMessage(chatId, {
            text: `Trivia Time!\n\nQuestion: ${triviaGames[chatId].question}\nOptions:\n${triviaGames[chatId].options.join('\n')}`
        });
    } catch (error) {
        sock.sendMessage(chatId, { text: 'Error fetching trivia question. Try again later.' });
    }
}

function answerTrivia(sock, chatId, answer) {
    if (!triviaGames[chatId]) {
        sock.sendMessage(chatId, { text: 'No trivia game is in progress.' });
        return;
    }

    const game = triviaGames[chatId];

    if (answer.toLowerCase() === game.correctAnswer.toLowerCase()) {
        sock.sendMessage(chatId, { text: `Correct! The answer is ${game.correctAnswer}` });
    } else {
        sock.sendMessage(chatId, { text: `Wrong! The correct answer was ${game.correctAnswer}` });
    }

    delete triviaGames[chatId];
}

module.exports = { startTrivia, answerTrivia };
