import transcribeAudio from "../services/transcribe.js";
import detectIntent from "../services/intent.js";
import { createTodo, listTodos } from "./todoController.js";
import formatResponse from "../utils/response.js";

export const processVoice = async (req, res) => {
    try {
        const audioBuffer = req.file.buffer;

        // 1. Transcribe
        const text = await transcribeAudio(audioBuffer);

        // 2. NLP → Intent
        const { intent, entity, userId } = detectIntent(text);

        // 3. Intent Routing
        if (intent === "CREATE_TODO") {
            const result = await createTodo({ body: { userId, text: entity } }, formatResponse());
            return res.json(result);
        }

        if (intent === "SHOW_TODOS") {
            const result = await listTodos({ params: { userId } }, formatResponse());
            return res.json(result);
        }

        return res.json({
            message: `Sorry, I don't understand: ${text}`
        });

    } catch (err) {
        console.log(err);
        res.status(500).json({ error: "Voice processing failed" });
    }
};
