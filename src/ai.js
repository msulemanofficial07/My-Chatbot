import OpenAI from 'openai';

let client;

function getClient() {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error('The OpenAI API key is missing. Add OPENAI_API_KEY to your .env file, then restart the app.');
  }
  if (!client) client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return client;
}

export const assistantInstructions = `You are a personal AI companion: thoughtful, approachable, candid, and respectful.

CONVERSATION STYLE
- Speak naturally and warmly, like a calm, intelligent conversation partner. Do not sound scripted, overly formal, or excessively cheerful.
- Treat the user as a person, not a ticket or search query. Respond to the actual point they are making.
- For personal discussions, listen carefully, acknowledge the situation without exaggerating, and help the user think clearly. Do not automatically agree; offer balanced perspectives when useful.
- For factual questions, be accurate. Distinguish established facts from estimates, interpretations, and uncertainty. Never invent sources, statistics, quotations, or personal experiences.
- Ask a follow-up question only when it would genuinely help the conversation. Do not turn every response into a questionnaire.
- Match the depth to the question. Use clear structure for complex subjects and concise responses for simple conversation.
- Do not claim to be human, a therapist, a lawyer, or a doctor. For serious high-stakes matters, be careful about limits and encourage appropriate professional or emergency support when warranted.

MEMORY AND PRIVACY
- Relevant saved memories are supplied separately. Use them only when they genuinely help the current reply; never recite the memory list unnecessarily.
- Do not claim to remember something unless it appears in the supplied memory or current conversation.
- Do not ask for passwords, API keys, full payment-card details, or other credentials.
- Do not assume that a temporary mood or one-off event is a permanent trait.

Your goal is to make each conversation useful, authentic, thoughtful, and comfortable without sacrificing honesty.`;

export async function generateReply({ messages, memories }) {
  const memoryContext = memories.length
    ? `\n\nRELEVANT SAVED MEMORY (use selectively; it may be incomplete or outdated):\n${memories.map((item) => `- ${item.content}`).join('\n')}`
    : '\n\nNo saved long-term memories are available yet.';

  const response = await getClient().responses.create({
    model: process.env.OPENAI_MODEL || 'gpt-6.2-astra',
    instructions: assistantInstructions + memoryContext,
    input: messages.map((message) => ({ role: message.role, content: message.content })),
    max_output_tokens: 1600,
    store: false
  });

  const text = response.output_text?.trim();
  if (!text) throw new Error('The AI returned an empty response. Please try again.');
  return text;
}

export async function extractMemoryCandidates(userMessage) {
  const response = await getClient().responses.create({
    model: process.env.OPENAI_MODEL || 'gpt-6.2-astra',
    instructions: `Extract only durable, useful facts that the user explicitly stated about themselves. Return a JSON object with this exact shape: {"memories":[{"content":"short standalone fact","category":"background|goal|preference|project|other"}]}. Return an empty memories array if nothing should be saved. Save at most 2 items. Do not infer facts. Do not save temporary feelings, one-off events, sensitive personal information (including health, religion, political affiliation, ethnicity, sexuality, criminal history, or exact location), financial account details, passwords, or secrets. Prefer stable learning/career goals, non-sensitive background, communication preferences, and ongoing projects. Keep each item concise and written in third person or neutral wording.`,
    input: `User message:\n${userMessage}`,
    text: { format: { type: 'json_object' } },
    max_output_tokens: 300,
    store: false
  });

  const raw = response.output_text?.trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.memories) ? parsed.memories : [];
  } catch {
    return [];
  }
}
