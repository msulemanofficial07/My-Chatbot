import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { once } from 'node:events';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'personal-ai-public-'));
process.env.DATA_DIR = directory;
process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 's'.repeat(64);
process.env.USER_KEY_ENCRYPTION_SECRET = 'e'.repeat(64);

const { default: app } = await import('../server.js');
const database = await import('../src/database.js');
const { decryptApiKey } = await import('../src/security.js');
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const baseUrl = `http://127.0.0.1:${server.address().port}`;

async function request(pathname, { method = 'GET', body, cookie, origin } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  if (origin) headers.Origin = origin;
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const payload = await response.json();
  return {
    status: response.status,
    payload,
    cookie: response.headers.get('set-cookie')?.split(';', 1)[0]
  };
}

test('public accounts have isolated data and encrypted API keys', async (t) => {
  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    database.default.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const first = await request('/api/register', {
    method: 'POST',
    body: { username: 'PublicOne', password: 'a-strong-password-123' }
  });
  const second = await request('/api/register', {
    method: 'POST',
    body: { username: 'PublicTwo', password: 'another-strong-password-456' }
  });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.ok(first.cookie);
  assert.ok(second.cookie);

  const duplicate = await request('/api/register', {
    method: 'POST',
    body: { username: 'publicone', password: 'a-strong-password-123' }
  });
  assert.equal(duplicate.status, 409);

  const firstMe = await request('/api/me', { cookie: first.cookie });
  const secondMe = await request('/api/me', { cookie: second.cookie });
  assert.equal(firstMe.payload.username, 'publicone');
  assert.equal(secondMe.payload.username, 'publictwo');
  assert.equal(firstMe.payload.apiConfigured, false);

  const apiKey = 'sk-test-public-user-owned-key-123456';
  const savedKey = await request('/api/account/api-key', {
    method: 'PUT',
    cookie: first.cookie,
    body: { apiKey }
  });
  assert.equal(savedKey.status, 200);
  assert.equal(savedKey.payload.configured, true);

  const keyStatus = await request('/api/account/api-key', { cookie: first.cookie });
  assert.deepEqual(keyStatus.payload, { configured: true });
  assert.equal(JSON.stringify(keyStatus.payload).includes(apiKey), false);
  const firstUser = database.getUserByUsername('publicone');
  const encryptedKey = database.getUserApiKey(firstUser.id);
  assert.notEqual(encryptedKey.ciphertext, apiKey);
  assert.equal(decryptApiKey(encryptedKey), apiKey);

  const chat = await request('/api/conversations', {
    method: 'POST',
    cookie: first.cookie,
    body: {}
  });
  assert.equal(chat.status, 201);
  const conversationId = chat.payload.conversation.id;
  const memory = await request('/api/memories', {
    method: 'POST',
    cookie: first.cookie,
    body: { content: 'A private preference for account one', category: 'preference' }
  });
  assert.equal(memory.status, 201);

  const secondChats = await request('/api/conversations', { cookie: second.cookie });
  const secondMemories = await request('/api/memories', { cookie: second.cookie });
  const secondKeyStatus = await request('/api/account/api-key', { cookie: second.cookie });
  assert.deepEqual(secondChats.payload.conversations, []);
  assert.deepEqual(secondMemories.payload.memories, []);
  assert.deepEqual(secondKeyStatus.payload, { configured: false });

  const stolenMessages = await request(`/api/conversations/${conversationId}/messages`, { cookie: second.cookie });
  const stolenDelete = await request(`/api/conversations/${conversationId}`, {
    method: 'DELETE',
    cookie: second.cookie
  });
  const stolenMemoryDelete = await request(`/api/memories/${memory.payload.memory.id}`, {
    method: 'DELETE',
    cookie: second.cookie
  });
  assert.equal(stolenMessages.status, 404);
  assert.equal(stolenDelete.status, 404);
  assert.equal(stolenMemoryDelete.status, 404);

  const secondKey = await request('/api/account/api-key', {
    method: 'PUT',
    cookie: second.cookie,
    body: { apiKey: 'sk-test-public-user-two-owned-key-654321' }
  });
  assert.equal(secondKey.status, 200);
  const crossAccountChat = await request('/api/chat', {
    method: 'POST',
    cookie: second.cookie,
    body: { conversationId, message: 'Attempt to use another account chat' }
  });
  assert.equal(crossAccountChat.status, 404);

  const crossOriginWrite = await request('/api/memories', {
    method: 'POST',
    cookie: second.cookie,
    origin: 'https://attacker.example',
    body: { content: 'This should be rejected', category: 'other' }
  });
  assert.equal(crossOriginWrite.status, 403);

  const wrongPassword = await request('/api/login', {
    method: 'POST',
    body: { username: 'publicone', password: 'wrong-password-123' }
  });
  assert.equal(wrongPassword.status, 401);
  assert.equal(wrongPassword.payload.error, 'Username or password is incorrect.');

  const deleteFirst = await request('/api/account', {
    method: 'DELETE',
    cookie: first.cookie,
    body: { password: 'a-strong-password-123' }
  });
  assert.equal(deleteFirst.status, 200);
  assert.equal((await request('/api/me', { cookie: first.cookie })).status, 401);
  assert.equal(database.getUserApiKey(firstUser.id), null);
});
