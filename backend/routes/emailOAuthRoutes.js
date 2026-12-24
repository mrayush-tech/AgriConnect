
import { Router } from 'express';
import { google } from 'googleapis';
import { env } from '../config/env.js';

const router = Router();

const oauth2Client = new google.auth.OAuth2(
  env.gmailClientId,
  env.gmailClientSecret,
  env.gmailRedirectUri
);

// Start Google authorization
router.get('/start', (req, res) => {
  const url = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [
      'https://www.googleapis.com/auth/gmail.send',
    ],
  });

  res.redirect(url);
});

// Google OAuth callback
router.get('/callback', async (req, res) => {
  try {
    const { code } = req.query;

    if (!code) {
      return res.status(400).send('Authorization code missing');
    }

    const { tokens } = await oauth2Client.getToken(code);

    if (!tokens.refresh_token) {
      return res.status(400).send(
        'Refresh token not received. Please authorize again.'
      );
    }

    console.log('GMAIL_REFRESH_TOKEN:', tokens.refresh_token);

    res.send(`
      <h2>AgriConnect Gmail Authorization Successful!</h2>
      <p>Refresh token generated.</p>
      <p>Copy the token from your private Render logs and add it to Render Environment.</p>
    `);

  } catch (error) {
    console.error('Google OAuth Error:', error.message);
    res.status(500).send('Google authorization failed');
  }
});

export default router;
