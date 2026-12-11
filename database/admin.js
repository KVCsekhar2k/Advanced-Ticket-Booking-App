import { z } from 'zod';
import { db } from '../backend/repositories/db.js';
import { createAccount } from '../backend/repositories/accounts.js';
import { hashPassword } from '../backend/services/auth.js';

try {
  const email = z.email().parse(process.env.ADMIN_EMAIL).toLowerCase();
  const password = z.string().min(16).max(120).parse(process.env.ADMIN_PASSWORD);
  await createAccount({ name: 'Administrator', email, passwordHash: await hashPassword(password), role: 'admin' });
  console.log('Administrator created.');
} finally {
  await db.end();
}
