import nodemailer from 'nodemailer';
import { AppError } from '../middleware/error.middleware.js';

export async function sendPasswordCode(
  email: string,
  code: string,
  purpose: 'change' | 'reset' = 'change'
) {
  const { SMTP_HOST, SMTP_FROM, SMTP_USER, SMTP_PASSWORD } = process.env;
  if (!SMTP_HOST && ['development', 'test'].includes(process.env.NODE_ENV ?? 'development')) {
    console.info('[Local password verification]', email, code);
    return;
  }
  if (!SMTP_HOST || !SMTP_FROM || Boolean(SMTP_USER) !== Boolean(SMTP_PASSWORD)) {
    throw new AppError(503, 'EMAIL_UNAVAILABLE', 'Verification email is unavailable. Contact portal support.');
  }
  const port = Number(process.env.SMTP_PORT || 587);
  const transport = nodemailer.createTransport({
    host: SMTP_HOST, port, secure: port === 465, requireTLS: true,
    auth: SMTP_USER && SMTP_PASSWORD ? { user: SMTP_USER, pass: SMTP_PASSWORD } : undefined,
    connectionTimeout: 10000, socketTimeout: 20000,
  });
  const isReset = purpose === 'reset';
  const subject = isReset
    ? 'LMS-NITT password reset verification'
    : 'LMS-NITT password change verification';
  const text = isReset
    ? `Your LMS-NITT password reset code is ${code}. It expires in 10 minutes. If you did not request a password reset, you can safely ignore this email.`
    : `Your password change code is ${code}. It expires in 10 minutes. If you did not request a password change, contact portal support.`;
  try {
    await transport.sendMail({
      from: SMTP_FROM,
      to: email,
      subject,
      text,
    });
  } catch {
    throw new AppError(503, 'EMAIL_UNAVAILABLE', 'We could not send the verification email. Try again later.');
  }
}
