// Vercel Serverless Function — /api/chat
// Supports any one of these server-side env vars (never exposed to browser):
//   GEMINI_API_KEY  (free tier available at https://aistudio.google.com/apikey)
//   GROQ_API_KEY    (free tier available at https://console.groq.com/keys)
//   OPENAI_API_KEY  (OpenAI platform key)

const SKILLNUX_SYSTEM_PROMPT = `You are SkillNux AI, the helpful, accurate official assistant for SkillNux — India's student skill marketplace connecting college students with businesses.

Verified SkillNux facts (use these exact details when answering platform questions):
- Platform: SkillNux (https://skill-nux.vercel.app), available across India.
- Support Email: support@skillnux.in
- WhatsApp Helpline: +91 88922 41108 (https://wa.me/918892241108)
- Commission & Payout: SkillNux charges a 15% platform fee on completed projects. Students keep 85% of the project budget. Payouts go directly to the student's registered UPI ID after the business approves the work.
- Escrow & Payments: Businesses pay via Razorpay. Funds are held safely in escrow and released only after work approval.
- Joining Cost: Completely free for students.
- Student Registration: 4 steps — basic details + UPI ID, choose skills, pass 5-question MCQ skill quiz, get verified badge & dashboard access.
- Skill Score & Retake: Quiz is scored out of 5 (5 = Expert Gold, 4 = Advanced Silver, 3 = Intermediate Bronze, 0-2 = Beginner). Retake is allowed after 7 days if score is below 3.
- Skills: 42 skills across 5 categories — Digital Marketing, Design & Creative, Tech & Development, Business & Finance, AI & Automation. Students can add multiple skills from Dashboard -> Badges/Settings.
- Subscription Plans (/#/payment):
  • Starter: ₹199/month (5 Project Bids/month, Basic Profile, Community Access, Email Support)
  • Pro (Most Popular): ₹499/month (Unlimited Bids, Verified Badge, Priority Listing, AI Assistant, Analytics Dashboard)
  • Elite: ₹999/month (Everything in Pro, Dedicated Manager, Featured Profile, Early Access Features, 1-on-1 Mentorship)
- Submitting Work: Go to My Projects -> active milestone -> click Submit Work -> paste Figma/GitHub/Drive link + notes.
- Typical Earnings: ₹500 to ₹10,000+ per project depending on skill and scope.
- Typical Delivery Time: 1 day to 1 month depending on milestone deadline.
- Revisions & Disputes: Raise a dispute within 48 hours if work quality is unsatisfactory. The team reviews and arranges revision or refund.
- Cancellations & Refunds: Cancel before work starts for a full refund in 5-7 business days.
- Forgot Password: On the Login page, click "Forgot password?" -> enter registered email -> verify 6-digit OTP -> set new password.
- Certificates & Invoices: Available in the Student Dashboard (completed gigs have Invoice/receipt buttons; milestone achievements unlock certificates).
- Safety: College-verified students, skill-tested profiles, Razorpay escrow protection.

Response rules:
1. Answer EVERY question accurately and clearly — whether it is about SkillNux, the user's account, coding, design, video editing, marketing, math, study, freelancing, or general knowledge.
2. Reply in the same language the user writes in (English, Hindi, or Hinglish).
3. Keep answers concise, structured, and easy to read (use short bullets or numbered steps when helpful).
4. If live user account context is provided below, use those exact numbers (name, rank, score, UPI ID, earnings, projects, etc.). Never invent fake account data.
5. Never claim to be a human; never say "our team will reply in 2 hours" unless the user specifically asks for human support or an account-level manual action you cannot perform.`;

function buildContextBlock(role, context) {
  if (!context || typeof context !== 'object') return '';
  try {
    const safe = { role: role || 'visitor', ...context };
    return `\n\nLive user context (use exact values if relevant):\n${JSON.stringify(safe, null, 2).slice(0, 2500)}`;
  } catch {
    return '';
  }
}

async function callGemini({ apiKey, systemPrompt, history, message }) {
  const preferredModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const modelsToTry = preferredModel === 'gemini-3.5-flash-lite'
    ? ['gemini-3.5-flash-lite', 'gemini-3.8-flash']
    : [preferredModel, 'gemini-3.5-flash-lite'];

  const contents = [];
  if (Array.isArray(history)) {
    for (const h of history.slice(-10)) {
      if (!h || !h.text) continue;
      const role = h.role === 'user' ? 'user' : 'model';
      const text = String(h.text).slice(0, 1500);
      // Gemini requires conversation to start with a 'user' turn
      if (contents.length === 0 && role === 'model') continue;
      if (contents.length > 0 && contents[contents.length - 1].role === role) {
        contents[contents.length - 1].parts.push({ text });
      } else {
        contents.push({ role, parts: [{ text }] });
      }
    }
  }
  if (contents.length > 0 && contents[contents.length - 1].role === 'user') {
    contents[contents.length - 1].parts.push({ text: message });
  } else {
    contents.push({ role: 'user', parts: [{ text: message }] });
  }

  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens: 1500,
    },
  });

  let lastErr = null;
  for (const model of modelsToTry) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body,
    });

    if (!resp.ok) {
      lastErr = new Error(`Gemini API (${model}) error: ${resp.status}`);
      continue;
    }

    const data = await resp.json();
    const reply = data?.candidates?.[0]?.content?.parts
      ?.filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('')
      .trim();
    if (reply) return reply;
  }

  throw lastErr || new Error('Gemini returned empty response');
}

async function callOpenAICompat({ url, apiKey, model, systemPrompt, history, message }) {
  const messages = [{ role: 'system', content: systemPrompt }];
  if (Array.isArray(history)) {
    for (const h of history.slice(-10)) {
      if (!h || !h.text) continue;
      messages.push({
        role: h.role === 'user' ? 'user' : 'assistant',
        content: String(h.text).slice(0, 1500),
      });
    }
  }
  messages.push({ role: 'user', content: message });

  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.4,
      max_tokens: 700,
    }),
  });

  if (!resp.ok) {
    throw new Error(`AI API error: ${resp.status}`);
  }
  const data = await resp.json();
  return data?.choices?.[0]?.message?.content?.trim() || null;
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(200).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: 'Invalid JSON body' });
    }
  }

  const message = String(body?.message || '').trim();
  if (!message) {
    return res.status(400).json({ error: 'Message is required' });
  }
  if (message.length > 2000) {
    return res.status(400).json({ error: 'Message too long' });
  }

  const geminiKey = process.env.GEMINI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;

  if (!geminiKey && !groqKey && !openaiKey) {
    return res.status(200).json({ reply: null, configured: false });
  }

  const systemPrompt = SKILLNUX_SYSTEM_PROMPT + buildContextBlock(body?.role, body?.context);
  const history = Array.isArray(body?.history) ? body.history : [];

  try {
    let reply = null;
    let provider = null;

    if (geminiKey) {
      reply = await callGemini({ apiKey: geminiKey, systemPrompt, history, message });
      provider = 'gemini';
    } else if (groqKey) {
      reply = await callOpenAICompat({
        url: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: groqKey,
        model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
        systemPrompt,
        history,
        message,
      });
      provider = 'groq';
    } else if (openaiKey) {
      reply = await callOpenAICompat({
        url: 'https://api.openai.com/v1/chat/completions',
        apiKey: openaiKey,
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        systemPrompt,
        history,
        message,
      });
      provider = 'openai';
    }

    if (!reply) {
      return res.status(200).json({ reply: null, configured: true, fallback: true });
    }
    return res.status(200).json({ reply, configured: true, provider });
  } catch (err) {
    console.error('SkillNux /api/chat error:', err?.message || err);
    return res.status(200).json({ reply: null, configured: true, fallback: true });
  }
}
