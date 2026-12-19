// Email delivery (decision D5, owner choice 19 Dec 2026: generic SMTP; docs/adr/0039). One
// SMTP_URL in .env works with any provider (smtps://user:password@host:465); EMAIL_FROM is the
// sender address. Without SMTP_URL, development prints emails to the terminal (and DEV_EMAIL_LOG);
// production refuses to start. Credentials never go to logs.
import { consoleEmailSender, type EmailSender } from '@arena/identity';
import nodemailer from 'nodemailer';

type Env = Record<string, string | undefined>;

/** An SMTP sender; `transport` lets tests use nodemailer's JSON transport instead of a server. */
export function smtpEmailSender(
  transport: string | Parameters<typeof nodemailer.createTransport>[0],
  from: string,
  sent?: (info: unknown) => void,
): EmailSender {
  const t = nodemailer.createTransport(transport);
  const send = async (to: string, subject: string, text: string) => {
    const info = await t.sendMail({ from, to, subject, text });
    sent?.(info);
  };
  return {
    sendSignInCode: (to, code) =>
      send(
        to,
        `Your Auction Arena sign-in code: ${code}`,
        `Your sign-in code is ${code}. It works for a few minutes.\n\nIf you did not ask for it, ignore this email.\n\nAuction Arena is an unofficial fan game.`,
      ),
    sendMail: (m) => send(m.to, m.subject, m.text),
  };
}

export function emailFromEnv(env: Env): EmailSender {
  const url = env.SMTP_URL?.trim();
  if (!url) return consoleEmailSender(env); // refuses in production
  if (!/^smtps?:\/\//.test(url)) throw new Error('SMTP_URL must start with smtp:// or smtps://');
  const from = env.EMAIL_FROM?.trim();
  if (!from || !/^[^\s@<>]+@[^\s@<>]+$|<[^\s@<>]+@[^\s@<>]+>$/.test(from))
    throw new Error(
      'EMAIL_FROM must be the sender address, such as Auction Arena <no-reply@example.com>',
    );
  return smtpEmailSender(url, from);
}
