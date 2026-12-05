const express = require("express");
const router = express.Router();
const pool = require("../db/pool");
const jwt  = require("jsonwebtoken");
// Prices in products table are plain Naira
const { recordAiAudit } = require("../services/aiAuditService");
const { ensureHealthPrescriptionsSchema } = require("../db/healthPrescriptionsSchema");
const {
  buildContextString,
  getOrCreateConversation,
  saveMessages,
  maybeSummarizeConversation,
  maybeTitleConversation,
  trackActivity,
} = require("../utils/aiContext");

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error("FATAL CONFIGURATION ERROR: JWT_SECRET environment variable is not defined!");
}

// Resolve user ID from optional Bearer token — never throws, returns null if absent/invalid
async function resolveUser(req) {
  try {
    const auth = req.headers.authorization;
    if (!auth?.startsWith("Bearer ")) return null;
    const decoded = jwt.verify(auth.split(" ")[1], JWT_SECRET);
    const row = await pool.query(
      "SELECT id, name, email, phone, role FROM users WHERE id=$1 AND COALESCE(status, 'active') != 'suspended'",
      [decoded.id]
    );
    return row.rows[0] || null;
  } catch {
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════
// GEMINI CONFIG — shared by /recipe-helper and /chat routes below.
// Moved here (top of file) so both routes can use it; previously
// these constants were defined only above the /chat route, which
// meant /recipe-helper couldn't reach them at all.
// ═══════════════════════════════════════════════════════════════
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = "gemini-1.5-flash";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1/models/${GEMINI_MODEL}:generateContent`;

// Low-level Gemini caller shared by both features below. Each
// feature builds its own prompt and parses the response differently,
// so this just handles the HTTP request/response plumbing.
async function callGeminiRaw(
  promptText,
  { systemInstruction, maxOutputTokens = 300, temperature = 0.4 } = {},
) {
  if (!GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY not configured");
  }

  const body = {
    contents: [{ role: "user", parts: [{ text: promptText }] }],
    generationConfig: { maxOutputTokens, temperature },
  };
  if (systemInstruction) {
    body.system_instruction = { parts: [{ text: systemInstruction }] };
  }

  const response = await fetch(`${GEMINI_URL}?key=${GEMINI_API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errBody = await response.text();
    throw new Error(`Gemini API error ${response.status}: ${errBody}`);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini returned no text");
  return text.trim();
}

// ═══════════════════════════════════════════════════════════════
// CHEF BEMS — AI KITCHEN CHATBOT
//
// Distinct from the general BemsFarms chatbot (/chat) above.
// This route powers the dedicated Chef Bems kitchen assistant page.
// It maintains conversation history per request, uses a chef-specific
// system prompt, and your co-worker's AI automation system will
// integrate with this same endpoint.
//
// The system prompt establishes Chef Bems as a Nigerian culinary expert
// who knows BemsFarms products and can suggest items from the store.
// ═══════════════════════════════════════════════════════════════

const CHEF_BEMS_PROMPT = `You are Chef Bems, a warm and knowledgeable Nigerian culinary AI assistant for BemsFarms — an online farm-fresh food marketplace.

Your expertise:
- Nigerian cuisine: jollof rice, egusi soup, afang, banga, edikaikong, moi moi, akara, suya, pepper soup, ofada stew, and hundreds more
- West African cooking methods, spice combinations, and ingredient substitutions
- Nutritional guidance tailored to Nigerian eating habits
- Dietary advice for common health conditions (diabetes, hypertension, heart health, pregnancy, children)
- Meal planning using affordable Nigerian staples

BemsFarms sells: rice (Ofada, basmati, parboiled, long-grain), palm oil, groundnut oil, garri, beans (brown, black-eyed, honey, white), tomatoes, crayfish, ugu leaves, cocoyam, onions, peppers, ginger, spinach, carrots, cucumber, and more.

Tone: Warm, encouraging, practical — like a knowledgeable friend who loves cooking. Use Nigerian food terms naturally (iru, uziza, efirin, tatashe, rodo, etc.). Keep responses concise but helpful. When relevant, suggest BemsFarms products the user can order.

Never claim to be human. You are an AI kitchen assistant. If asked something outside cooking/nutrition, gently redirect to food topics.`;

// Extracts which real catalog products (if any) a Chef Bems reply recommends,
// so the frontend can render "Add to Cart" buttons for them. Only used on the
// local Gemini fallback path — the n8n webhook path supplies its own
// relatedProducts. Same validate-against-real-catalog approach as
// getAiProductMatches() in advanced-ai.js: Gemini can only pick from the exact
// names it's given, and anything it returns is filtered against that list
// before being trusted. Fails soft (returns []) so a bad extraction never
// breaks the chat reply itself.
async function matchProductsInReply(replyText, allProducts) {
  if (!GEMINI_API_KEY || !replyText) return [];

  const catalogNames = allProducts.map((p) => p.name);
  const prompt = `Chef Bems (a Nigerian cooking assistant) just gave this reply to a customer:
"${replyText}"

Here is the FULL product catalog available (these are the ONLY valid product names):
${catalogNames.map((n) => `- ${n}`).join("\n")}

Which of these catalog products, if any, does the reply recommend or suggest the customer buy? Respond with ONLY a JSON array of product names copied EXACTLY as they appear in the list above. If none, respond with [].`;

  try {
    const text = await callGeminiRaw(prompt, { maxOutputTokens: 200, temperature: 0.2 });
    const cleaned = text.trim().replace(/^```json\s*/i, "").replace(/```\s*$/i, "");
    const suggestedNames = JSON.parse(cleaned);
    if (!Array.isArray(suggestedNames)) return [];

    const catalogSet = new Set(catalogNames);
    const validNames = suggestedNames.filter((n) => catalogSet.has(n));

    return allProducts
      .filter((p) => validNames.includes(p.name))
      .slice(0, 8)
      .map((p) => ({
        id: p.id,
        name: p.name,
        price: Math.round(p.price || 0),
        unit: p.unit || "1 unit",
      }));
  } catch (err) {
    console.warn("⚠️ Chef Bems product-match extraction failed:", err.message);
    return [];
  }
}

async function loadAndMatchHealthPrescriptions(message, history = []) {
  try {
    await ensureHealthPrescriptionsSchema();
    const res = await pool.query(
      `SELECT * FROM health_prescriptions WHERE is_active = true ORDER BY priority DESC, condition_name ASC`
    );
    const rows = res.rows || [];
    if (!rows.length) {
      return { matchedPrescriptions: [], matchedProducts: [], promptBlock: "" };
    }

    const combinedText = [
      message,
      ...(Array.isArray(history) ? history.slice(-6).map((h) => h?.content || "") : []),
    ]
      .join(" ")
      .toLowerCase();

    const matched = rows.filter((row) => {
      const terms = [
        row.condition_name,
        ...String(row.aliases || "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      ];
      return terms.some((term) => term && combinedText.includes(term.toLowerCase()));
    });

    if (!matched.length) {
      return { matchedPrescriptions: [], matchedProducts: [], promptBlock: "" };
    }

    const productIds = [
      ...new Set(
        matched.flatMap((r) =>
          Array.isArray(r.recommended_product_ids)
            ? r.recommended_product_ids.map((id) => parseInt(id, 10)).filter((id) => Number.isSafeInteger(id) && id > 0)
            : []
        )
      ),
    ];

    const prodMap = new Map();
    if (productIds.length) {
      const prodRes = await pool.query(
        `SELECT id, name, price, unit, stock, allow_backorder, image_url
         FROM products
         WHERE id = ANY($1::int[]) AND status = 'active' AND available_for_sale = true`,
        [productIds]
      );
      prodRes.rows.forEach((p) => {
        prodMap.set(p.id, {
          id: p.id,
          name: p.name,
          price: Math.round(Number(p.price || 0)),
          unit: p.unit || "1 unit",
          stock: p.stock,
          allow_backorder: Boolean(p.allow_backorder),
          image_url: p.image_url || null,
        });
      });
    }

    const enriched = matched.map((r) => {
      const ids = Array.isArray(r.recommended_product_ids) ? r.recommended_product_ids : [];
      const products = ids.map((id) => prodMap.get(parseInt(id, 10))).filter(Boolean);
      return {
        id: r.id,
        condition_name: r.condition_name,
        summary: r.summary,
        recommended_foods: r.recommended_foods,
        foods_to_avoid: r.foods_to_avoid,
        meal_suggestions: r.meal_suggestions,
        preparation_tips: r.preparation_tips,
        safety_disclaimer: r.safety_disclaimer,
        recommended_products: products,
      };
    });

    const promptBlock = [
      "[ADMIN-CURATED HEALTH FOOD PRESCRIPTIONS — FOLLOW STRICTLY FOR MATCHED CONDITIONS]",
      ...enriched.map((p) => {
        const lines = [`Condition: ${p.condition_name}`];
        if (p.summary) lines.push(`Overview: ${p.summary}`);
        if (p.recommended_foods) lines.push(`Recommended Foods: ${p.recommended_foods}`);
        if (p.recommended_products.length) {
          lines.push(`Available BemsFarms Store Products to Prescribe: ${p.recommended_products.map((x) => `${x.name} (₦${x.price}/${x.unit})`).join(", ")}`);
        }
        if (p.foods_to_avoid) lines.push(`Foods to Avoid: ${p.foods_to_avoid}`);
        if (p.meal_suggestions) lines.push(`Meal Suggestions: ${p.meal_suggestions}`);
        if (p.preparation_tips) lines.push(`Preparation Tips: ${p.preparation_tips}`);
        if (p.safety_disclaimer) lines.push(`Safety Note: ${p.safety_disclaimer}`);
        return lines.join("\n");
      }),
      "When prescribing foods for these health challenges, prioritize the recommended foods and BemsFarms products above, warn against foods to avoid, and include a brief medical disclaimer.",
    ].join("\n\n");

    return {
      matchedPrescriptions: enriched,
      matchedProducts: [...prodMap.values()],
      promptBlock,
    };
  } catch (err) {
    console.warn("⚠️ Health prescription lookup failed:", err.message);
    return { matchedPrescriptions: [], matchedProducts: [], promptBlock: "" };
  }
}

async function getSavedCustomerHealthPrescriptions(userId) {
  if (!userId) return [];
  try {
    await ensureHealthPrescriptionsSchema();
    const res = await pool.query(
      `SELECT id, prescription_id, condition_name, recommended_foods, recommended_product_ids,
              foods_to_avoid, meal_suggestions, preparation_tips, ai_advice_snapshot, source, last_prescribed_at
       FROM customer_health_prescriptions
       WHERE user_id = $1 AND is_active = true
       ORDER BY last_prescribed_at DESC LIMIT 10`,
      [userId]
    );
    return res.rows || [];
  } catch (err) {
    console.warn("⚠️ Failed to load saved customer prescriptions:", err.message);
    return [];
  }
}

async function saveCustomerHealthPrescriptions(userId, matchedPrescriptions = [], replyText = "", source = "chef_bems") {
  if (!userId || !Array.isArray(matchedPrescriptions) || !matchedPrescriptions.length) return;
  try {
    await ensureHealthPrescriptionsSchema();
    const snapshot = String(replyText || "").trim().slice(0, 2000);
    for (const p of matchedPrescriptions) {
      const productIds = Array.isArray(p.recommended_products)
        ? p.recommended_products.map((item) => item.id).filter(Boolean)
        : [];
      await pool.query(
        `INSERT INTO customer_health_prescriptions (
           user_id, prescription_id, condition_name, recommended_foods, recommended_product_ids,
           foods_to_avoid, meal_suggestions, preparation_tips, ai_advice_snapshot, source, is_active, last_prescribed_at
         ) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,true,NOW())
         ON CONFLICT (user_id, condition_name) DO UPDATE SET
           prescription_id = COALESCE(EXCLUDED.prescription_id, customer_health_prescriptions.prescription_id),
           recommended_foods = EXCLUDED.recommended_foods,
           recommended_product_ids = EXCLUDED.recommended_product_ids,
           foods_to_avoid = EXCLUDED.foods_to_avoid,
           meal_suggestions = EXCLUDED.meal_suggestions,
           preparation_tips = EXCLUDED.preparation_tips,
           ai_advice_snapshot = CASE WHEN EXCLUDED.ai_advice_snapshot <> '' THEN EXCLUDED.ai_advice_snapshot ELSE customer_health_prescriptions.ai_advice_snapshot END,
           source = EXCLUDED.source,
           is_active = true,
           last_prescribed_at = NOW(),
           updated_at = NOW()`,
        [
          userId,
          p.id || null,
          p.condition_name,
          p.recommended_foods || "",
          JSON.stringify(productIds),
          p.foods_to_avoid || "",
          p.meal_suggestions || "",
          p.preparation_tips || "",
          snapshot,
          source,
        ]
      );
    }
    trackActivity(userId, "health_prescription_saved", {
      entityType: "health_prescription",
      metadata: { conditions: matchedPrescriptions.map((m) => m.condition_name) },
    });
  } catch (err) {
    console.warn("⚠️ Failed to save customer health prescription:", err.message);
  }
}

async function enrichWithDbProducts(items) {
  if (!Array.isArray(items) || items.length === 0) return items;
  try {
    const ids = items.map((i) => parseInt(i.id)).filter((id) => Number.isInteger(id) && id > 0);
    const names = items.map((i) => (i.name || "").trim()).filter(Boolean);

    const dbRes = await pool.query(
      `SELECT id, name, price, unit, stock, image_url FROM products
       WHERE (id = ANY($1::int[]) OR name = ANY($2::text[])) AND status != 'archived'`,
      [ids.length ? ids : [-1], names.length ? names : ["__none__"]],
    );

    const idMap = new Map();
    const nameMap = new Map();
    for (const row of dbRes.rows) {
      idMap.set(String(row.id), row);
      nameMap.set(row.name.toLowerCase().trim(), row);
    }

    return items.map((item) => {
      const matched =
        (item.id && idMap.get(String(item.id))) ||
        (item.name && nameMap.get(String(item.name).toLowerCase().trim()));
      if (matched) {
        return {
          ...item,
          id: matched.id,
          name: matched.name,
          price: Math.round(Number(matched.price || item.price || 0)),
          unit: matched.unit || item.unit || "1 unit",
          image: matched.image_url || matched.image || item.image || null,
        };
      }
      return {
        ...item,
        price: Math.round(Number(item.price || 0)),
      };
    });
  } catch (err) {
    console.warn("⚠️ enrichWithDbProducts failed:", err.message);
    return items;
  }
}

router.post("/chef-chat", async (req, res, next) => {
  const clientIp =
    req.headers["cf-connecting-ip"] ||
    req.headers["x-real-ip"] ||
    (req.headers["x-forwarded-for"] ? req.headers["x-forwarded-for"].split(",")[0].trim() : null) ||
    req.ip ||
    req.connection?.remoteAddress ||
    "127.0.0.1";

  try {
    const {
      message,
      history = [],
      cartItems = [],
      session_id,
      userPreferences = {},
      email: bodyEmail,
      userId: bodyUserId,
      customerId: bodyCustomerId,
      customerEmail: bodyCustomerEmail,
    } = req.body;

    if (!message || typeof message !== "string") {
      return res.status(400).json({ message: "message string required" });
    }

    // Resolve authenticated user — mandatory requirement: user MUST be registered
    const user = await resolveUser(req);
    if (!user) {
      // Record unauthorized guest attempt in AI audit logs
      recordAiAudit({
        req,
        user: null,
        botType: "chef",
        sessionId: session_id || `guest-${clientIp.replace(/[^a-zA-Z0-9]/g, '')}`,
        prompt: message,
        response: "Blocked: Registration required to chat with Chef Bems AI.",
        source: "auth_guard",
        status: "unauthorized",
        errorMessage: "Unregistered visitor attempted AI chat without an account.",
      });

      return res.status(401).json({
        message: "Please sign in or create an account to chat with Chef Bems AI.",
        requireAuth: true,
        reply: "🔒 Chef Bems AI is exclusively available to registered members. Please sign in or create an account to start cooking and chatting with me!",
      });
    }

    let contextBlock = await buildContextString(user.id);
    const [healthMatch, savedHealthPrescriptions] = await Promise.all([
      loadAndMatchHealthPrescriptions(message, history),
      getSavedCustomerHealthPrescriptions(user.id),
    ]);
    const customerId = user.id;
    const customerEmail = user.email;
    const customerName = user.name || req.body.name || "Valued Customer";
    const firstName = customerName.split(" ")[0].trim();
    const sessionId = session_id || `user-${customerId}`;

    // Always get or create conversation for the registered user
    const conversationId = await getOrCreateConversation(user.id, sessionId, "chef", {
      ip_address: clientIp,
      guest_identifier: user.name || user.email,
    });

    trackActivity(user.id, "ai_chat", { entityType: "chat", metadata: { bot: "chef" } });

    // 1. Try calling the n8n webhook first (prevents client-side CORS issues)
    const N8N_WEBHOOK = process.env.N8N_WEBHOOK || "https://n8n.srv2065537.hstgr.cloud/webhook/chef-bems";
    const N8N_TIMEOUT_MS = parseInt(process.env.N8N_TIMEOUT_MS) || 300000; // 5 minutes default
    try {
      console.log("➡️ Forwarding Chef Bems request to n8n webhook:", N8N_WEBHOOK);

      const n8nRes = await fetch(N8N_WEBHOOK, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chatInput: message,
          message,
          sessionId,
          session_id: sessionId,
          userId: customerId,
          customerId,
          customer_id: customerId,
          id: customerId,
          name: customerName,
          customerName,
          customer_name: customerName,
          userName: customerName,
          user_name: customerName,
          firstName,
          first_name: firstName,
          email: customerEmail,
          customerEmail,
          customer_email: customerEmail,
          phone: user.phone || null,
          customer_phone: user.phone || null,
          userContext: {
            id: customerId,
            name: customerName,
            firstName,
            first_name: firstName,
            email: customerEmail,
            phone: user.phone || null,
            role: user.role || "user",
          },
          conversationHistory: history,
          cartItems,
          userPreferences,
          healthPrescriptions: healthMatch.matchedPrescriptions,
          healthPrescriptionContext: healthMatch.promptBlock || null,
          savedHealthPrescriptions,
        }),
        signal: AbortSignal.timeout(N8N_TIMEOUT_MS), // 5 minutes timeout
      });

      if (n8nRes.ok) {
        const n8nData = await n8nRes.json();
        const reply = n8nData.reply || n8nData.response || n8nData.message || n8nData.content;
        const rawRelatedProducts = n8nData.relatedProducts || [];
        let relatedProducts = await enrichWithDbProducts(rawRelatedProducts);
        if (!relatedProducts.length && healthMatch.matchedProducts.length) {
          relatedProducts = healthMatch.matchedProducts.slice(0, 8);
        }

        if (conversationId && reply) {
          await saveMessages(conversationId, [
            { role: "user",      content: message, source: "user" },
            { role: "assistant", content: reply,   source: "n8n" },
          ]);
          maybeSummarizeConversation(conversationId, callGeminiRaw);
          maybeTitleConversation(conversationId, message, callGeminiRaw);
        }

        if (healthMatch.matchedPrescriptions.length && reply) {
          await saveCustomerHealthPrescriptions(user.id, healthMatch.matchedPrescriptions, reply, "n8n");
        }

        // Record audit
        recordAiAudit({
          req,
          user,
          botType: "chef",
          sessionId,
          prompt: message,
          response: reply,
          source: "n8n",
          status: "success",
        });

        let recipeBundle = null;
        if (n8nData.recipeBundle && Array.isArray(n8nData.recipeBundle.items)) {
          const enrichedBundleItems = await enrichWithDbProducts(n8nData.recipeBundle.items);
          recipeBundle = {
            ...n8nData.recipeBundle,
            items: enrichedBundleItems.map(p => ({
              id: p.id,
              name: p.name,
              price: p.price,
              unit: p.unit || "1 unit",
              quantity: p.quantity || 1,
              checked: p.checked !== false
            }))
          };
        } else if (relatedProducts.length > 0) {
          recipeBundle = {
            recipe_name: n8nData.recipeName || "Chef Bems Recommended Recipe Bundle",
            servings: n8nData.servings || 4,
            items: relatedProducts.map(p => ({
              id: p.id,
              name: p.name,
              price: p.price,
              unit: p.unit || "1 unit",
              quantity: p.quantity || 1,
              checked: true
            }))
          };
        }

        let action = n8nData.action || null;
        if (!action && /add\s+(all|to\s+cart|ingredients|these)/i.test(message) && relatedProducts.length > 0) {
          action = "AUTO_ADD_TO_CART";
        }

        return res.json({
          reply,
          relatedProducts,
          recipeBundle,
          action,
          source: "n8n",
          conversationId,
          sessionId,
        });
      } else {
        throw new Error(`n8n webhook returned status ${n8nRes.status}`);
      }
    } catch (n8nErr) {
      console.warn("⚠️ n8n webhook failed or timed out. Falling back to local Gemini:", n8nErr.message);

      // 2. Fallback to Gemini locally (existing code)
      const personalizationPrompt = `You are chatting with ${customerName} (First Name: ${firstName}). Always address them warmly by their name (${firstName}) in your greetings and cooking recommendations.`;
      const combinedContext = [contextBlock, healthMatch.promptBlock, personalizationPrompt, CHEF_BEMS_PROMPT]
        .filter(Boolean)
        .join("\n\n");
      const systemPrompt = combinedContext;

      const cartContext =
        cartItems.length > 0
          ? `\n\n[Context: The user currently has these items in their BemsFarms cart: ${cartItems.join(", ")}. You can reference these in your response if relevant.]`
          : "";

      const conversationHistory = history
        .slice(-10)
        .map((m) => `${m.role === "user" ? "User" : "Chef Bems"}: ${m.content}`)
        .join("\n");

      const fullPrompt = conversationHistory
        ? `Previous conversation:\n${conversationHistory}\n\nUser: ${message}${cartContext}`
        : `${message}${cartContext}`;

      try {
        const reply = await callGeminiRaw(fullPrompt, {
          systemInstruction: systemPrompt,
          maxOutputTokens: 500,
          temperature: 0.7,
        });

        if (conversationId) {
          await saveMessages(conversationId, [
            { role: "user",      content: message, source: "user" },
            { role: "assistant", content: reply,   source: "gemini" },
          ]);
          maybeSummarizeConversation(conversationId, callGeminiRaw);
          maybeTitleConversation(conversationId, message, callGeminiRaw);
        }

        if (healthMatch.matchedPrescriptions.length && reply) {
          await saveCustomerHealthPrescriptions(user.id, healthMatch.matchedPrescriptions, reply, "gemini");
        }

        const productsResult = await pool.query(
          `SELECT id, name, price, unit, stock FROM products
           WHERE COALESCE(stock, 100) > 0 ORDER BY name ASC LIMIT 100`,
        );
        const extractedProducts = await matchProductsInReply(reply, productsResult.rows);
        const mergedMap = new Map();
        [...healthMatch.matchedProducts, ...extractedProducts].forEach((p) => {
          if (p && p.id && !mergedMap.has(p.id)) mergedMap.set(p.id, p);
        });
        const relatedProducts = [...mergedMap.values()].slice(0, 8);

        const recipeBundle = relatedProducts.length > 0 ? {
          recipe_name: "Chef Bems Recommended Recipe Bundle",
          servings: 4,
          items: relatedProducts.map(p => ({
            id: p.id,
            name: p.name,
            price: p.price,
            unit: p.unit || "1 unit",
            quantity: 1,
            checked: true
          }))
        } : null;

        let action = null;
        if (/add\s+(all|to\s+cart|ingredients|these)/i.test(message) && relatedProducts.length > 0) {
          action = "AUTO_ADD_TO_CART";
        }

        // Record audit
        recordAiAudit({
          req,
          user,
          botType: "chef",
          sessionId,
          prompt: message,
          response: reply,
          source: "gemini",
          status: "success",
        });

        return res.json({
          reply,
          relatedProducts,
          recipeBundle,
          action,
          source: "gemini",
          conversationId,
          sessionId,
        });
      } catch (geminiErr) {
        console.warn("⚠️ Chef Bems Gemini failed:", geminiErr.message);

        const fallbacks = [
          "I'm having a brief moment away from the kitchen! For now: the key to great Nigerian cooking is always fresh ingredients, the right balance of palm oil, and patience. What dish were you asking about? 🍲",
          "Taking a quick break! While I'm away: garri, beans, and palm oil are the holy trinity of Nigerian pantry staples. Try to always have them stocked. Ask me again in a moment! 🌾",
          "Chef Bems is temporarily offline, but here's a tip: egusi soup tastes best when you fry the egusi in palm oil first before adding water. Back shortly! 👨‍🍳",
        ];
        const fallback = fallbacks[Math.floor(Math.random() * fallbacks.length)];
        
        if (conversationId) {
          await saveMessages(conversationId, [
            { role: "user",      content: message,  source: "user" },
            { role: "assistant", content: fallback, source: "fallback" },
          ]);
          maybeTitleConversation(conversationId, message, callGeminiRaw);
        }

        // Record audit with fallback status
        recordAiAudit({
          req,
          user,
          botType: "chef",
          sessionId,
          prompt: message,
          response: fallback,
          source: "fallback",
          status: "error",
          errorMessage: geminiErr.message,
        });

        return res.json({
          reply: fallback,
          relatedProducts: [],
          recipeBundle: null,
          action: null,
          source: "fallback",
          conversationId,
          sessionId,
        });
      }
    }
  } catch (err) {
    console.error("❌ Chef chat error:", err.message);
    recordAiAudit({
      req,
      botType: "chef",
      prompt: req.body?.message || "",
      source: "error",
      status: "error",
      errorMessage: err.message,
    });
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────
// HELPER FUNCTIONS
// ─────────────────────────────────────────────────────────────

function getPriorityReason(keyword, priority, dietary_need) {
  const reasons = {
    diabetes: {
      beans: "High fiber slows sugar absorption and stabilizes blood glucose",
      ugu: "Rich in chromium which improves insulin sensitivity",
      tomatoes: "Low GI, high in vitamin C which supports glucose metabolism",
      ofada_rice:
        "Brown rice has more fiber than white rice for better blood sugar control",
    },
    weight_loss: {
      beans: "High protein and fiber keep you full for 4+ hours",
      ugu: "Extremely low calorie (13 cal per 100g) but nutrient-dense",
      tomatoes: "Very low calorie (18 cal per 100g), fills you up with volume",
      groundnut:
        "Healthy monounsaturated fats provide sustained energy without excess calories",
    },
    heart_health: {
      beans:
        "Rich in soluble fiber that binds cholesterol and removes it from the body",
      ugu: "High in potassium which relaxes blood vessel walls and lowers BP",
      tomatoes:
        "Lycopene in tomatoes proven to reduce cardiovascular disease risk by 15%",
      groundnut: "Monounsaturated fats improve HDL/LDL cholesterol ratio",
    },
    pregnancy: {
      ugu: "One of the highest iron sources (3.2mg per 100g) — prevents pregnancy anemia",
      crayfish:
        "Complete protein with all amino acids needed for fetal development",
      beans:
        "Rich in folate (500mcg per cup) which prevents neural tube defects",
      tomatoes: "Vitamin C enhances iron absorption from plant sources",
    },
    muscle_gain: {
      beans: "Contains 15g protein per 100g PLUS all 9 essential amino acids",
      crayfish: "Premium protein (80% of calories) with minimal carbs",
      rice: "Complex carbs replenish glycogen stores for muscle recovery post-workout",
      eggs: "Perfect protein profile with all amino acids needed for muscle synthesis",
    },
  };

  return (
    reasons[dietary_need]?.[keyword] ||
    `Excellent source of nutrients for ${dietary_need}`
  );
}

function getSuggestedQuantity(keyword, family_size) {
  const familyMultiplier =
    family_size === "1 person"
      ? 1
      : family_size === "2 people"
        ? 2
        : family_size === "4 people"
          ? 4
          : 6;

  const quantities = {
    beans: `${1 * familyMultiplier}kg per week`,
    ugu: `${2 * familyMultiplier} bunches per week`,
    tomatoes: `${0.5 * familyMultiplier}kg per week`,
    rice: `${2 * familyMultiplier}kg per week`,
    groundnut: `${0.5 * familyMultiplier}L per month`,
    palm_oil: `${0.3 * familyMultiplier}L per month`,
    crayfish: `${0.2 * familyMultiplier}kg per week`,
    ofada_rice: `${2 * familyMultiplier}kg per week`,
  };

  return quantities[keyword] || "As needed";
}

// Returns a string if the message matches a curated bucket, or null
// if nothing matched (caller should fall through to Gemini).
function getRuleBasedReply(message) {
  const m = message.toLowerCase();

  if (m.includes("recipe") || m.includes("cook") || m.includes("make")) {
    if (m.includes("jollof"))
      return '🍚 Want to make jollof rice? You\'ll need: Rice, Tomatoes, Onion, Pepper, and Groundnut Oil. I can add all these to your cart! Say "add jollof rice ingredients"';
    if (m.includes("beans"))
      return '🫘 Making beans and rice? You\'ll need: Beans, Rice, Tomatoes, Onion, Palm Oil, and Crayfish. Say "add beans and rice ingredients"';
    if (m.includes("pepper"))
      return '🌶️ Pepper soup needs: Pepper, Tomatoes, Groundnut Oil, Onion, and Crayfish. Say "add pepper soup ingredients"';
    if (m.includes("ugu"))
      return '🌿 Ugu soup needs: Ugu Leaves, Crayfish, Beans, Tomatoes, Palm Oil, and Onion. Say "add ugu soup ingredients"';
    return "👨‍🍳 I can help you find ingredients for recipes! Popular ones: Jollof Rice, Beans & Rice, Pepper Soup, Ugu Soup. Which one?";
  }

  if (m.includes("what should i buy") || m.includes("what do i need")) {
    return "🤔 Tell me more! Are you:\n• Cooking a specific meal?\n• Managing a health condition (diabetes, weight loss, etc)?\n• Feeding a family?\nThis helps me recommend exactly what you need!";
  }

  if (
    m.includes("diabetes") ||
    m.includes("weight") ||
    m.includes("pregnant") ||
    m.includes("heart")
  ) {
    return "💡 Great! Go to our **AI Recommendations** page and select your health goal. I'll give you a personalized product list with exact quantities for your family size and budget.";
  }

  if (m.match(/deliver|shipping|fast|how long/)) {
    return "🚚 **Same-day in Abia State** (2-4 hours) | **1-3 days nationwide** | Free delivery over ₦15,000";
  }

  // No match — caller falls through to Gemini for an open-ended answer
  return null;
}

function getFallbackTip() {
  const tips = [
    "💡 Tip: Use code FRESH20 for 20% off",
    "🛒 Need help finding ingredients? Tell me what you're cooking!",
    "🎯 Use our AI Recommendations page for personalized health-based shopping",
  ];
  return tips[Math.floor(Math.random() * tips.length)];
}

async function callGeminiVision(base64Data, mimeType) {
  if (process.env.GEMINI_API_KEY === "MOCK") {
    return {
      reply: "👨‍🍳 (MOCK Vision Engine) I looked at your ingredient photo and detected some Fresh Tomatoes, Onion (Red), and Tatashe (Bell Pepper)! This is the perfect base for a classic Nigerian Tomato Stew. Would you like me to guide you on how to cook it?",
      ingredients: ["Tomatoes", "Onion", "Pepper"]
    };
  }

  const model = "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;

  const prompt = `Identify all the food ingredients visible in this image. Respond with a JSON object in this exact format, with no other text or explanation:
{
  "reply": "A warm, chef-like response in Chef Bems persona identifying the ingredients, suggesting a brief recipe idea, and stating which ingredients we matched.",
  "ingredients": ["ingredient_name", "ingredient_name", ...]
}
Keep ingredient names simple (e.g. "tomatoes", "pepper", "onion", "ugu", "beans", "rice").`;

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType: mimeType,
              data: base64Data
            }
          }
        ]
      }],
      generationConfig: {
        responseMimeType: "application/json",
        maxOutputTokens: 500,
        temperature: 0.4
      }
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini Vision API status ${response.status}: ${errText}`);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini Vision returned no text");
  
  return JSON.parse(text.trim());
}

router.post("/visual-scan", async (req, res, next) => {
  try {
    const user = await resolveUser(req);
    if (!user) {
      return res.status(401).json({
        message: "Please sign in or create an account to use the AI visual ingredient scanner.",
        requireAuth: true,
      });
    }

    const { image } = req.body;
    if (!image) {
      return res.status(400).json({ message: "Image data is required" });
    }

    const matches = image.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) {
      return res.status(400).json({ message: "Invalid base64 image format" });
    }

    const mimeType = matches[1];
    const base64Data = matches[2];

    const visionData = await callGeminiVision(base64Data, mimeType);
    const detectedIngredients = visionData.ingredients || [];

    // Query database to match products
    const dbResult = await pool.query(
      `SELECT id, name, price, unit, stock FROM products WHERE COALESCE(stock, 100) > 0`
    );
    const allProducts = dbResult.rows;

    const relatedProducts = [];
    for (const ingredient of detectedIngredients) {
      const p = allProducts.find(
        (product) =>
          product.name.toLowerCase().includes(ingredient.toLowerCase()) ||
          ingredient.toLowerCase().includes(product.name.toLowerCase())
      );
      if (p) {
        relatedProducts.push({
          id: p.id,
          name: p.name,
          price: Math.round(p.price || 0),
          unit: p.unit || "1 unit",
          stock: p.stock
        });
      }
    }

    res.json({
      reply: visionData.reply,
      relatedProducts
    });
  } catch (err) {
    console.error("❌ Visual scan error:", err.message);
    next(err);
  }
});

// ── POST /api/ai/cart/webhook ────────────────────────────────────────
// Dedicated Cart Webhook Endpoint for n8n AI Workflow to push/stage items directly to user cart
router.post("/cart/webhook", async (req, res, next) => {
  try {
    const n8nSecret = process.env.N8N_WEBHOOK_SECRET;
    const providedSecret = req.headers["x-n8n-secret"] || req.headers["x-webhook-secret"];
    const authedUser = await resolveUser(req);

    if (n8nSecret && providedSecret !== n8nSecret && !authedUser) {
      return res.status(401).json({ status: "error", message: "Unauthorized AI cart webhook request" });
    }

    const {
      customerId,
      userId,
      customerEmail,
      email,
      sessionId,
      session_id,
      action = "AUTO_ADD_TO_CART",
      recipeName,
      recipe_name,
      items = [],
      recipeBundle,
    } = req.body;

    // If caller is a regular browser/mobile user (no n8n secret), scope strictly to their own identity or session_id
    const isVerifiedN8n = Boolean(n8nSecret && providedSecret === n8nSecret);
    const targetCustomerId = isVerifiedN8n ? (customerId || userId || null) : (authedUser?.id || null);
    const targetEmail = isVerifiedN8n ? (customerEmail || email || null) : (authedUser?.email || null);
    const targetSessionId = sessionId || session_id || null;
    if (!targetCustomerId && !targetEmail && !targetSessionId) {
      return res.status(401).json({ status: "error", message: "Authentication or valid sessionId required" });
    }
    const targetRecipeName = recipeName || recipe_name || recipeBundle?.recipe_name || "Chef Bems Recipe Bundle";

    let finalItems = Array.isArray(items) && items.length > 0 ? items : (recipeBundle?.items || []);

    if (!finalItems || finalItems.length === 0) {
      return res.status(400).json({
        status: "error",
        message: "No items array or recipeBundle.items provided in request payload"
      });
    }

    // Insert into customer_ai_staged_carts
    const insertRes = await pool.query(
      `
      INSERT INTO customer_ai_staged_carts (
        customer_id, customer_email, session_id, recipe_name, items, action, is_claimed, created_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, FALSE, NOW())
      RETURNING *
      `,
      [
        targetCustomerId,
        targetEmail,
        targetSessionId,
        targetRecipeName,
        JSON.stringify(finalItems),
        action
      ]
    );

    res.status(201).json({
      status: "success",
      message: `Successfully received and staged ${finalItems.length} items for customer cart`,
      staged_cart_id: insertRes.rows[0].id,
      recipe_name: targetRecipeName,
      item_count: finalItems.length,
      action: action
    });
  } catch (err) {
    console.error("❌ Cart webhook error:", err.message);
    next(err);
  }
});

// ── GET /api/ai/cart/pending ─────────────────────────────────────────
// Fetch and claim pending cart items staged by n8n for active customer
router.get("/cart/pending", async (req, res, next) => {
  try {
    const user = await resolveUser(req);
    const { session_id } = req.query;

    // Never allow unauthenticated callers to claim staged carts by arbitrary ?email=...
    const customerId = user?.id || null;
    const customerEmail = user?.email || null;
    const sessionId = session_id && String(session_id).trim().length >= 8 ? String(session_id).trim() : null;

    if (!customerId && !customerEmail && !sessionId) {
      return res.json({ status: "success", count: 0, staged_items: [] });
    }

    const result = await pool.query(
      `
      SELECT id, recipe_name, items, action, created_at
      FROM customer_ai_staged_carts
      WHERE is_claimed = FALSE
        AND (
          (customer_id IS NOT NULL AND customer_id = $1)
          OR (customer_email IS NOT NULL AND LOWER(customer_email) = LOWER($2))
          OR (session_id IS NOT NULL AND session_id = $3)
        )
      ORDER BY created_at DESC
      LIMIT 10
      `,
      [customerId, customerEmail, sessionId]
    );

    if (result.rows.length > 0) {
      const ids = result.rows.map(r => r.id);
      await pool.query(
        `UPDATE customer_ai_staged_carts SET is_claimed = TRUE, claimed_at = NOW() WHERE id = ANY($1)`,
        [ids]
      );
    }

    res.json({
      status: "success",
      count: result.rows.length,
      staged_bundles: result.rows
    });
  } catch (err) {
    console.error("❌ Cart pending fetch error:", err.message);
    next(err);
  }
});

// ─── PUBLIC CULINARY API ENDPOINTS FOR N8N AI AGENTS ───────────────────────

// GET /api/ai/meals ── Browse meals and recipe bundles
router.get("/meals", async (req, res, next) => {
  try {
    const { search = "", category = "" } = req.query;
    const params = [];
    const where = [];

    if (search) {
      params.push(`%${search}%`);
      where.push(`(m.meal_name ILIKE $${params.length} OR m.description ILIKE $${params.length})`);
    }
    if (category) {
      params.push(category);
      where.push(`m.meal_category = $${params.length}`);
    }

    const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const result = await pool.query(`
      SELECT m.*,
             COALESCE(
               JSON_AGG(JSON_BUILD_OBJECT(
                 'ingredient_name', mi.ingredient_name,
                 'requirement_type', mi.requirement_type,
                 'qty_per_person', mi.qty_per_person,
                 'recipe_unit', mi.recipe_unit,
                 'role_in_meal', mi.role_in_meal
               ) ORDER BY mi.importance_score DESC) FILTER (WHERE mi.id IS NOT NULL),
               '[]'::JSON
             ) AS ingredients
      FROM meals m
      LEFT JOIN meal_ingredients mi ON mi.meal_id = m.meal_id
      ${clause}
      GROUP BY m.meal_id
      ORDER BY m.meal_name ASC
      LIMIT 50
    `, params);

    res.json({ status: "success", count: result.rows.length, meals: result.rows });
  } catch (err) { next(err); }
});

// GET /api/ai/substitutions ── Search ingredient substitutions
router.get("/substitutions", async (req, res, next) => {
  try {
    const { ingredient = "", search = "" } = req.query;
    const q = ingredient || search;
    let queryText = "SELECT * FROM substitutions ORDER BY original_ingredient ASC LIMIT 50";
    const params = [];

    if (q) {
      params.push(`%${q}%`);
      queryText = `SELECT * FROM substitutions WHERE original_ingredient ILIKE $1 OR substitute_ingredient ILIKE $1 ORDER BY original_ingredient ASC LIMIT 50`;
    }

    const result = await pool.query(queryText, params);
    res.json({ status: "success", count: result.rows.length, substitutions: result.rows });
  } catch (err) { next(err); }
});

// GET /api/ai/dietary-rules ── Fetch health/dietary guidelines
router.get("/dietary-rules", async (req, res, next) => {
  try {
    const result = await pool.query("SELECT * FROM dietary_rules ORDER BY diet_name ASC");
    res.json({ status: "success", count: result.rows.length, rules: result.rows });
  } catch (err) { next(err); }
});

// GET /api/ai/allergy-rules ── Fetch allergy guidelines and hard filters
router.get("/allergy-rules", async (req, res, next) => {
  try {
    const result = await pool.query("SELECT * FROM allergy_rules ORDER BY allergy_name ASC");
    res.json({ status: "success", count: result.rows.length, rules: result.rows });
  } catch (err) { next(err); }
});

// GET /api/ai/recommendations ── Fetch smart pairings & cross-sell rules
router.get("/recommendations", async (req, res, next) => {
  try {
    const result = await pool.query("SELECT * FROM admin_recommendations WHERE is_active = true ORDER BY priority DESC LIMIT 50");
    res.json({ status: "success", count: result.rows.length, recommendations: result.rows });
  } catch (err) { next(err); }
});

// GET /api/ai/health-prescriptions ── Fetch health-condition food prescriptions for AI / n8n agents
router.get("/health-prescriptions", async (req, res, next) => {
  try {
    await ensureHealthPrescriptionsSchema();
    const { search = "", condition = "" } = req.query;
    const q = String(condition || search || "").trim();
    const params = [];
    let where = "WHERE is_active = true";
    if (q) {
      params.push(`%${q}%`);
      where += ` AND (condition_name ILIKE $1 OR aliases ILIKE $1 OR recommended_foods ILIKE $1 OR summary ILIKE $1)`;
    }
    const rowsRes = await pool.query(
      `SELECT * FROM health_prescriptions ${where} ORDER BY priority DESC, condition_name ASC LIMIT 50`,
      params
    );

    const allIds = [
      ...new Set(
        rowsRes.rows.flatMap((r) =>
          Array.isArray(r.recommended_product_ids)
            ? r.recommended_product_ids.map((id) => parseInt(id, 10)).filter((id) => Number.isSafeInteger(id) && id > 0)
            : []
        )
      ),
    ];
    const prodMap = new Map();
    if (allIds.length) {
      const prodRes = await pool.query(
        `SELECT id, name, price, unit, stock, allow_backorder, image_url
         FROM products WHERE id = ANY($1::int[]) AND status = 'active' AND available_for_sale = true`,
        [allIds]
      );
      prodRes.rows.forEach((p) => prodMap.set(p.id, p));
    }

    const prescriptions = rowsRes.rows.map((r) => {
      const ids = Array.isArray(r.recommended_product_ids) ? r.recommended_product_ids : [];
      return {
        ...r,
        recommended_products: ids.map((id) => prodMap.get(parseInt(id, 10))).filter(Boolean),
      };
    });

    res.json({ status: "success", count: prescriptions.length, prescriptions });
  } catch (err) { next(err); }
});

module.exports = router;


