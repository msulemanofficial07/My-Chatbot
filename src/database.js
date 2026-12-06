import Database from 'better-sqlite3';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDirectory = path.resolve(process.env.DATA_DIR || path.join(here, '../data'));
const databasePath = path.join(dataDirectory, 'personal-ai.sqlite');

fs.mkdirSync(dataDirectory, { recursive: true });
const db = new Database(databasePath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS api_keys (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    ciphertext TEXT NOT NULL,
    iv TEXT NOT NULL,
    auth_tag TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT 'New conversation',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'other',
    source TEXT NOT NULL DEFAULT 'automatic',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

function ensureColumn(table, column, definition) {
  const columns = db.pragma(`table_info(${table})`).map((row) => row.name);
  if (!columns.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

ensureColumn('conversations', 'user_id', 'TEXT REFERENCES users(id) ON DELETE CASCADE');
ensureColumn('memories', 'user_id', 'TEXT REFERENCES users(id) ON DELETE CASCADE');

db.exec(`
  CREATE INDEX IF NOT EXISTS idx_conversations_user_updated
    ON conversations (user_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_messages_conversation
    ON messages (conversation_id, id);
  CREATE INDEX IF NOT EXISTS idx_memories_user_updated
    ON memories (user_id, updated_at DESC, id DESC);
`);

const statements = {
  createUser: db.prepare(`
    INSERT INTO users (id, username, password_salt, password_hash, created_at)
    VALUES (@id, @username, @password_salt, @password_hash, @created_at)
  `),
  getUserById: db.prepare('SELECT id, username, password_salt, password_hash FROM users WHERE id = ?'),
  getUserByUsername: db.prepare(`
    SELECT id, username, password_salt, password_hash
    FROM users WHERE username = ? COLLATE NOCASE
  `),
  deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
  getApiKey: db.prepare('SELECT ciphertext, iv, auth_tag AS authTag FROM api_keys WHERE user_id = ?'),
  saveApiKey: db.prepare(`
    INSERT INTO api_keys (user_id, ciphertext, iv, auth_tag, updated_at)
    VALUES (@user_id, @ciphertext, @iv, @auth_tag, @updated_at)
    ON CONFLICT(user_id) DO UPDATE SET
      ciphertext = excluded.ciphertext,
      iv = excluded.iv,
      auth_tag = excluded.auth_tag,
      updated_at = excluded.updated_at
  `),
  deleteApiKey: db.prepare('DELETE FROM api_keys WHERE user_id = ?'),
  listConversations: db.prepare(`
    SELECT c.id, c.title, c.created_at, c.updated_at,
      (SELECT content FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_message
    FROM conversations c
    WHERE c.user_id = ?
    ORDER BY c.updated_at DESC
    LIMIT 100
  `),
  getConversation: db.prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?'),
  createConversation: db.prepare(`
    INSERT INTO conversations (id, user_id, title, created_at, updated_at)
    VALUES (@id, @user_id, @title, @created_at, @updated_at)
  `),
  touchConversation: db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ? AND user_id = ?'),
  updateTitle: db.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?'),
  deleteConversation: db.prepare('DELETE FROM conversations WHERE id = ? AND user_id = ?'),
  listMessages: db.prepare(`
    SELECT m.id, m.role, m.content, m.created_at
    FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE c.id = ? AND c.user_id = ?
    ORDER BY m.id ASC
  `),
  recentMessages: db.prepare(`
    SELECT m.role, m.content
    FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE c.id = ? AND c.user_id = ?
    ORDER BY m.id DESC LIMIT ?
  `),
  insertMessage: db.prepare(`
    INSERT INTO messages (conversation_id, role, content, created_at)
    SELECT @conversation_id, @role, @content, @created_at
    WHERE EXISTS (
      SELECT 1 FROM conversations WHERE id = @conversation_id AND user_id = @user_id
    )
  `),
  listMemories: db.prepare(`
    SELECT id, content, category, source, created_at, updated_at
    FROM memories WHERE user_id = ? ORDER BY updated_at DESC, id DESC LIMIT 60
  `),
  getMemory: db.prepare('SELECT * FROM memories WHERE id = ? AND user_id = ?'),
  addMemory: db.prepare(`
    INSERT INTO memories (user_id, content, category, source, created_at, updated_at)
    VALUES (@user_id, @content, @category, @source, @created_at, @updated_at)
  `),
  findMemory: db.prepare('SELECT id FROM memories WHERE user_id = ? AND lower(content) = lower(?) LIMIT 1'),
  updateMemory: db.prepare(`
    UPDATE memories SET category = ?, source = ?, updated_at = ? WHERE id = ? AND user_id = ?
  `),
  deleteMemory: db.prepare('DELETE FROM memories WHERE id = ? AND user_id = ?'),
  memoryCount: db.prepare('SELECT COUNT(*) AS count FROM memories WHERE user_id = ?')
};

export function createUser({ id, username, salt, hash }) {
  const createdAt = new Date().toISOString();
  statements.createUser.run({
    id,
    username,
    password_salt: salt,
    password_hash: hash,
    created_at: createdAt
  });
  return getUserById(id);
}

export function getUserById(id) {
  return statements.getUserById.get(id);
}

export function getUserByUsername(username) {
  return statements.getUserByUsername.get(username);
}

export function deleteUser(id) {
  return statements.deleteUser.run(id).changes > 0;
}

export function getUserApiKey(userId) {
  return statements.getApiKey.get(userId) || null;
}

export function saveUserApiKey(userId, { ciphertext, iv, authTag }) {
  statements.saveApiKey.run({
    user_id: userId,
    ciphertext,
    iv,
    auth_tag: authTag,
    updated_at: new Date().toISOString()
  });
}

export function deleteUserApiKey(userId) {
  return statements.deleteApiKey.run(userId).changes > 0;
}

export function createConversation(id, userId) {
  const now = new Date().toISOString();
  statements.createConversation.run({ id, user_id: userId, title: 'New conversation', created_at: now, updated_at: now });
  return getConversation(id, userId);
}

export function listConversations(userId) {
  return statements.listConversations.all(userId);
}

export function getConversation(id, userId) {
  return statements.getConversation.get(id, userId);
}

export function deleteConversation(id, userId) {
  return statements.deleteConversation.run(id, userId).changes > 0;
}

export function getMessages(conversationId, userId) {
  return statements.listMessages.all(conversationId, userId);
}

export function getRecentMessages(conversationId, userId, limit = 24) {
  return statements.recentMessages.all(conversationId, userId, limit).reverse();
}

export function addMessage(conversationId, userId, role, content) {
  const now = new Date().toISOString();
  const result = statements.insertMessage.run({
    conversation_id: conversationId,
    user_id: userId,
    role,
    content,
    created_at: now
  });
  if (result.changes !== 1) throw new Error('Conversation ownership check failed.');
  statements.touchConversation.run(now, conversationId, userId);
}

export function setConversationTitle(conversationId, userId, title) {
  statements.updateTitle.run(title, new Date().toISOString(), conversationId, userId);
}

export function listMemories(userId) {
  return statements.listMemories.all(userId);
}

export function getRelevantMemories(query, userId, limit = 12) {
  const memories = statements.listMemories.all(userId);
  const tokens = new Set(
    String(query || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .split(/\s+/)
      .filter((token) => token.length >= 3)
  );

  if (!tokens.size) return memories.slice(0, limit);

  return memories
    .map((memory) => {
      const text = `${memory.category} ${memory.content}`.toLowerCase();
      const score = [...tokens].reduce((total, token) => total + (text.includes(token) ? 1 : 0), 0);
      return { memory, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ memory }) => memory);
}

export function addOrUpdateMemory(userId, content, category = 'other', source = 'automatic') {
  const now = new Date().toISOString();
  const existing = statements.findMemory.get(userId, content);
  if (existing) {
    statements.updateMemory.run(category, source, now, existing.id, userId);
    return statements.getMemory.get(existing.id, userId);
  }

  const result = statements.addMemory.run({
    user_id: userId,
    content,
    category,
    source,
    created_at: now,
    updated_at: now
  });
  return statements.getMemory.get(result.lastInsertRowid, userId);
}

export function deleteMemory(id, userId) {
  return statements.deleteMemory.run(id, userId).changes > 0;
}

export function getMemoryCount(userId) {
  return statements.memoryCount.get(userId).count;
}

export default db;
