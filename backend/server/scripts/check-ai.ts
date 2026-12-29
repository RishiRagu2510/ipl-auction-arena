// pnpm ai:check: asks Gemini one small question with the key in .env and says whether it works (docs/adr/0078).
// Never prints the key.
import { existsSync } from 'node:fs';
import { askGemini } from '../src/services/gemini';

const file = new URL('../../../.env', import.meta.url).pathname;
if (existsSync(file)) process.loadEnvFile(file);
const started = Date.now();
const answer = await askGemini(
  'Answer with JSON only: {"advice":[{"team":1,"call":"BUY","stopLakh":200,"reason":"You need a keeper."}]}',
  { json: true, maxTokens: 300, timeoutMs: 15_000 },
);
if ('text' in answer) console.log(`The AI works: it answered in ${Date.now() - started} ms.`);
else {
  const help = {
    OFF: 'GEMINI_API_KEY is not set in .env.',
    LIMIT: 'The key works, but its free limit is used up for now. Try again later.',
    FAILED:
      answer.status === 400 || answer.status === 401 || answer.status === 403
        ? `Google refused the key (${answer.status}). Copy it again from Google AI Studio.`
        : answer.status === 404
          ? 'Google does not know the model in GEMINI_MODEL. Leave that line out.'
          : `Google did not answer${answer.status ? ` (${answer.status})` : ''}. Check the internet connection.`,
  };
  console.log(help[answer.why]);
  process.exitCode = 1;
}
