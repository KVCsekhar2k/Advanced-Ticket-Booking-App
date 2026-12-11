import { randomBytes, createHash, timingSafeEqual, scrypt as derive } from 'node:crypto';
import { promisify } from 'node:util';
import * as accounts from '../repositories/accounts.js';
import { config } from '../config.js';
import { HttpError } from './errors.js';

const scrypt = promisify(derive);
const dummy = '00'.repeat(16) + ':' + '00'.repeat(64);
export const tokenHash = token => createHash('sha256').update(token).digest('hex');
export const findSession = token => token ? accounts.session(tokenHash(token)) : undefined;
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await scrypt(password,salt,64)).toString('hex');
}
export async function register(input) {
  try {
    return await accounts.createAccount({...input, passwordHash: await hashPassword(input.password)});
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409,'Email already registered');
    throw error;
  }
}
export async function login(email,password) {
  const user = await accounts.byEmail(email);
  const [salt, actual] = (user?.password_hash ?? dummy).split(':');
  const correct = timingSafeEqual(await scrypt(password,salt,64),Buffer.from(actual,'hex'));
  if (!user?.active || !correct) throw new HttpError(401,'Invalid email or password');
  return issueSession(user.id);
}
export async function issueSession(userId) {
  const token = randomBytes(32).toString('hex');
  await accounts.saveSession(tokenHash(token),userId,config.SESSION_HOURS);
  return token;
}
export async function revoke(token) {
  if (token) await accounts.deleteSession(tokenHash(token));
}
