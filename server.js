import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import session from 'express-session';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { SQLiteSessionStore } from './src/session-store.js';
import {
  createConversation,
  listConversations,
  getConversation,
  deleteConversation,
  getMessages,
  getRecentMessages,
  addMessage,
  setConversationTitle,
  listMemories,
  getRelevantMemories,
  addOrUpdateMemory,
  deleteMemory,
  getMemoryCount
} from './src/database.js';
import { generateReply } from './src/ai.js';
import { learnFromUserMessage } from './src/memory.js';

const app = express();
const PORT = Number(process.env.PORT || 3000);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === 'production';
const HOST = isProduction ? '0.0.0.0' : '127.0.0.1';
const dataDirectory = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));

if (!process.env.APP_PASSWORD || !process.env.SESSION_SECRET) {
  const message = isProduction
    ? 'Configuration missing. Set APP_PASSWORD and SESSION_SECRET in the deployment environment.'
    : 'Configuration missing. Copy .env.example to .env and set APP_PASSWORD and SESSION_SECRET.';
  console.error(`\n${message}\n`);
  process.exit(1);
}
if (isProduction && Buffer.byteLength(process.env.APP_PASSWORD) < 16) {
  console.error('\nAPP_PASSWORD must be at least 16 characters in production.\n');
  process.exit(1);
}
if (isProduction && Buffer.byteLength(process.env.SESSION_SECRET) < 32) {
  console.error('\nSESSION_SECRET must be at least 32 bytes in production.\n');
  process.exit(1);
}

app.disable('x-powered-by');
if (isProduction) app.set('trust proxy', 1);
app.use(helmet());
app.use(express.json({ limit: '32kb' }));
app.use(session({
  name: 'personal-ai.sid',
  secret: process.env.SESSION_SECRET,
  store: isProduction ? new SQLiteSessionStore(path.join(dataDirectory, 'personal-ai-sessions.sqlite')) : undefined,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction,
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
}));

const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 240,
  standardHeaders: 'draft-7',
  legacyHeaders: false
});
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Wait 15 minutes and try again.' }
});
app.use('/api', generalLimiter);

app.get('/health', (req, res) => {
  res.json({ ok: true });
});

function isCorrectPassword(candidate) {
  if (typeof candidate !== 'string') return false;
  const expected = Buffer.from(process.env.APP_PASSWORD);
  const supplied = Buffer.from(candidate);
  if (expected.length !== supplied.length) return false;
  return crypto.timingSafeEqual(expected, supplied);
}

function requireAuth(req, res, next) {
  if (req.session?.authenticated === true) return next();
  return res.status(401).json({ error: 'Please sign in to continue.' });
}

function safeErrorMessage(error) {
  const status = error?.status;
  if (status === 401) return 'OpenAI rejected the API key. Check OPENAI_API_KEY in your .env file.';
  if (status === 429) return 'The OpenAI API rate limit or available credit limit was reached. Check your API project limits and billing.';
  if (status === 400) return 'The OpenAI API could not accept this request. Check that your selected model is available to your API project.';
  if (error?.message?.includes('API key is missing')) return error.message;
  return 'The AI request failed. Check your internet connection, API settings, and server terminal for details.';
}

app.post('/api/login', loginLimiter, (req, res) => {
  const { password } = req.body || {};
  if (!isCorrectPassword(password)) {
    return res.status(401).json({ error: 'Incorrect password.' });
  }
  req.session.regenerate((error) => {
    if (error) return res.status(500).json({ error: 'Could not start a secure session.' });
    req.session.authenticated = true;
    return req.session.save((saveError) => {
      if (saveError) return res.status(500).json({ error: 'Could not save your login session.' });
      return res.json({ ok: true });
    });
  });
});

app.post('/api/logout', requireAuth, (req, res) => {
  req.session.destroy((error) => {
    if (error) {
      console.error('Could not destroy login session:', error);
      return res.status(500).json({ error: 'Could not lock the app. Please try again.' });
    }
    res.clearCookie('personal-ai.sid', { httpOnly: true, sameSite: 'lax', secure: isProduction });
    return res.json({ ok: true });
  });
});

app.get('/api/me', requireAuth, (req, res) => {
  res.json({
    authenticated: true,
    model: process.env.OPENAI_MODEL || 'gpt-6.2-astra',
    apiConfigured: Boolean(process.env.OPENAI_API_KEY),
    memoryCount: getMemoryCount()
  });
});

app.get('/api/conversations', requireAuth, (req, res) => {
  res.json({ conversations: listConversations() });
});

app.post('/api/conversations', requireAuth, (req, res) => {
  const id = crypto.randomUUID();
  res.status(201).json({ conversation: createConversation(id) });
});

app.get('/api/conversations/:id/messages', requireAuth, (req, res) => {
  const conversation = getConversation(req.params.id);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found.' });
  res.json({ messages: getMessages(req.params.id) });
});

app.delete('/api/conversations/:id', requireAuth, (req, res) => {
  const deleted = deleteConversation(req.params.id);
  if (!deleted) return res.status(404).json({ error: 'Conversation not found.' });
  res.json({ ok: true });
});

app.post('/api/chat', requireAuth, async (req, res) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  let conversationId = typeof req.body?.conversationId === 'string' ? req.body.conversationId : '';

  if (!message) return res.status(400).json({ error: 'Write a message first.' });
  if (message.length > 8000) return res.status(400).json({ error: 'Messages must be 8,000 characters or fewer.' });

  try {
    let conversation = conversationId ? getConversation(conversationId) : null;
    if (conversationId && !conversation) return res.status(404).json({ error: 'Conversation not found. Start a new chat.' });
    if (!conversation) {
      conversationId = crypto.randomUUID();
      conversation = createConversation(conversationId);
    }

    const isFirstMessage = getMessages(conversationId).length === 0;
    addMessage(conversationId, 'user', message);

    if (isFirstMessage) {
      const title = message.replace(/\s+/g, ' ').slice(0, 48) || 'New conversation';
      setConversationTitle(conversationId, title);
    }

    const history = getRecentMessages(conversationId, 24);
    const memories = getRelevantMemories(message, 12);
    const reply = await generateReply({ messages: history, memories });
    addMessage(conversationId, 'assistant', reply);

    // Save only selectively extracted, non-sensitive long-term details in the background.
    void learnFromUserMessage(message);

    return res.json({
      conversationId,
      reply,
      conversations: listConversations(),
      memoryCount: getMemoryCount()
    });
  } catch (error) {
    console.error('Chat request failed:', error);
    return res.status(500).json({ error: safeErrorMessage(error) });
  }
});

app.get('/api/memories', requireAuth, (req, res) => {
  res.json({ memories: listMemories() });
});

app.post('/api/memories', requireAuth, (req, res) => {
  const content = typeof req.body?.content === 'string' ? req.body.content.trim().replace(/\s+/g, ' ') : '';
  const validCategories = new Set(['background', 'goal', 'preference', 'project', 'other']);
  const category = validCategories.has(req.body?.category) ? req.body.category : 'other';
  if (content.length < 5 || content.length > 240) {
    return res.status(400).json({ error: 'A memory must contain between 5 and 240 characters.' });
  }
  const memory = addOrUpdateMemory(content, category, 'manual');
  return res.status(201).json({ memory, memories: listMemories() });
});

app.delete('/api/memories/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid memory ID.' });
  const deleted = deleteMemory(id);
  if (!deleted) return res.status(404).json({ error: 'Memory not found.' });
  return res.json({ ok: true, memories: listMemories() });
});

app.use(express.static(path.join(__dirname, 'public')));
app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'API route not found.' });
  return res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`\nPersonal AI Companion is running at http://${HOST}:${PORT}`);
  console.log(isProduction ? 'Production mode is enabled.' : 'Local-only mode is enabled. Keep this app on your own computer.');
  console.log(`OpenAI API key: ${process.env.OPENAI_API_KEY ? 'configured' : 'NOT configured'}`);
  console.log(`Model: ${process.env.OPENAI_MODEL || 'gpt-6.2-astra'}\n`);
});
