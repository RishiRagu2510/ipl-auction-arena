// Sending sign-in codes (P1-03; docs/adr/0016). The provider is chosen later (owner decision);
// until then, a local-only sender writes the code to the developer console.
import { appendFileSync } from 'node:fs';
export interface EmailSender {
  sendSignInCode(to: string, code: string): Promise<void>;
}

/**
 * For local development only: prints the code instead of emailing it. Refuses to exist in
 * production, so a missing provider can never silently skip sending.
 */
export function consoleEmailSender(
  env: { NODE_ENV?: string; DEV_EMAIL_LOG?: string } = process.env,
): EmailSender {
  if (env.NODE_ENV === 'production')
    throw new Error('the console email sender is for development only');
  return {
    async sendSignInCode(to, code) {
      // Development only: the address is the developer's own test inbox.
      const line = `[dev email] sign-in code for ${to}: ${code}`;
      console.log(line);
      // Browser tests read codes from this file (DEV_EMAIL_LOG), like a test inbox.
      if (env.DEV_EMAIL_LOG) appendFileSync(env.DEV_EMAIL_LOG, `${line}\n`);
    },
  };
}
