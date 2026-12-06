import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SQLiteSessionStore } from '../src/session-store.js';

function callStore(store, method, ...args) {
  return new Promise((resolve, reject) => {
    store[method](...args, (error, value) => {
      if (error) reject(error);
      else resolve(value);
    });
  });
}

function createTemporaryStore(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'personal-ai-sessions-'));
  const stores = [new SQLiteSessionStore(path.join(directory, 'sessions.sqlite'))];
  t.after(() => {
    for (const store of stores) {
      if (store.database.open) store.close();
    }
    fs.rmSync(directory, { recursive: true, force: true });
  });
  return {
    directory,
    stores,
    current: () => stores[stores.length - 1]
  };
}

test('persists sessions across store restarts and removes destroyed sessions', async (t) => {
  const temporary = createTemporaryStore(t);
  const sessionData = {
    authenticated: true,
    cookie: { expires: new Date(Date.now() + 60_000), maxAge: 60_000 }
  };

  await callStore(temporary.current(), 'set', 'session-id', sessionData);
  temporary.current().close();
  temporary.stores.push(new SQLiteSessionStore(path.join(temporary.directory, 'sessions.sqlite')));

  const restored = await callStore(temporary.current(), 'get', 'session-id');
  assert.equal(restored.authenticated, true);

  await callStore(temporary.current(), 'destroy', 'session-id');
  assert.equal(await callStore(temporary.current(), 'get', 'session-id'), null);
});

test('does not return expired sessions', async (t) => {
  const temporary = createTemporaryStore(t);
  await callStore(temporary.current(), 'set', 'expired-id', {
    authenticated: true,
    cookie: { expires: new Date(Date.now() - 1_000), maxAge: 1 }
  });

  assert.equal(await callStore(temporary.current(), 'get', 'expired-id'), null);
});
