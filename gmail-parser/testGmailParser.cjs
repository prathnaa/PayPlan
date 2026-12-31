/*
 * DECIVIO - test for gmailSubscriptionParser.cjs
 *
 * Run it from the folder that holds both files:
 *     node testGmailParser.cjs
 *
 * It does NOT connect to Gmail and does NOT touch your database.
 * It builds fake Gmail messages (same shape Gmail sends) and checks that
 * the parser keeps the real payments and throws away the adverts.
 */

'use strict';

const {
  analyzeGmailMessage,
  mergeDetections,
  scanGmailForSubscriptions,
  GMAIL_SEARCH_QUERY,
} = require('./gmailSubscriptionParser.cjs');

const TODAY = '2026-12-17';

// Builds a message that looks exactly like gmail.users.messages.get({ format: 'full' })
function fakeGmailMessage({ id, from, subject, date, html, text, labels = ['INBOX'], listUnsubscribe = false }) {
  const encode = (s) => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  const headers = [
    { name: 'From', value: from },
    { name: 'Subject', value: subject },
  ];
  if (listUnsubscribe) headers.push({ name: 'List-Unsubscribe', value: '<mailto:unsub@example.com>' });
  const parts = [];
  if (text) parts.push({ mimeType: 'text/plain', filename: '', body: { data: encode(text) } });
  if (html) parts.push({ mimeType: 'text/html', filename: '', body: { data: encode(html) } });
  return {
    id,
    threadId: id,
    labelIds: labels,
    internalDate: String(Date.parse(`${date}T10:00:00Z`)),
    snippet: '',
    payload: { mimeType: 'multipart/alternative', headers, parts },
  };
}

// ---------------------------------------------------------------------------
// Sample emails + what we EXPECT the parser to say
// ---------------------------------------------------------------------------
const samples = [
  {
    expect: { keep: true, service: 'Netflix', amount: 649, currency: 'INR', cycle: 'Monthly', next: '2027-01-05', type: 'payment_receipt' },
    msg: fakeGmailMessage({
      id: 'netflix-dec', date: '2026-12-05', labels: ['INBOX', 'CATEGORY_UPDATES'],
      from: 'Netflix <info@account.netflix.com>',
      subject: 'Your Netflix payment receipt',
      html: `<html><head><style>.x{color:red}</style></head><body>
        <h1>Thanks for your payment</h1>
        <table><tr><td>Plan</td><td>Standard (monthly)</td></tr>
        <tr><td>Payment date</td><td>5 December 2026</td></tr>
        <tr><td>Amount</td><td>&#8377;649.00</td></tr>
        <tr><td>Next billing date</td><td>5 January 2027</td></tr></table>
        <p>Questions? Visit the Help Centre.</p></body></html>`,
    }),
  },
  {
    expect: { keep: true, service: 'Netflix', amount: 649, type: 'payment_receipt' },
    msg: fakeGmailMessage({
      id: 'netflix-nov', date: '2026-11-05', labels: ['INBOX', 'CATEGORY_UPDATES'],
      from: 'Netflix <info@account.netflix.com>',
      subject: 'Your Netflix payment receipt',
      text: 'Thanks for your payment.\nPlan: Standard (monthly)\nAmount: Rs. 649.00\nNext billing date: 5 December 2026',
    }),
  },
  {
    expect: { keep: false, reason: /Marketing/ },
    msg: fakeGmailMessage({
      id: 'spotify-promo', date: '2026-12-10', labels: ['INBOX', 'CATEGORY_PROMOTIONS'], listUnsubscribe: true,
      from: 'Spotify <no-reply@spotify.com>',
      subject: 'Get 3 months of Premium for ₹59 🎧',
      text: 'Limited time offer! Premium Individual for ₹59. ₹119/month after. Offer ends 31 Dec. Unsubscribe.',
    }),
  },
  {
    expect: { keep: false, reason: /Marketing|Not a payment/ },
    msg: fakeGmailMessage({
      id: 'spotify-upsell', date: '2026-12-11', listUnsubscribe: true,
      from: 'Spotify <no-reply@spotify.com>',
      subject: 'Upgrade to Premium today',
      text: 'Ad-free music for just ₹119/month. Try it free for 1 month. Upgrade now.',
    }),
  },
  {
    expect: { keep: true, service: 'Google One', amount: 1300, cycle: 'Yearly', next: '2027-01-12', renewal: '2027-01-12', type: 'renewal_notice' },
    msg: fakeGmailMessage({
      id: 'google-one', date: '2026-12-12',
      from: 'Google <payments-noreply@google.com>',
      subject: 'Your Google One membership will renew soon',
      text: "Your Google One 100 GB plan (₹1,300/year) will automatically renew on 12 January 2027.\nYou'll be charged ₹1,300.00 using your saved payment method.",
    }),
  },
  {
    expect: { keep: true, service: 'Spotify', amount: 119, type: 'payment_receipt' },
    msg: fakeGmailMessage({
      id: 'hdfc-spotify', date: '2026-12-10',
      from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.net>',
      subject: 'You have done a UPI txn. Check details!',
      text: 'Dear Customer, Rs.119.00 has been debited from account **4321 to VPA spotify.upi@icici SPOTIFY INDIA on 10-12-26. UPI AutoPay mandate. Your UPI transaction reference number is 634512345678.',
    }),
  },
  {
    expect: { keep: false, reason: /newsletter|Confidence/i },
    msg: fakeGmailMessage({
      id: 'newsletter', date: '2026-12-09', listUnsubscribe: true,
      from: 'The Morning Brief <hello@morningbrief.co>',
      subject: 'Thanks for subscribing!',
      text: "You're now subscribed to our daily newsletter. You'll receive our emails every morning.",
    }),
  },
  {
    expect: { keep: true, service: 'ChatGPT', amount: 20, currency: 'USD', cycle: 'Monthly', next: '2027-01-03', type: 'payment_receipt' },
    msg: fakeGmailMessage({
      id: 'chatgpt', date: '2026-12-03',
      from: 'OpenAI <invoice+statements@tm.openai.com>',
      subject: 'Your ChatGPT Plus receipt [#2345-6789]',
      html: `<table><tr><td>Receipt #2345-6789</td></tr>
        <tr><td>Date paid</td><td>December 3, 2026</td></tr>
        <tr><td>ChatGPT Plus Subscription</td><td>Dec 3 – Jan 3, 2027</td><td>$20.00</td></tr>
        <tr><td>Subtotal</td><td>$20.00</td></tr><tr><td>Tax</td><td>$0.00</td></tr>
        <tr><td>Total</td><td>$20.00</td></tr><tr><td>Amount paid</td><td>$20.00</td></tr></table>`,
    }),
  },
  {
    expect: { keep: true, service: 'Adobe', amount: 22.99, currency: 'USD', cycle: 'Monthly', type: 'payment_failed', status: 'Payment failed' },
    msg: fakeGmailMessage({
      id: 'adobe-failed', date: '2026-12-14',
      from: 'Adobe <message@adobe.com>',
      subject: 'Action required: your payment failed',
      text: "We couldn't process your payment of US$22.99 for your Creative Cloud Photography plan (monthly). Please update your payment method to keep your subscription.",
    }),
  },
  {
    expect: { keep: true, service: 'Canva', amount: 3999, cycle: 'Yearly', next: '2026-12-20', type: 'trial_ending', status: 'Trial' },
    msg: fakeGmailMessage({
      id: 'canva-trial', date: '2026-12-17',
      from: 'Canva <no-reply@canva.com>',
      subject: 'Your Canva Pro free trial ends in 3 days',
      text: "Your free trial ends on 20 Dec 2026. After that, you'll be charged ₹3,999/year unless you cancel.",
    }),
  },
  {
    expect: { keep: false, reason: /OTP|Not a payment/ },
    msg: fakeGmailMessage({
      id: 'otp', date: '2026-12-15',
      from: 'Paytm <no-reply@paytm.com>',
      subject: 'Your OTP for login',
      text: '123456 is your one time password. Do not share it with anyone.',
    }),
  },
  {
    expect: { keep: true, service: 'JioHotstar', amount: 899, cycle: 'Yearly', type: 'payment_receipt' },
    msg: fakeGmailMessage({
      id: 'hotstar-paid', date: '2026-01-02',
      from: 'JioHotstar <noreply@hotstar.com>',
      subject: 'Payment successful',
      text: 'Your payment of ₹899 for the Super plan (yearly) was successful. Your subscription is now active.',
    }),
  },
  {
    expect: { keep: true, service: 'JioHotstar', type: 'cancellation', status: 'Cancelled' },
    msg: fakeGmailMessage({
      id: 'hotstar-cancel', date: '2026-12-01',
      from: 'JioHotstar <noreply@hotstar.com>',
      subject: 'Your subscription has been cancelled',
      text: "We're sorry to see you go. Your Super plan has been cancelled. You'll have access until 31/12/2026.",
    }),
  },
  {
    expect: { keep: false, reason: /one-time/ },
    msg: fakeGmailMessage({
      id: 'amazon-order', date: '2026-12-08',
      from: 'Amazon.in <auto-confirm@amazon.in>',
      subject: "Your Amazon.in order #403-1234567 of 'boAt Airdopes'",
      text: 'Thank you for your order. Order Total: ₹1,299.00. Arriving Friday.',
    }),
  },
  {
    expect: { keep: true, service: 'Microsoft 365', amount: 99, currency: 'EUR', cycle: 'Yearly', next: '2027-12-10', type: 'payment_receipt' },
    msg: fakeGmailMessage({
      id: 'ms365', date: '2026-12-10',
      from: 'Microsoft <microsoft-noreply@microsoft.com>',
      subject: 'Your Microsoft 365 Family subscription has been renewed',
      text: 'Thank you. Your subscription has been renewed.\nTotal 99,00 €\nBilling: annual\nNext billing date: 10.12.2027',
    }),
  },
  {
    expect: { keep: true, service: 'iCloud+', amount: 75, cycle: 'Monthly', next: '2027-01-08', type: 'payment_receipt' },
    msg: fakeGmailMessage({
      id: 'apple-icloud', date: '2026-12-08',
      from: 'Apple <no_reply@email.apple.com>',
      subject: 'Your receipt from Apple.',
      html: `<table><tr><td>DATE</td><td>8 Dec 2026</td></tr>
        <tr><td>iCloud+ with 50 GB storage (Monthly)</td><td>&#8377;75.00</td></tr>
        <tr><td>Renews 8 Jan 2027</td></tr>
        <tr><td>TOTAL</td><td>&#8377;75.00</td></tr></table>`,
    }),
  },
];

// ---------------------------------------------------------------------------
// Run the checks
// ---------------------------------------------------------------------------
let passed = 0;
const analyzed = [];

console.log('\nGmail search query used:\n' + GMAIL_SEARCH_QUERY + '\n');
console.log('='.repeat(78));
console.log(' STEP 1 - one email at a time');
console.log('='.repeat(78));

for (const { msg, expect } of samples) {
  const r = analyzeGmailMessage(msg);
  analyzed.push(r);
  const problems = [];
  if (r.isSubscription !== expect.keep) problems.push(`keep=${r.isSubscription} (expected ${expect.keep})`);
  if (expect.reason && !expect.reason.test(r.rejectedReason || '')) problems.push(`reason="${r.rejectedReason}"`);
  if (expect.service && r.serviceName !== expect.service) problems.push(`service="${r.serviceName}"`);
  if (expect.amount !== undefined && r.amount !== expect.amount) problems.push(`amount=${r.amount}`);
  if (expect.currency && r.currency !== expect.currency) problems.push(`currency=${r.currency}`);
  if (expect.cycle && r.billingCycle !== expect.cycle) problems.push(`cycle=${r.billingCycle}`);
  if (expect.next && r.nextPaymentDate !== expect.next) problems.push(`next=${r.nextPaymentDate}`);
  if (expect.renewal && r.renewalDate !== expect.renewal) problems.push(`renewal=${r.renewalDate}`);
  if (expect.type && r.emailType !== expect.type) problems.push(`type=${r.emailType}`);
  if (expect.status && r.status !== expect.status) problems.push(`status=${r.status}`);

  const ok = problems.length === 0;
  if (ok) passed += 1;
  const verdict = r.isSubscription ? 'KEEP' : 'SKIP';
  console.log(`\n[${ok ? 'PASS' : 'FAIL'}] ${verdict}  "${r.subject}"`);
  if (r.isSubscription) {
    console.log(`       ${r.serviceName} | ${r.emailType} | ${r.currency || ''} ${r.amount ?? '-'} | ${r.billingCycle}` +
      ` | paid ${r.billingDate || '-'} | next ${r.nextPaymentDate || '-'} | renews ${r.renewalDate || '-'}` +
      ` | ${r.confidence}/100 ${r.confidenceLevel} | ${r.verificationStatus}`);
  } else {
    console.log(`       Reason: ${r.rejectedReason}`);
  }
  if (!ok) console.log(`       PROBLEM: ${problems.join(', ')}`);
}

console.log('\n' + '='.repeat(78));
console.log(' STEP 2 - merged into one row per service (no duplicates)');
console.log('='.repeat(78));
const subscriptions = mergeDetections(analyzed, { today: TODAY });
console.table(subscriptions.map((s) => ({
  service: s.serviceName,
  amount: s.amount === null ? '-' : `${s.currency} ${s.amount}`,
  cycle: s.billingCycle,
  lastPaid: s.lastPaymentDate || '-',
  nextPayment: s.nextPaymentDate ? `${s.nextPaymentDate} (${s.nextPaymentSource})` : '-',
  renewal: s.renewalDate || '-',
  status: s.status,
  confidence: `${s.confidence} ${s.confidenceLevel}`,
  verified: s.verificationStatus,
  emails: s.emailCount,
})));

const mergeChecks = [
  ['Netflix appears once', subscriptions.filter((s) => s.serviceName === 'Netflix').length === 1],
  ['Netflix has 2 payments', (subscriptions.find((s) => s.serviceName === 'Netflix') || {}).paymentCount === 2],
  ['Netflix next payment is 2027-01-05', (subscriptions.find((s) => s.serviceName === 'Netflix') || {}).nextPaymentDate === '2027-01-05'],
  ['JioHotstar is Cancelled', (subscriptions.find((s) => s.serviceName === 'JioHotstar') || {}).status === 'Cancelled'],
  ['No marketing / OTP / order rows', !subscriptions.some((s) => /amazon|paytm|morning/i.test(s.serviceName))],
];
for (const [name, ok] of mergeChecks) {
  if (ok) passed += 1;
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}`);
}

// ---------------------------------------------------------------------------
// STEP 3 - the full scan, using a FAKE Gmail account (no internet needed)
// ---------------------------------------------------------------------------
async function scannerChecks() {
  console.log('\n' + '='.repeat(78));
  console.log(' STEP 3 - full scan with a fake Gmail account');
  console.log('='.repeat(78));

  const byId = new Map(samples.map((s) => [s.msg.id, s.msg]));
  const allIds = [...byId.keys(), 'broken-email'];
  const calls = { list: 0, get: 0, busy: 0 };
  let askedQuery = '';

  // Looks like google.gmail({ version: 'v1', auth }) from the googleapis package
  const fakeGmail = {
    users: {
      messages: {
        list: async ({ q, maxResults, pageToken }) => {
          calls.list += 1;
          askedQuery = q;
          const start = Number(pageToken || 0);
          const page = allIds.slice(start, start + Math.min(maxResults, 5)); // 5 per page, to test paging
          const next = start + page.length < allIds.length ? String(start + page.length) : undefined;
          return { data: { messages: page.map((id) => ({ id })), nextPageToken: next } };
        },
        get: async ({ id, format }) => {
          calls.get += 1;
          if (format !== 'full') throw new Error('expected format full');
          if (id === 'chatgpt' && calls.busy === 0) {
            calls.busy += 1;
            const busy = new Error('Too many requests');
            busy.code = 429; // Gmail says "slow down" once -> scanner must retry
            throw busy;
          }
          if (id === 'broken-email') {
            const gone = new Error('Not found');
            gone.code = 404; // this one never works -> scanner must skip it and carry on
            throw gone;
          }
          return { data: byId.get(id) };
        },
      },
    },
  };

  const scan = await scanGmailForSubscriptions({ gmail: fakeGmail, today: TODAY, includeSkipped: true });
  console.log(`Scanned ${scan.scannedEmails} emails -> ${scan.detectedCount} subscriptions, ` +
    `${scan.skippedCount} skipped, ${scan.failedEmails} failed`);
  console.log('Skipped because:', scan.skippedReasons);

  const names = scan.subscriptions.map((s) => s.serviceName).sort().join(', ');
  const checks = [
    ['Uses the new Gmail search', askedQuery === GMAIL_SEARCH_QUERY],
    ['Reads every page of results', scan.scannedEmails === allIds.length && calls.list >= 3],
    ['Retries when Gmail says "slow down"', calls.busy === 1 && scan.subscriptions.some((s) => s.serviceName === 'ChatGPT')],
    ['Carries on when one email fails', scan.failedEmails === 1 && scan.success === true],
    ['Same 9 subscriptions as Step 2', names === subscriptions.map((s) => s.serviceName).sort().join(', ')],
    ['Lists the skipped emails with a reason', scan.skippedEmails.length === 5 && scan.skippedEmails.every((e) => e.reason)],
  ];

  // Same scan again, but with a plain access token instead of the googleapis client
  const realFetch = global.fetch;
  global.fetch = async (url) => {
    const u = new URL(url);
    if (u.pathname.endsWith('/messages')) {
      const data = (await fakeGmail.users.messages.list({
        q: u.searchParams.get('q'),
        maxResults: Number(u.searchParams.get('maxResults')),
        pageToken: u.searchParams.get('pageToken') || undefined,
      })).data;
      return { ok: true, status: 200, json: async () => data };
    }
    const id = decodeURIComponent(u.pathname.split('/').pop());
    if (id === 'broken-email') return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => byId.get(id) };
  };
  try {
    const tokenScan = await scanGmailForSubscriptions({ accessToken: 'fake-token', today: TODAY });
    checks.push(['Also works with an access token', tokenScan.detectedCount === scan.detectedCount]);
  } finally {
    global.fetch = realFetch;
  }
  return checks;
}

scannerChecks()
  .catch((error) => [['Full scan ran without crashing', false, error]])
  .then((scanChecks) => {
    for (const [name, ok, error] of scanChecks) {
      if (ok) passed += 1;
      console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${error ? ` - ${error.message}` : ''}`);
    }
    const total = samples.length + mergeChecks.length + scanChecks.length;
    console.log(`\nRESULT: ${passed}/${total} checks passed${passed === total ? ' - everything works!' : ' - something is wrong, send this output to Claude.'}\n`);
    process.exitCode = passed === total ? 0 : 1;
  });
