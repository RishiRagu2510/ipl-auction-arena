// Hashing for room passwords: the sign-in library's own scrypt (README "Room password").
import { hashPassword, verifyPassword } from 'better-auth/crypto';

export const hashSecret = (secret: string): Promise<string> => hashPassword(secret);
export const verifySecret = (hash: string, secret: string): Promise<boolean> =>
  verifyPassword({ hash, password: secret });
