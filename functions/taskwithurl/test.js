import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  // optionally apiVersion, etc.
});

async function listModels() {
  try {
    const pager = await ai.models.list({ config: { pageSize: 50 } });  // note: .list not .listModels
    for await (const model of pager) {
      console.log(model.name, model.supportedGenerationMethods);
    }
  } catch (err) {
    console.error("Error listing models:", err);
  }
}

listModels();
