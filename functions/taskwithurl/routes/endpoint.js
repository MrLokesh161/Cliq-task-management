import express from "express";
import { getTranscriberService } from "../Transcriber.js";
import {
  uploadAudio,
  transcribeAudioMiddleware,
} from "../middleware/audioUpload.middleware.js";

const router = express.Router();

// Middleware: accept any file field name and normalize to req.file
function acceptAnyFile(req, res, next) {
  const handler = uploadAudio.any();
  handler(req, res, function (err) {
    if (err) {
      // Return a clearer error for upload problems
      return res.status(400).json({
        success: false,
        error: "File upload error",
        message: err.message,
      });
    }

    // If multer populated req.files, normalize the first file to req.file
    if (req.files && req.files.length > 0) {
      req.file = req.files[0];
    }
    next();
  });
}

// Initialize transcriber service
const transcriber = getTranscriberService(
  process.env.GOOGLE_API_KEY,
  process.env.GENAI_MODEL || "gemini-2.0-flash-lite"
);

/**
 * POST /api/transcribe
 * Upload audio file and get transcription
 */
router.post(
  "/transcribe",
  acceptAnyFile, // accept any file field and normalize to req.file
  transcribeAudioMiddleware, // Custom middleware - logs file info
  async (req, res) => {
    try {
      console.log("🎤 Starting transcription...");

      // Transcribe the uploaded audio file
      const transcription = await transcriber.transcribe(req.audioFile.path);

      console.log("─".repeat(60));
      console.log("✅ TRANSCRIPTION RESULT:");
      console.log(transcription);
      console.log("─".repeat(60));

      // Return response
      res.json({
        success: true,
        transcription: transcription,
        audioFile: {
          filename: req.audioFile.filename,
          size: req.audioFile.size,
          path: req.audioFile.path,
        },
      });
    } catch (error) {
      console.error("❌ Transcription error:", error);
      res.status(500).json({
        success: false,
        error: "Transcription failed",
        message: error.message,
      });
    }
  }
);

export default router;
