import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'personal-ai-users-'));
const databasePath = path.join(directory, 'personal-ai.sqlite');
const legacyDatabase = new Database(databasePath);
legacyDatabase.exec(`
  CREATE TABLE conversations (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT 'New conversation',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
  );
  CREATE TABLE memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'other',
    source TEXT NOT NULL DEFAULT 'automatic',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  INSERT INTO conversations (id, title, created_at, updated_at)
    VALUES ('legacy-chat', 'Legacy private chat', '2025-01-01', '2025-01-01');
  INSERT INTO messages (conversation_id, role, content, created_at)
    VALUES ('legacy-chat', 'user', 'Legacy message', '2025-01-01');
  INSERT INTO memories (content, created_at, updated_at)
    VALUES ('Legacy private memory', '2025-01-01', '2025-01-01');
`);
legacyDatabase.close();
process.env.DATA_DIR = directory;
const database = await import('../src/database.js');

test('accounts only see their own data and legacy data stays unassigned', (t) => {
  t.after(() => {
    database.default.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const firstUser = database.createUser({
    id: 'user-one',
    username: 'one',
    salt: 'a'.repeat(32),
    hash: 'b'.repeat(128)
  });
  const secondUser = database.createUser({
    id: 'user-two',
    username: 'two',
    salt: 'c'.repeat(32),
    hash: 'd'.repeat(128)
  });
  const firstChat = database.createConversation('chat-one', firstUser.id);
  database.addMessage(firstChat.id, firstUser.id, 'user', 'Private first-user message');
  const firstMemory = database.addOrUpdateMemory(firstUser.id, 'Private first-user memory', 'preference', 'manual');
  database.saveUserApiKey(firstUser.id, {
    ciphertext: 'encrypted-user-one-key',
    iv: 'iv-one',
    authTag: 'tag-one'
  });

  assert.equal(database.getUserByUsername('ONE').id, firstUser.id);
  assert.equal(database.listConversations(firstUser.id).length, 1);
  assert.equal(database.listConversations(secondUser.id).length, 0);
  assert.equal(database.getConversation(firstChat.id, secondUser.id), undefined);
  assert.deepEqual(database.getMessages(firstChat.id, secondUser.id), []);
  assert.equal(database.deleteConversation(firstChat.id, secondUser.id), false);
  assert.equal(database.getMessages(firstChat.id, firstUser.id)[0].content, 'Private first-user message');
  assert.deepEqual(database.listMemories(secondUser.id), []);
  assert.equal(database.deleteMemory(firstMemory.id, secondUser.id), false);
  assert.equal(database.getUserApiKey(secondUser.id), null);
  assert.equal(database.getUserApiKey(firstUser.id).ciphertext, 'encrypted-user-one-key');
  assert.equal(database.default.prepare('SELECT user_id FROM conversations WHERE id = ?').get('legacy-chat').user_id, null);
  assert.equal(database.default.prepare('SELECT COUNT(*) AS count FROM messages WHERE conversation_id = ?').get('legacy-chat').count, 1);
  assert.equal(database.listMemories(firstUser.id).some((item) => item.content === 'Legacy private memory'), false);

  assert.equal(database.deleteUser(firstUser.id), true);
  assert.deepEqual(database.listConversations(firstUser.id), []);
  assert.equal(database.getUserApiKey(firstUser.id), null);
  assert.equal(database.listConversations(secondUser.id).length, 0);
});
