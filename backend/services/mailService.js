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



import { google } from 'googleapis';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

const devOutbox = new Map();

export const latestDevEmailOtp = (target) =>
  devOutbox.get(target);

// Gmail OAuth configuration check
export const mailConfigured = () =>
  Boolean(
    env.gmailClientId &&
    env.gmailClientSecret &&
    env.gmailRedirectUri &&
    env.gmailRefreshToken
  );

// Create Gmail OAuth client
function createGmailClient() {
  if (!mailConfigured()) {
    throw new ApiError(
      503,
      'Gmail API OAuth is not configured'
    );
  }

  const oauth2Client = new google.auth.OAuth2(
    env.gmailClientId,
    env.gmailClientSecret,
    env.gmailRedirectUri
  );

  oauth2Client.setCredentials({
    refresh_token: env.gmailRefreshToken,
  });

  return oauth2Client;
}

// Encode email in Base64URL format
function encodeEmail(message) {
  return Buffer.from(message)
    .toString('base64url');
}

// Send OTP using Gmail API
export async function sendOtpEmail(
  to,
  code,
  minutes,
  purposeText
) {
  try {
    const oauth2Client = createGmailClient();

    const gmail = google.gmail({
      version: 'v1',
      auth: oauth2Client,
    });

    const sender = 'myagriconnect.support@gmail.com';

    const subject = `${code} is your AgriConnect code`;

    const body = `
Hello,

Your AgriConnect code ${purposeText} is ${code}.

It is valid for ${minutes} minutes.

Do not share this code with anyone.

If you did not request this code, you can ignore this email.

Regards,
AgriConnect Team
    `.trim();

    const message = [
      `From: AgriConnect <${sender}>`,
      `To: ${to}`,
      `Subject: ${subject}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      '',
      body,
    ].join('\r\n');

    const raw = encodeEmail(message);

    const result = await gmail.users.messages.send({
      userId: 'me',
      requestBody: { raw },
    });

    console.log(
      'AgriConnect Gmail OTP sent:',
      result.data.id
    );

    return result.data;

  } catch (error) {
    console.error(
      'Gmail API Email Error:',
      error.message
    );

    throw new ApiError(
      502,
      'Could not send the email right now. Please try again in a moment'
    );
  }
}


