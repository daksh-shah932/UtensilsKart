const { GoogleGenerativeAI } = require("@google/generative-ai");
require("dotenv").config();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

if (!GEMINI_API_KEY) {
  console.error("❌ GEMINI_API_KEY not found in .env file");
  process.exit(1);
}

const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

// List of models to test
const MODELS_TO_TEST = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.1-flash-lite",
  "gemini-3-flash-preview",
  "gemini-2.5-flash",
  "gemini-1.5-flash",
  "gemini-1.5-flash-8b",
  "gemini-1.5-pro",
  "gemini-pro",
];

async function testModel(modelName) {
  try {
    const model = genAI.getGenerativeModel({ model: modelName });
    const result = await model.generateContent("Say 'Hello' in one word");
    const response = result.response.text();
    
    console.log(`✅ ${modelName.padEnd(30)} - WORKS! Response: ${response.trim()}`);
    return true;
  } catch (err) {
    if (err.message.includes("404")) {
      console.log(`❌ ${modelName.padEnd(30)} - NOT FOUND (404)`);
    } else if (err.message.includes("503")) {
      console.log(`⚠️  ${modelName.padEnd(30)} - OVERLOADED (503)`);
    } else if (err.message.includes("429")) {
      console.log(`⚠️  ${modelName.padEnd(30)} - RATE LIMITED (429)`);
    } else {
      console.log(`❌ ${modelName.padEnd(30)} - ERROR: ${err.message.substring(0, 60)}`);
    }
    return false;
  }
}

async function testAllModels() {
  console.log("\n🔍 Testing Gemini Models...\n");
  console.log("=" .repeat(80));
  
  const results = [];
  
  for (const modelName of MODELS_TO_TEST) {
    const works = await testModel(modelName);
    if (works) {
      results.push(modelName);
    }
    // Small delay to avoid rate limiting
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  
  console.log("=" .repeat(80));
  console.log("\n✅ WORKING MODELS:");
  if (results.length > 0) {
    results.forEach(model => console.log(`   - ${model}`));
  } else {
    console.log("   None found!");
  }
  console.log("\n");
}

testAllModels().catch(console.error);
