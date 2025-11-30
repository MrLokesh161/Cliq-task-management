import { getTranscriberService } from "./Transcriber.js";
import detectIntent from "./services/intent.js";
import connectDB from "./Db/db.js";

// Test the voice agent components
async function testComponents() {
  console.log("🧪 Testing Voice Agent Components...\n");

  // Test 1: Transcriber Service
  try {
    const transcriber = getTranscriberService(
      process.env.GOOGLE_API_KEY,
      process.env.GENAI_MODEL || "gemini-2.0-flash-lite"
    );
    console.log("✅ Transcriber service initialized:", !!transcriber);
  } catch (error) {
    console.log("❌ Transcriber error:", error.message);
  }

  // Test 2: Intent Detection
  console.log("\n🎯 Testing Intent Detection:");
  const testPhrases = [
    "create todo buy groceries",
    "add task call mom",
    "show my todos",
    "list my tasks",
    "what can you do",
    "hello there",
  ];

  testPhrases.forEach((phrase) => {
    const result = detectIntent(phrase, "test-user");
    console.log(
      `  "${phrase}" → ${result.intent} | ${result.entity || "null"}`
    );
  });

  // Test 3: Database Connection
  try {
    console.log("\n🗄️  Testing Database Connection:");
    await connectDB();
    console.log("✅ Database connected successfully");
  } catch (error) {
    console.log("❌ Database connection error:", error.message);
  }

  console.log("\n🎉 Component testing complete!");
}

testComponents().catch(console.error);
