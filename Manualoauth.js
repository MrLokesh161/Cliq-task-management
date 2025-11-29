import express from 'express';
import session from 'express-session';
import axios from 'axios';
import { v4 as uuidv4 } from 'uuid';
import catalystSDK from 'zcatalyst-sdk-node';

import dotenv from 'dotenv';
dotenv.config();

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// session for OAuth state validation
app.use(session({
  secret: process.env.SESSION_SECRET || 'change_this_in_production',
  resave: false,
  saveUninitialized: true,
  cookie: { secure: false }  // set true if HTTPS
}));

const {
  OAUTH_AUTHORIZE_URL,
  OAUTH_TOKEN_URL,
  OAUTH_USERINFO_URL,
  CLIENT_ID,
  CLIENT_SECRET,
  REDIRECT_URI,
  SCOPE
} = process.env;

// --------------------------------------------
// STEP 1: Redirect user to Zoho OAuth consent
// --------------------------------------------
app.get('/auth/login', (req, res) => {
  const state = uuidv4();
  req.session.oauth_state = state;

  const url = new URL(OAUTH_AUTHORIZE_URL);
  url.searchParams.append('client_id', CLIENT_ID);
  url.searchParams.append('scope', SCOPE);
  url.searchParams.append('response_type', 'code');
  url.searchParams.append('redirect_uri', REDIRECT_URI);
  url.searchParams.append('state', state);
  url.searchParams.append('access_type', 'offline'); // ensures refresh token

  return res.redirect(url.toString());
});

// --------------------------------------------
// STEP 2: Zoho redirects here with CODE
// --------------------------------------------
app.get('/auth/callback', async (req, res) => {
  try {
    const { code, state } = req.query;

    if (!state || state !== req.session.oauth_state) {
      return res.status(400).send("Invalid OAuth state.");
    }

    // Exchange auth code for access + refresh token
    const tokenRes = await axios.post(
      OAUTH_TOKEN_URL,
      new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET
      }).toString(),
      {
        headers: { "Content-Type": "application/x-www-form-urlencoded" }
      }
    );

    const tokenData = tokenRes.data;
    const accessToken = tokenData.access_token;
    const refreshToken = tokenData.refresh_token || null;
    const expiresIn = tokenData.expires_in;

    // Optionally fetch Zoho user info
    let userProfile = null;
    try {
      const profileRes = await axios.get(OAUTH_USERINFO_URL, {
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }
      });
      userProfile = profileRes.data;
    } catch (e) {
      console.log("Couldn't fetch Zoho user info:", e.message);
    }

    // Catalyst DB: store token
    const catalystApp = catalystSDK.initialize(req);
    const datastore = catalystApp.datastore();
    const table = datastore.table('oauth_tokens'); // Create manually in Catalyst console

    const row = {
  provider: "Zoho",
  external_user_id: userProfile?.id || null,
  access_token: accessToken,
  refresh_token: refreshToken,
  expires_at: expiresIn ? (Math.floor(Date.now() / 1000) + expiresIn) : null,
  scope: SCOPE,
  created_at: new Date().toISOString()
};

    const inserted = await table.insertRow(row);

    // Cleanup
    delete req.session.oauth_state;

    return res.send(`
      <h2>Zoho Authorization Successful</h2>
      <p>You may close this window and return to the Voice Agent.</p>
      <pre>${JSON.stringify(inserted, null, 2)}</pre>
    `);

  } catch (err) {
    console.error("OAuth Callback Error:", err.response?.data || err.message);
    return res.status(500).send("OAuth failed: " + err.message);
  }
});

// health check
app.get('/health', (req, res) => res.send({ status: "ok" }));

export default app;
