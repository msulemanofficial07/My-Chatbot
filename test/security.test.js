import assert from 'node:assert/strict';
import test from 'node:test';
import { decryptApiKey, encryptApiKey, hashPassword, verifyPassword } from '../src/security.js';

process.env.USER_KEY_ENCRYPTION_SECRET = 'test-secret-with-more-than-thirty-two-bytes';

test('password hashes verify without storing the original password', async () => {
  const password = 'correct-horse-battery-staple';
  const stored = await hashPassword(password);

  assert.notEqual(stored.hash, password);
  assert.equal(await verifyPassword(password, stored.salt, stored.hash), true);
  assert.equal(await verifyPassword('wrong-password', stored.salt, stored.hash), false);
  assert.equal(await verifyPassword(password, 'invalid', stored.hash), false);
});

test('API keys are encrypted and authenticated before decryption', () => {
  const apiKey = 'sk-test-user-owned-api-key-value';
  const encrypted = encryptApiKey(apiKey);

  assert.notEqual(encrypted.ciphertext, apiKey);
  assert.equal(decryptApiKey(encrypted), apiKey);
  assert.throws(() => decryptApiKey({ ...encrypted, ciphertext: 'dGFtcGVyZWQ=' }), /Could not decrypt/);
});
