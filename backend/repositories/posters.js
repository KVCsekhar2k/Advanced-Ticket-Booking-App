import { query } from './db.js';

export const storePoster = (id,content) => query(
  "INSERT INTO posters(id,mime,content) VALUES (?,'image/webp',?) ON DUPLICATE KEY UPDATE id=id",[id,content]);
export const poster = async id => (await query('SELECT mime,content FROM posters WHERE id=?',[id]))[0];
