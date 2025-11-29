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

// session for OAuth state + cliq_user_id
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'change_this_in_production',
    resave: false,
    saveUninitialized: true,
    cookie: { secure: false } // set true if HTTPS + behind proxy
  })
);

const {
  OAUTH_AUTHORIZE_URL,
  OAUTH_TOKEN_URL,
  OAUTH_USERINFO_URL,
  CLIENT_ID,
  CLIENT_SECRET,
  REDIRECT_URI,
  SCOPE,
  FRONTEND_VOICE_URL // e.g. https://frontend.example.com/voice
} = process.env;

// ----------------------------------------------------
// STEP 0: Entry point from Cliq widget
// Widget button: https://your-backend.com/start?cliq_user_id=<access.user.id>
// ----------------------------------------------------
app.get('/start', async (req, res) => {
  try {
    const cliqUserId = req.query.cliq_user_id;
    if (!cliqUserId) {
      return res.status(400).send('Missing cliq_user_id');
    }

    const catalystApp = catalystSDK.initialize(req);
    const zcql = catalystApp.zcql();

    // Use ZCQL to check if a row exists for this external_user_id
    const query = `SELECT * FROM oauth_tokens WHERE external_user_id = '${cliqUserId}'`;
    const result = await zcql.executeZCQLQuery(query); // returns array of rows [web:123]

    if (result && result.length > 0) {
      // token exists → go directly to frontend voice UI
      const redirectUrl = `${FRONTEND_VOICE_URL}?cliq_user_id=${encodeURIComponent(
        cliqUserId
      )}`;
      return res.redirect(redirectUrl);
    }

    // no token → store cliq_user_id in session and go through OAuth login
    req.session.cliq_user_id = cliqUserId;
    return res.redirect('/auth/login');
  } catch (err) {
    console.error('Start route error:', err.response?.data || err.message);
    return res.status(500).send('Start failed: ' + err.message);
  }
});

// --------------------------------------------
// STEP 1: Redirect user to Zoho OAuth consent
// /auth/login will use cliq_user_id from session (set by /start)
// --------------------------------------------
app.get('/auth/login', (req, res) => {
  const state = uuidv4();
  req.session.oauth_state = state;

  const cliqUserId = req.query.cliq_user_id;
  if (cliqUserId) {
    req.session.cliq_user_id = cliqUserId;
  }

  const url = new URL(OAUTH_AUTHORIZE_URL);
  url.searchParams.append('client_id', CLIENT_ID);
  url.searchParams.append('scope', SCOPE);
  url.searchParams.append('response_type', 'code');
  url.searchParams.append('redirect_uri', REDIRECT_URI);
  url.searchParams.append('state', state);
  url.searchParams.append('access_type', 'offline');

  return res.redirect(url.toString());
});

// --------------------------------------------
// STEP 2: Zoho redirects here with CODE
// --------------------------------------------
app.get('/auth/callback', async (req, res) => {
  try {
    const { code, state } = req.query;

    if (!state || state !== req.session.oauth_state) {
      return res.status(400).send('Invalid OAuth state.');
    }

    const tokenRes = await axios.post(
      OAUTH_TOKEN_URL,
      new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET
      }).toString(),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
      }
    );

    const tokenData = tokenRes.data;
    const accessToken = tokenData.access_token;
    const refreshToken = tokenData.refresh_token || null;
    const expiresIn = tokenData.expires_in;

    let userProfile = null;
    try {
      const profileRes = await axios.get(OAUTH_USERINFO_URL, {
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }
      });
      userProfile = profileRes.data;
      console.log('Zoho userProfile:', JSON.stringify(userProfile, null, 2));
    } catch (e) {
      console.log("Couldn't fetch Zoho user info:", e.message);
    }

    const cliqUserId = req.session.cliq_user_id || null;

    const catalystApp = catalystSDK.initialize(req);
    const datastore = catalystApp.datastore();
    const table = datastore.table('oauth_tokens');

    const row = {
      provider: 'Zoho',
      external_user_id: cliqUserId,
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_at: expiresIn
        ? Math.floor(Date.now() / 1000) + expiresIn
        : null,
      scope: SCOPE,
      created_at: new Date().toISOString()
    };

    const inserted = await table.insertRow(row);
    console.log('Inserted oauth row:', inserted);

    const redirectUrl = `${FRONTEND_VOICE_URL}?cliq_user_id=${encodeURIComponent(
      cliqUserId || ''
    )}`;

    delete req.session.oauth_state;
    delete req.session.cliq_user_id;

    return res.redirect(redirectUrl);
  } catch (err) {
    console.error(
      'OAuth Callback Error:',
      err.response?.data || err.message
    );
    return res.status(500).send('OAuth failed: ' + err.message);
  }
});

// health check
app.get('/health', (req, res) => res.send({ status: 'ok' }));

export default app;
