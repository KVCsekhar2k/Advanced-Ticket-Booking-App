import { readFileSync } from 'node:fs';
import mysql from 'mysql2/promise';
import { config } from '../config.js';

const endpoint = new URL(config.DB_URL);
const local = ['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname);
if (!local && !config.DB_TLS_CA_FILE) throw new Error('DB_TLS_CA_FILE is required for remote MySQL');
export const db = mysql.createPool({
  host:endpoint.hostname.replace(/^\[|\]$/g,''),
  port:Number(endpoint.port || 3306),
  user:decodeURIComponent(endpoint.username),
  password:decodeURIComponent(endpoint.password),
  database:decodeURIComponent(endpoint.pathname.slice(1)),
  ssl:config.DB_TLS_CA_FILE ? {ca:readFileSync(config.DB_TLS_CA_FILE),verifyIdentity:true} : undefined,
  allowPublicKeyRetrieval:local && !config.DB_TLS_CA_FILE,
  connectionLimit:10,queueLimit:100,timezone:'Z',dateStrings:true
});

export async function query(sql, args = [], connection = db) {
  const [result] = await connection.execute(sql, args);
  return result;
}

export async function transaction(callback) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const result = await callback((sql, args) => query(sql, args, connection));
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
