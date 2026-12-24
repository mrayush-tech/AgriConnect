// import { env } from '../config/env.js';
// import { ApiError } from '../utils/ApiError.js';

// const devOutbox = new Map();
// export const latestDevEmailOtp = (target) => devOutbox.get(target);

// export const mailConfigured = () => Boolean(env.smtpHost) || env.nodeEnv !== 'production';

// let transport;
// async function getTransport() {
//   if (transport) return transport;
//   const { default: nodemailer } = await import('nodemailer');   // loaded only when SMTP is really used
//   transport = nodemailer.createTransport({
//     host: env.smtpHost, port: env.smtpPort, secure: env.smtpPort === 465,
//     auth: env.smtpUser ? { user: env.smtpUser, pass: env.smtpPass } : undefined,
//   });
//   return transport;
// }

// export async function sendOtpEmail(to, code, minutes, purposeText) {
//   if (!mailConfigured()) throw new ApiError(503, 'Email OTP is not set up on this server yet');
//   if (!env.smtpHost) {
//     devOutbox.set(to, code);
//     console.log(`[DEV OTP] email to ${to}: ${code} (valid ${minutes} min)`);
//     return;
//   }
//   try {
//     const t = await getTransport();
//     await t.sendMail({
//       from: env.mailFrom, to,
//       subject: `${code} is your AgriConnect code`,
//       text: `Your AgriConnect code ${purposeText} is ${code}.\nIt is valid for ${minutes} minutes. Do not share it with anyone.\nIf you did not ask for this, you can ignore this email.`,
//     });
//   } catch (err) {
//     console.error('mail failed:', err.message);
//     throw new ApiError(502, 'Could not send the email right now. Please try again in a moment');
//   }
// }


import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

const devOutbox = new Map();

export const latestDevEmailOtp = (target) =>
  devOutbox.get(target);

// Email configuration check
export const mailConfigured = () =>
  Boolean(env.resendApiKey) || env.nodeEnv !== 'production';

// Send OTP Email using Resend API
export async function sendOtpEmail(to, code, minutes, purposeText) {

  // Development fallback
  if (!env.resendApiKey) {
    if (env.nodeEnv === 'production') {
      throw new ApiError(
        503,
        'Resend API key is not configured'
      );
    }

    devOutbox.set(to, code);

    console.log(
      `[DEV OTP] Email to ${to}: ${code} (valid ${minutes} min)`
    );

    return;
  }

  try {
    const response = await fetch(
      'https://api.resend.com/emails',
      {
        method: 'POST',

        headers: {
          Authorization: `Bearer ${env.resendApiKey}`,
          'Content-Type': 'application/json',
        },

        body: JSON.stringify({
          from: env.mailFrom,
          to: [to],

          subject: `${code} is your AgriConnect code`,

          text: `
Your AgriConnect code ${purposeText} is ${code}.

It is valid for ${minutes} minutes.

Do not share this code with anyone.

If you did not request this code, you can ignore this email.
          `.trim(),
        }),

        signal: AbortSignal.timeout(15000),
      }
    );

    const result = await response.json();

    if (!response.ok) {
      console.error('Resend API Error:', result);

      throw new Error(
        result.message || 'Resend email failed'
      );
    }

    console.log(
      'AgriConnect OTP email accepted:',
      result.id
    );

    return result;

  } catch (error) {

    console.error(
      'Email sending failed:',
      error.message
    );

    throw new ApiError(
      502,
      'Could not send the email right now. Please try again in a moment'
    );
  }
}

