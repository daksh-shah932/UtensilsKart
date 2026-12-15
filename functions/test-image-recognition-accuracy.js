/**
 * Image Recognition Accuracy Test
 *
 * Uses the EXACT same product images already in the catalog so we know
 * the ground-truth expected match for every image.
 *
 * Metrics reported:
 *   • Gemini accuracy  – did Gemini classify the product type correctly?
 *   • Top-1 accuracy   – is the correct product rank-1?
 *   • Top-3 accuracy   – is the correct product in the top-3?
 *   • Score spread     – gap between rank-1 and rank-2 (confidence)
 */

require("dotenv").config();
const https = require("https");
const http  = require("http");
const { analyzeProductImage, findSimilarProducts } = require("./src/services/imageRecognition.service");

// ─────────────────────────────────────────────────────────────────────────────
// TEST CASES
// imageUrl      → real image used in catalog (confirmed 200)
// expectedType  → substring Gemini should return in productType
// expectedNames → substrings that should appear in top-3 product names
// context       → optional user prompt
// ─────────────────────────────────────────────────────────────────────────────
const TEST_CASES = [
  {
    label        : "Serving / Table Spoon",
    imageUrl     : "https://images.unsplash.com/photo-1589805119904-b829408eff83?w=500&q=80",
    expectedType : "spoon",
    expectedNames: ["spoon"],
    context      : null,
  },
  {
    label        : "Serving Tongs",
    imageUrl     : "https://images.unsplash.com/photo-1560614382-33bd4daa1b9e?w=500&q=80",
    expectedType : "tong",
    expectedNames: ["tong"],
    context      : null,
  },
  {
    label        : "Serving Tray",
    imageUrl     : "https://images.unsplash.com/photo-1711153419402-336ee48f2138?w=500&q=80",
    expectedType : "tray",
    expectedNames: ["tray"],
    context      : null,
  },
  {
    label        : "Measuring Spoon Set",
    imageUrl     : "https://images.unsplash.com/photo-1781082591998-1f6f2bda66e2?w=500&q=80",
    expectedType : "measuring",
    expectedNames: ["measuring"],
    context      : null,
  },
  {
    label        : "Measuring Spoon (2nd view)",
    imageUrl     : "https://images.unsplash.com/photo-1781082580025-407abed1d50f?w=500&q=80",
    expectedType : "measuring",
    expectedNames: ["measuring"],
    context      : "i need measuring spoons",
  },
  {
    label        : "Spoon — with context 'ladle'",
    imageUrl     : "https://images.unsplash.com/photo-1589805119904-b829408eff83?w=500&q=80",
    expectedType : "spoon",
    expectedNames: ["ladle", "spoon", "gravy"],
    context      : "find me a ladle or serving spoon",
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

function downloadAsBase64(url, hops = 0) {
  return new Promise((resolve, reject) => {
    if (hops > 5) return reject(new Error("Too many redirects"));
    const lib = url.startsWith("https") ? https : http;
    lib.get(url, { headers: { "User-Agent": "Mozilla/5.0 UtensilKart-Test" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        const next = res.headers.location.startsWith("http")
          ? res.headers.location
          : new URL(res.headers.location, url).href;
        return downloadAsBase64(next, hops + 1).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
      const chunks = [];
      res.on("data", c => chunks.push(c));
      res.on("end",  () => resolve(Buffer.concat(chunks).toString("base64")));
      res.on("error", reject);
    }).on("error", reject);
  });
}

const mimeOf = url => url.includes(".png") ? "image/png" : url.includes(".webp") ? "image/webp" : "image/jpeg";
const pad    = (s, n) => String(s).padEnd(n, " ");

function topMatch(products, expectedNames, n) {
  const topN = products.slice(0, n).map(p => p.name.toLowerCase());
  return expectedNames.some(exp => topN.some(name => name.includes(exp.toLowerCase())));
}

// ─────────────────────────────────────────────────────────────────────────────
// Run one test case
// ─────────────────────────────────────────────────────────────────────────────

async function runTest(tc, i) {
  console.log(`\n[${i + 1}/${TEST_CASES.length}] ${tc.label}`);
  if (tc.context) console.log(`    context: "${tc.context}"`);

  let base64;
  try {
    base64 = await downloadAsBase64(tc.imageUrl);
    console.log(`    image  : ${(base64.length * 0.75 / 1024).toFixed(1)} KB downloaded`);
  } catch (e) {
    console.log(`    ⚠️  download failed: ${e.message}`);
    return { label: tc.label, status: "SKIP", reason: e.message };
  }

  let analysis, products;
  try {
    analysis = await analyzeProductImage(base64, mimeOf(tc.imageUrl));
    products = await findSimilarProducts(analysis, tc.context || null, 10);
  } catch (e) {
    console.log(`    ❌ pipeline error: ${e.message}`);
    return { label: tc.label, status: "ERROR", reason: e.message };
  }

  const geminiCorrect = analysis.productType?.toLowerCase().includes(tc.expectedType);
  const top1          = topMatch(products, tc.expectedNames, 1);
  const top3          = topMatch(products, tc.expectedNames, 3);
  const spread        = products.length > 1 ? products[0]._similarityScore - products[1]._similarityScore : 0;
  const top3str       = products.slice(0, 3).map(p => `${p.name}(${p._similarityScore})`).join(" | ");

  console.log(`    gemini : "${analysis.productType}" ${geminiCorrect ? "✅" : `❌ want "${tc.expectedType}"`}`);
  console.log(`    top-3  : ${top3str || "(no matches)"}`);
  console.log(`    result : top-1=${top1 ? "✅" : "❌"}  top-3=${top3 ? "✅" : "❌"}  spread=+${spread}`);

  return { label: tc.label, status: "OK", geminiCorrect, top1, top3, spread,
           geminiType: analysis.productType, topScores: products.slice(0, 5) };
}

// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  console.log("═".repeat(70));
  console.log("  UtensilKart — Image Recognition Accuracy Test");
  console.log("═".repeat(70));

  const results = [];
  for (let i = 0; i < TEST_CASES.length; i++) {
    results.push(await runTest(TEST_CASES[i], i));
    await new Promise(r => setTimeout(r, 1000));
  }

  const ok   = results.filter(r => r.status === "OK");
  const skip = results.filter(r => r.status !== "OK");
  const pct  = (n, d) => d ? `${(n / d * 100).toFixed(0)}%` : "N/A";
  const gAcc = ok.filter(r => r.geminiCorrect).length;
  const t1   = ok.filter(r => r.top1).length;
  const t3   = ok.filter(r => r.top3).length;

  console.log("\n" + "═".repeat(70));
  console.log("  RESULTS");
  console.log("═".repeat(70));
  console.log(`  ${pad("Test Case", 32)} ${pad("Gemini", 8)} ${pad("Top-1", 7)} Top-3`);
  console.log("  " + "─".repeat(66));
  ok  .forEach(r => console.log(`  ${pad(r.label, 32)} ${pad(r.geminiCorrect?"✅":"❌", 8)} ${pad(r.top1?"✅":"❌", 7)} ${r.top3?"✅":"❌"}`));
  skip.forEach(r => console.log(`  ${pad(r.label, 32)} SKIP — ${r.reason}`));
  console.log("  " + "─".repeat(66));
  console.log(`  Gemini accuracy  : ${pct(gAcc, ok.length)} (${gAcc}/${ok.length})`);
  console.log(`  Top-1 accuracy   : ${pct(t1,   ok.length)} (${t1}/${ok.length})`);
  console.log(`  Top-3 accuracy   : ${pct(t3,   ok.length)} (${t3}/${ok.length})`);

  // Weak spots
  const weak = ok.filter(r => !r.top3);
  if (weak.length) {
    console.log("\n  🔧 WEAK SPOTS:");
    weak.forEach(r => {
      console.log(`     • ${r.label}`);
      console.log(`       Gemini: "${r.geminiType}"`);
      console.log(`       Got   : ${r.topScores.map(p => p.name).join(", ")}`);
    });
  }

  // Score spread
  console.log("\n  📊 CONFIDENCE SPREAD (rank1 − rank2):");
  ok.forEach(r => {
    const bar  = "█".repeat(Math.min(Math.floor(r.spread / 5), 25));
    const warn = r.spread < 20 ? " ⚠️  low" : "";
    console.log(`     ${pad(r.label, 32)} +${pad(r.spread, 4)} ${bar}${warn}`);
  });

  // Algorithmic recommendations based on results
  console.log("\n  💡 ANALYSIS:");
  if (gAcc / ok.length < 0.7)
    console.log("     • Gemini classification needs prompt improvement — too many wrong product types.");
  if (t3 / ok.length < 0.7)
    console.log("     • Matching needs synonym expansion (skillet→pan, katori→bowl, etc.).");
  if (ok.some(r => r.spread < 20))
    console.log("     • Some results have low confidence spread — scores are too close between correct and wrong products.");
  if (t3 / ok.length >= 0.8)
    console.log("     ✅ Top-3 matching is solid (≥80%).");
  if (gAcc / ok.length >= 0.8)
    console.log("     ✅ Gemini classification is solid (≥80%).");

  console.log("\n");
  process.exit(0);
}

main().catch(e => { console.error("Fatal:", e); process.exit(1); });
