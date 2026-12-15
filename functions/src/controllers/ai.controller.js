const aiService = require("../services/aiService");
const imageRecognitionService = require("../services/imageRecognition.service");

async function chat(req, res) {
  // Set a long timeout — Gemini can take 15-20s on first call
  req.setTimeout(60000);
  res.setTimeout(60000);

  try {
    const { messages, sessionId, chatId } = req.body;

    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: "Messages array is required" });
    }

    // Call the real AI service (Gemini + product recommendations)
    const result = await aiService.chat(messages, sessionId, chatId);

    return res.json({
      reply: result.reply || result.message || "",
      options: result.options || null,
      recommended_products: result.recommended_products || result.products || [],
      sessionId,
      chatId
    });

  } catch (err) {
    console.error("[AI Chat Error]", err.message);
    console.error("[AI Chat Stack]", err.stack);
    
    // Determine specific error type
    const isQuota = err.message?.includes("429") || err.message?.includes("quota") || err.message?.includes("rate");
    const isApiKey = err.message?.includes("API key") || err.message?.includes("GEMINI_API_KEY");
    const isTimeout = err.message?.includes("timeout") || err.message?.includes("ETIMEDOUT");
    const isNetwork = err.message?.includes("ECONNREFUSED") || err.message?.includes("fetch failed");
    
    let userError = "AI service encountered an error";
    let statusCode = 503;
    
    if (isQuota) {
      userError = "AI is temporarily rate-limited. The free tier allows 20 requests per day. Please wait or use a new API key.";
      statusCode = 429;
    } else if (isApiKey) {
      userError = "Gemini API key is missing or invalid. Please check your .env file.";
      statusCode = 500;
    } else if (isTimeout) {
      userError = "AI request timed out. Please try again with a simpler question.";
      statusCode = 504;
    } else if (isNetwork) {
      userError = "Cannot connect to Gemini API. Please check your internet connection.";
      statusCode = 503;
    } else if (err.message) {
      userError = err.message;
    }
    
    return res.status(statusCode).json({
      error: userError,
      details: err.message
    });
  }
}

async function health(req, res) {
  return res.json({ 
    status: "ready",
    model: "gemini-3.5-flash-lite",
    provider: "Google Gemini"
  });
}

async function history(req, res) {
  try {
    const { sessionId } = req.query;
    
    if (!sessionId) {
      return res.status(400).json({ error: "sessionId query parameter required" });
    }

    const history = await aiService.getChatHistory(sessionId);
    return res.json({ history: history || [] });

  } catch (err) {
    console.error("[AI History]", err);
    return res.status(500).json({ error: "Failed to load history" });
  }
}

/**
 * Image search endpoint - analyze uploaded image and find similar products
 * POST /api/ai/image-search
 * Body: { image: base64String, mimeType: string }
 */
async function imageSearch(req, res) {
  // Set a long timeout for image processing
  req.setTimeout(60000);
  res.setTimeout(60000);

  try {
    const { image, mimeType, context } = req.body;

    if (!image) {
      return res.status(400).json({ error: "Image data is required" });
    }

    if (!mimeType || !mimeType.startsWith("image/")) {
      return res.status(400).json({ error: "Valid image MIME type required" });
    }

    // Remove data URL prefix if present
    let base64Image = image;
    if (image.includes("base64,")) {
      base64Image = image.split("base64,")[1];
    }

    console.log("[AI Image Search] Processing image, size:", base64Image.length, "bytes");
    if (context) console.log("[AI Image Search] User context:", context);

    // Analyze image and find products, passing user context
    const result = await imageRecognitionService.searchProductsByImage(
      base64Image,
      mimeType,
      context || null
    );

    return res.json({
      success: true,
      analysis: result.analysis,
      products: result.products,
      matchCount: result.matchCount,
    });

  } catch (err) {
    console.error("[AI Image Search Error]", err.message);
    console.error("[AI Image Search Stack]", err.stack);

    const isQuota = err.message?.includes("429") || err.message?.includes("quota");
    const isApiKey = err.message?.includes("API key") || err.message?.includes("GEMINI_API_KEY");

    let userError = "Image analysis failed";
    let statusCode = 503;

    if (isQuota) {
      userError = "Image recognition quota exceeded. Please try again later.";
      statusCode = 429;
    } else if (isApiKey) {
      userError = "Gemini API key is missing or invalid.";
      statusCode = 500;
    } else if (err.message) {
      userError = err.message;
    }

    return res.status(statusCode).json({
      success: false,
      error: userError,
      details: err.message,
    });
  }
}

module.exports = { chat, health, history, imageSearch };
