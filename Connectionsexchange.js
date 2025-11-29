// catalyst/index.js (ES Modules)
import 'dotenv/config';
import express from 'express';
import catalyst from 'zcatalyst-sdk-node';
import axios from 'axios';

const app = express();
app.use(express.json());

const TABLE = 'voiceagent_sessions';

// Endpoint called by Cliq widget via invokeURL
app.post('/server/taskwithurl', async (req, res) => {
  try {
    // Get connection from body (sent by Cliq Deluge) - NOT stored
    const connection = req.body.connection || req.query.connection || 'voiceagent';
    console.log('Received connection:', connection);

    // Initialize Catalyst (user context)
    const appCat = catalyst.initialize(req);

    // Get Zoho user info from headers
    const zohoUserId = req.headers['x-zoho-user'] || req.headers['user-id'] || 'cliq_user';
    const authHeader = req.headers['authorization'] || 'cliq_session';

    // Create unique session ID
    const sessionId = Date.now().toString() + '_' + Math.random().toString(36).substring(2, 8);

    // Store session WITHOUT connection field
    const ds = appCat.datastore();
    const table = ds.table(TABLE);
    
    const sessionRow = {
      session_id: sessionId,
      zoho_user_id: zohoUserId,
      zoho_token: authHeader,
      created_at: new Date().toISOString(),
    };

    await table.insertRow(sessionRow);
    console.log('Session stored:', sessionRow);

    // Pass connection to iframe URL only
    res.json({
      iframe_url: `https://cliqtrix-voice-agent.vercel.app/?session_id=${sessionId}`
    });

  } catch (err) {
    console.error('Error in /server/taskwithurl:', err);
    res.status(500).json({
      iframe_url: `https://cliqtrix-voice-agent.vercel.app/?session_id=error&connection=voiceagent`
    });
  }
});

app.get('/health', (req, res) => res.json({ status: "ok" }));

export default app;
