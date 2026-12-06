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

db.exec(`
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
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

  CREATE INDEX IF NOT EXISTS idx_messages_conversation
    ON messages(conversation_id, id);

  CREATE TABLE IF NOT EXISTS memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'other',
    source TEXT NOT NULL DEFAULT 'automatic',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

const statements = {
  listConversations: db.prepare(`
    SELECT c.id, c.title, c.created_at, c.updated_at,
      (SELECT content FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_message
    FROM conversations c
    ORDER BY c.updated_at DESC
    LIMIT 100
  `),
  getConversation: db.prepare('SELECT * FROM conversations WHERE id = ?'),
  createConversation: db.prepare(`
    INSERT INTO conversations (id, title, created_at, updated_at)
    VALUES (@id, @title, @created_at, @updated_at)
  `),
  touchConversation: db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?'),
  updateTitle: db.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?'),
  deleteConversation: db.prepare('DELETE FROM conversations WHERE id = ?'),
  listMessages: db.prepare(`
    SELECT id, role, content, created_at FROM messages
    WHERE conversation_id = ? ORDER BY id ASC
  `),
  recentMessages: db.prepare(`
    SELECT role, content FROM messages
    WHERE conversation_id = ? ORDER BY id DESC LIMIT ?
  `),
  insertMessage: db.prepare(`
    INSERT INTO messages (conversation_id, role, content, created_at)
    VALUES (@conversation_id, @role, @content, @created_at)
  `),
  listMemories: db.prepare('SELECT * FROM memories ORDER BY updated_at DESC, id DESC LIMIT 60'),
  getMemory: db.prepare('SELECT * FROM memories WHERE id = ?'),
  addMemory: db.prepare(`
    INSERT INTO memories (content, category, source, created_at, updated_at)
    VALUES (@content, @category, @source, @created_at, @updated_at)
  `),
  findMemory: db.prepare('SELECT id FROM memories WHERE lower(content) = lower(?) LIMIT 1'),
  updateMemory: db.prepare('UPDATE memories SET category = ?, source = ?, updated_at = ? WHERE id = ?'),
  deleteMemory: db.prepare('DELETE FROM memories WHERE id = ?')
};

export function createConversation(id) {
  const now = new Date().toISOString();
  statements.createConversation.run({ id, title: 'New conversation', created_at: now, updated_at: now });
  return statements.getConversation.get(id);
}

export function listConversations() {
  return statements.listConversations.all();
}

export function getConversation(id) {
  return statements.getConversation.get(id);
}

export function deleteConversation(id) {
  return statements.deleteConversation.run(id).changes > 0;
}

export function getMessages(conversationId) {
  return statements.listMessages.all(conversationId);
}

export function getRecentMessages(conversationId, limit = 24) {
  return statements.recentMessages.all(conversationId, limit).reverse();
}

export function addMessage(conversationId, role, content) {
  const now = new Date().toISOString();
  statements.insertMessage.run({ conversation_id: conversationId, role, content, created_at: now });
  statements.touchConversation.run(now, conversationId);
}

export function setConversationTitle(conversationId, title) {
  const now = new Date().toISOString();
  statements.updateTitle.run(title, now, conversationId);
}

export function listMemories() {
  return statements.listMemories.all();
}

export function getRelevantMemories(query, limit = 12) {
  const memories = statements.listMemories.all();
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

export function addOrUpdateMemory(content, category = 'other', source = 'automatic') {
  const now = new Date().toISOString();
  const existing = statements.findMemory.get(content);
  if (existing) {
    statements.updateMemory.run(category, source, now, existing.id);
    return statements.getMemory.get(existing.id);
  }

  const result = statements.addMemory.run({
    content,
    category,
    source,
    created_at: now,
    updated_at: now
  });
  return statements.getMemory.get(result.lastInsertRowid);
}

export function deleteMemory(id) {
  return statements.deleteMemory.run(id).changes > 0;
}

export function getMemoryCount() {
  return db.prepare('SELECT COUNT(*) AS count FROM memories').get().count;
}

export default db;
