import session from 'express-session';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

function getExpiresAt(sessionData) {
  const expires = sessionData.cookie?.expires;
  if (expires) {
    const timestamp = new Date(expires).getTime();
    return Number.isFinite(timestamp) ? timestamp : null;
  }
  const maxAge = sessionData.cookie?.maxAge;
  return Number.isFinite(maxAge) ? Date.now() + maxAge : null;
}

export class SQLiteSessionStore extends session.Store {
  constructor(filePath) {
    super();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    this.database = new Database(filePath);
    this.database.pragma('journal_mode = WAL');
    this.database.pragma('busy_timeout = 5000');
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        sid TEXT PRIMARY KEY,
        expires_at INTEGER,
        data TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
    `);

    this.getStatement = this.database.prepare('SELECT expires_at, data FROM sessions WHERE sid = ?');
    this.setStatement = this.database.prepare(`
      INSERT INTO sessions (sid, expires_at, data)
      VALUES (?, ?, ?)
      ON CONFLICT(sid) DO UPDATE SET expires_at = excluded.expires_at, data = excluded.data
    `);
    this.touchStatement = this.database.prepare('UPDATE sessions SET expires_at = ? WHERE sid = ?');
    this.deleteStatement = this.database.prepare('DELETE FROM sessions WHERE sid = ?');
    this.pruneStatement = this.database.prepare('DELETE FROM sessions WHERE expires_at IS NOT NULL AND expires_at <= ?');
    this.pruneStatement.run(Date.now());
  }

  get(sid, callback) {
    try {
      const row = this.getStatement.get(sid);
      if (!row || (row.expires_at !== null && row.expires_at <= Date.now())) {
        if (row) this.deleteStatement.run(sid);
        callback(null, null);
        return;
      }
      callback(null, JSON.parse(row.data));
    } catch (error) {
      callback(error);
    }
  }

  set(sid, sessionData, callback = () => {}) {
    try {
      this.setStatement.run(sid, getExpiresAt(sessionData), JSON.stringify(sessionData));
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  touch(sid, sessionData, callback = () => {}) {
    try {
      this.touchStatement.run(getExpiresAt(sessionData), sid);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  destroy(sid, callback = () => {}) {
    try {
      this.deleteStatement.run(sid);
      callback(null);
    } catch (error) {
      callback(error);
    }
  }

  close() {
    this.database.close();
  }
}
