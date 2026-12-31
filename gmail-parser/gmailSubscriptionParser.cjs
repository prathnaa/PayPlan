/*
 * ============================================================================
 *  DECIVIO - Gmail Subscription Parser
 * ============================================================================
 *  What this file does (in simple words):
 *
 *   1. Tells Gmail WHICH emails to fetch (skips Promotions / Social tabs).
 *   2. Reads a Gmail message and turns it into plain text.
 *   3. Throws away marketing / promotional / newsletter / OTP / shipping emails.
 *   4. Decides what kind of email it is:
 *        payment_receipt, subscription_confirmation, renewal_notice,
 *        trial_ending, payment_failed, cancellation, refund
 *   5. Finds: service name, amount + currency, billing cycle,
 *             billing date, next payment date, renewal date.
 *   6. Gives every email a confidence score (0-100) and a verification status.
 *   7. Merges many emails from the same service into ONE subscription
 *      (no duplicates) and estimates the next payment if the email didn't say.
 *   8. scanGmailForSubscriptions() does the whole scan in one call:
 *      search Gmail -> download emails -> steps 2-7 -> one clean list.
 *
 *  It only READS Gmail, never touches the database, and needs NO new npm
 *  packages. Your existing /api/gmail/scan route calls it.
 *
 *  The file ends in ".cjs" on purpose: it works whether your backend uses
 *  `import ... from` or `require(...)`.
 * ============================================================================
 */

'use strict';

/* ---------------------------------------------------------------------------
 * 1. GMAIL SEARCH QUERY
 *    Gmail itself filters out most marketing before we even download it.
 * ------------------------------------------------------------------------- */
const GMAIL_SEARCH_QUERY = [
  'newer_than:1y',
  '-in:spam',
  '-in:trash',
  '-category:promotions',
  '-category:social',
  '-category:forums',
  '{subject:receipt subject:invoice subject:payment subject:subscription subject:renewal ' +
    'subject:renew subject:billing subject:charged subject:membership subject:trial ' +
    'subject:debited subject:autopay subject:mandate ' +
    '"your subscription" "next billing date" "next payment" "payment received" ' +
    '"amount paid" "has been debited" "auto-renew" "renews on" "will renew"}',
].join(' ');

/* ---------------------------------------------------------------------------
 * 2. KNOWN SERVICES
 *    Used to give clean names ("Netflix" instead of "info@mailer.netflix.com")
 *    and to group emails from the same service together.
 * ------------------------------------------------------------------------- */
const KNOWN_SERVICES = [
  // Entertainment & music
  { name: 'Netflix', category: 'Entertainment', pattern: /netflix/i },
  { name: 'YouTube Premium', category: 'Entertainment', pattern: /youtube\s*(premium|music)|youtube\.com/i },
  { name: 'Amazon Prime', category: 'Entertainment', pattern: /amazon\s*prime|prime\s*(video|membership)|primevideo/i },
  { name: 'JioHotstar', category: 'Entertainment', pattern: /hotstar|disney\s*\+|disneyplus|jio\s*cinema/i },
  { name: 'SonyLIV', category: 'Entertainment', pattern: /sony\s*liv/i },
  { name: 'ZEE5', category: 'Entertainment', pattern: /zee5/i },
  { name: 'Apple TV+', category: 'Entertainment', pattern: /apple\s*tv/i },
  { name: 'Crunchyroll', category: 'Entertainment', pattern: /crunchyroll/i },
  { name: 'Spotify', category: 'Music', pattern: /spotify/i },
  { name: 'Apple Music', category: 'Music', pattern: /apple\s*music/i },
  { name: 'JioSaavn', category: 'Music', pattern: /jiosaavn|saavn/i },
  { name: 'Audible', category: 'Books & Reading', pattern: /audible/i },
  { name: 'Kindle Unlimited', category: 'Books & Reading', pattern: /kindle\s*unlimited/i },
  { name: 'Medium', category: 'Books & Reading', pattern: /medium\.com/i },
  { name: 'Times Prime', category: 'Lifestyle', pattern: /times\s*prime/i },

  // Cloud, productivity & software
  { name: 'iCloud+', category: 'Cloud Storage', pattern: /icloud/i },
  { name: 'Google One', category: 'Cloud Storage', pattern: /google\s*one/i },
  { name: 'Dropbox', category: 'Cloud Storage', pattern: /dropbox/i },
  { name: 'Google Workspace', category: 'Productivity', pattern: /google\s*workspace|g\s*suite/i },
  { name: 'Microsoft 365', category: 'Productivity', pattern: /microsoft\s*365|office\s*365|microsoft365/i },
  { name: 'Notion', category: 'Productivity', pattern: /notion\.so|makenotion|\bnotion\b/i },
  { name: 'Slack', category: 'Productivity', pattern: /slack/i },
  { name: 'Zoom', category: 'Productivity', pattern: /zoom\.us|\bzoom\b/i },
  { name: 'Grammarly', category: 'Productivity', pattern: /grammarly/i },
  { name: 'Evernote', category: 'Productivity', pattern: /evernote/i },
  { name: 'Todoist', category: 'Productivity', pattern: /todoist/i },
  { name: 'Zoho', category: 'Productivity', pattern: /zoho/i },
  { name: 'LinkedIn Premium', category: 'Productivity', pattern: /linkedin/i },
  { name: 'Adobe', category: 'Design', pattern: /adobe/i },
  { name: 'Canva', category: 'Design', pattern: /canva/i },
  { name: 'Figma', category: 'Design', pattern: /figma/i },

  // AI tools
  { name: 'ChatGPT', category: 'AI Tools', pattern: /openai|chatgpt/i },
  { name: 'Claude', category: 'AI Tools', pattern: /anthropic|claude\.ai|claude\s*(pro|max)/i },
  { name: 'Perplexity', category: 'AI Tools', pattern: /perplexity/i },
  { name: 'Midjourney', category: 'AI Tools', pattern: /midjourney/i },
  { name: 'Cursor', category: 'AI Tools', pattern: /cursor\.(com|sh)|anysphere/i },

  // Developer & hosting
  { name: 'GitHub', category: 'Developer Tools', pattern: /github/i },
  { name: 'AWS', category: 'Developer Tools', pattern: /amazon\s*web\s*services|\baws\b/i },
  { name: 'Google Cloud', category: 'Developer Tools', pattern: /google\s*cloud/i },
  { name: 'DigitalOcean', category: 'Developer Tools', pattern: /digitalocean/i },
  { name: 'Vercel', category: 'Developer Tools', pattern: /vercel/i },
  { name: 'Netlify', category: 'Developer Tools', pattern: /netlify/i },
  { name: 'Hostinger', category: 'Developer Tools', pattern: /hostinger/i },
  { name: 'GoDaddy', category: 'Developer Tools', pattern: /godaddy/i },
  { name: 'Namecheap', category: 'Developer Tools', pattern: /namecheap/i },

  // Learning, health, food, dating, gaming
  { name: 'Duolingo', category: 'Education', pattern: /duolingo/i },
  { name: 'Coursera', category: 'Education', pattern: /coursera/i },
  { name: 'Unacademy', category: 'Education', pattern: /unacademy/i },
  { name: 'Cult.fit', category: 'Health & Fitness', pattern: /cult\.?fit|cultfit/i },
  { name: 'Headspace', category: 'Health & Fitness', pattern: /headspace/i },
  { name: 'Strava', category: 'Health & Fitness', pattern: /strava/i },
  { name: 'Swiggy One', category: 'Food & Delivery', pattern: /swiggy/i },
  { name: 'Zomato Gold', category: 'Food & Delivery', pattern: /zomato/i },
  { name: 'Tinder', category: 'Social & Dating', pattern: /tinder/i },
  { name: 'Bumble', category: 'Social & Dating', pattern: /bumble/i },
  { name: 'Discord Nitro', category: 'Social & Dating', pattern: /discord/i },
  { name: 'X Premium', category: 'Social & Dating', pattern: /x\s*premium|twitter\s*blue/i },
  { name: 'Xbox Game Pass', category: 'Gaming', pattern: /game\s*pass|xbox/i },
  { name: 'PlayStation Plus', category: 'Gaming', pattern: /playstation|ps\s*plus/i },

  // VPN & security
  { name: 'NordVPN', category: 'VPN & Security', pattern: /nordvpn|nord\s*security/i },
  { name: 'ExpressVPN', category: 'VPN & Security', pattern: /expressvpn/i },
  { name: 'Surfshark', category: 'VPN & Security', pattern: /surfshark/i },
  { name: '1Password', category: 'VPN & Security', pattern: /1password/i },

  // Telecom & internet
  { name: 'Jio', category: 'Telecom', pattern: /\bjio\b|jio\.com/i },
  { name: 'Airtel', category: 'Telecom', pattern: /airtel/i },
];

/*
 * "Middlemen" senders: the email comes from a bank, app store or payment
 * company, but the real service (e.g. Netflix) is written inside the email.
 */
const INTERMEDIARY_PATTERN = new RegExp(
  [
    'apple', 'itunes', 'app\\s*store', 'google\\s*play', 'googleplay', 'google\\s*pay', 'paypal',
    'razorpay', 'paytm', 'phonepe', 'cashfree', 'payu', 'bank', 'hdfc', 'icici', 'sbi', 'axis',
    'kotak', 'idfc', 'indusind', 'yes\\s*bank', 'federal', 'canara', '\\bpnb\\b', 'baroda',
    'american\\s*express', 'amex', 'citi', 'hsbc', 'chase', 'capital\\s*one', 'barclays',
  ].join('|'),
  'i'
);
const BANK_PATTERN = /bank|hdfc|icici|sbi|axis|kotak|idfc|indusind|federal|canara|\bpnb\b|baroda|american\s*express|amex|citi|hsbc|chase|capital\s*one|barclays/i;

/* ---------------------------------------------------------------------------
 * 3. WORD LISTS USED FOR DECISIONS
 * ------------------------------------------------------------------------- */
const TYPE_RULES = {
  payment_failed: /payment\s+(failed|declined|unsuccessful|was\s+(not\s+successful|unsuccessful|declined))|payment\s+did\s*n['’]?o?t\s+go\s+through|problem\s+processing\s+your\s+payment|card\s+(was\s+)?declined|(could\s*n['’]?o?t|unable\s+to|failed\s+to)\s+(process|charge|collect|renew)|update\s+your\s+(payment|billing|card)\s+(method|details|information)|payment\s+issue|problem\s+with\s+your\s+payment/i,
  cancellation: /(subscription|membership|plan)\s+(has\s+been\s+|was\s+|is\s+)?(cancel?led|terminated|expired|ended)|trial\s+has\s+(ended|expired)|downgraded\s+to\s+(our\s+|the\s+)?free|you['’]?ve\s+cancel?led|you\s+have\s+cancel?led|cancel?lation\s+(confirmed|confirmation|request|successful)|sorry\s+to\s+see\s+you\s+go/i,
  refund: /\brefund(ed|\s+(processed|initiated|issued|confirmation))\b|\brefund\s+of\b/i,
  trial_ending: /(free\s+)?trial\s+(ends|will\s+end|is\s+ending|expires|is\s+expiring|period\s+ends|ending\s+soon)|trial\s+ends\s+in|your\s+trial\s+has\s+started|start(ed)?\s+your\s+(free\s+)?trial/i,
  renewal_notice: /will\s+(automatically\s+|auto-?)?renew|renews\s+(on|in|soon|automatically)|upcoming\s+(renewal|payment|charge|bill)|renewal\s+(reminder|notice)|(about|going|set|scheduled|due)\s+to\s+(be\s+)?renew|auto-?renew(al)?\s+(is\s+)?(on|scheduled|reminder)|will\s+be\s+(charged|billed|debited)|payment\s+reminder|bill\s+(is\s+)?due/i,
  payment_receipt: /receipt|invoice|payment\s+(received|confirmation|confirmed|successful|success|complete)|thanks?\s+(you\s+)?for\s+your\s+(payment|purchase|order)|(you['’]?ve|you\s+have|we['’]?ve|we\s+have)\s+(been\s+)?(charged|billed)|amount\s+(paid|charged|debited)|(has\s+been|was|successfully)\s+(renewed|charged|debited|paid)|renewal\s+(successful|confirmed|receipt)|\bdebited\b|transaction\s+(successful|id)|tax\s+invoice|billing\s+statement|you\s+paid|payment\s+of|auto-?pay\s+(successful|executed)|mandate\s+(executed|debit)|recharge\s+(successful|done|of)|(payment|recharge|transaction)[^.\n]{0,30}\s(is|was|has\s+been)\s+successful/i,
  subscription_confirmation: /subscription\s+(is\s+)?(confirmed|activated|started|active|is\s+now\s+active)|welcome\s+to\s+[\w+.\- ]{0,30}(premium|plus|pro|prime|gold|one|membership|subscription)|you['’]?re\s+(now\s+)?(subscribed|a\s+(premium|plus|pro)\s+member)|you\s+are\s+(now\s+)?subscribed|membership\s+(is\s+)?(confirmed|activated|active)|your\s+(plan|membership|subscription)\s+(has\s+been\s+)?(activated|upgraded|confirmed|started)|successfully\s+subscribed|you['’]?ve\s+upgraded|(e-?mandate|auto-?pay|autopay)\s+(set\s*up|registered|activated|created)/i,
};

// Words that show money is paid again and again (= a subscription)
const RECURRING_WORDS = /subscription|subscribed|membership|\bplan\b|\brenew|recurring|auto-?pay|auto-?debit|auto-?renew|mandate|standing\s+instruction|billing\s+(period|cycle)|per\s+(month|year|week|annum)|monthly|annual|yearly|quarterly|weekly|\/\s?(mo|month|yr|year)\b|premium|\btrial\b/i;

// Emails that are clearly NOT subscriptions
const NOT_SUBSCRIPTION_WORDS = /\botp\b|one[\s-]time\s+password|verification\s+code|security\s+(alert|code)|sign[\s-]?in\s+(attempt|alert)|new\s+(sign|log)[\s-]?in|password\s+(reset|changed)|has\s+(been\s+)?shipped|out\s+for\s+delivery|has\s+been\s+delivered|track\s+(your\s+)?(order|package|shipment)|your\s+(ride|trip)\s+with|boarding\s+pass|e-?ticket|\bpnr\b|credit\s+card\s+statement|statement\s+is\s+(ready|generated)|\bemi\b|loan\s+(account|emi)/i;

// Free newsletters ("Thanks for subscribing to our newsletter") are not paid subscriptions
const NEWSLETTER_WORDS = /newsletter|mailing\s+list|daily\s+(email|digest|brief)|weekly\s+(email|digest|roundup)|you['’]?ll\s+(now\s+)?(receive|get)\s+(our\s+)?(emails|updates)/i;

// Marketing words in the SUBJECT line (strong signal)
const MARKETING_SUBJECT = /\d+\s?%\s?off|\bsale\b|\bdeals?\b|\boffers?\b|coupon|promo|limited[\s-]time|last\s+chance|flash\s+sale|exclusive|free\s+shipping|shop\s+now|buy\s+now|don['’]?t\s+miss|hurry|ends\s+(today|tonight|soon)|black\s+friday|cyber\s+monday|new\s+arrivals?|recommended\s+for\s+you|webinar|newsletter|digest|round-?up|upgrade\s+(now|today|to)|special\s+(price|offer)|you['’]?re\s+invited|introducing|what['’]?s\s+new|come\s+back|we\s+miss\s+you|giveaway|save\s+(up\s+to|\d|big)|\bget\s+\d+\s+months?\b|try\s+[\w+ ]{0,20}\s+(free|for\s+₹|for\s+\$)|discount|cashback\s+offer|unlock|claim\s+your/i;

// Marketing words in the BODY (weaker signal)
const MARKETING_BODY = /shop\s+now|buy\s+now|limited[\s-]time|use\s+code|promo\s+code|coupon\s+code|\d+\s?%\s?off|view\s+(this\s+email\s+)?in\s+(your\s+)?browser|you\s+are\s+receiving\s+this\s+(email|because)|marketing\s+(emails|communications)|upgrade\s+(now|today)|claim\s+(your|now)|offer\s+(ends|valid)/gi;

/* ---------------------------------------------------------------------------
 * 4. SMALL HELPERS
 * ------------------------------------------------------------------------- */
function decodeBase64Url(data) {
  if (!data) return '';
  const base64 = data.replace(/-/g, '+').replace(/_/g, '/');
  if (typeof Buffer !== 'undefined') return Buffer.from(base64, 'base64').toString('utf8');
  // In a web browser (the website version): same result without Node's Buffer
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder('utf-8').decode(bytes);
}

const NAMED_ENTITIES = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '’', lsquo: '‘',
  rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', euro: '€', pound: '£', yen: '¥',
  copy: '©', reg: '®', trade: '™', hellip: '…', bull: '•', middot: '·', zwnj: '', zwj: '',
};

function decodeEntities(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeFromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => safeFromCodePoint(parseInt(num, 10)))
    .replace(/&([a-z]+);/gi, (match, name) =>
      Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name.toLowerCase())
        ? NAMED_ENTITIES[name.toLowerCase()]
        : match
    );
}

function safeFromCodePoint(code) {
  try {
    return String.fromCodePoint(code);
  } catch {
    return ' ';
  }
}

function htmlToText(html) {
  if (!html) return '';
  const withoutTags = html
    .replace(/<(style|script|head|title)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table|section|article|header|footer|ul|ol)>/gi, '\n')
    .replace(/<\/(td|th)>/gi, '  ')
    .replace(/<[^>]+>/g, ' ');
  return cleanText(decodeEntities(withoutTags));
}

function cleanText(text) {
  return text
    .replace(/[\u200B-\u200D\uFEFF\u034F\u00AD]/g, '')
    .replace(/[ \t\u00A0\u2007\u202F]+/g, ' ')
    .replace(/ *\r?\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function getHeader(headers, name) {
  const found = (headers || []).find((h) => h.name && h.name.toLowerCase() === name.toLowerCase());
  return found ? found.value || '' : '';
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toISO(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function dateToISO(date) {
  return toISO(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function isoToDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function daysBetween(fromISO, toISOValue) {
  return Math.round((isoToDate(toISOValue) - isoToDate(fromISO)) / 86400000);
}

function addMonths(iso, months) {
  const d = isoToDate(iso);
  const day = d.getUTCDate();
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return dateToISO(target);
}

function addDays(iso, days) {
  const d = isoToDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return dateToISO(d);
}

function addBillingCycle(iso, cycle, times = 1) {
  if (cycle === 'Weekly') return addDays(iso, 7 * times);
  if (cycle === 'Monthly') return addMonths(iso, times);
  if (cycle === 'Quarterly') return addMonths(iso, 3 * times);
  if (cycle === 'Yearly') return addMonths(iso, 12 * times);
  return null;
}

function cycleFromGap(days) {
  if (days >= 5 && days <= 9) return 'Weekly';
  if (days >= 25 && days <= 35) return 'Monthly';
  if (days >= 80 && days <= 100) return 'Quarterly';
  if (days >= 350 && days <= 380) return 'Yearly';
  return 'Unknown';
}

function todayISO() {
  return dateToISO(new Date());
}

function capitalizeWords(text) {
  return text.replace(/\b([a-z])/g, (c) => c.toUpperCase());
}

function serviceKeyOf(name) {
  return (name || '')
    .toLowerCase()
    .replace(/\b(premium|plus|pro|subscription|membership|plan|india|inc|llc|ltd)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/* ---------------------------------------------------------------------------
 * 5. READ A GMAIL MESSAGE  (format: 'full' from gmail.users.messages.get)
 * ------------------------------------------------------------------------- */
function collectBodies(part, bodies) {
  if (!part) return;
  const mime = (part.mimeType || '').toLowerCase();
  const isAttachment = Boolean(part.filename);
  if (!isAttachment && part.body && part.body.data) {
    if (mime === 'text/plain') bodies.plain += '\n' + decodeBase64Url(part.body.data);
    if (mime === 'text/html') bodies.html += '\n' + decodeBase64Url(part.body.data);
  }
  (part.parts || []).forEach((child) => collectBodies(child, bodies));
}

function parseFromHeader(from) {
  const match = from.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  const email = (match ? match[2] : from).trim().toLowerCase();
  const name = (match ? match[1] : '').trim();
  const domain = email.includes('@') ? email.split('@')[1] : '';
  return { name, email, domain };
}

function readGmailMessage(message) {
  const payload = message.payload || {};
  const headers = payload.headers || [];
  const from = parseFromHeader(getHeader(headers, 'From'));

  const bodies = { plain: '', html: '' };
  collectBodies(payload, bodies);
  const plainText = cleanText(bodies.plain);
  const htmlText = htmlToText(bodies.html);
  let text = htmlText.length > plainText.length ? htmlText : plainText;
  if (!text) text = decodeEntities(message.snippet || '');

  let date = null;
  if (message.internalDate) date = new Date(Number(message.internalDate));
  else if (getHeader(headers, 'Date')) date = new Date(getHeader(headers, 'Date'));
  if (!date || Number.isNaN(date.getTime())) date = new Date();

  const precedence = getHeader(headers, 'Precedence').toLowerCase();

  return {
    id: message.id,
    threadId: message.threadId,
    fromName: from.name,
    fromEmail: from.email,
    fromDomain: from.domain,
    subject: decodeEntities(getHeader(headers, 'Subject')),
    date: dateToISO(date),
    text: text.slice(0, 20000),
    labelIds: message.labelIds || [],
    hasListUnsubscribe: Boolean(getHeader(headers, 'List-Unsubscribe')),
    isBulk: precedence === 'bulk' || precedence === 'list',
  };
}

/* ---------------------------------------------------------------------------
 * 6. MARKETING / PROMOTION CHECK
 * ------------------------------------------------------------------------- */
function getMarketingScore(email) {
  let score = 0;
  const reasons = [];
  const labels = email.labelIds || [];

  if (labels.includes('CATEGORY_PROMOTIONS')) {
    score += 30;
    reasons.push('Gmail put it in the Promotions tab');
  }
  if (labels.includes('CATEGORY_SOCIAL') || labels.includes('CATEGORY_FORUMS')) {
    score += 25;
    reasons.push('Gmail put it in the Social/Forums tab');
  }
  if (MARKETING_SUBJECT.test(email.subject)) {
    score += 35;
    reasons.push('Subject looks like an advert');
  }
  const bodyHits = (email.text.match(MARKETING_BODY) || []).length;
  if (bodyHits > 0) {
    score += Math.min(bodyHits * 6, 20);
    reasons.push(`Body has ${bodyHits} advert phrase(s)`);
  }
  if (email.hasListUnsubscribe) score += 8;
  if (email.isBulk) score += 8;
  return { score, reasons };
}

/* ---------------------------------------------------------------------------
 * 7. EMAIL TYPE
 * ------------------------------------------------------------------------- */
const TYPE_PRIORITY = [
  'payment_failed',
  'cancellation',
  'refund',
  'trial_ending',
  'renewal_notice',
  'payment_receipt',
  'subscription_confirmation',
];

function detectEmailType(email) {
  const scores = {};
  const body = email.text.slice(0, 4000);
  for (const type of TYPE_PRIORITY) {
    let s = 0;
    if (TYPE_RULES[type].test(email.subject)) s += 3;
    if (TYPE_RULES[type].test(body)) s += 1;
    scores[type] = s;
  }
  let best = 'other';
  let bestScore = 0;
  for (const type of TYPE_PRIORITY) {
    if (scores[type] > bestScore) {
      best = type;
      bestScore = scores[type];
    }
  }
  return { type: best, inSubject: bestScore >= 3, scores };
}

/* ---------------------------------------------------------------------------
 * 8. AMOUNT + CURRENCY
 * ------------------------------------------------------------------------- */
const NUM = '(\\d[\\d,.]*\\d|\\d)';
const NOT_LETTER_BEFORE = '(?<![A-Za-z])';
const NOT_LETTER_AFTER = '(?![A-Za-z])';
const PREFIX_CURRENCY =
  `(US\\$|A\\$|C\\$|S\\$|₹|${NOT_LETTER_BEFORE}Rs\\.?|${NOT_LETTER_BEFORE}INR${NOT_LETTER_AFTER}|` +
  `${NOT_LETTER_BEFORE}USD${NOT_LETTER_AFTER}|\\$|€|${NOT_LETTER_BEFORE}EUR${NOT_LETTER_AFTER}|£|` +
  `${NOT_LETTER_BEFORE}GBP${NOT_LETTER_AFTER}|${NOT_LETTER_BEFORE}AUD${NOT_LETTER_AFTER}|` +
  `${NOT_LETTER_BEFORE}CAD${NOT_LETTER_AFTER}|${NOT_LETTER_BEFORE}SGD${NOT_LETTER_AFTER}|` +
  `${NOT_LETTER_BEFORE}AED${NOT_LETTER_AFTER}|¥|${NOT_LETTER_BEFORE}JPY${NOT_LETTER_AFTER})`;
const SUFFIX_CURRENCY =
  `(₹|€|£|${NOT_LETTER_BEFORE}INR${NOT_LETTER_AFTER}|${NOT_LETTER_BEFORE}USD${NOT_LETTER_AFTER}|` +
  `${NOT_LETTER_BEFORE}EUR${NOT_LETTER_AFTER}|${NOT_LETTER_BEFORE}GBP${NOT_LETTER_AFTER}|` +
  `${NOT_LETTER_BEFORE}AUD${NOT_LETTER_AFTER}|${NOT_LETTER_BEFORE}CAD${NOT_LETTER_AFTER}|` +
  `${NOT_LETTER_BEFORE}SGD${NOT_LETTER_AFTER}|${NOT_LETTER_BEFORE}AED${NOT_LETTER_AFTER}|` +
  `${NOT_LETTER_BEFORE}Rs${NOT_LETTER_AFTER})`;
const AMOUNT_REGEX = new RegExp(`${PREFIX_CURRENCY}\\s?${NUM}|${NUM}\\s?${SUFFIX_CURRENCY}`, 'gi');

const TOTAL_LABEL = /\b(grand\s+total|order\s+total|total\s+(amount|paid|charged|due|price)|amount\s+(paid|charged|debited|due|payable)|total|you\s+paid|paid|charged|billed|debited|payment\s+of|price|plan\s+price|renewal\s+price|will\s+be\s+(charged|billed|debited)|amount)\b/i;
const STRONG_TOTAL_LABEL = /\b(grand\s+total|order\s+total|total|amount\s+(paid|charged|debited)|you\s+paid|has\s+been\s+debited|payment\s+of)\b/i;
const TAX_OR_DISCOUNT = /sub-?total|\btax\b|\bgst\b|igst|cgst|sgst|\bvat\b|discount|coupon|credit|cashback|balance|round(ing)?\s+off|fee\s+waived/i;
const UPSELL_LINE = /\bsave\b|saving|switch\s+to|upgrade\s+(to|now|today)|%\s?off|\boffer\b|instead\s+of|\bwas\s+(₹|rs\.?|inr|\$|usd|€|£)|originally|regular\s+price|compare\s+at|worth/i;
const CYCLE_AFTER_AMOUNT = /^\s*(\/|per|a|each|every)\s*(month|mo|mth|year|yr|annum|week|wk|quarter|qtr)\b/i;

function currencyCode(token) {
  const t = token.toUpperCase().replace(/\s/g, '');
  if (t === '₹' || t.startsWith('RS') || t === 'INR') return 'INR';
  if (t === 'US$' || t === 'USD' || t === '$') return 'USD';
  if (t === '€' || t === 'EUR') return 'EUR';
  if (t === '£' || t === 'GBP') return 'GBP';
  if (t === 'A$' || t === 'AUD') return 'AUD';
  if (t === 'C$' || t === 'CAD') return 'CAD';
  if (t === 'S$' || t === 'SGD') return 'SGD';
  if (t === 'AED') return 'AED';
  if (t === '¥' || t === 'JPY') return 'JPY';
  return 'INR';
}

function parseNumber(raw) {
  let s = raw.trim();
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); // 1.299,00
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.'); // 9,99
  else s = s.replace(/,/g, ''); // 1,49,900.00 or 1,499.00
  if ((s.match(/\./g) || []).length > 1) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

function lineAround(text, index) {
  const start = text.lastIndexOf('\n', index - 1) + 1;
  let end = text.indexOf('\n', index);
  if (end === -1) end = text.length;
  const prevStart = start > 1 ? text.lastIndexOf('\n', start - 2) + 1 : start;
  return {
    line: text.slice(start, end),
    previousLine: start > 0 ? text.slice(prevStart, start - 1) : '',
    beforeInLine: text.slice(start, index),
  };
}

function findAmounts(text) {
  const found = [];
  AMOUNT_REGEX.lastIndex = 0;
  let m;
  while ((m = AMOUNT_REGEX.exec(text)) !== null) {
    const token = m[1] || m[4];
    const raw = m[2] || m[3];
    const value = parseNumber(raw);
    if (value === null || value > 1000000) continue;
    found.push({
      value: Math.round(value * 100) / 100,
      currency: currencyCode(token),
      index: m.index,
      end: m.index + m[0].length,
    });
  }
  return found;
}

function extractAmount(email) {
  const candidates = [];
  const inspect = (text, fromSubject) => {
    for (const a of findAmounts(text)) {
      const { line, previousLine, beforeInLine } = lineAround(text, a.index);
      let score = fromSubject ? 6 : 0;
      let label = null;
      const labelZone = beforeInLine.slice(-60);
      if (STRONG_TOTAL_LABEL.test(labelZone) && !/sub-?total/i.test(labelZone)) {
        score += 14;
        label = labelZone.match(STRONG_TOTAL_LABEL)[0];
      } else if (TOTAL_LABEL.test(labelZone) || TOTAL_LABEL.test(line)) {
        score += 10;
        label = (labelZone.match(TOTAL_LABEL) || line.match(TOTAL_LABEL))[0];
      } else if (TOTAL_LABEL.test(previousLine)) {
        score += 6;
        label = previousLine.match(TOTAL_LABEL)[0];
      }
      const isTotalLine = /\btotal\b/i.test(labelZone) && !/sub-?total|total\s+tax|tax\s+total/i.test(labelZone);
      if (TAX_OR_DISCOUNT.test(labelZone) && !isTotalLine) score -= 12;
      if (UPSELL_LINE.test(line)) score -= 8;
      if (CYCLE_AFTER_AMOUNT.test(text.slice(a.end, a.end + 12))) score += 4;
      if (a.value === 0) score -= 20;
      candidates.push({ ...a, score, label, fromSubject });
    }
  };
  inspect(email.subject, true);
  inspect(email.text, false);
  if (candidates.length === 0) return null;

  const frequency = {};
  candidates.forEach((c) => {
    frequency[c.value] = (frequency[c.value] || 0) + 1;
  });
  candidates.sort(
    (a, b) => b.score - a.score || frequency[b.value] - frequency[a.value] || (a.fromSubject ? -1 : 0) || a.index - b.index
  );
  const best = candidates[0];
  if (best.value === 0) return null;
  return { amount: best.value, currency: best.currency, label: best.label, labelled: best.score >= 10 };
}

/* ---------------------------------------------------------------------------
 * 9. BILLING CYCLE  (Weekly / Monthly / Quarterly / Yearly / Unknown)
 * ------------------------------------------------------------------------- */
const CYCLE_RULES = [
  // [cycle, weight, pattern]
  ['Monthly', 5, /\d\s*(\/|per|a|each|every)\s*(month|mo|mth)\b/i],
  ['Yearly', 5, /\d\s*(\/|per|a|each|every)\s*(year|yr|annum)\b/i],
  ['Weekly', 5, /\d\s*(\/|per|a|each|every)\s*(week|wk)\b/i],
  ['Quarterly', 5, /\d\s*(\/|per|a|each|every)\s*(quarter|qtr)\b/i],
  ['Monthly', 3, /billed\s+monthly|monthly\s+(plan|subscription|membership|billing|charge|fee|renewal|pack)|every\s+month|each\s+month|\(monthly\)|1\s*-?\s*month\s+(plan|subscription|membership|pack)/i],
  ['Yearly', 3, /billed\s+(annually|yearly)|(annual|yearly)\s+(plan|subscription|membership|billing|charge|fee|renewal|pack)|every\s+year|each\s+year|\((annual|yearly)\)|(12\s*-?\s*months?|1\s*-?\s*year)\s+(plan|subscription|membership|pack)/i],
  ['Quarterly', 3, /billed\s+quarterly|quarterly\s+(plan|subscription|membership|billing)|every\s+(3|three)\s+months|\(quarterly\)|3\s*-?\s*months?\s+(plan|subscription|membership|pack)/i],
  ['Weekly', 3, /billed\s+weekly|weekly\s+(plan|subscription|membership|billing)|every\s+week|\(weekly\)/i],
  ['Monthly', 2, /\bvalid(ity)?\s*(for|of|:)?\s*(28|30|31)\s*days\b/i],
  ['Quarterly', 2, /\bvalid(ity)?\s*(for|of|:)?\s*(84|90)\s*days\b/i],
  ['Yearly', 2, /\bvalid(ity)?\s*(for|of|:)?\s*(365|366)\s*days\b/i],
  ['Monthly', 1, /\bmonthly\b/i],
  ['Yearly', 1, /\b(annual(ly)?|yearly)\b/i],
  ['Quarterly', 1, /\bquarterly\b/i],
  ['Weekly', 1, /\bweekly\b/i],
];

function extractBillingCycle(email) {
  const totals = { Weekly: 0, Monthly: 0, Quarterly: 0, Yearly: 0 };
  const lines = [email.subject, ...email.text.slice(0, 8000).split('\n')];
  for (const line of lines) {
    if (UPSELL_LINE.test(line) || /newsletter|weekly\s+(digest|update|roundup)/i.test(line)) continue;
    for (const [cycle, weight, pattern] of CYCLE_RULES) {
      if (pattern.test(line)) totals[cycle] += weight;
    }
  }
  let best = 'Unknown';
  let bestScore = 0;
  for (const cycle of Object.keys(totals)) {
    if (totals[cycle] > bestScore) {
      best = cycle;
      bestScore = totals[cycle];
    }
  }
  return best;
}

/* ---------------------------------------------------------------------------
 * 10. DATES
 * ------------------------------------------------------------------------- */
const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const MONTH_NAME = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE_PATTERNS = [
  // 15 January 2027 | 15th Jan, 2027 | 15-Jan-27 | 15 Jan
  { kind: 'dmy', regex: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-/.]*(?:of\\s+)?${MONTH_NAME}\\b\\.?,?(?:[\\s\\-/.]*(\\d{4}|\\d{2})\\b)?`, 'gi') },
  // January 15, 2027 | Jan 15th 2027 | Jan 15
  { kind: 'mdy', regex: new RegExp(`\\b${MONTH_NAME}\\b\\.?\\s*(\\d{1,2})(?:st|nd|rd|th)?\\b,?(?:\\s*(\\d{4})\\b)?`, 'gi') },
  // 2027-01-15
  { kind: 'iso', regex: /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/g },
  // 15/01/2027 | 01/15/2027 | 15-12-26 | 15.01.2027
  { kind: 'numeric', regex: /\b(\d{1,2})[/\-.](\d{1,2})[/\-.](20\d{2}|\d{2})\b/g },
];

function makeISODate(year, month, day) {
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (year < 2000 || year > 2100) return null;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > lastDay) return null;
  return toISO(year, month, day);
}

function fullYear(y) {
  if (!y) return null;
  const n = Number(y);
  return n < 100 ? 2000 + n : n;
}

function guessYear(month, day, referenceISO) {
  const refYear = Number(referenceISO.slice(0, 4));
  const candidate = makeISODate(refYear, month, day);
  if (candidate && daysBetween(referenceISO, candidate) < -60) return refYear + 1;
  return refYear;
}

function findAllDates(text, referenceISO, dayFirst) {
  const results = [];
  for (const { kind, regex } of DATE_PATTERNS) {
    regex.lastIndex = 0;
    let m;
    while ((m = regex.exec(text)) !== null) {
      let year;
      let month;
      let day;
      if (kind === 'dmy') {
        day = Number(m[1]);
        month = MONTHS[m[2].toLowerCase()];
        year = fullYear(m[3]) || guessYear(month, day, referenceISO);
      } else if (kind === 'mdy') {
        month = MONTHS[m[1].toLowerCase()];
        day = Number(m[2]);
        year = fullYear(m[3]) || guessYear(month, day, referenceISO);
      } else if (kind === 'iso') {
        year = Number(m[1]);
        month = Number(m[2]);
        day = Number(m[3]);
      } else {
        const a = Number(m[1]);
        const b = Number(m[2]);
        year = fullYear(m[3]);
        if (a > 12) [day, month] = [a, b];
        else if (b > 12) [month, day] = [a, b];
        else if (dayFirst) [day, month] = [a, b];
        else [month, day] = [a, b];
      }
      const iso = makeISODate(year, month, day);
      if (iso) results.push({ iso, index: m.index, end: m.index + m[0].length });
    }
  }
  results.sort((a, b) => a.index - b.index || b.end - a.end);
  const noOverlap = [];
  for (const r of results) {
    const last = noOverlap[noOverlap.length - 1];
    if (!last || r.index >= last.end) noOverlap.push(r);
  }
  return noOverlap;
}

const DATE_LABELS = {
  nextPayment: [
    /next\s+(payment|billing|bill|charge|invoice|debit|instal?lment|renewal\s+payment|auto-?pay)(\s+date)?/gi,
    /will\s+(be\s+)?(charged|billed|debited)|we(['’]ll|\s+will)\s+(charge|bill|debit)/gi,
    /(payment|amount|bill)\s+(is\s+)?due(\s+(date|on|by))?|due\s+date/gi,
    /upcoming\s+(payment|charge|bill|debit)/gi,
    /(free\s+)?trial\s+(ends|will\s+end|expires|is\s+ending|period\s+ends|ending)(\s+on)?/gi,
    /first\s+(payment|charge|bill)/gi,
  ],
  renewal: [
    /\b(auto-?)?(renews|renewal|renewing|renew)\b(\s+date)?(\s+on)?/gi,
    /(valid|active|access)\s+(until|till|through|thru|up\s+to)/gi,
    /\bexpir(es|y|ation|ing)\b(\s+date)?(\s+on)?/gi,
    /(subscription|membership|plan)\s+(will\s+)?(end|ends|ending)(\s+on)?/gi,
  ],
  billing: [
    /(payment|billing|invoice|transaction|order|purchase|receipt|charge|txn)\s+date/gi,
    /(paid|charged|billed|debited|renewed|processed)\s+on/gi,
    /date\s+(paid|of\s+(payment|purchase|transaction|charge|invoice))/gi,
    /\bdate\s*:/gi,
  ],
};

function datesNearLabels(text, dates, labelRegexes) {
  const hits = [];
  labelRegexes.forEach((regex, priority) => {
    regex.lastIndex = 0;
    let m;
    while ((m = regex.exec(text)) !== null) {
      const labelStart = m.index;
      const labelEnd = m.index + m[0].length;
      const after = dates.find((d) => d.index >= labelEnd && d.index - labelEnd <= 70);
      if (after) hits.push({ iso: after.iso, distance: after.index - labelEnd, priority, index: labelStart });
      else {
        const before = [...dates].reverse().find((d) => d.end <= labelStart && labelStart - d.end <= 20);
        if (before) hits.push({ iso: before.iso, distance: labelStart - before.end + 10, priority, index: labelStart });
      }
    }
  });
  hits.sort((a, b) => a.priority - b.priority || a.distance - b.distance || a.index - b.index);
  return hits;
}

function extractDates(email, emailType, currency) {
  const dayFirst = !(currency === 'USD' && !/\.in$/.test(email.fromDomain));
  const text = `${email.subject}\n${email.text.slice(0, 12000)}`;
  const dates = findAllDates(text, email.date, dayFirst);
  const result = {
    billingDate: null,
    nextPaymentDate: null,
    renewalDate: null,
    endDate: null,
    periodStart: null,
    periodEnd: null,
  };
  if (dates.length === 0) return result;

  const notBeforeEmail = (iso) => daysBetween(email.date, iso) >= 0;

  const billing = datesNearLabels(text, dates, DATE_LABELS.billing);
  const futureBilling = billing.find((h) => daysBetween(email.date, h.iso) > 1);
  const pastBilling = billing.find((h) => daysBetween(email.date, h.iso) <= 1 && daysBetween(email.date, h.iso) > -400);
  if (pastBilling) result.billingDate = pastBilling.iso;

  const next = datesNearLabels(text, dates, DATE_LABELS.nextPayment).find((h) => notBeforeEmail(h.iso));
  if (next) result.nextPaymentDate = next.iso;
  else if (futureBilling) result.nextPaymentDate = futureBilling.iso;

  const renewal = datesNearLabels(text, dates, DATE_LABELS.renewal).find((h) => notBeforeEmail(h.iso));
  if (renewal) result.renewalDate = renewal.iso;

  // Billing period, e.g. "Billing period: 15 Dec 2026 - 14 Jan 2027" or "Dec 3 – Jan 3, 2027"
  let period = null;
  const periodMatch = /(billing|service|subscription|plan)\s+period|period\s*:|validity/i.exec(text);
  if (periodMatch) {
    const inPeriod = dates.filter((d) => d.index >= periodMatch.index && d.index - periodMatch.index <= 90);
    if (inPeriod.length >= 2) period = { start: inPeriod[0].iso, end: inPeriod[1].iso };
  }
  if (!period) {
    for (let i = 1; i < dates.length; i += 1) {
      const between = text.slice(dates[i - 1].end, dates[i].index);
      if (/^\s*(–|—|-|to|until|through|thru)\s*$/i.test(between)) {
        period = { start: dates[i - 1].iso, end: dates[i].iso };
        break;
      }
    }
  }
  if (period && daysBetween(period.start, period.end) > 5) {
    result.periodStart = period.start;
    result.periodEnd = period.end;
    if (!result.billingDate && Math.abs(daysBetween(email.date, period.start)) <= 3) result.billingDate = period.start;
  }

  if (emailType === 'cancellation') {
    result.endDate = result.renewalDate || result.periodEnd || result.nextPaymentDate;
    result.renewalDate = null;
    result.nextPaymentDate = null;
  }
  return result;
}

/* ---------------------------------------------------------------------------
 * 11. SERVICE NAME
 * ------------------------------------------------------------------------- */
const GENERIC_NAME_WORDS = /\b(team|billing|support|receipts?|payments?|notifications?|no-?reply|noreply|do-?not-?reply|accounts?|invoices?|inc|llc|ltd|limited|pvt|private|gmbh|ab|bv|corp|corporation|the|customer|care|services?|mailer|info|hello|news|updates?|alerts?|orders?|store|official|via\s+.*)\b\.?/gi;
const SUBDOMAIN_WORDS = /^(mail|email|e|em|m|news|info|accounts?|billing|payments?|noreply|no-reply|reply|notify|notifications?|updates?|alerts?|service|members?|my|hello|go|link|mailer|mg|sg|bounce|send|ses)$/i;

function findKnownService(text) {
  if (!text) return null;
  for (const service of KNOWN_SERVICES) {
    if (service.pattern.test(text)) return service;
  }
  return null;
}

function nameFromDomain(domain) {
  if (!domain) return null;
  let parts = domain.toLowerCase().split('.');
  if (parts.length >= 3 && /^(co|com|net|org|gov|ac)$/.test(parts[parts.length - 2])) parts = parts.slice(0, -2);
  else parts = parts.slice(0, -1);
  const useful = parts.filter((p) => !SUBDOMAIN_WORDS.test(p));
  const label = useful[useful.length - 1] || parts[parts.length - 1];
  return label ? capitalizeWords(label.replace(/[-_]/g, ' ')) : null;
}

function cleanDisplayName(name) {
  if (!name) return '';
  return name.replace(/["']/g, '').replace(GENERIC_NAME_WORDS, ' ').replace(/[|:,-]+$/g, '').replace(/\s+/g, ' ').trim();
}

function nameFromIntermediaryEmail(email) {
  const text = `${email.subject}\n${email.text.slice(0, 5000)}`;
  const patterns = [
    /automatic\s+payment\s+to\s+([A-Z][\w&.+'’ ]{1,30}?)(?=[\s.,\n]|$)/,
    /(?:subscription|item|product|app|merchant)\s*:\s*([A-Z][\w&.+'’ ]{1,40}?)(?=\s*[(\n]|\s{2}|$)/,
    /(?:paid\s+to|payment\s+to|towards|at)\s+([A-Z][A-Z0-9&.+'’ ]{2,30}?)(?=[\s.,\n]|$)/,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m && m[1] && !INTERMEDIARY_PATTERN.test(m[1])) return m[1].trim();
  }
  return null;
}

// --- App-store receipts (Google Play) -------------------------------------
// Google Play sends every receipt from the same address, so the sender says
// nothing about WHICH app you pay for. The "Item / Price" line does:
//   "Nymph Plus (Nymph: Open-Minded Dating App) ₹179.00/month"
//   "Google AI Plus (2 TB) (Google One) (by Google LLC) ₹130.00/month"
//   "Boo Infinity - 3 Months (Boo Dating App: Date & Friends) ₹100.00/3 months"
const STORE_SENDER = /googleplay|google\s*play/i;
const PRICE_TOKEN = /((?:₹|rs\.?|inr|us\$|usd|\$|€|eur|£|gbp)\s?)(\d[\d,]*(?:\.\d+)?)/i;

function cycleFromPeriod(period) {
  const p = String(period || '').trim().toLowerCase();
  if (!p) return 'Unknown';
  if (/^(1\s*)?(month|mo)\b/.test(p)) return 'Monthly';
  if (/^(3\s*months?|quarter)/.test(p)) return 'Quarterly';
  if (/^((1\s*)?(year|yr)|12\s*months?|annum)/.test(p)) return 'Yearly';
  if (/^(1\s*)?(week|wk)\b/.test(p)) return 'Weekly';
  return 'Unknown';
}

function priceFrom(text) {
  const m = String(text || '').match(PRICE_TOKEN);
  if (!m) return null;
  const amount = parseNumber(m[2]);
  return amount === null ? null : { amount, currency: currencyCode(m[1]) };
}

function firstDateIn(text, referenceISO) {
  const found = findAllDates(String(text || ''), referenceISO, true);
  return found.length ? found[0].iso : null;
}

// The name PayPlan shows: a known service, else the plan when it names the app
// ("Nymph Plus", "Boo Infinity"), else the app ("Google One" for "100 GB").
function storeServiceName(item, app) {
  const known = findKnownService(item) || findKnownService(app);
  const appShort = String(app || '').split(/:\s|\s[-–|]\s/)[0].trim();
  const plan = String(item || '').replace(/\s*[-–]\s*\d+\s*(months?|years?|weeks?|days?)\s*$/i, '').trim();
  if (known) return { name: known.name, category: known.category, plan };
  const firstWord = appShort.split(/\s+/)[0] || '';
  if (plan && firstWord.length >= 2 && plan.toLowerCase().includes(firstWord.toLowerCase())) return { name: plan, category: 'Other', plan };
  return { name: appShort || plan || null, category: 'Other', plan };
}

function parseStoreReceipt(email) {
  if (!STORE_SENDER.test(`${email.fromName} ${email.fromEmail}`)) return null;
  const text = email.text.slice(0, 6000);
  const out = { serviceName: null, category: 'Other', plan: null, amount: null, currency: null, cycle: 'Unknown', trial: null, priceChange: null, recurring: false };

  // 1. The item line after the "Item Price" heading (name and price may be on separate lines)
  const lines = text.split('\n').map((l) => l.trim());
  // "Item Price" on one line (plain text) or "Item" / "Price" on two (HTML table cells)
  let head = lines.findIndex((l) => /^item\s*\|?\s*price$/i.test(l));
  let startAt = head + 1;
  if (head < 0) {
    head = lines.findIndex((l, i) => /^item$/i.test(l) && /^price$/i.test(lines[i + 1] || ''));
    startAt = head + 2;
  }
  if (head >= 0) {
    let joined = '';
    for (let i = startAt; i < Math.min(lines.length, startAt + 4); i += 1) {
      if (!lines[i]) continue;
      joined = joined ? `${joined} ${lines[i]}` : lines[i];
      if (PRICE_TOKEN.test(lines[i])) break;
    }
    const m = joined.match(/^(.*?\S)\s+((?:₹|rs\.?|inr|us\$|usd|\$|€|eur|£|gbp)\s?\d[\d,]*(?:\.\d+)?)\s*(?:\/\s*(.+))?$/i);
    if (m) {
      const nameWhole = m[1].replace(/\s*\(by\s[^)]*\)\s*$/i, '').trim();
      const paren = nameWhole.match(/^(.*\S)\s*\(([^()]+)\)\s*$/);
      const item = paren ? paren[1].trim() : nameWhole;
      const app = paren ? paren[2].trim() : '';
      Object.assign(out, storeServiceName(item, app));
      out.serviceName = out.name;
      delete out.name;
      const price = priceFrom(m[2]);
      if (price) Object.assign(out, price);
      out.cycle = cycleFromPeriod(m[3]);
    }
  }

  // Sentences can wrap across lines: match them on one-line text
  const flat = text.replace(/\s+/g, ' ');

  // 2. "...introductory price for <App> (<Plan>) on Google Play will end on <date>"
  const intro = flat.match(/introductory\s+price\s+for\s+(.+?)\s+\(([^()]+)\)\s+on\s+google\s+play\s+will\s+end\s+on\s+([^.\n]+)/i);
  if (intro) {
    if (!out.serviceName) {
      const named = storeServiceName(intro[2], intro[1]);
      out.serviceName = named.name;
      out.category = named.category;
      out.plan = named.plan;
    }
    const after = flat.slice(intro.index + intro[0].length, intro.index + intro[0].length + 600);
    const next = after.match(/((?:₹|rs\.?|inr|us\$|usd|\$|€|eur|£|gbp)\s?\d[\d,]*(?:\.\d+)?)\s*(?:\/\s*(\d*\s*\w+))?/i);
    const newPrice = next ? priceFrom(next[1]) : null;
    if (next && out.cycle === 'Unknown') out.cycle = cycleFromPeriod(next[2]);
    if (newPrice && out.amount === null) Object.assign(out, newPrice);
  }

  // 3. "charged ₹130.00/month for 3 months, then ₹650.00/month starting on 4 Mar 2027"
  const step = flat.match(/then\s+((?:₹|rs\.?|inr|us\$|usd|\$|€|eur|£|gbp)\s?\d[\d,]*(?:\.\d+)?)\s*\/\s*(\w+)\s+starting\s+on\s+([^,.\n]+(?:,?\s*\d{4})?)/i);
  if (step) {
    const newPrice = priceFrom(step[1]);
    const date = firstDateIn(step[3], email.date);
    if (newPrice && date) out.priceChange = { ...newPrice, date, cycle: cycleFromPeriod(step[2]) };
  }

  // 4. Free trial: nothing paid now; the real price starts when the trial ends
  if (/trial\s+subscription|free\s+trial|your\s+trial\s+will\s+end/i.test(flat)) {
    const end = flat.match(/trial\s+(?:will\s+end|ends)\s+on\s+([^.]+)/i);
    const later = flat.match(/currently\s+((?:₹|rs\.?|inr|us\$|usd|\$|€|eur|£|gbp)\s?\d[\d,]*(?:\.\d+)?)\s*\/\s*(\w+)/i);
    out.trial = {
      endDate: end ? firstDateIn(end[1], email.date) : null,
      amount: later ? priceFrom(later[1]) : null,
      cycle: later ? cycleFromPeriod(later[2]) : 'Unknown',
    };
  }

  // In-app purchases ("2 Compliments ₹69") are one-time: no period, no auto-renewal
  out.recurring = Boolean(out.trial || out.priceChange || out.cycle !== 'Unknown' || /auto-?renewing\s+subscription|subscription\s+(purchase|from|will|continues|has\s+renewed)/i.test(text));
  return out.serviceName || out.trial || out.priceChange ? out : null;
}

// YouTube channel memberships are not YouTube Premium: name them by channel
function youtubeChannelMembership(email) {
  if (!/youtube/i.test(`${email.fromName} ${email.fromEmail}`)) return null;
  const text = `${email.subject}\n${email.text.slice(0, 3000)}`;
  if (/youtube\s*(premium|music)/i.test(text)) return null;
  const m = text.match(/\bmembership\s+(?:to|for)\s+([^\n<]{2,60}?)\s+(?:ends|has|is|was|will|renews|on)\b/i) ||
    text.match(/\bpayment\s+for\s+([^\n<]{2,60}?)\s*(?:<[^>]*>)?\s*could\s*n['’]?t\s+be\s+processed[^.]*membership/i) ||
    text.match(/\bmember(?:ship)?\s+of\s+([^\n<]{2,60}?)(?:['’]s)?\s+channel/i);
  return m ? m[1].trim() : null;
}

function detectService(email) {
  const sender = `${email.fromName} ${email.fromEmail}`;
  const senderIsIntermediary = INTERMEDIARY_PATTERN.test(sender);

  const channel = youtubeChannelMembership(email);
  if (channel) return { name: `YouTube membership: ${channel}`, category: 'Entertainment', known: true, via: null };

  if (!senderIsIntermediary) {
    const fromSender = findKnownService(sender);
    if (fromSender) return { name: fromSender.name, category: fromSender.category, known: true, via: null };
  }
  const fromSubject = findKnownService(email.subject);
  if (fromSubject) return { name: fromSubject.name, category: fromSubject.category, known: true, via: senderIsIntermediary ? cleanDisplayName(email.fromName) || null : null };

  if (senderIsIntermediary) {
    const fromBody = findKnownService(email.text.slice(0, 6000));
    if (fromBody) return { name: fromBody.name, category: fromBody.category, known: true, via: cleanDisplayName(email.fromName) || null };
    const guessed = nameFromIntermediaryEmail(email);
    if (guessed) return { name: capitalizeWords(guessed.toLowerCase()), category: 'Other', known: false, via: cleanDisplayName(email.fromName) || null };
    return { name: null, category: 'Other', known: false, via: cleanDisplayName(email.fromName) || null, isBank: BANK_PATTERN.test(sender) };
  }

  const display = cleanDisplayName(email.fromName);
  const name = display && display.length >= 2 ? display : nameFromDomain(email.fromDomain);
  return { name, category: 'Other', known: false, via: null };
}

/* ---------------------------------------------------------------------------
 * 12. ANALYSE ONE EMAIL
 * ------------------------------------------------------------------------- */
const TYPE_BASE_SCORE = {
  payment_receipt: 35,
  subscription_confirmation: 30,
  renewal_notice: 30,
  trial_ending: 25,
  payment_failed: 25,
  cancellation: 20,
  refund: 10,
  other: 0,
};

const STATUS_BY_TYPE = {
  payment_receipt: 'Active',
  subscription_confirmation: 'Active',
  renewal_notice: 'Active',
  trial_ending: 'Trial',
  payment_failed: 'Payment failed',
  cancellation: 'Cancelled',
  refund: 'Refunded',
  other: 'Unknown',
};

function confidenceLevel(score) {
  if (score >= 75) return 'High';
  if (score >= 55) return 'Medium';
  return 'Low';
}

function analyzeEmail(email) {
  const reasons = [];
  const result = {
    emailId: email.id,
    threadId: email.threadId,
    subject: email.subject,
    from: email.fromEmail,
    emailDate: email.date,
    isSubscription: false,
    rejectedReason: null,
    emailType: 'other',
    serviceName: null,
    serviceKey: null,
    category: 'Other',
    paidVia: null,
    amount: null,
    currency: null,
    billingCycle: 'Unknown',
    billingDate: null,
    nextPaymentDate: null,
    renewalDate: null,
    endDate: null,
    plan: null,
    priceChange: null,
    dateSources: {},
    status: 'Unknown',
    confidence: 0,
    confidenceLevel: 'Low',
    verificationStatus: 'Needs review',
    reasons,
  };

  const labels = email.labelIds || [];
  if (labels.includes('SPAM') || labels.includes('TRASH')) {
    result.rejectedReason = 'Email is in Spam or Trash';
    return result;
  }

  // --- What kind of email is it? ---
  const typeInfo = detectEmailType(email);
  result.emailType = typeInfo.type;

  // --- Service, money, cycle, dates ---
  const service = detectService(email);
  result.serviceName = service.name;
  result.serviceKey = serviceKeyOf(service.name);
  result.category = service.category;
  result.paidVia = service.via;

  const amountInfo = extractAmount(email);
  if (amountInfo) {
    result.amount = amountInfo.amount;
    result.currency = amountInfo.currency;
  }
  result.billingCycle = extractBillingCycle(email);

  const dates = extractDates(email, typeInfo.type, result.currency);
  result.billingDate = dates.billingDate;
  result.nextPaymentDate = dates.nextPaymentDate;
  result.renewalDate = dates.renewalDate;
  result.endDate = dates.endDate;
  if (dates.nextPaymentDate) result.dateSources.nextPaymentDate = 'email';
  if (dates.renewalDate) result.dateSources.renewalDate = 'email';

  if (typeInfo.type === 'payment_receipt' && !result.billingDate) {
    result.billingDate = email.date;
    result.dateSources.billingDate = 'email date';
  } else if (result.billingDate) {
    result.dateSources.billingDate = 'email';
  }
  if (dates.periodStart && dates.periodEnd) {
    if (result.billingCycle === 'Unknown') result.billingCycle = cycleFromGap(daysBetween(dates.periodStart, dates.periodEnd));
    if (!result.nextPaymentDate && typeInfo.type !== 'cancellation') {
      // "Dec 3 – Jan 3" -> next charge Jan 3.  "15 Dec – 14 Jan" -> next charge 15 Jan.
      const sameDay = dates.periodStart.slice(8) === dates.periodEnd.slice(8);
      result.nextPaymentDate = sameDay ? dates.periodEnd : addDays(dates.periodEnd, 1);
      result.dateSources.nextPaymentDate = 'billing period';
    }
  }
  // For auto-renewing plans the renewal date and next payment date are the same day.
  if (typeInfo.type !== 'cancellation') {
    if (result.renewalDate && !result.nextPaymentDate) {
      result.nextPaymentDate = result.renewalDate;
      result.dateSources.nextPaymentDate = 'renewal date';
    } else if (result.nextPaymentDate && !result.renewalDate && typeInfo.type !== 'trial_ending') {
      result.renewalDate = result.nextPaymentDate;
      result.dateSources.renewalDate = 'next payment date';
    }
  }
  // No "monthly"/"yearly" word? Use the gap between the payment date and the next payment date.
  if (result.billingCycle === 'Unknown' && result.billingDate && result.nextPaymentDate &&
      ['email', 'renewal date'].includes(result.dateSources.nextPaymentDate)) {
    result.billingCycle = cycleFromGap(daysBetween(result.billingDate, result.nextPaymentDate));
  }
  if (!result.nextPaymentDate && result.billingDate && result.billingCycle !== 'Unknown' &&
      ['payment_receipt', 'subscription_confirmation'].includes(typeInfo.type)) {
    result.nextPaymentDate = addBillingCycle(result.billingDate, result.billingCycle);
    result.dateSources.nextPaymentDate = 'calculated';
    if (!result.renewalDate) {
      result.renewalDate = result.nextPaymentDate;
      result.dateSources.renewalDate = 'calculated';
    }
  }
  result.status = STATUS_BY_TYPE[typeInfo.type];

  // --- Google Play receipts: the item line names the real app, price and cycle ---
  const store = parseStoreReceipt(email);
  const storeOneTime = Boolean(store && !store.recurring);
  if (store && !storeOneTime) {
    if (store.serviceName) {
      result.serviceName = store.serviceName;
      result.serviceKey = serviceKeyOf(store.serviceName);
      result.category = store.category || result.category;
      result.paidVia = 'Google Play';
      service.name = store.serviceName;
      service.known = true;
    }
    result.plan = store.plan || null;
    if (store.cycle !== 'Unknown') result.billingCycle = store.cycle;
    if (store.amount !== null && !store.trial) {
      result.amount = store.amount;
      result.currency = store.currency;
    }
    if (store.priceChange && store.priceChange.date) result.priceChange = store.priceChange;
    if (store.trial) {
      // A trial is not a payment: show the price that starts when it ends
      result.emailType = 'trial_ending';
      result.status = 'Trial';
      result.billingDate = null;
      if (store.trial.amount) {
        result.amount = store.trial.amount.amount;
        result.currency = store.trial.amount.currency;
      }
      if (store.trial.cycle !== 'Unknown') result.billingCycle = store.trial.cycle;
      if (store.trial.endDate) {
        result.nextPaymentDate = store.trial.endDate;
        result.renewalDate = store.trial.endDate;
        result.dateSources.nextPaymentDate = 'email';
        result.dateSources.renewalDate = 'email';
      }
    } else if (result.billingDate && result.billingCycle !== 'Unknown' && ['payment_receipt', 'subscription_confirmation'].includes(result.emailType) &&
        (!result.nextPaymentDate || result.dateSources.nextPaymentDate === 'calculated')) {
      result.nextPaymentDate = addBillingCycle(result.billingDate, result.billingCycle);
      result.renewalDate = result.nextPaymentDate;
      result.dateSources.nextPaymentDate = 'calculated';
      result.dateSources.renewalDate = 'calculated';
    }
  }

  // --- Score it ---
  const fullText = `${email.subject}\n${email.text}`;
  const marketing = getMarketingScore(email);
  const hasRecurringWords = RECURRING_WORDS.test(fullText);
  const looksNonSubscription = NOT_SUBSCRIPTION_WORDS.test(email.subject) ||
    (NOT_SUBSCRIPTION_WORDS.test(email.text.slice(0, 1500)) && !hasRecurringWords);
  const strongTransaction = typeInfo.type !== 'other' && (typeInfo.inSubject || (amountInfo && amountInfo.labelled));

  let score = TYPE_BASE_SCORE[typeInfo.type];
  if (typeInfo.inSubject) {
    score += 10;
    reasons.push(`Subject says it is a ${typeInfo.type.replace(/_/g, ' ')}`);
  }
  if (amountInfo) {
    score += amountInfo.labelled ? 20 : 12;
    reasons.push(`Amount found: ${amountInfo.currency} ${amountInfo.amount}${amountInfo.label ? ` (next to "${amountInfo.label}")` : ''}`);
  }
  if (result.billingCycle !== 'Unknown') {
    score += 10;
    reasons.push(`Billing cycle: ${result.billingCycle}`);
  }
  if (service.known) {
    score += 10;
    reasons.push(`Known subscription service: ${service.name}`);
  }
  if (hasRecurringWords) {
    score += 10;
    reasons.push('Mentions subscription / plan / renewal words');
  }
  if (dates.nextPaymentDate || dates.renewalDate || dates.periodEnd) {
    score += 5;
    reasons.push('Email states a next payment / renewal date');
  }
  const marketingPenalty = Math.min(strongTransaction ? Math.round(marketing.score / 2) : marketing.score, 60);
  if (marketingPenalty > 0) {
    score -= marketingPenalty;
    reasons.push(`Marketing signals (-${marketingPenalty}): ${marketing.reasons.join('; ') || 'unsubscribe / bulk headers'}`);
  }
  if (looksNonSubscription) {
    score -= 40;
    reasons.push('Looks like OTP / shipping / travel / statement email');
  }
  score = Math.max(0, Math.min(100, score));
  result.confidence = score;
  result.confidenceLevel = confidenceLevel(score);

  // --- Final decision ---
  if (storeOneTime) {
    result.rejectedReason = 'One-time Google Play purchase, not a subscription';
  } else if (typeInfo.type === 'other') {
    result.rejectedReason = marketing.score >= 30 ? 'Marketing / promotional email' : 'Not a payment or subscription email';
  } else if (marketing.score >= 35 && !strongTransaction) {
    result.rejectedReason = 'Marketing / promotional email';
  } else if (!amountInfo && !service.known && NEWSLETTER_WORDS.test(fullText)) {
    result.rejectedReason = 'Free newsletter sign-up, not a paid subscription';
  } else if (looksNonSubscription && !service.known) {
    result.rejectedReason = 'OTP, shipping, travel or statement email';
  } else if (!result.serviceName) {
    result.rejectedReason = service.isBank ? 'Bank alert, but no known subscription merchant inside' : 'Could not identify the service';
  } else if (!hasRecurringWords && !service.known) {
    result.rejectedReason = 'Looks like a one-time purchase, not a subscription';
  } else if (score < 40) {
    result.rejectedReason = `Confidence too low (${score}/100)`;
  } else {
    result.isSubscription = true;
  }

  if (result.isSubscription) {
    if (typeInfo.type === 'payment_receipt' && result.amount) result.verificationStatus = 'Verified';
    else if (score >= 55) result.verificationStatus = 'Likely';
    else result.verificationStatus = 'Needs review';
  }
  return result;
}

function analyzeGmailMessage(message) {
  return analyzeEmail(readGmailMessage(message));
}

/* ---------------------------------------------------------------------------
 * 13. MERGE: many emails  ->  one subscription per service (no duplicates)
 * ------------------------------------------------------------------------- */
function cycleFromPaymentGaps(paymentDates) {
  if (paymentDates.length < 2) return 'Unknown';
  const gaps = [];
  for (let i = 1; i < paymentDates.length; i += 1) gaps.push(daysBetween(paymentDates[i - 1], paymentDates[i]));
  gaps.sort((a, b) => a - b);
  return cycleFromGap(gaps[Math.floor(gaps.length / 2)]);
}

function mostCommon(values) {
  const counts = {};
  values.forEach((v) => {
    counts[v] = (counts[v] || 0) + 1;
  });
  return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || null;
}

function mergeDetections(analyzedEmails, options = {}) {
  const today = options.today || todayISO();
  const groups = new Map();
  for (const item of analyzedEmails) {
    if (!item || !item.isSubscription || !item.serviceKey) continue;
    if (!groups.has(item.serviceKey)) groups.set(item.serviceKey, []);
    groups.get(item.serviceKey).push(item);
  }

  const subscriptions = [];
  for (const [key, emails] of groups) {
    emails.sort((a, b) => a.emailDate.localeCompare(b.emailDate));
    const latest = emails[emails.length - 1];
    const payments = emails.filter((e) => e.emailType === 'payment_receipt' && e.amount);
    const latestPayment = payments[payments.length - 1] || null;
    const withAmount = emails.filter((e) => e.amount && e.emailType !== 'refund');
    const latestTrial = [...emails].reverse().find((e) => e.emailType === 'trial_ending') || null;
    const paidOn = latestPayment ? latestPayment.billingDate || latestPayment.emailDate : null;
    // A trial that started after the last payment (e.g. a plan change) is the current plan
    const trialIsCurrent = Boolean(latestTrial && (!paidOn || latestTrial.emailDate > paidOn));
    const amountSource = (trialIsCurrent && latestTrial.amount ? latestTrial : null) || latestPayment || withAmount[withAmount.length - 1] || null;
    const latestPlanEmail = [...emails].reverse().find((e) => e.plan || e.amount) || null;

    // Billing cycle: what the emails say, otherwise the gap between payments
    const statedCycles = emails.map((e) => e.billingCycle).filter((c) => c !== 'Unknown');
    let billingCycle = (trialIsCurrent && latestTrial.billingCycle !== 'Unknown' ? latestTrial.billingCycle : null) || mostCommon(statedCycles) || 'Unknown';
    let cycleSource = billingCycle !== 'Unknown' ? 'email' : null;
    if (billingCycle === 'Unknown') {
      billingCycle = cycleFromPaymentGaps(payments.map((p) => p.billingDate || p.emailDate));
      if (billingCycle !== 'Unknown') cycleSource = 'payment history';
    }

    const lastPaymentDate = latestPayment ? latestPayment.billingDate || latestPayment.emailDate : null;

    // Next payment: newest date written in an email that is after the last payment
    let nextPaymentDate = null;
    let nextPaymentSource = null;
    const explicitNext = [...emails]
      .reverse()
      .find((e) => e.nextPaymentDate && e.dateSources.nextPaymentDate !== 'calculated' &&
        (!lastPaymentDate || e.nextPaymentDate > lastPaymentDate));
    if (explicitNext) {
      nextPaymentDate = explicitNext.nextPaymentDate;
      nextPaymentSource = explicitNext.dateSources.nextPaymentDate;
    } else if (lastPaymentDate && billingCycle !== 'Unknown') {
      nextPaymentDate = addBillingCycle(lastPaymentDate, billingCycle);
      nextPaymentSource = 'calculated';
    }
    // A date already in the past means at least one more payment happened since: roll forward.
    if (nextPaymentDate && nextPaymentDate < today && billingCycle !== 'Unknown') {
      let guard = 0;
      while (nextPaymentDate < today && guard < 520) {
        nextPaymentDate = addBillingCycle(nextPaymentDate, billingCycle);
        guard += 1;
      }
      nextPaymentSource = 'estimated';
    }

    const explicitRenewal = [...emails].reverse().find((e) => e.renewalDate && e.dateSources.renewalDate === 'email' && e.renewalDate >= today);
    const renewalDate = explicitRenewal ? explicitRenewal.renewalDate : nextPaymentDate;
    const renewalSource = explicitRenewal ? 'email' : nextPaymentSource;

    // Status: the newest important event wins
    let status = 'Active';
    const lastCancel = [...emails].reverse().find((e) => e.emailType === 'cancellation');
    const lastFailed = [...emails].reverse().find((e) => e.emailType === 'payment_failed');
    const onTrial = trialIsCurrent;
    if (lastCancel && (!lastPaymentDate || lastCancel.emailDate >= lastPaymentDate)) status = 'Cancelled';
    else if (lastFailed && (!lastPaymentDate || lastFailed.emailDate > lastPaymentDate)) status = 'Payment failed';
    else if (onTrial) status = 'Trial';

    const endDate = status === 'Cancelled' ? lastCancel.endDate : null;
    const bestConfidence = Math.max(...emails.map((e) => e.confidence));
    const confidence = Math.min(100, bestConfidence + (payments.length >= 2 ? 10 : 0) + (emails.length >= 3 ? 5 : 0));

    let verificationStatus = 'Needs review';
    if (payments.length > 0) verificationStatus = 'Verified';
    else if (confidence >= 55) verificationStatus = 'Likely';

    subscriptions.push({
      id: `gmail-${key}`,
      serviceName: latest.serviceName,
      serviceKey: key,
      category: (emails.find((e) => e.category !== 'Other') || latest).category,
      amount: amountSource ? amountSource.amount : null,
      currency: amountSource ? amountSource.currency : null,
      billingCycle,
      billingCycleSource: cycleSource,
      lastPaymentDate,
      nextPaymentDate: status === 'Cancelled' ? null : nextPaymentDate,
      nextPaymentSource: status === 'Cancelled' ? null : nextPaymentSource,
      renewalDate: status === 'Cancelled' ? null : renewalDate,
      renewalSource: status === 'Cancelled' ? null : renewalSource,
      endDate,
      status,
      plan: (latestPlanEmail && latestPlanEmail.plan) || null,
      priceChange: status !== 'Cancelled' && latestPlanEmail && latestPlanEmail.priceChange && latestPlanEmail.priceChange.date >= today ? latestPlanEmail.priceChange : null,
      paidVia: (emails.find((e) => e.paidVia) || {}).paidVia || null,
      confidence,
      confidenceLevel: confidenceLevel(confidence),
      verificationStatus,
      paymentCount: payments.length,
      emailCount: emails.length,
      source: 'gmail',
      evidence: emails.slice(-5).reverse().map((e) => ({
        emailId: e.emailId,
        subject: e.subject,
        date: e.emailDate,
        type: e.emailType,
        amount: e.amount,
      })),
    });
  }

  subscriptions.sort((a, b) => b.confidence - a.confidence || a.serviceName.localeCompare(b.serviceName));
  return subscriptions;
}

/* ---------------------------------------------------------------------------
 * 14. FULL SCAN: search Gmail -> download emails -> analyse -> merge
 *
 *   Give it ONE of these (your scan route already has one of them):
 *     { gmail }        the client from  google.gmail({ version: 'v1', auth })
 *     { accessToken }  a Google access token string
 *
 *   It only READS email (list + get). It never sends, deletes or changes mail.
 * ------------------------------------------------------------------------- */
const GMAIL_REST_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';

function makeGmailApi(gmail, accessToken) {
  if (gmail && gmail.users && gmail.users.messages) {
    return {
      list: async (params) => (await gmail.users.messages.list({ userId: 'me', ...params })).data || {},
      get: async (id) => (await gmail.users.messages.get({ userId: 'me', id, format: 'full' })).data,
    };
  }
  if (accessToken) {
    const call = async (url) => {
      const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
      if (!response.ok) {
        const error = new Error(`Gmail API answered ${response.status}`);
        error.status = response.status;
        throw error;
      }
      return response.json();
    };
    return {
      list: (params) => {
        const search = new URLSearchParams();
        Object.entries(params).forEach(([key, value]) => {
          if (value !== undefined && value !== null) search.set(key, String(value));
        });
        return call(`${GMAIL_REST_BASE}?${search.toString()}`);
      },
      get: (id) => call(`${GMAIL_REST_BASE}/${encodeURIComponent(id)}?format=full`),
    };
  }
  throw new Error('scanGmailForSubscriptions needs { gmail } or { accessToken }');
}

function errorStatus(error) {
  return Number(error && (error.status || error.code || (error.response && error.response.status))) || 0;
}

async function withRetry(task, retries = 3) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      const status = errorStatus(error);
      const canRetry = status === 429 || status >= 500;
      if (!canRetry || attempt >= retries) throw error;
      await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt));
    }
  }
}

async function runWithConcurrency(items, limit, worker) {
  let next = 0;
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      await worker(items[index], index);
    }
  });
  await Promise.all(runners);
}

async function scanGmailForSubscriptions(options = {}) {
  const {
    gmail,
    accessToken,
    query = GMAIL_SEARCH_QUERY,
    maxEmails = 150,
    concurrency = 5,
    today,
    includeSkipped = false,
  } = options;
  const api = makeGmailApi(gmail, accessToken);

  // 1. Ask Gmail for the ids of matching emails (newest first), page by page
  const ids = [];
  let pageToken;
  do {
    const page = await withRetry(() =>
      api.list({ q: query, maxResults: Math.min(100, maxEmails - ids.length), pageToken })
    );
    (page.messages || []).forEach((m) => {
      if (ids.length < maxEmails) ids.push(m.id);
    });
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < maxEmails);

  // 2. Download each email (a few at a time, to stay inside Gmail's limits) and analyse it
  const analyzed = [];
  const failedEmailIds = [];
  await runWithConcurrency(ids, concurrency, async (id) => {
    try {
      const message = await withRetry(() => api.get(id));
      analyzed.push(analyzeGmailMessage(message));
    } catch (error) {
      failedEmailIds.push(id);
    }
  });

  // 3. One row per service, no duplicates
  const subscriptions = mergeDetections(analyzed, { today });

  const skipped = analyzed.filter((a) => !a.isSubscription);
  const skippedReasons = {};
  skipped.forEach((a) => {
    const reason = a.rejectedReason || 'Other';
    skippedReasons[reason] = (skippedReasons[reason] || 0) + 1;
  });

  const result = {
    success: true,
    scannedEmails: ids.length,
    analyzedEmails: analyzed.length,
    detectedCount: subscriptions.length,
    subscriptions,
    skippedCount: skipped.length,
    skippedReasons,
    failedEmails: failedEmailIds.length,
    scannedAt: new Date().toISOString(),
  };
  if (includeSkipped) {
    result.skippedEmails = skipped.map((a) => ({
      emailId: a.emailId,
      subject: a.subject,
      from: a.from,
      date: a.emailDate,
      reason: a.rejectedReason,
    }));
  }
  return result;
}

/* ---------------------------------------------------------------------------
 * 15. EXPORTS
 * ------------------------------------------------------------------------- */
module.exports = {
  GMAIL_SEARCH_QUERY,
  scanGmailForSubscriptions,
  readGmailMessage,
  analyzeEmail,
  analyzeGmailMessage,
  mergeDetections,
  // exported so they can be tested on their own
  htmlToText,
  extractAmount,
  extractBillingCycle,
  extractDates,
  detectEmailType,
  detectService,
  findAllDates,
  addBillingCycle,
};
