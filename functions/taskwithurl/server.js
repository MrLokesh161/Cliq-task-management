// Simple server start for testing locally
// Save as server.js or run this directly

import app from './index.js';

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`🚀 Voice Agent API Server running on http://localhost:${PORT}`);
  console.log(`📋 API Documentation: http://localhost:${PORT}/api/docs`);
  console.log(`🧪 CORS Test: http://localhost:${PORT}/api/test-cors`);
  console.log(`🎤 Transcribe Endpoint: http://localhost:${PORT}/api/transcribe`);
});