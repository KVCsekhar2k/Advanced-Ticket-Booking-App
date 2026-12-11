import { readdir, readFile } from 'node:fs/promises';

const directory = new URL('./', import.meta.url);
console.log('-- SeatBooking schema for an empty MySQL 8.4 database.');
console.log('SET NAMES utf8mb4;');
console.log('CREATE TABLE schema_migrations (name VARCHAR(190) PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);');
for (const name of (await readdir(directory)).filter(file => /^\d+_[a-z0-9_]+\.sql$/.test(file)).sort()) {
  console.log(await readFile(new URL(name,directory),'utf8'));
  console.log(`INSERT INTO schema_migrations(name) VALUES ('${name}');`);
}
