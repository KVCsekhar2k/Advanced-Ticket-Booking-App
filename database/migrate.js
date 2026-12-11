import { readdir, readFile } from 'node:fs/promises';
import { db } from '../backend/repositories/db.js';

const connection = await db.getConnection();
try {
  const [[{locked}]] = await connection.query("SELECT GET_LOCK(CONCAT(DATABASE(), ':seatbooking-migrate'), 30) AS locked");
  if (!locked) throw new Error('Could not acquire migration lock');
  await connection.query('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(190) PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');
  const directory = new URL('./',import.meta.url);
  for (const name of (await readdir(directory)).filter(file => /^\d+_.*\.sql$/.test(file)).sort()) {
    const [applied] = await connection.execute('SELECT name FROM schema_migrations WHERE name=?',[name]);
    if (applied.length) continue;
    const schema = await readFile(new URL(name,directory),'utf8');
    for (const sql of schema.split(';').map(item => item.trim()).filter(Boolean)) await connection.query(sql);
    await connection.execute('INSERT INTO schema_migrations(name) VALUES (?)',[name]);
    console.log('Applied '+name);
  }
} finally {
  connection.destroy();
  await db.end();
}
