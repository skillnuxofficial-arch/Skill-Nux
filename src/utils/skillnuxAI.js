// Unified SkillNux AI Engine
// 1. Tries real server-side AI via /api/chat (Gemini / Groq / OpenAI when key is set on Vercel)
// 2. Falls back seamlessly to a weighted, context-aware SkillNux knowledge engine + calculator

const SKILLS_BY_CATEGORY = {
  'Digital Marketing': [
    'SEO & SEM', 'Social Media Management', 'Content Writing', 'Email Marketing',
    'YouTube & Blog', 'Paid Ads', 'WhatsApp Marketing', 'Influencer Outreach', 'Online Reputation',
  ],
  'Design & Creative': [
    'Logo & Brand Design', 'UI/UX Design', 'Video Editing', 'Thumbnail Design',
    'Poster & Flyer', 'Motion Graphics', 'Reels Editing', 'Product Photography',
    'Packaging Design', 'Pitch Deck Design', 'Canva Design',
  ],
  'Tech & Development': [
    'Web Development', 'No-Code Automation', 'Database Management', 'API Integration',
    'Landing Pages', 'Shopify Setup', 'WordPress', 'App UI Design', 'Chatbot Setup',
  ],
  'Business & Finance': [
    'Market Research', 'Data Entry & Analysis', 'Excel & Google Sheets', 'Presentations PPT',
    'Business Writing', 'Customer Support', 'Amazon Flipkart Listing',
    'Hindi Content Writing', 'Regional Language Content',
  ],
  'AI & Automation': [
    'ChatGPT Prompting', 'AI Image Generation', 'AI Video Creation', 'Notion Zapier Automation',
  ],
};

function isHinglish(text) {
  return /[\u0900-\u097F]|\b(kya|kaise|kese|kitna|kitne|kab|kahan|kaha|kaun|kyun|kyu|mera|meri|mere|mujhe|mujhko|hum|tum|aap|hai|hain|hoga|hogi|milega|milta|milte|bhejun|bhejna|karna|karo|kare|karu|chahiye|nahi|nhi|nh|paisa|paise|kamai|kaam|batao|bata|samjhao|madad|shukriya|dhanyawad|namaste|bhai|sir|abhi|hua|huya|dekh|sakte|sakta)\b/i.test(text);
}

function formatINR(num) {
  return '₹' + Math.round(Number(num) || 0).toLocaleString('en-IN');
}

// Safe arithmetic evaluator (recursive descent, zero eval/Function)
function evaluateMath(raw) {
  // Percentage pattern: "15% of 2000" or "2000 ka 15%"
  let m = raw.match(/(-?\d+(?:\.\d+)?)\s*%\s*(?:of|ka)\s*(-?\d+(?:\.\d+)?)/i);
  if (m) {
    const pct = parseFloat(m[1]);
    const base = parseFloat(m[2]);
    if (Number.isFinite(pct) && Number.isFinite(base)) {
      const val = (pct / 100) * base;
      return { expr: `${pct}% of ${base}`, result: Number(val.toFixed(4)) };
    }
  }
  m = raw.match(/(-?\d+(?:\.\d+)?)\s*(?:ka|of)\s*(-?\d+(?:\.\d+)?)\s*%/i);
  if (m) {
    const base = parseFloat(m[1]);
    const pct = parseFloat(m[2]);
    if (Number.isFinite(pct) && Number.isFinite(base)) {
      const val = (pct / 100) * base;
      return { expr: `${pct}% of ${base}`, result: Number(val.toFixed(4)) };
    }
  }

  // Extract standalone arithmetic expression
  const normalized = raw
    .replace(/[×x]/gi, '*')
    .replace(/÷/g, '/')
    .replace(/,/g, '')
    .replace(/₹|rs\.?/gi, '');

  const exprMatch = normalized.match(/[\d().+\-*/^\s]{3,}/);
  if (!exprMatch) return null;
  const expr = exprMatch[0].trim();
  if (!/[+\-*/^]/.test(expr) || !/\d/.test(expr)) return null;
  if (!/^[0-9+\-*/^().\s]+$/.test(expr)) return null;

  // Tokenize
  const tokens = expr.match(/\d+(?:\.\d+)?|[+\-*/^()]/g);
  if (!tokens || tokens.length < 3 || tokens.length > 40) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression() {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm() {
    let left = parsePower();
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const right = parsePower();
      if (op === '/') {
        if (right === 0) throw new Error('div0');
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  }

  function parsePower() {
    let base = parsePrimary();
    if (peek() === '^') {
      consume();
      const exp = parsePower();
      base = Math.pow(base, exp);
    }
    return base;
  }

  function parsePrimary() {
    const tok = peek();
    if (tok === '(') {
      consume();
      const val = parseExpression();
      if (consume() !== ')') throw new Error('paren');
      return val;
    }
    if (tok === '-' || tok === '+') {
      consume();
      const val = parsePrimary();
      return tok === '-' ? -val : val;
    }
    if (tok && /^\d+(?:\.\d+)?$/.test(tok)) {
      consume();
      return parseFloat(tok);
    }
    throw new Error('bad');
  }

  try {
    const result = parseExpression();
    if (pos !== tokens.length || !Number.isFinite(result)) return null;
    return { expr, result: Number(result.toFixed(4)) };
  } catch {
    return null;
  }
}

function detectPayoutCalc(text) {
  const asksPayout = /(kitna milega|how much (will i|do i|can i) get|after fee|commission on|platform fee on|fee on|net payout|payout for|cut on|kat ke|katkar|minus fee|deduct)/i.test(text);
  if (!asksPayout) return null;
  const numMatch = text.replace(/,/g, '').match(/₹?\s*(\d{2,8}(?:\.\d+)?)/);
  if (!numMatch) return null;
  const amount = parseFloat(numMatch[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return amount;
}

const TYPO_MAP = [
  [/\b(whatshapp|whatsap|whtsapp|watsapp|whastapp|whatapp)\b/g, 'whatsapp'],
  [/\b(paymnt|paymet|pyment|pament)\b/g, 'payment'],
  [/\b(commision|comission|comision|commissn)\b/g, 'commission'],
  [/\b(passwrd|pasword|pswd|passwod)\b/g, 'password'],
  [/\b(certficate|certificat|cetificate)\b/g, 'certificate'],
  [/\b(portflio|portfilio|potfolio)\b/g, 'portfolio'],
  [/\b(dashbord|dashborad|dahsboard)\b/g, 'dashboard'],
  [/\b(regster|regisrer|registraion|ragister)\b/g, 'register'],
  [/\b(ledrboard|leaderbord|leaderborad)\b/g, 'leaderboard'],
  [/\b(rzorpay|razerpay|razorpai|rozarpay)\b/g, 'razorpay'],
  [/\b(submision|submisson|submt)\b/g, 'submit'],
  [/\b(erning|ernings|earnig)\b/g, 'earnings'],
  [/\b(projs|projct|proejct)\b/g, 'project'],
  [/\b(acount|accnt|accout)\b/g, 'account'],
  [/\b(suport|supprot|spport)\b/g, 'support'],
  [/\b(refnd|refunnd)\b/g, 'refund'],
  [/\b(prcing|pricin)\b/g, 'pricing'],
  [/\b(skils|skil)\b/g, 'skill'],
  [/\b(freelanec|freelans|freelancng)\b/g, 'freelancing'],
];

function normalizeQuery(str) {
  let out = String(str || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s₹%+*/^.,()°?-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (const [re, rep] of TYPO_MAP) {
    out = out.replace(re, rep);
  }
  return out;
}

function tryUnitConversion(raw) {
  const m = raw.match(/(-?\d+(?:\.\d+)?)\s*(km|m|cm|mm|kg|g|mi|miles?|lb|lbs?|°?c|°?f)\s+(?:to|in|into|me)\s+(km|m|cm|mm|kg|g|mi|miles?|lb|lbs?|°?c|°?f)\b/i);
  if (!m) return null;
  const val = parseFloat(m[1]);
  const from = m[2].toLowerCase().replace(/^°/, '').replace(/s$/, '');
  const to = m[3].toLowerCase().replace(/^°/, '').replace(/s$/, '');
  if (!Number.isFinite(val)) return null;
  const norm = (u) => (u === 'mile' ? 'mi' : u === 'lbs' ? 'lb' : u);
  const f = norm(from);
  const t = norm(to);

  // Temperature
  if (f === 'c' && t === 'f') return `${val}°C = **${((val * 9) / 5 + 32).toFixed(2)}°F**`;
  if (f === 'f' && t === 'c') return `${val}°F = **${(((val - 32) * 5) / 9).toFixed(2)}°C**`;

  // Length (base: meter)
  const len = { mm: 0.001, cm: 0.01, m: 1, km: 1000, mi: 1609.344 };
  if (len[f] && len[t]) {
    const res = (val * len[f]) / len[t];
    return `${val} ${f} = **${Number(res.toFixed(4))} ${t}**`;
  }

  // Weight (base: gram)
  const wt = { g: 1, kg: 1000, lb: 453.59237 };
  if (wt[f] && wt[t]) {
    const res = (val * wt[f]) / wt[t];
    return `${val} ${f} = **${Number(res.toFixed(4))} ${t}**`;
  }
  return null;
}

function countScore(q, phrases) {
  let score = 0;
  for (const [phrase, weight] of phrases) {
    if (phrase instanceof RegExp) {
      if (phrase.test(q)) score += weight;
    } else if (phrase.includes(' ')) {
      if (q.includes(phrase)) score += weight;
    } else {
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
      if (re.test(q)) score += weight;
    }
  }
  return score;
}

export function getLocalSkillNuxReply({ message, role = 'visitor', context = {} }) {
  const raw = String(message || '').trim();
  const q = normalizeQuery(raw);
  const hi = isHinglish(raw);

  const user = context.user || {};
  const firstName = (user.name || user.owner_name || '').split(' ')[0] || (hi ? 'dost' : 'there');
  const activeProjects = Array.isArray(context.activeProjects) ? context.activeProjects : [];
  const submittedProjects = Array.isArray(context.submittedProjects) ? context.submittedProjects : [];
  const completedProjects = Array.isArray(context.completedProjects) ? context.completedProjects : [];
  const allProjects = Array.isArray(context.allProjects) ? context.allProjects : [];
  const totalEarned = Number(context.totalEarned || 0);
  const totalPending = Number(context.totalPending || 0);
  const portfolioCount = Number(context.portfolioCount ?? 0);
  const userRank = context.rank;
  const totalUsers = context.totalUsers;
  const pointsToNext = context.pointsToNext;
  const nextUserName = context.nextUserName;

  // 1. Payout calculator (e.g., "2000 project me kitna milega")
  const payoutAmt = detectPayoutCalc(raw);
  if (payoutAmt) {
    const fee = payoutAmt * 0.15;
    const net = payoutAmt - fee;
    return hi
      ? `🧮 **Payout Calculation (${formatINR(payoutAmt)} project):**\n• Project Budget: ${formatINR(payoutAmt)}\n• SkillNux Platform Fee (15%): -${formatINR(fee)}\n• **Aapko Milega (85%): ${formatINR(net)}**\n\nApproval ke baad payment seedha aapke UPI ID (\`${user.upi_id || 'Settings me set karein'}\`) par release hota hai.`
      : `🧮 **Payout Breakdown (${formatINR(payoutAmt)} project):**\n• Project Budget: ${formatINR(payoutAmt)}\n• SkillNux Fee (15%): -${formatINR(fee)}\n• **You Receive (85%): ${formatINR(net)}**\n\nReleased directly to your UPI ID (\`${user.upi_id || 'set it in Settings'}\`) once the business approves your work.`;
  }

  // 2. General math questions (e.g., "25 * 4", "15% of 5000")
  const mathRes = evaluateMath(raw);
  if (mathRes && !/forgot|otp|login|rank|score|level|quiz/i.test(q)) {
    return hi
      ? `🧮 **Answer:** \`${mathRes.expr}\` = **${mathRes.result.toLocaleString('en-IN')}**`
      : `🧮 **Answer:** \`${mathRes.expr}\` = **${mathRes.result.toLocaleString('en-IN')}**`;
  }

  // 3. Date & Time
  if (/\b(what time|current time|abhi kitne baje|time kya hua|what date|today'?s date|aaj ki date|aaj kya din|what day is it)\b/i.test(q)) {
    const now = new Date();
    const dateStr = now.toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    return hi
      ? `🕒 Aaj **${dateStr}** hai aur abhi time **${timeStr}** hai.`
      : `🕒 Today is **${dateStr}** and the current time is **${timeStr}**.`;
  }

  // 3b. Exact unit conversions (e.g., "10 km in miles", "37 c to f")
  const unitRes = tryUnitConversion(raw);
  if (unitRes) {
    return `📏 **Conversion:** ${unitRes}`;
  }

  // 4. Weighted SkillNux + General Intent Scoring
  const intents = [
    {
      id: 'submit_work',
      phrases: [
        ['how to submit', 10], ['kaise submit', 10], ['kaise bhejun', 10], ['kaise upload', 10],
        ['submit work', 9], ['submit project', 9], ['upload work', 8], ['deliver work', 8],
        ['deliverables', 6], ['submit', 5], ['upload', 4], ['figma', 5], ['github', 5],
        ['drive link', 6], ['google drive', 5], ['bhejna', 4], ['deliver', 4], ['submission', 5],
      ],
      reply: () => hi
        ? `🚀 **Kaam Submit Kaise Karein:**\n1. Left sidebar me **My Projects** tab kholein.\n2. Apna active project dhundhein aur **Submit Work** button click karein.\n3. Apna **Figma / GitHub / Google Drive link** + short notes paste karein.\n4. Submit kar dein — business review ke baad aapka escrow payment release hoga!`
        : `🚀 **How to Submit Your Work:**\n1. Open the **My Projects** tab from the left sidebar.\n2. Find your active milestone and click **Submit Work**.\n3. Paste your **Figma / GitHub / Google Drive link** along with delivery notes.\n4. Hit submit — once approved by the business, your escrow payout releases via UPI!`,
    },
    {
      id: 'forgot_password',
      phrases: [
        ['forgot password', 12], ['forget password', 12], ['reset password', 10],
        ['change password', 9], ['password bhul', 10], ['password reset', 10],
        ['password', 5], ['pwd', 4], ['otp', 5], ['login nahi', 8], ['cant login', 8], ["can't login", 8],
      ],
      reply: () => hi
        ? `🔑 **Password Reset / Change Kaise Karein:**\n• **Agar bhul gaye hain:** Login page par **"Forgot password?"** click karein → apna registered email dalein → 6-digit OTP verify karein → naya password set karein (min 6 characters).\n• **Agar logged in hain:** **Settings** tab me jakar password update kar sakte hain.`
        : `🔑 **How to Reset / Change Password:**\n• **Forgot password:** On the Login page, click **"Forgot password?"** → enter your registered email → verify the 6-digit OTP → set your new password (min 6 characters).\n• **Already logged in:** Update it from the **Settings** tab in the sidebar.`,
    },
    {
      id: 'commission',
      phrases: [
        ['commission', 10], ['platform fee', 10], ['platform cut', 10], ['kitna charge', 9],
        ['service fee', 9], ['fees', 5], ['fee', 4], ['percentage', 6], ['percent', 5],
        ['charge', 4], ['cut', 3], ['15%', 8], ['85%', 8], ['brokerage', 7],
      ],
      reply: () => hi
        ? `📊 **SkillNux Commission & Fee:**\n• SkillNux har completed project par **15% platform fee** leta hai.\n• **Students ko 85% milta hai** (for example: ₹1,000 project par ₹850 aapka, ₹150 platform fee).\n• Student account banana **100% FREE** hai!\n\nTip: Mujhse pooch sakte ho — *"2500 project me kitna milega?"*`
        : `📊 **SkillNux Commission & Fees:**\n• SkillNux charges a **15% platform fee** on completed projects.\n• **Students keep 85%** (e.g., on a ₹1,000 project you get ₹850 and the fee is ₹150).\n• Joining as a student is **100% FREE**!\n\nTip: Ask me *"how much will I get on a ₹2500 project?"* for an instant calculation.`,
    },
    {
      id: 'pro_plans',
      phrases: [
        ['pro plan', 10], ['pricing', 10], ['subscription', 10], ['upgrade', 9],
        ['starter plan', 10], ['elite plan', 10], ['get pro', 10], ['skillnux pro', 10],
        ['plans', 7], ['plan', 5], ['membership', 7], ['razorpay plan', 8],
        ['199', 6], ['499', 6], ['999', 6], ['paid plan', 8],
      ],
      reply: () => hi
        ? `⚡ **SkillNux Plans (Sidebar → Get Pro / \`/#/payment\`):**\n• **Starter — ₹199/mo:** 5 Project Bids/month, Basic Profile, Community Access, Email Support\n• **Pro — ₹499/mo (Popular):** Unlimited Bids, Verified Badge, Priority Listing, AI Assistant, Analytics Dashboard\n• **Elite — ₹999/mo:** Everything in Pro + Dedicated Manager, Featured Profile, Early Access, 1-on-1 Mentorship\n\nPayments Razorpay (UPI / Cards / NetBanking) se secured hain. Kabhi bhi cancel kar sakte ho.`
        : `⚡ **SkillNux Subscription Plans (Click "Get Pro" / \`/#/payment\`):**\n• **Starter — ₹199/month:** 5 Project Bids/month, Basic Profile, Community Access, Email Support\n• **Pro — ₹499/month (Most Popular):** Unlimited Bids, Verified Badge, Priority Listing, AI Assistant, Analytics Dashboard\n• **Elite — ₹999/month:** Everything in Pro + Dedicated Manager, Featured Profile, Early Access Features, 1-on-1 Mentorship\n\nSecured via Razorpay (UPI / Cards / NetBanking). Cancel anytime.`,
    },
    {
      id: 'payment_escrow',
      phrases: [
        ['escrow', 9], ['payment', 7], ['upi', 8], ['paid', 5], ['payout', 8],
        ['withdraw', 8], ['paise', 7], ['paisa', 7], ['money', 5], ['razorpay', 7],
        ['release', 6], ['transfer', 6], ['receive payment', 10], ['how to pay', 10],
        ['wallet', 5], ['bank', 5], ['rupee', 5], ['₹', 4],
      ],
      reply: () => {
        if (role === 'business') {
          return hi
            ? `💳 **Business Payments & Escrow:**\n• Payments **Razorpay** ke through secured escrow me lock hote hain.\n• Student jab kaam submit karega, aap **Review Work** tab me dekhkar approve ya revision request kar sakte hain.\n• Approve karne par hi payment release hota hai. Poori history **Payments** tab me dikhegi.`
            : `💳 **Business Payments & Escrow:**\n• Payments are made via **Razorpay** and held safely in escrow.\n• Funds are released only after you approve the student's work in **Review Work**.\n• View full transaction history and receipts inside the **Payments** tab.`;
        }
        return hi
          ? `💳 **Payment & UPI Escrow Details:**\n• Aapka registered UPI ID: **${user.upi_id || 'Abhi set nahi hai (Settings me add karein)'}**\n• Pending Escrow: **${formatINR(totalPending)}**\n• Completed Payouts: **${formatINR(totalEarned)}**\n\nBusiness jab aapka work approve karta hai, tab **85% payout** (15% SkillNux fee ke baad) seedha aapke UPI par release hota hai. Receipt **Earnings** tab me milti hai.`
          : `💳 **Payment & UPI Escrow Status:**\n• Registered UPI ID: **${user.upi_id || 'Not set yet (add it in Settings)'}**\n• Pending Escrow: **${formatINR(totalPending)}**\n• Released Payouts: **${formatINR(totalEarned)}**\n\nAfter the business approves your submission, **85% of the project budget** (after the 15% fee) is released directly to your UPI ID. Check **Earnings** for the full ledger and receipts.`;
      },
    },
    {
      id: 'earnings',
      phrases: [
        ['how much earn', 10], ['my earning', 10], ['total earn', 10], ['kitna kamaya', 10],
        ['kitna mila', 9], ['earning', 7], ['earnings', 7], ['income', 7], ['salary', 6],
        ['kamai', 8], ['balance', 6], ['how much can i earn', 10], ['kitna kama', 9],
      ],
      reply: () => {
        if (role === 'student') {
          const total = totalEarned + Number(user.earnings || 0);
          return hi
            ? `💰 **Aapki SkillNux Earnings:**\n• Total Earned: **${formatINR(total)}**\n• Completed Projects: **${completedProjects.length}**\n• Pending in Escrow: **${formatINR(totalPending)}**\n\nSkillNux par projects generally **₹500 se ₹10,000+** tak hote hain (skill aur scope ke hisaab se).`
            : `💰 **Your SkillNux Earnings:**\n• Total Earned: **${formatINR(total)}**\n• Completed Projects: **${completedProjects.length}**\n• Pending in Escrow: **${formatINR(totalPending)}**\n\nProjects typically pay **₹500 to ₹10,000+** depending on skill and scope.`;
        }
        return hi
          ? `💰 SkillNux par students apne skill aur project ke hisaab se **₹500 se ₹10,000+ per project** kama sakte hain (15% platform fee, 85% student ko).`
          : `💰 Students on SkillNux earn **₹500 to ₹10,000+ per project** depending on skill and scope (students keep 85%, platform fee is 15%).`;
      },
    },
    {
      id: 'leaderboard_rank',
      phrases: [
        ['leaderboard', 10], ['my rank', 10], ['college rank', 10], ['campus rank', 10],
        ['rank', 7], ['position', 5], ['xp', 6], ['points', 5], ['top student', 8],
        ['number 1', 6], ['first place', 6],
      ],
      reply: () => {
        if (role === 'student' && userRank && userRank !== '-') {
          const gapText = pointsToNext > 0 && nextUserName
            ? (hi ? `\n• **${nextUserName}** se aage nikalne ke liye **${pointsToNext}** point${pointsToNext === 1 ? '' : 's'} aur chahiye.` : `\n• You need **${pointsToNext}** more point${pointsToNext === 1 ? '' : 's'} to pass **${nextUserName}**.`)
            : '';
          return hi
            ? `🏆 **Aapka Rank Summary:**\n• Current Rank: **#${userRank}**${totalUsers ? ` (out of ${totalUsers})` : ''}\n• College: **${user.college || 'Not set'}**\n• Quiz Score: **${user.score ?? 0}/5** (${user.level || 'Beginner'})${gapText}\n\nPoora leaderboard dekhne ke liye **Leaderboard** tab kholein!`
            : `🏆 **Your Rank Summary:**\n• Current Rank: **#${userRank}**${totalUsers ? ` (out of ${totalUsers})` : ''}\n• College: **${user.college || 'Not set'}**\n• Quiz Score: **${user.score ?? 0}/5** (${user.level || 'Beginner'})${gapText}\n\nOpen the **Leaderboard** tab to view the full ranking!`;
        }
        return hi
          ? `🏆 Leaderboard me aapki ranking aapke verified skill score, completed gigs aur ratings ke base par calculate hoti hai. Exact position **Leaderboard** tab me dekhein!`
          : `🏆 Rankings on the **Leaderboard** are based on your verified skill score, completed gigs, and ratings. Open the **Leaderboard** tab to see your exact standing!`;
      },
    },
    {
      id: 'skill_score_quiz',
      phrases: [
        ['skill score', 10], ['quiz', 8], ['retake', 9], ['retest', 9], ['fail test', 9],
        ['test again', 9], ['my score', 10], ['my level', 9], ['my badge', 9], ['badge', 6],
        ['score', 5], ['marks', 5], ['mcq', 7], ['test', 4],
      ],
      reply: () => {
        const score = user.score ?? 0;
        const level = user.level || 'Beginner';
        const badge = user.badge || 'Beginner';
        const retake = hi
          ? `Agar score 3 se kam ho to **7 din baad retake** kar sakte hain.`
          : `If your score is below 3, you can **retake the test after 7 days**.`;
        if (role === 'student') {
          return hi
            ? `🏅 **Aapka Skill Quiz & Badge:**\n• Score: **${score}/5**\n• Level: **${level}**\n• Badge: **${badge}**\n• Grading: 5 = Expert (Gold), 4 = Advanced (Silver), 3 = Intermediate (Bronze), 0–2 = Beginner\n\n${retake}`
            : `🏅 **Your Skill Quiz & Badge:**\n• Score: **${score}/5**\n• Level: **${level}**\n• Badge: **${badge}**\n• Grading: 5 = Expert (Gold), 4 = Advanced (Silver), 3 = Intermediate (Bronze), 0–2 = Beginner\n\n${retake}`;
        }
        return hi
          ? `🏅 Har student registration ke time 5-question MCQ skill test deta hai: 5 = Expert, 4 = Advanced, 3 = Intermediate, 0–2 = Beginner. ${retake}`
          : `🏅 Every student passes a 5-question MCQ test during signup: 5 = Expert, 4 = Advanced, 3 = Intermediate, 0–2 = Beginner. ${retake}`;
      },
    },
    {
      id: 'add_skills',
      phrases: [
        ['add skill', 10], ['multiple skill', 10], ['another skill', 10], ['more skill', 9],
        ['change skill', 9], ['new skill', 8], ['dusra skill', 9], ['skills add', 10],
      ],
      reply: () => hi
        ? `➕ **Multiple Skills Kaise Add Karein:**\n1. Left sidebar me **Badges** ya **Settings** tab kholein.\n2. **Edit Profile / Add Skill** par click karein.\n3. Apni pasand ki extra skills select karke **Save** karein — isse aapko zyada matching projects milenge!`
        : `➕ **How to Add Multiple Skills:**\n1. Open the **Badges** or **Settings** tab from the sidebar.\n2. Click **Edit Profile / Add Skill**.\n3. Select the additional skills you offer and save — you'll immediately qualify for more matching projects!`,
    },
    {
      id: 'available_skills',
      phrases: [
        ['how many skill', 10], ['how many skills', 10], ['kitni skill', 10], ['kitne skill', 10],
        ['which skill', 10], ['what skill', 9], ['skills available', 10], ['all skills', 10],
        ['list of skills', 10], ['skill list', 10], ['categories', 8], ['category', 6], ['42 skills', 8],
        ['kaun si skill', 10], ['kaunse skill', 10], ['skills', 4],
      ],
      reply: () => {
        const lines = Object.entries(SKILLS_BY_CATEGORY)
          .map(([cat, list]) => `• **${cat} (${list.length}):** ${list.slice(0, 4).join(', ')}...`)
          .join('\n');
        return hi
          ? `🎯 SkillNux par **42 skills across 5 categories** available hain:\n${lines}`
          : `🎯 SkillNux offers **42 skills across 5 categories**:\n${lines}`;
      },
    },
    {
      id: 'project_status',
      phrases: [
        ['project status', 10], ['my project', 9], ['my projects', 9], ['active project', 10],
        ['current project', 10], ['status', 6], ['progress', 6], ['kya hua', 7],
        ['milestone', 5], ['active work', 8],
      ],
      reply: () => {
        if (role === 'business') {
          const open = allProjects.filter(p => p.status === 'open').length;
          const active = allProjects.filter(p => p.status === 'in_progress').length;
          const review = submittedProjects.length;
          const done = completedProjects.length;
          return hi
            ? `📊 **Aapke Business Projects:**\n• Open: **${open}**\n• In Progress: **${active}**\n• Waiting Review: **${review}**\n• Completed: **${done}**\n\nDetails **My Projects** aur **Review Work** tabs me dekhein.`
            : `📊 **Your Business Projects Overview:**\n• Open: **${open}**\n• In Progress: **${active}**\n• Pending Review: **${review}**\n• Completed: **${done}**\n\nCheck **My Projects** and **Review Work** for full details.`;
        }
        if (activeProjects.length > 0 || submittedProjects.length > 0) {
          const list = [...activeProjects, ...submittedProjects]
            .slice(0, 4)
            .map(p => `• **${p.title}** — ${formatINR(p.budget)} (${(p.status || 'in_progress').replace('_', ' ').toUpperCase()})`)
            .join('\n');
          return hi
            ? `📊 **Aapke Current Projects:**\n${list}\n\nCompleted: **${completedProjects.length}** | Details **My Projects** tab me dekhein.`
            : `📊 **Your Current Projects:**\n${list}\n\nCompleted: **${completedProjects.length}** | Open **My Projects** for full details.`;
        }
        return hi
          ? `📊 Abhi aapka koi active project nahi hai (Completed: **${completedProjects.length}**).\n\nNaye gigs accept karne ke liye **Dashboard** ya **My Projects** tab check karein!`
          : `📊 You don't have any active milestones right now (Completed: **${completedProjects.length}**).\n\nVisit the **Dashboard** or **My Projects** tab to accept open matching gigs!`;
      },
    },
    {
      id: 'deadline',
      phrases: [
        ['deadline', 10], ['due date', 10], ['last date', 10], ['extension', 8],
        ['how long', 6], ['delivery time', 9], ['delivery', 6], ['kab dena', 9], ['kab tak', 8],
      ],
      reply: () => {
        const firstActive = activeProjects[0];
        const extra = firstActive?.deadline
          ? (hi ? `\n• Aapke active project **${firstActive.title}** ki deadline: **${firstActive.deadline}**` : `\n• Your active project **${firstActive.title}** deadline: **${firstActive.deadline}**`)
          : '';
        return hi
          ? `📅 Project deadlines milestone agreement ke hisaab se hoti hain (generally **1 day se 1 month**).${extra}\n\nTime par **My Projects → Submit Work** se submit karein. Extension chahiye to client ko clearly reason aur new ETA likhkar bhejein.`
          : `📅 Deadlines follow each milestone agreement (typically **1 day to 1 month**).${extra}\n\nSubmit before the due date via **My Projects → Submit Work**. If you need an extension, share a clear reason and updated ETA with the client.`;
      },
    },
    {
      id: 'get_work',
      phrases: [
        ['get project', 10], ['get work', 10], ['find work', 10], ['how to earn', 9],
        ['kaise milega project', 10], ['project kaise', 10], ['kaam kaise', 10],
        ['when will i get hired', 10], ['get hired', 9], ['hired', 6], ['gig', 4], ['matching', 6],
      ],
      reply: () => hi
        ? `🎯 **Projects Jaldi Kaise Milein:**\n1. Apna **Skill Quiz Score** high rakhein (4–5/5 verified badges priority pe dikhte hain).\n2. **Portfolio** tab me apna best sample work add karein (abhi: **${portfolioCount}** items).\n3. **Settings** me apni bio aur UPI ID complete rakhein.\n4. **Dashboard** me live matching gigs regularly check karke accept karein!\n\nOptional: **Pro Plan (₹499/mo)** se Priority Listing + Unlimited Bids milte hain.`
        : `🎯 **How to Get Hired Faster:**\n1. Keep your **Skill Quiz Score** strong (4–5/5 verified badges rank higher).\n2. Add strong samples in your **Portfolio** tab (currently: **${portfolioCount}** items).\n3. Complete your bio, skills, and UPI ID in **Settings**.\n4. Check **Dashboard** regularly for open matching gigs and accept quickly!\n\nOptional: **Pro Plan (₹499/mo)** unlocks Priority Listing & Unlimited Bids.`,
    },
    {
      id: 'post_project',
      phrases: [
        ['post project', 10], ['post a project', 10], ['create project', 10], ['hire student', 10],
        ['hire talent', 9], ['find talent', 9], ['how to hire', 10], ['project post', 10],
      ],
      reply: () => hi
        ? `📝 **Project Post Kaise Karein (Businesses):**\n1. Business Dashboard me **Post a Project** tab kholein.\n2. Title, required skill, budget (₹) aur clear description bharein.\n3. Submit karein — verified matching students ko aapka gig turant dikhega!`
        : `📝 **How to Post a Project (Businesses):**\n1. Open **Post a Project** in the Business Dashboard.\n2. Fill in the title, required skill, budget (₹), and clear scope.\n3. Submit — skill-verified students matching your need will see it instantly!`,
    },
    {
      id: 'certificate_invoice',
      phrases: [
        ['certificate', 10], ['cert', 8], ['invoice', 10], ['receipt', 10], ['bill', 6],
        ['download receipt', 10], ['milestone certificate', 10],
      ],
      reply: () => hi
        ? `🧾 **Certificate & Invoice:**\n• **Invoice / Receipt:** **Earnings** ya **My Projects** tab me kisi bhi completed gig ke saamne **Invoice / receipt** button click karein.\n• **Milestone Certificate:** **Badges** tab me milestones unlock hote hi certificate download kar sakte hain!`
        : `🧾 **Certificates & Invoices:**\n• **Invoices / Receipts:** Open **Earnings** or **My Projects** and click **Invoice / receipt** on any completed gig.\n• **Milestone Certificates:** Unlocked automatically as you hit project/earnings milestones inside the **Badges** tab!`,
    },
    {
      id: 'revision_dispute',
      phrases: [
        ['revision', 9], ['bad work', 10], ['dispute', 10], ['complaint', 9], ['refund', 9],
        ['not good', 7], ['redo', 8], ['modify', 7], ['change work', 8], ['quality', 6],
      ],
      reply: () => hi
        ? `✏️ **Revision, Dispute & Refund Policy:**\n• Agar kaam me changes chahiye, to **revision** request ki ja sakti hai (24 ghante me review hota hai).\n• Quality unsatisfactory ho to **48 hours** ke andar dispute raise karein — support team (**support@skillnux.in**) revision ya refund arrange karegi.`
        : `✏️ **Revisions, Disputes & Refunds:**\n• Revisions can be requested directly on a submission and are reviewed within 24 hours.\n• If work quality is unsatisfactory, raise a dispute within **48 hours** via **support@skillnux.in** and our team will arrange a revision or refund.`,
    },
    {
      id: 'cancel_project',
      phrases: [
        ['cancel project', 10], ['stop project', 10], ['delete project', 10], ['cancel', 7],
      ],
      reply: () => hi
        ? `🛑 **Project Cancel Policy:**\nKaam start hone se pehle project cancel kiya ja sakta hai. Full refund **5–7 business days** me process hota hai. Help ke liye **support@skillnux.in** par email karein.`
        : `🛑 **Project Cancellation Policy:**\nProjects can be cancelled before work starts for a **full refund within 5–7 business days**. Email **support@skillnux.in** with your project title if you need assistance.`,
    },
    {
      id: 'register_free',
      phrases: [
        ['how to register', 10], ['sign up', 9], ['signup', 9], ['create account', 10],
        ['join', 5], ['is it free', 10], ['free to join', 10], ['registration', 8], ['register', 7],
      ],
      reply: () => hi
        ? `✅ **SkillNux Join Kaise Karein:**\n• Students ke liye join karna **100% FREE** hai!\n• Steps: **Join** click karein → apni details & UPI ID bharein → skill select karein → 5 MCQ skill quiz dein → verified badge ke saath start karein!`
        : `✅ **How to Join SkillNux:**\n• Joining as a student is **100% FREE**!\n• Steps: Click **Join** → fill basic details & UPI ID → pick your skill → take the 5-MCQ quiz → get your verified badge and dashboard access!`,
    },
    {
      id: 'profile_portfolio',
      phrases: [
        ['edit profile', 10], ['update profile', 10], ['update upi', 10], ['change upi', 10],
        ['portfolio', 8], ['add work', 9], ['profile', 4],
      ],
      reply: () => hi
        ? `👤 **Profile & Portfolio Update:**\n• **Profile / UPI / College update:** Sidebar → **Settings** tab.\n• **Portfolio samples add:** Sidebar → **Portfolio** tab → **+ Add Work** (abhi aapke portfolio me **${portfolioCount}** items hain).`
        : `👤 **Updating Profile & Portfolio:**\n• **Profile / UPI / College:** Go to **Settings** in the sidebar.\n• **Portfolio Samples:** Go to **Portfolio** → **+ Add Work** (you currently have **${portfolioCount}** items).`,
    },
    {
      id: 'referral',
      phrases: [
        ['refer', 8], ['referral', 10], ['invite', 7], ['share link', 7], ['bonus', 6],
      ],
      reply: () => hi
        ? `🎁 **Aapka Referral Code:** \`${user.refer_code || 'Dashboard me check karein'}\`\nIsse apne college friends ke saath share karein taaki woh SkillNux join kar sakein!`
        : `🎁 **Your Referral Code:** \`${user.refer_code || 'Check your Dashboard'}\`\nShare it with classmates so they can join SkillNux and earn with their skills!`,
    },
    {
      id: 'about_safety',
      phrases: [
        ['what is skillnux', 12], ['about skillnux', 12], ['is skillnux safe', 12],
        ['safe', 6], ['secure', 6], ['trust', 6], ['scam', 8], ['fake', 7], ['legit', 8],
        ['verified', 6], ['across india', 8], ['where available', 9], ['location', 5], ['cities', 5],
      ],
      reply: () => hi
        ? `🛡️ **SkillNux ke Baare Me:**\nSkillNux India ka student skill marketplace hai jo talented college students ko businesses se connect karta hai.\n• **All India available** (kisi bhi city/college se join karein).\n• **Verified students** (har student skill quiz pass karta hai).\n• **Safe escrow payments** via Razorpay + UPI.`
        : `🛡️ **About SkillNux:**\nSkillNux is India's student skill marketplace connecting talented college students with businesses.\n• **Available across India** — join from any city or college.\n• **Verified talent** — every student passes a skill quiz.\n• **Safe escrow payments** protected by Razorpay + UPI.`,
    },
    {
      id: 'review_rating',
      phrases: [
        ['review', 7], ['feedback', 7], ['rating', 8], ['star', 5], ['favourite', 7], ['favorite', 7], ['rehire', 9],
      ],
      reply: () => role === 'business'
        ? (hi ? `⭐ Aap **Review Work** tab se submissions approve karke 1–5 star rating de sakte hain, aur pasand ke students ko **Favourites** me save karke kabhi bhi rehire kar sakte hain.` : `⭐ Approve submissions and leave a 1–5 star rating in **Review Work**. Save top talent in **Favourites** to rehire them anytime!`)
        : (hi ? `⭐ Jab business aapka submitted work approve karta hai, tab aapko **rating & review** milta hai jo aapki profile visibility aur leaderboard rank badhata hai!` : `⭐ Once a business approves your submission, you receive a **rating & review** that boosts your profile visibility and leaderboard rank!`),
    },
    {
      id: 'whatsapp_contact',
      phrases: [
        ['whatsapp', 10], ['whatshapp', 10], ['whatsap', 10], ['whtsapp', 10],
        ['watsapp', 10], ['whastapp', 10], ['wa number', 10], ['helpline', 9],
        ['phone number', 9], ['call number', 9], ['number', 4],
      ],
      reply: () => hi
        ? `📲 **SkillNux WhatsApp Helpline:**\n• Number: **+91 88922 41108**\n• Direct Chat: https://wa.me/918892241108\n• Email: **support@skillnux.in**\n\nMilestone updates aur escrow confirmations WhatsApp par bhi milte hain!`
        : `📲 **SkillNux WhatsApp Helpline:**\n• Number: **+91 88922 41108**\n• Direct Chat: https://wa.me/918892241108\n• Email: **support@skillnux.in**\n\nYou also receive milestone updates and escrow confirmations on WhatsApp!`,
    },
    {
      id: 'support_contact',
      phrases: [
        ['support', 8], ['contact', 8], ['customer care', 9], ['email', 6], ['whatsapp', 7],
        ['error', 6], ['bug', 7], ['not working', 8], ['nahi chal raha', 9], ['problem', 6], ['issue', 6],
        ['help', 4], ['stuck', 5],
      ],
      reply: () => hi
        ? `🛠️ **SkillNux Support:**\n• WhatsApp Helpline: **+91 88922 41108**\n• Email: **support@skillnux.in**\n• Koi error ya issue aa raha hai to yahan exact message/step batao — main turant sahi solution dunga!`
        : `🛠️ **SkillNux Support:**\n• WhatsApp Helpline: **+91 88922 41108**\n• Email: **support@skillnux.in**\n• If you're facing an error, describe what happened and I'll guide you step by step!`,
    },
    {
      id: 'account_details',
      phrases: [
        ['my name', 12], ['mera naam', 12], ['my email', 12], ['mera email', 12],
        ['my college', 12], ['mera college', 12], ['my course', 12], ['my upi', 12],
        ['mera upi', 12], ['account details', 11], ['my details', 11], ['my info', 10],
        ['who am i', 11], ['main kaun', 11],
      ],
      reply: () => {
        if (role === 'student') {
          return hi
            ? `👤 **Aapki Account Details:**\n• Name: **${user.name || 'Not set'}**\n• Email: **${user.email || 'Not set'}**\n• College: **${user.college || 'Not set'}**\n• Course: **${user.course || 'Not set'}**\n• Primary Skill: **${user.skill || 'Not set'}**\n• Quiz Score: **${user.score ?? 0}/5** (${user.level || 'Beginner'})\n• UPI ID: **${user.upi_id || 'Not set'}**\n• Referral Code: \`${user.refer_code || 'N/A'}\``
            : `👤 **Your Account Details:**\n• Name: **${user.name || 'Not set'}**\n• Email: **${user.email || 'Not set'}**\n• College: **${user.college || 'Not set'}**\n• Course: **${user.course || 'Not set'}**\n• Primary Skill: **${user.skill || 'Not set'}**\n• Quiz Score: **${user.score ?? 0}/5** (${user.level || 'Beginner'})\n• UPI ID: **${user.upi_id || 'Not set'}**\n• Referral Code: \`${user.refer_code || 'N/A'}\``;
        }
        if (role === 'business') {
          return `🏢 **Your Business Account:**\n• Business: **${user.business_name || 'Not set'}**\n• Owner: **${user.owner_name || user.name || 'Not set'}**\n• Type: **${user.business_type || 'Not set'}**\n• City: **${user.city || 'Not set'}**\n• Email: **${user.email || 'Not set'}**`;
        }
        return hi
          ? `👤 Apni account details dekhne ke liye pehle **Login** karein (Student ya Business portal).`
          : `👤 Please **Login** to your Student or Business portal to view your account details.`;
      },
    },
    {
      id: 'payment_failed',
      phrases: [
        ['payment failed', 12], ['payment stuck', 12], ['upi failed', 12], ['not received', 11],
        ['paise nahi aaye', 13], ['paisa nahi aaya', 13], ['transaction failed', 12],
        ['failed to pay', 11], ['razorpay error', 12], ['test card', 10],
      ],
      reply: () => hi
        ? `⚠️ **Payment Issue Help:**\n1. Check karein ki **Settings** me sahi **UPI ID** saved hai.\n2. Agar payment fail/deduct hua hai, 5–7 business days me auto-refund ho jata hai.\n3. Razorpay **test mode** me payment test karne ke liye test UPI/card details Razorpay modal me di hoti hain.\n4. Pending payout ya failed txn ke liye project title ke saath contact karein:\n   • WhatsApp: **+91 88922 41108**\n   • Email: **support@skillnux.in**`
        : `⚠️ **Payment Troubleshooting:**\n1. Verify your **UPI ID** is saved correctly in **Settings**.\n2. If money was deducted on a failed transaction, Razorpay/your bank auto-refunds within **5–7 business days**.\n3. For pending payouts or stuck transactions, share your project title and payment ID with:\n   • WhatsApp: **+91 88922 41108**\n   • Email: **support@skillnux.in**`,
    },
    {
      id: 'privacy_terms',
      phrases: [
        ['privacy', 10], ['terms', 10], ['conditions', 9], ['policy', 8],
        ['data safe', 11], ['upi safe', 11], ['personal data', 10],
      ],
      reply: () => hi
        ? `🔒 **Privacy & Data Safety:**\n• SkillNux aapka naam, email, WhatsApp, college aur UPI ID securely store karta hai.\n• **UPI ID sirf approved payouts bhejne** ke liye use hoti hai.\n• Payments **Razorpay (256-bit SSL)** se protected hain.`
        : `🔒 **Privacy & Data Safety:**\n• SkillNux securely stores your name, email, WhatsApp, college, and UPI ID.\n• Your **UPI ID is used strictly for releasing approved earnings**.\n• All payments are protected by **Razorpay (256-bit SSL encryption)**.`,
    },
    {
      id: 'delete_account',
      phrases: [
        ['delete account', 12], ['remove account', 12], ['deactivate', 11],
        ['close account', 11], ['account band', 12], ['account delete', 12],
      ],
      reply: () => hi
        ? `🗑️ **Account Delete / Deactivate:**\nAccount delete karne ke liye apne registered email se **support@skillnux.in** par email bhejein (ya WhatsApp **+91 88922 41108** par message karein). Pending escrow payouts pehle clear kiye jayenge.`
        : `🗑️ **Delete / Deactivate Account:**\nSend a request from your registered email to **support@skillnux.in** (or WhatsApp **+91 88922 41108**). Any pending escrow payouts will be settled first.`,
    },
    {
      id: 'proposal_tips',
      phrases: [
        ['proposal', 10], ['pitch', 9], ['cover letter', 10], ['bio', 8],
        ['how to talk to client', 12], ['client ko kya bolu', 12], ['how to get first client', 12],
      ],
      reply: () => hi
        ? `✍️ **Winning Client Pitch Formula:**\n1. Client ke project ka exact goal summarize karein (1 line).\n2. Apna relevant experience / **Portfolio** sample link share karein.\n3. Clear **delivery time** aur **price** batayein.\n4. Ending: *"Ready to start immediately — shall I share a quick draft/plan?"*`
        : `✍️ **Winning Client Pitch Formula:**\n1. Restate the client's goal in 1 crisp line.\n2. Share 1–2 relevant **Portfolio** samples.\n3. State your exact **delivery timeline** and clear deliverables.\n4. End with: *"Ready to start right away — would you like a quick draft/plan?"*`,
    },
    {
      id: 'category_skills',
      phrases: [
        ['digital marketing skills', 12], ['design skills', 12], ['creative skills', 11],
        ['tech skills', 12], ['development skills', 11], ['business skills', 12],
        ['finance skills', 11], ['ai skills', 12], ['automation skills', 11],
      ],
      reply: () => {
        let cat = 'Tech & Development';
        if (/marketing/.test(q)) cat = 'Digital Marketing';
        else if (/design|creative/.test(q)) cat = 'Design & Creative';
        else if (/business|finance/.test(q)) cat = 'Business & Finance';
        else if (/\bai\b|automation/.test(q)) cat = 'AI & Automation';
        const list = SKILLS_BY_CATEGORY[cat] || [];
        return `🎯 **${cat} (${list.length} skills):**\n${list.map((s) => `• ${s}`).join('\n')}`;
      },
    },
    {
      id: 'definitions',
      phrases: [
        ['what is html', 12], ['what is css', 12], ['what is javascript', 12], ['what is react', 12],
        ['what is seo', 12], ['what is ui/ux', 12], ['what is ux', 11], ['what is api', 12],
        ['what is ai', 12], ['what is upi', 12], ['what is gst', 12], ['what is freelancing', 12],
        ['what is figma', 12], ['what is canva', 12], ['html kya', 12], ['css kya', 12],
        ['seo kya', 12], ['api kya', 12], ['upi kya', 12], ['ai kya', 12], ['freelancing kya', 12],
        ['gst kya', 12], ['figma kya', 12], ['canva kya', 12], ['react kya', 12],
      ],
      reply: () => {
        if (/\bhtml\b/.test(q)) return '🌐 **HTML (HyperText Markup Language):** Web pages ka structure banane ke liye standard language (headings, text, links, images, forms).';
        if (/\bcss\b/.test(q)) return '🎨 **CSS (Cascading Style Sheets):** Websites ko style dene ke liye language — colors, fonts, spacing, responsive layouts & animations.';
        if (/javascript/.test(q)) return '⚡ **JavaScript:** Programming language jo web pages ko interactive aur dynamic banati hai (buttons, forms, APIs, games, web apps).';
        if (/react/.test(q)) return '⚛️ **React:** Meta ki popular JavaScript library jo fast, reusable component-based web apps banane ke liye use hoti hai (SkillNux bhi React + Vite par bana hai!).';
        if (/\bseo\b/.test(q)) return '📈 **SEO (Search Engine Optimization):** Website ko Google search me top par rank karane ki technique (keywords, content quality, speed, backlinks, meta tags).';
        if (/ui\/ux|\bux\b/.test(q)) return '🎯 **UI/UX Design:** **UI** = app/website ka visual look (buttons, colors, layout). **UX** = user experience (kitna easy aur smooth use karna hai).';
        if (/\bapi\b/.test(q)) return '🔌 **API (Application Programming Interface):** Do software systems ke beech data exchange karne ka bridge (e.g., SkillNux Razorpay ya Gemini API se connect hota hai).';
        if (/\bai\b/.test(q)) return '🤖 **AI (Artificial Intelligence):** Machines/software jo human-like kaam karte hain — jaise questions samajhna, text/images generate karna, aur patterns analyze karna.';
        if (/\bupi\b/.test(q)) return '💳 **UPI (Unified Payments Interface):** India ka instant bank-to-bank payment system (PhonePe, GPay, Paytm, BHIM) — SkillNux payouts seedha aapke UPI ID par aate hain.';
        if (/\bgst\b/.test(q)) return '🧾 **GST (Goods & Services Tax):** India me goods aur services par lagne wala indirect tax. Businesses registration me optional GST number add kar sakte hain.';
        if (/figma/.test(q)) return '🎨 **Figma:** Browser-based collaborative tool for UI/UX design, wireframing, and clickable prototypes.';
        if (/canva/.test(q)) return '🖌️ **Canva:** Easy drag-and-drop graphic design platform for posters, thumbnails, reels covers, presentations, and social media posts.';
        return '💼 **Freelancing:** Independently projects/skills sell karke clients se online paise kamana (full-time job ke bina). SkillNux students ko India ke businesses se connect karta hai!';
      },
    },
    {
      id: 'skill_tips',
      phrases: [
        ['video editing', 9], ['premiere', 7], ['capcut', 7], ['after effects', 7],
        ['web development', 9], ['react', 7], ['html', 7], ['css', 7], ['javascript', 7],
        ['seo', 8], ['ui/ux', 8], ['figma tips', 9], ['canva', 7], ['portfolio tips', 9],
        ['freelancing tips', 10], ['client', 4],
      ],
      reply: () => {
        if (/video editing|premiere|capcut|after effects/i.test(q)) {
          return `🎬 **Video Editing Quick Tips (SkillNux Pro):**\n• Keep cuts tight (hook viewers in the first 3 seconds).\n• Use clean audio levels (-6dB to -12dB voice, -22dB music).\n• Always export 1080p/4K H.264 with a matching aspect ratio (9:16 for Reels, 16:9 for YouTube).\n• Deliver via Google Drive link with view/download access turned ON.`;
        }
        if (/web development|react|html|css|javascript/i.test(q)) {
          return `💻 **Web Dev Quick Tips:**\n• Make layouts mobile-responsive first (test at 375px & 1440px).\n• Deploy previews on Vercel/Netlify so clients can test live links.\n• Push clean code to GitHub and include a short README in your submission.`;
        }
        if (/seo/i.test(q)) {
          return `📈 **SEO Quick Tips:**\n• Focus on unique `<title>` tags, meta descriptions, and one `<h1>` per page.\n• Target long-tail keywords with clear search intent.\n• Compress images, fix broken links, and monitor indexing in Google Search Console.`;
        }
        return `💡 **Freelancing Success Tips:**\n• Respond to clients clearly with scope + delivery time.\n• Share a watermarked preview or staging link before final handoff if needed.\n• Always include organized files/links and short notes when clicking **Submit Work**.`;
      },
    },
    {
      id: 'identity',
      phrases: [
        ['who are you', 10], ['what are you', 10], ['tum kaun', 10], ['aap kaun', 10],
        ['are you ai', 10], ['are you bot', 10], ['your name', 9], ['tumhara naam', 9],
      ],
      reply: () => hi
        ? `🤖 Main **SkillNux AI Assistant** hoon! Main aapke SkillNux account, payments, projects, escrow, commissions, quiz scores, plans, password reset aur basic math/skill tips ke exact jawab de sakta hoon.`
        : `🤖 I'm the **SkillNux AI Assistant**! I can give accurate answers about your SkillNux account, payments, escrow, commission (85/15), projects, quiz scores, Pro plans, password reset, calculations, and freelancing tips.`,
    },
    {
      id: 'greeting',
      phrases: [
        ['hello', 6], ['hi', 6], ['hii', 6], ['hey', 6], ['namaste', 7],
        ['good morning', 8], ['good afternoon', 8], ['good evening', 8],
        ['kaise ho', 8], ['how are you', 8], ['sup', 5], ['wassup', 5],
      ],
      reply: () => hi
        ? `👋 Hey **${firstName}**! Main bilkul badhiya hoon. Batao kya help karoon? (Payments, projects, submission, rank, commission, plans ya kuch bhi pooch sakte ho!)`
        : `👋 Hey **${firstName}**! Great to see you. How can I help you today? Ask about your payments, projects, submission steps, rank, commission, Pro plans, or anything else!`,
    },
    {
      id: 'thanks',
      phrases: [
        ['thank you', 9], ['thanks', 8], ['thank', 6], ['shukriya', 9], ['dhanyawad', 9],
        ['awesome', 5], ['great', 4], ['nice', 4], ['ok', 3], ['okay', 3], ['bye', 6], ['alvida', 7],
      ],
      reply: () => hi
        ? `🙏 You're welcome, **${firstName}**! Koi aur sawaal ho to kabhi bhi pooch lena. Best of luck! 💪`
        : `🙏 You're very welcome, **${firstName}**! Feel free to ask anytime you need help. Best of luck! 💪`,
    },
  ];

  let best = null;
  let bestScore = 0;
  for (const intent of intents) {
    const sc = countScore(q, intent.phrases);
    if (sc > bestScore) {
      bestScore = sc;
      best = intent;
    }
  }

  if (best && bestScore >= 3) {
    return best.reply();
  }

  // Honest, helpful fallback (never fakes a human promise)
  return hi
    ? `🤔 Is specific sawaal ka exact answer mere offline SkillNux database me nahi mila. Aap yeh topics pooch sakte hain:\n• **Payments / Escrow / UPI** & payout calculator (e.g. *"2000 me kitna milega?"*)\n• **My Projects / Status / Submit Work / Deadlines**\n• **Skill Score / Quiz Retake / Badges / Rank**\n• **Pro Plans (₹199 / ₹499 / ₹999)** & **15% Commission**\n• **Forgot Password / Profile / Portfolio / Refunds**\n• Support: **support@skillnux.in**`
    : `🤔 I don't have an exact verified answer for that in offline mode yet. Here's what I can answer accurately right now:\n• **Payments / Escrow / UPI** & payout math (e.g. *"how much on ₹2000?"*)\n• **My Projects / Status / Submit Work / Deadlines**\n• **Skill Score / Quiz Retake / Badges / Rank**\n• **Pro Plans (₹199 / ₹499 / ₹999)** & **15% Commission**\n• **Forgot Password / Profile / Portfolio / Refunds**\n• Or email **support@skillnux.in** for direct assistance.`;
}

export async function getSkillNuxAIReply({ message, history = [], role = 'visitor', context = {} }) {
  // 1. Try real backend AI endpoint (/api/chat on Vercel) if available
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const resp = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, history, role, context }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (resp.ok) {
      const data = await resp.json();
      if (data?.reply && typeof data.reply === 'string') {
        return { text: data.reply.trim(), source: data.provider || 'ai' };
      }
    }
  } catch {
    // Gracefully fall back to local SkillNux AI engine (e.g., localhost without serverless API or offline)
  }

  // 2. Smart local context-aware engine
  return {
    text: getLocalSkillNuxReply({ message, role, context }),
    source: 'local',
  };
}
