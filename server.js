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
  createUser,
  deleteConversation,
  deleteMemory,
  deleteUser,
  deleteUserApiKey,
  getConversation,
  getMemoryCount,
  getMessages,
  getRecentMessages,
  getRelevantMemories,
  getUserApiKey,
  getUserById,
  getUserByUsername,
  listConversations,
  listMemories,
  saveUserApiKey,
  addMessage,
  addOrUpdateMemory,
  setConversationTitle
} from './src/database.js';
import { decryptApiKey, encryptApiKey, hashPassword, verifyPassword } from './src/security.js';
import { generateReply } from './src/ai.js';
import { learnFromUserMessage } from './src/memory.js';

const app = express();
const PORT = Number(process.env.PORT || 3000);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === 'production';
const HOST = isProduction ? '0.0.0.0' : '127.0.0.1';
const dataDirectory = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));

for (const name of ['SESSION_SECRET', 'USER_KEY_ENCRYPTION_SECRET']) {
  if (!process.env[name] || Buffer.byteLength(process.env[name], 'utf8') < 32) {
    console.error(`\n${name} must be set to a random value of at least 32 bytes.\n`);
    process.exit(1);
  }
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
const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many account attempts. Try again in an hour.' }
});
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Wait 15 minutes and try again.' }
});
const chatLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many chat requests. Wait a little and try again.' }
});
const apiKeyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many API key changes. Try again later.' }
});
app.use('/api', generalLimiter);
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  return next();
});
app.use('/api', (req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (!origin) return next();
  try {
    if (new URL(origin).origin === `${req.protocol}://${req.get('host')}`) return next();
  } catch {
    return res.status(403).json({ error: 'Request origin is not allowed.' });
  }
  return res.status(403).json({ error: 'Request origin is not allowed.' });
});

app.get('/health', (req, res) => {
  res.json({ ok: true });
});

function requireAuth(req, res, next) {
  const userId = req.session?.userId;
  if (typeof userId !== 'string') return res.status(401).json({ error: 'Please sign in to continue.' });
  const user = getUserById(userId);
  if (!user) {
    req.session.destroy(() => {});
    return res.status(401).json({ error: 'Please sign in to continue.' });
  }
  req.user = user;
  return next();
}

function safeErrorMessage(error) {
  const status = error?.status;
  if (status === 401) return 'Your OpenAI API key was rejected. Check the key in Settings.';
  if (status === 429) return 'OpenAI rate limit or available credit limit reached. Check your API project billing and limits.';
  if (status === 400) return 'OpenAI could not accept this request. Check that the selected model is available to your API project.';
  if (error?.message?.includes('Could not decrypt this account API key')) return error.message;
  return 'The AI request failed. Check your API key, model access, and internet connection.';
}

function validateCredentials(username, password) {
  if (typeof username !== 'string' || !/^[a-z0-9._-]{3,32}$/i.test(username)) {
    return 'Username must be 3-32 characters using letters, numbers, dots, underscores, or hyphens.';
  }
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    return 'Password must be between 12 and 128 characters.';
  }
  return null;
}

function regenerateSession(req, userId) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((error) => {
      if (error) return reject(error);
      req.session.userId = userId;
      return req.session.save((saveError) => {
        if (saveError) return reject(saveError);
        return resolve();
      });
    });
  });
}

app.post('/api/register', registrationLimiter, async (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
  const password = req.body?.password;
  const validationError = validateCredentials(username, password);
  if (validationError) return res.status(400).json({ error: validationError });

  const { salt, hash } = await hashPassword(password);
  const user = { id: crypto.randomUUID(), username, salt, hash };
  try {
    createUser(user);
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'That username is already taken.' });
    }
    throw error;
  }

  await regenerateSession(req, user.id);
  return res.status(201).json({ user: { username: user.username } });
});

app.post('/api/login', loginLimiter, async (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
  const password = req.body?.password;
  if (typeof password !== 'string' || password.length > 128) {
    return res.status(401).json({ error: 'Username or password is incorrect.' });
  }
  const user = getUserByUsername(username);
  if (!user || !(await verifyPassword(password, user.password_salt, user.password_hash))) {
    return res.status(401).json({ error: 'Username or password is incorrect.' });
  }

  await regenerateSession(req, user.id);
  return res.json({ user: { username: user.username } });
});

app.post('/api/logout', requireAuth, (req, res) => {
  req.session.destroy((error) => {
    if (error) {
      console.error('Could not destroy login session:', error);
      return res.status(500).json({ error: 'Could not sign out. Please try again.' });
    }
    res.clearCookie('personal-ai.sid', { httpOnly: true, sameSite: 'lax', secure: isProduction });
    return res.json({ ok: true });
  });
});

app.get('/api/me', requireAuth, (req, res) => {
  res.json({
    authenticated: true,
    username: req.user.username,
    model: process.env.OPENAI_MODEL || 'gpt-6.2-astra',
    apiConfigured: Boolean(getUserApiKey(req.user.id)),
    memoryCount: getMemoryCount(req.user.id)
  });
});

app.get('/api/account/api-key', requireAuth, (req, res) => {
  res.json({ configured: Boolean(getUserApiKey(req.user.id)) });
});

app.put('/api/account/api-key', requireAuth, apiKeyLimiter, (req, res) => {
  const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
  if (apiKey.length < 20 || apiKey.length > 500 || /[\u0000-\u001f\u007f]/.test(apiKey)) {
    return res.status(400).json({ error: 'Enter a valid OpenAI API key.' });
  }
  saveUserApiKey(req.user.id, encryptApiKey(apiKey));
  return res.json({ configured: true });
});

app.delete('/api/account/api-key', requireAuth, apiKeyLimiter, (req, res) => {
  deleteUserApiKey(req.user.id);
  return res.json({ configured: false });
});

app.delete('/api/account', requireAuth, async (req, res) => {
  const password = req.body?.password;
  if (typeof password !== 'string' || !(await verifyPassword(password, req.user.password_salt, req.user.password_hash))) {
    return res.status(401).json({ error: 'Password is incorrect.' });
  }
  if (!deleteUser(req.user.id)) return res.status(404).json({ error: 'Account not found.' });
  req.session.destroy((error) => {
    if (error) {
      console.error('Account was deleted but its session could not be destroyed:', error);
      return res.status(500).json({ error: 'Account deleted. Please close this browser session.' });
    }
    res.clearCookie('personal-ai.sid', { httpOnly: true, sameSite: 'lax', secure: isProduction });
    return res.json({ ok: true });
  });
});

app.get('/api/conversations', requireAuth, (req, res) => {
  res.json({ conversations: listConversations(req.user.id) });
});

app.post('/api/conversations', requireAuth, (req, res) => {
  const id = crypto.randomUUID();
  res.status(201).json({ conversation: createConversation(id, req.user.id) });
});

app.get('/api/conversations/:id/messages', requireAuth, (req, res) => {
  const conversation = getConversation(req.params.id, req.user.id);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found.' });
  return res.json({ messages: getMessages(req.params.id, req.user.id) });
});

app.delete('/api/conversations/:id', requireAuth, (req, res) => {
  const deleted = deleteConversation(req.params.id, req.user.id);
  if (!deleted) return res.status(404).json({ error: 'Conversation not found.' });
  return res.json({ ok: true });
});

app.post('/api/chat', chatLimiter, requireAuth, async (req, res) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  let conversationId = typeof req.body?.conversationId === 'string' ? req.body.conversationId : '';
  if (!message) return res.status(400).json({ error: 'Write a message first.' });
  if (message.length > 8000) return res.status(400).json({ error: 'Messages must be 8,000 characters or fewer.' });

  const encryptedApiKey = getUserApiKey(req.user.id);
  if (!encryptedApiKey) return res.status(400).json({ error: 'Add your OpenAI API key in Settings before chatting.' });

  try {
    const apiKey = decryptApiKey(encryptedApiKey);
    let conversation = conversationId ? getConversation(conversationId, req.user.id) : null;
    if (conversationId && !conversation) return res.status(404).json({ error: 'Conversation not found. Start a new chat.' });
    if (!conversation) {
      conversationId = crypto.randomUUID();
      conversation = createConversation(conversationId, req.user.id);
    }

    const isFirstMessage = getMessages(conversationId, req.user.id).length === 0;
    addMessage(conversationId, req.user.id, 'user', message);
    if (isFirstMessage) {
      const title = message.replace(/\s+/g, ' ').slice(0, 48) || 'New conversation';
      setConversationTitle(conversationId, req.user.id, title);
    }

    const history = getRecentMessages(conversationId, req.user.id, 24);
    const memories = getRelevantMemories(message, req.user.id, 12);
    const reply = await generateReply({ messages: history, memories, apiKey });
    addMessage(conversationId, req.user.id, 'assistant', reply);

    void learnFromUserMessage(message, req.user.id, apiKey);

    return res.json({
      conversationId,
      reply,
      conversations: listConversations(req.user.id),
      memoryCount: getMemoryCount(req.user.id)
    });
  } catch (error) {
    console.error('Chat request failed:', error.message);
    return res.status(500).json({ error: safeErrorMessage(error) });
  }
});

app.get('/api/memories', requireAuth, (req, res) => {
  res.json({ memories: listMemories(req.user.id) });
});

app.post('/api/memories', requireAuth, (req, res) => {
  const content = typeof req.body?.content === 'string' ? req.body.content.trim().replace(/\s+/g, ' ') : '';
  const validCategories = new Set(['background', 'goal', 'preference', 'project', 'other']);
  const category = validCategories.has(req.body?.category) ? req.body.category : 'other';
  if (content.length < 5 || content.length > 240) {
    return res.status(400).json({ error: 'A memory must contain between 5 and 240 characters.' });
  }
  const memory = addOrUpdateMemory(req.user.id, content, category, 'manual');
  return res.status(201).json({ memory, memories: listMemories(req.user.id) });
});

app.delete('/api/memories/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid memory ID.' });
  const deleted = deleteMemory(id, req.user.id);
  if (!deleted) return res.status(404).json({ error: 'Memory not found.' });
  return res.json({ ok: true, memories: listMemories(req.user.id) });
});

app.use(express.static(path.join(__dirname, 'public')));
app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'API route not found.' });
  return res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((error, req, res, next) => {
  console.error('Unhandled request error:', error);
  if (res.headersSent) return next(error);
  return res.status(500).json({ error: 'The request could not be completed. Please try again.' });
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  app.listen(PORT, HOST, () => {
    console.log(`\nPersonal AI Companion is running at http://${HOST}:${PORT}`);
    console.log(isProduction ? 'Public HTTPS deployment mode is enabled behind the hosting proxy.' : 'Local-only mode is enabled. Keep this app on your own computer.');
    console.log(`Model: ${process.env.OPENAI_MODEL || 'gpt-6.2-astra'}\n`);
  });
}

export default app;
