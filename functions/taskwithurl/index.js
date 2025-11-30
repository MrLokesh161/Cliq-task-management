import express from "express";
import session from "express-session";
import axios from "axios";
import { v4 as uuidv4 } from "uuid";
import catalystSDK from "zcatalyst-sdk-node";
import dotenv from "dotenv";
import cors from "cors";
import connectDB from "./Db/db.js";

dotenv.config();

// Initialize database connection
connectDB().catch(console.error);

const app = express();

// Enhanced CORS configuration with better debugging
app.use((req, res, next) => {
  const origin = req.headers.origin || "no origin";
  console.log(
    `🌐 CORS handling: ${req.method} ${req.url} from origin: ${origin}`
  );
  console.log(`📋 Request headers:`, Object.keys(req.headers).join(", "));

  // Set CORS headers for all requests
  res.header("Access-Control-Allow-Origin", "*");
  res.header(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, DELETE, OPTIONS, PATCH"
  );
  res.header(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, userId, userid, X-Requested-With, Accept, Origin, Cache-Control, Pragma"
  );
  res.header("Access-Control-Max-Age", "86400");
  res.header("Access-Control-Expose-Headers", "*");

  // Handle preflight OPTIONS requests
  if (req.method === "OPTIONS") {
    console.log("✅ Handling OPTIONS preflight request - sending 200");
    console.log("📤 Response headers set for preflight");
    res.status(200).send("OK");
    return;
  }

  console.log(`➡️  Proceeding to ${req.method} ${req.url}`);
  next();
});

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Request logging middleware for debugging
app.use((req, res, next) => {
  const timestamp = new Date().toISOString();
  console.log(`\n📝 ${timestamp} - ${req.method} ${req.path}`);
  console.log("🔗 Origin:", req.headers.origin || "none");
  console.log(
    "📋 Headers:",
    Object.keys(req.headers)
      .filter(
        (h) =>
          h.includes("content") || h.includes("origin") || h.includes("user")
      )
      .map((h) => `${h}: ${req.headers[h]}`)
      .join(", ")
  );

  if (req.body && Object.keys(req.body).length > 0) {
    console.log("📦 Body keys:", Object.keys(req.body));
  }

  // Log response when it finishes
  const originalSend = res.send;
  res.send = function (body) {
    console.log(`📤 Response ${res.statusCode} for ${req.method} ${req.path}`);
    return originalSend.call(this, body);
  };

  next();
});

// session for OAuth state + cliq_user_id
app.use(
  session({
    secret: process.env.SESSION_SECRET || "change_this_in_production",
    resave: false,
    saveUninitialized: true,
    cookie: { secure: false }, // set true if HTTPS + behind proxy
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
  FRONTEND_VOICE_URL, // e.g. https://frontend.example.com/voice
} = process.env;

app.get("/start", async (req, res) => {
  try {
    const cliqUserId = req.query.cliq_user_id;
    if (!cliqUserId) {
      return res.status(400).send("Missing cliq_user_id");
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
    return res.redirect("/auth/login");
  } catch (err) {
    console.error("Start route error:", err.response?.data || err.message);
    return res.status(500).send("Start failed: " + err.message);
  }
});

app.get("/auth/login", (req, res) => {
  const state = uuidv4();
  req.session.oauth_state = state;

  const cliqUserId = req.query.cliq_user_id;
  if (cliqUserId) {
    req.session.cliq_user_id = cliqUserId;
  }

  const url = new URL(OAUTH_AUTHORIZE_URL);
  url.searchParams.append("client_id", CLIENT_ID);
  url.searchParams.append("scope", SCOPE);
  url.searchParams.append("response_type", "code");
  url.searchParams.append("redirect_uri", REDIRECT_URI);
  url.searchParams.append("state", state);
  url.searchParams.append("access_type", "offline");

  return res.redirect(url.toString());
});

app.get("/auth/callback", async (req, res) => {
  try {
    const { code, state } = req.query;

    if (!state || state !== req.session.oauth_state) {
      return res.status(400).send("Invalid OAuth state.");
    }

    const tokenRes = await axios.post(
      OAUTH_TOKEN_URL,
      new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
      }).toString(),
      {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      }
    );

    const tokenData = tokenRes.data;
    const accessToken = tokenData.access_token;
    const refreshToken = tokenData.refresh_token || null;
    const expiresIn = tokenData.expires_in;

    let userProfile = null;
    try {
      const profileRes = await axios.get(OAUTH_USERINFO_URL, {
        headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
      });
      userProfile = profileRes.data;
      console.log("Zoho userProfile:", JSON.stringify(userProfile, null, 2));
    } catch (e) {
      console.log("Couldn't fetch Zoho user info:", e.message);
    }

    const cliqUserId = req.session.cliq_user_id || null;

    const catalystApp = catalystSDK.initialize(req);
    const datastore = catalystApp.datastore();
    const table = datastore.table("oauth_tokens");

    const row = {
      provider: "Zoho",
      external_user_id: cliqUserId,
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_at: expiresIn ? Math.floor(Date.now() / 1000) + expiresIn : null,
      scope: SCOPE,
      created_at: new Date().toISOString(),
    };

    const inserted = await table.insertRow(row);
    console.log("Inserted oauth row:", inserted);

    const redirectUrl = `${FRONTEND_VOICE_URL}?cliq_user_id=${encodeURIComponent(
      cliqUserId || ""
    )}`;

    delete req.session.oauth_state;
    delete req.session.cliq_user_id;

    return res.redirect(redirectUrl);
  } catch (err) {
    console.error("OAuth Callback Error:", err.response?.data || err.message);
    return res.status(500).send("OAuth failed: " + err.message);
  }
});

// Import routes
const { default: transcribeRouter } = await import("./routes/voiceroutes.js");
const { default: todoRouter } = await import("./routes/todoRoutes.js");

// Use routes
app.use("/api", transcribeRouter);
app.use("/api/todos", todoRouter);

// health check
app.get("/health", (req, res) => res.send({ status: "ok" }));

// CORS test endpoint
app.get("/api/test-cors", (req, res) => {
  res.json({
    message: "CORS is working!",
    timestamp: new Date().toISOString(),
    headers: req.headers,
  });
});

// Specific test for the transcribe endpoint method
app.get("/api/transcribe-test", (req, res) => {
  res.json({
    message: "Transcribe endpoint is accessible via GET",
    note: "Use POST with audio file for actual transcription",
    requiredHeaders: ["userId"],
    supportedMethods: ["POST", "OPTIONS"],
  });
});

// API documentation endpoint
app.get("/api/docs", (req, res) => {
  res.json({
    message: "Voice Agent API Documentation",
    endpoints: {
      "POST /api/transcribe": {
        description:
          "Complete voice agent workflow - upload audio, transcribe, detect intent, execute action",
        headers: { userId: "required - user identifier" },
        body: "multipart/form-data with audio file",
        supportedFormats: ["wav", "mp3", "ogg", "webm", "m4a", "aac"],
        responses: {
          success: "Action executed based on voice command",
          error: "Error details with message",
        },
      },
      "POST /api/transcribe-only": {
        description: "Just transcribe audio to text without processing",
        body: "multipart/form-data with audio file",
        responses: {
          success: "Transcription text only",
        },
      },
      "POST /api/todos/create": {
        description: "Create a new todo item",
        body: { userId: "string", text: "string" },
      },
      "GET /api/todos/list/:userId": {
        description: "Get all todos for a user",
      },
      "POST /api/todos/complete": {
        description: "Complete and remove a todo item",
        body: { userId: "string", text: "string" },
      },
    },
    voiceCommands: [
      "Create todo [task description]",
      "Add task [task description]",
      "Show my todos",
      "List my tasks",
      "Completed [task description]",
      "Done with [task description]",
      "Finished [task description]",
      "What can you do?",
      "Help",
    ],
  });
});

export default app;
