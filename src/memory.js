import { addOrUpdateMemory } from './database.js';
import { extractMemoryCandidates } from './ai.js';

const allowedCategories = new Set(['background', 'goal', 'preference', 'project', 'other']);
const MAX_MEMORY_LENGTH = 240;

export async function learnFromUserMessage(message, userId, apiKey) {
  // Avoid an extra model call for messages unlikely to contain durable personal information.
  const likelyPersonal = /\b(i am|i'm|my name|i study|i work|i prefer|my goal|i want to|i have been|i'm building|i run|i own|remember that|please remember)\b/i.test(message);
  if (!likelyPersonal) return 0;

  try {
    const candidates = await extractMemoryCandidates(message, apiKey);
    let saved = 0;
    for (const candidate of candidates.slice(0, 2)) {
      if (!candidate || typeof candidate.content !== 'string') continue;
      const content = candidate.content.trim().replace(/\s+/g, ' ');
      if (content.length < 8 || content.length > MAX_MEMORY_LENGTH) continue;
      const category = allowedCategories.has(candidate.category) ? candidate.category : 'other';
      addOrUpdateMemory(userId, content, category, 'automatic');
      saved += 1;
    }
    return saved;
  } catch (error) {
    // Memory extraction is optional; a failure must not prevent the main chat reply.
    console.error('Memory extraction failed:', error.message);
    return 0;
  }
}
