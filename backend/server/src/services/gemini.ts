/**
 * Optional second opinion on a trade a bot already finds fair (botAcceptsTrade in @arena/rules).
 * Reads GEMINI_API_KEY from the environment; agrees if unset or on error.
 */
export async function geminiEvaluateTrade(input: {
  giveNames: string[];
  takeNames: string[];
  giveTotalLakh: number;
  takeTotalLakh: number;
}): Promise<boolean> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return true;

  const prompt = [
    'You are an IPL cricket franchise GM evaluating a player trade offer.',
    `The other team is offering you: ${input.giveNames.join(', ')} (total value: ${input.giveTotalLakh} lakh).`,
    `In exchange, they want from your squad: ${input.takeNames.join(', ')} (total value: ${input.takeTotalLakh} lakh).`,
    'Reply with a single word: ACCEPT or REJECT.',
  ].join('\n');

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: 8, temperature: 0.2 },
        }),
        signal: AbortSignal.timeout(4000),
      },
    );
    if (!res.ok) return true;
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim().toUpperCase() ?? '';
    if (text.includes('REJECT')) return false;
    return true;
  } catch {
    return true;
  }
}
