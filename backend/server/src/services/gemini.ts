// Google's Gemini, for a bot's second opinion on a trade and the squad coach (docs/adr/0078). Off without
// GEMINI_API_KEY; the game never waits for it or depends on it. Only facts about the game are sent: never
// a person's name, email or message (Google may use what the free plan is sent to improve its products).

/** Google's fastest stable model with a free plan, December 2026; GEMINI_MODEL picks another. */
const MODEL = 'gemini-3.5-flash-lite';

export type GeminiAnswer =
  | { text: string }
  /** OFF: no key. LIMIT: the plan's limit is used up for now. FAILED: refused, slow or unreachable. */
  | { why: 'OFF' | 'LIMIT' | 'FAILED'; status?: number };

/** After a refusal for too many requests nothing is asked until then. */
let quietUntil = 0;
export const resetGemini = () => {
  quietUntil = 0;
};

export async function askGemini(
  prompt: string,
  o: { json?: boolean; maxTokens: number; timeoutMs: number },
): Promise<GeminiAnswer> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return { why: 'OFF' };
  if (Date.now() < quietUntil) return { why: 'LIMIT' };
  const model = process.env.GEMINI_MODEL?.trim() || MODEL;
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        // In a header, so that the key is in no address that could be logged.
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            maxOutputTokens: o.maxTokens,
            ...(o.json ? { responseMimeType: 'application/json' } : {}),
          },
        }),
        signal: AbortSignal.timeout(o.timeoutMs),
      },
    );
    if (res.status === 429) {
      // The day's limit: look again in an hour. The minute's: in half a minute.
      const daily = /PerDay/i.test(await res.text().catch(() => ''));
      quietUntil = Date.now() + (daily ? 60 * 60_000 : 30_000);
      return { why: 'LIMIT', status: 429 };
    }
    if (!res.ok) return { why: 'FAILED', status: res.status };
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    };
    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought)
      .map((p) => p.text ?? '')
      .join('')
      .trim();
    return text ? { text } : { why: 'FAILED' };
  } catch {
    return { why: 'FAILED' };
  }
}

/** A second opinion on a trade a bot already finds fair (botAcceptsTrade in @arena/rules): yes unless told no. */
export async function geminiEvaluateTrade(input: {
  giveNames: string[];
  takeNames: string[];
  giveTotalLakh: number;
  takeTotalLakh: number;
}): Promise<boolean> {
  const answer = await askGemini(
    [
      'You are an IPL cricket franchise GM evaluating a player trade offer.',
      `The other team is offering you: ${input.giveNames.join(', ')} (total value: ${input.giveTotalLakh} lakh).`,
      `In exchange, they want from your squad: ${input.takeNames.join(', ')} (total value: ${input.takeTotalLakh} lakh).`,
      'Reply with a single word: ACCEPT or REJECT.',
    ].join('\n'),
    { maxTokens: 200, timeoutMs: 4000 },
  );
  return !('text' in answer && answer.text.toUpperCase().includes('REJECT'));
}
