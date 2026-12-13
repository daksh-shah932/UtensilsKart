const { GoogleGenerativeAI } = require("@google/generative-ai");
const productService = require("./product.service");

// Debug: verify this module is reloaded
console.log("[ImageRecognition Service] Module loaded at:", new Date().toISOString());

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
  const model = genAI.getGenerativeModel({ model: "gemini-3.8-flash" });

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
 * @param {number} limit - Maximum number of products to return
 * @returns {Promise<Array>} Array of matching products with similarity scores
 */
async function findSimilarProducts(analysisResult, limit = 10) {
  const { productType, category, material, keywords, features } = analysisResult;

  console.log("[ImageRecognition] Searching for products matching:", {
    productType,
    category,
    material,
    keywords,
  });

  // Get all products (we'll filter and score in memory)
  const result = await productService.listProducts({
    page: 1,
    limit: 1000, // Get all products for matching
  });
  const allProducts = result.products || [];

  console.log(`[ImageRecognition] Loaded ${allProducts.length} products from catalog`);

  // Calculate similarity score for each product
  const scoredProducts = allProducts.map((product) => {
    let score = 0;

    // Category match (highest weight)
    if (product.category?.toLowerCase() === category?.toLowerCase()) {
      score += 40;
    }

    // Material match (VERY IMPORTANT - increased weight)
    if (material && product.material) {
      const productMaterial = product.material.toLowerCase();
      const searchMaterial = material.toLowerCase();
      
      // Exact match
      if (productMaterial === searchMaterial) {
        score += 50; // Increased from 25 to 50
      } 
      // Partial match (e.g., "stainless steel" contains "steel")
      else if (productMaterial.includes(searchMaterial) || searchMaterial.includes(productMaterial)) {
        score += 30;
      }
    }

    // Product type/name match
    if (productType) {
      const typeWords = productType.toLowerCase().split(" ");
      const productName = (product.name || "").toLowerCase();
      const matchingWords = typeWords.filter((word) => 
        word.length > 3 && productName.includes(word) // Only words > 3 chars
      );
      score += matchingWords.length * 15; // Increased from 10 to 15
    }

    // Keyword matches in name, description, tags
    if (keywords && keywords.length > 0) {
      const searchText =
        `${product.name} ${product.description} ${product.tags?.join(" ")}`.toLowerCase();
      keywords.forEach((keyword) => {
        if (keyword.length > 3 && searchText.includes(keyword.toLowerCase())) {
          score += 8; // Increased from 5 to 8
        }
      });
    }

    // Feature matches
    if (features && features.length > 0) {
      const productText =
        `${product.name} ${product.description} ${product.tags?.join(" ")}`.toLowerCase();
      features.forEach((feature) => {
        if (feature.length > 3 && productText.includes(feature.toLowerCase())) {
          score += 5; // Increased from 3 to 5
        }
      });
    }

    // In stock bonus
    if (product.inStock) {
      score += 2;
    }

    return { ...product, _similarityScore: score };
  });

  // Filter products with meaningful score (threshold: 15) and sort by score
  const matches = scoredProducts
    .filter((p) => p._similarityScore >= 15) // Increased from 0 to 15
    .sort((a, b) => b._similarityScore - a._similarityScore)
    .slice(0, limit);

  console.log(
    `[ImageRecognition] Found ${matches.length} matches (threshold: 15+), top score: ${matches[0]?._similarityScore || 0}`
  );

  // If no good matches, return a helpful message
  if (matches.length === 0) {
    console.log("[ImageRecognition] No products scored above threshold. Catalog might not have this type.");
  }

  return matches;
}

/**
 * Complete image search flow: analyze image + find products
 * @param {string} base64Image - Base64 encoded image
 * @param {string} mimeType - Image MIME type
 * @returns {Promise<Object>} { analysis, products }
 */
async function searchProductsByImage(base64Image, mimeType) {
  // Step 1: Analyze the image
  const analysis = await analyzeProductImage(base64Image, mimeType);

  // Step 2: Find similar products
  const products = await findSimilarProducts(analysis, 10);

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
