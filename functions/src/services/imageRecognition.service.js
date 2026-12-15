const { GoogleGenerativeAI } = require("@google/generative-ai");
const productService = require("./product.service");

/**
 * Image Recognition Service using Gemini Vision API
 * Analyzes uploaded images to identify kitchen utensils and find similar products
 */

/**
 * Analyze an image and identify the kitchen product
 * @param {string} base64Image - Base64 encoded image data
 * @param {string} mimeType - Image MIME type (image/jpeg, image/png, etc.)
 * @returns {Promise<Object>} Analysis result with product details
 */
async function analyzeProductImage(base64Image, mimeType = "image/jpeg") {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    throw new Error("GEMINI_API_KEY is not set in functions/.env");
  }

  const genAI = new GoogleGenerativeAI(geminiKey);
  const model = genAI.getGenerativeModel({ model: "gemini-3.5-flash-lite" });

  const prompt = `You are a kitchen product expert. Analyze this image of a kitchen utensil/product and provide detailed information.

Identify:
1. Product type (e.g., pressure cooker, frying pan, knife, spatula, container)
2. Material (stainless steel, non-stick, plastic, glass, cast iron, etc.)
3. Key visible features (handles, lid, coating, design)
4. Estimated size/capacity (small, medium, large, or specific measurements if visible)
5. Likely use case (cooking, storage, cutting, serving, etc.)
6. Brand or quality indicators (if visible)

Respond in JSON format:
{
  "productType": "specific product name",
  "category": "cookware|storage|cutlery|bakeware|serving",
  "material": "primary material",
  "features": ["feature1", "feature2"],
  "size": "size description",
  "useCase": "primary use",
  "keywords": ["keyword1", "keyword2", "keyword3"],
  "confidence": 0-100,
  "description": "Natural language description for display"
}

If the image is not a kitchen product, set confidence to 0 and explain in description.`;

  try {
    const imagePart = {
      inlineData: {
        data: base64Image,
        mimeType: mimeType,
      },
    };

    const result = await model.generateContent([prompt, imagePart]);
    const response = result.response.text();

    console.log("[ImageRecognition] Raw AI response:", response.substring(0, 200));

    // Parse JSON from response (handle markdown code blocks)
    let analysisData;
    try {
      // Try to extract JSON from markdown code blocks
      const jsonMatch = response.match(/```json\n?([\s\S]*?)\n?```/);
      if (jsonMatch) {
        analysisData = JSON.parse(jsonMatch[1]);
      } else {
        // Try direct JSON parse
        analysisData = JSON.parse(response);
      }
    } catch (parseErr) {
      console.error("[ImageRecognition] JSON parse failed:", parseErr.message);
      // Fallback: create structured data from text response
      analysisData = {
        productType: "unknown",
        category: "other",
        material: "unknown",
        features: [],
        size: "unknown",
        useCase: "general kitchen use",
        keywords: [],
        confidence: 50,
        description: response.substring(0, 500),
      };
    }

    return analysisData;
  } catch (err) {
    console.error("[ImageRecognition] Gemini Vision API error:", err.message);
    throw new Error(`Image analysis failed: ${err.message}`);
  }
}

/**
 * Find similar products in the catalog based on image analysis
 * @param {Object} analysisResult - Result from analyzeProductImage
 * @param {string|null} userContext - Optional user-provided context
 * @param {number} limit - Maximum number of products to return
 * @returns {Promise<Array>} Array of matching products with similarity scores
 */
async function findSimilarProducts(analysisResult, userContext = null, limit = 10) {
  const { productType, category, material, keywords, features } = analysisResult;

  const SYNONYMS = {
    "flatware"  : ["spoon", "fork", "knife", "cutlery"],
    "silverware": ["spoon", "fork", "knife", "cutlery"],
    "skillet"   : ["frying pan", "pan"],
    "kadhai"    : ["wok", "kadai"],
    "patila"    : ["tope", "pot"],
    "thali"     : ["tray"],           // thali → tray only, not plate
    "katori"    : ["bowl"],
    "strainer"  : ["colander"],
    "ladle"     : ["ladle", "spoon"],
    "spatula"   : ["spatula", "turner"],
    "tawa"      : ["tawa", "pan"],
    "barbecue"  : [],                 // strip noisy prefix words
    "compartment": [],
    "mess"      : [],
  };

  // Extract the core product type words
  // Strip material words AND generic category words AND punctuation
  const MATERIAL_WORDS = ["wooden", "wood", "stainless", "steel", "plastic", "iron",
    "cast", "aluminium", "aluminum", "copper", "glass", "ceramic", "silicone", "nonstick",
    "non-stick", "hard", "anodized", "coated", "bamboo", "silver", "silver-plated",
    "enameled", "enamel", "metal", "fabric"];

  const GENERIC_WORDS = ["serving", "cooking", "kitchen", "small", "large", "medium",
    "set", "piece", "pack", "premium", "durable", "modern", "classic", "basic",
    "vintage", "antique", "and", "with", "for"];

  const cleanWord = w => w.replace(/[^a-z]/g, ""); // strip punctuation

  // Simple plural → singular (handles most English kitchen terms)
  const deplural = w => {
    if (w.endsWith("ves")) return w.slice(0, -3) + "fe"; // knives→knife
    if (w.endsWith("es") && w.length > 4) return w.slice(0, -2); // dishes→dish
    if (w.endsWith("s")  && w.length > 3) return w.slice(0, -1); // spoons→spoon
    return w;
  };

  const typeWords = (productType || "")
    .toLowerCase()
    .split(/[\s\/,]+/)
    .map(cleanWord)
    .map(deplural)
    .filter(w => w.length > 2 && !MATERIAL_WORDS.includes(w) && !GENERIC_WORDS.includes(w));

  // Expand synonyms — if Gemini says "flatware", also search for "spoon","fork","knife"
  const expandedTypeWords = [...typeWords];
  typeWords.forEach(w => {
    if (SYNONYMS[w]) expandedTypeWords.push(...SYNONYMS[w]);
  });

  // Extract intent keywords from user context
  const contextWords = (userContext || "")
    .toLowerCase()
    .split(/[\s\/,]+/)
    .map(cleanWord)
    .filter(w => w.length > 3 && !["want", "need", "this", "type", "find", "show", "like", "have", "some", "that"].includes(w));

  // Combine, deduplicate
  const searchWords = [...new Set([...expandedTypeWords, ...contextWords])];

  console.log("[ImageRecognition] Searching for products matching:", {
    productType,
    material,
    typeWords,
    contextWords,
    searchWords,
  });

  const result = await productService.listProducts({ page: 1, limit: 1000 });
  const allProducts = result.products || [];

  console.log(`[ImageRecognition] Loaded ${allProducts.length} products from catalog`);

  const scoredProducts = allProducts.map((product) => {
    let score = 0;
    const productName = (product.name || "").toLowerCase();
    const productDesc = (product.description || "").toLowerCase();
    const productTags = (product.tags || []).join(" ").toLowerCase();

    // ── PRIORITY 1: Product type word match in NAME only ─────────────────────
    // "serving bowl" → typeWords = ["serving", "bowl"]
    // Only count matches in product name, NOT tags/description
    // This prevents "Serving Tray" scoring high for a bowl image
    let nameMatchCount = 0;
    searchWords.forEach(word => {
      if (productName.includes(word)) {
        score += 100;
        nameMatchCount++;
      }
      // No score for tag/desc matches — too noisy
    });

    // If none of the type words appear in the product name, penalise heavily
    // This eliminates false positives like "Serving Tray" when searching "bowl"
    if (searchWords.length > 0 && nameMatchCount === 0) {
      score -= 60;
    }

    // Bonus if every type word matched the product name (exact product type match)
    if (searchWords.length > 0 && nameMatchCount === searchWords.length) {
      score += 50;
    }

    // ── PRIORITY 2: Category match ────────────────────────────────────────────
    const productCategory = (product.category || "").toLowerCase();
    const imageCategory = (category || "").toLowerCase();
    const servingCategories = ["serving", "serving utensils", "utensil", "dining ware"];
    const bothServing = servingCategories.includes(productCategory) && servingCategories.includes(imageCategory);
    if (productCategory === imageCategory || bothServing) {
      score += 20;
    }

    // ── PRIORITY 3: Material match — small bonus only ─────────────────────────
    if (material && product.material) {
      const pMat = product.material.toLowerCase();
      const iMat = material.toLowerCase();
      if (pMat === iMat || pMat.includes(iMat) || iMat.includes(pMat)) {
        score += 10;
      }
    }

    // ── PRIORITY 4: Keyword in NAME only ─────────────────────────────────────
    (keywords || []).forEach(kw => {
      if (kw.length > 3 && productName.includes(kw.toLowerCase())) {
        score += 8;
      }
    });

    // In stock bonus
    if (product.inStock) score += 2;

    // Tiebreaker — use rating and sales to separate equal-scoring products
    if (product.rating)    score += Math.min(product.rating, 5) * 0.5;        // 0–2.5 pts
    if (product.totalSold) score += Math.min(product.totalSold / 10, 3);       // 0–3 pts

    return { ...product, _similarityScore: Math.round(score) };
  });

  // Sort by score, take top matches with score > 0
  const matches = scoredProducts
    .filter(p => p._similarityScore > 0)
    .sort((a, b) => b._similarityScore - a._similarityScore)
    .slice(0, limit);

  console.log(
    `[ImageRecognition] Found ${matches.length} matches, top score: ${matches[0]?._similarityScore || 0}`
  );
  if (matches.length > 0) {
    console.log("[ImageRecognition] Top 3:", matches.slice(0, 3).map(p =>
      `${p.name} (${p.category}) score=${p._similarityScore}`
    ));
  }

  return matches;
}

/**
 * Complete image search flow: analyze image + find products
 * @param {string} base64Image - Base64 encoded image
 * @param {string} mimeType - Image MIME type
 * @param {string|null} userContext - Optional user context text
 * @returns {Promise<Object>} { analysis, products }
 */
async function searchProductsByImage(base64Image, mimeType, userContext = null) {
  // Step 1: Analyze the image
  const analysis = await analyzeProductImage(base64Image, mimeType);

  // Step 2: Find similar products, passing user context to refine matching
  const products = await findSimilarProducts(analysis, userContext, 10);

  return {
    analysis,
    products,
    matchCount: products.length,
  };
}

module.exports = {
  analyzeProductImage,
  findSimilarProducts,
  searchProductsByImage,
};
