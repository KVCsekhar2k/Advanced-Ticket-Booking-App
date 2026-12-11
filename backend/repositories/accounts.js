import { query, transaction } from './db.js';

export const byEmail = async email => (await query('SELECT * FROM users WHERE email=?', [email]))[0];
export const profile = async id => (await query('SELECT id,email,name,role,active FROM users WHERE id=?', [id]))[0];
export const session = async hash => (await query(
  'SELECT u.id,u.email,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>UTC_TIMESTAMP(3) AND u.active=1', [hash]
))[0];
export const saveSession = (hash, userId, hours) => query(
  'INSERT INTO sessions VALUES (?,?,TIMESTAMPADD(HOUR,?,UTC_TIMESTAMP(3)))', [hash, userId, hours]
);
export const deleteSession = hash => query('DELETE FROM sessions WHERE token_hash=?', [hash]);
export const updateName = (id, name) => query('UPDATE users SET name=? WHERE id=?', [name,id]);
export const createAccount = ({name,email,passwordHash,role = 'customer'}) => transaction(async q => {
  const {insertId} = await q('INSERT INTO users(name,email,password_hash,role) VALUES (?,?,?,?)', [name,email,passwordHash,role]);
  await q('INSERT INTO wallets(user_id) VALUES (?)', [insertId]);
  return insertId;
});
