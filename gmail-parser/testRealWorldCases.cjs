/*
 * Real-world email cases that once gave wrong data in PayPlan (Dec 2026).
 * Personal details are removed; the wording and layout are the real ones.
 * Run:  node gmail-parser/testRealWorldCases.cjs
 */
const p = require('./gmailSubscriptionParser.cjs');

const TODAY = '2026-12-29';
let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed += 1;
  else failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  ->  ${detail}`}`);
}

function email(id, date, fromName, fromEmail, subject, text) {
  // Google Play receipts state the order date: keep it the same as the email's date
  text = text.replace('Order date: 1 Dec 2026', `Order date: ${orderDate(subject)}`);
  return { id, threadId: id, fromName, fromEmail, fromDomain: fromEmail.split('@')[1], subject, date, text, labelIds: ['INBOX'], hasListUnsubscribe: false, isBulk: false };
}
const PLAY = ['Google Play', 'googleplay-noreply@google.com'];
const orderDate = (subject) => (subject.match(/from (\d{1,2} \w{3} \d{4})/) || [])[1] || '1 Dec 2026';
const playReceipt = (intro, item, total, extra = '', when = '1 Dec 2026') =>
  `Google Play\nThank you\n${intro}\nOrder number: GPA.0000-0000-0000-00000\nOrder date: ${when}\nItem Price\n${item}\n${extra}Total: ${total}\nPayment method:\nUPI: PhonePe\nBy subscribing, you authorise us to charge you the subscription cost (as described above) automatically, charged to the payment method provided until cancelled.`;

// 1. Free trial: nothing paid now, the price starts when the trial ends
const trial = p.analyzeEmail(email('t1', '2026-12-24', ...PLAY, 'Your Google Play Order Receipt from 24 Dec 2026',
  playReceipt('You have signed up for a trial subscription from Google Digital Inc. on\nGoogle Play. Your trial will end on 24 Feb 2027. You will be automatically\ncharged the subscription cost (currently ₹149.00/month) at the end of your\ntrial unless cancelled.',
    'YouTube Premium (YouTube) ₹0.00', '₹0.00', 'Auto-renewing subscription\n')));
check('Trial: named YouTube Premium', trial.serviceName === 'YouTube Premium', trial.serviceName);
check('Trial: status Trial, not a payment', trial.status === 'Trial' && trial.emailType === 'trial_ending', `${trial.status} / ${trial.emailType}`);
check('Trial: price after the trial is ₹149 a month', trial.amount === 149 && trial.billingCycle === 'Monthly', `${trial.amount} ${trial.billingCycle}`);
check('Trial: first charge on 24 Feb 2027', trial.nextPaymentDate === '2027-02-24', trial.nextPaymentDate);

// 2. Introductory price that goes up later
const intro = p.analyzeEmail(email('t2', '2026-12-04', ...PLAY, 'Your Google Play Order Receipt from 4 Dec 2026',
  playReceipt("You've made a subscription purchase from Google Digital Inc. on Google\nPlay. You will be automatically charged ₹130.00/month for 3 months, then\n₹650.00/month starting on 4 Mar 2027, unless cancelled.",
    'Google AI Plus (2 TB) (Google One) (by Google LLC) ₹130.00/month', '₹130.00/month', 'Auto-renewing subscription\n')));
check('Intro price: service Google One, plan Google AI Plus (2 TB)', intro.serviceName === 'Google One' && intro.plan === 'Google AI Plus (2 TB)', `${intro.serviceName} / ${intro.plan}`);
check('Intro price: ₹130 a month now', intro.amount === 130 && intro.billingCycle === 'Monthly');
check('Intro price: goes up to ₹650 on 4 Mar 2027', intro.priceChange && intro.priceChange.amount === 650 && intro.priceChange.date === '2027-03-04', JSON.stringify(intro.priceChange));

// 3. Renewal of an app that is not in the known list
const nymph = p.analyzeEmail(email('t3', '2026-11-29', ...PLAY, 'Your Google Play Order Receipt from 29 Nov 2026',
  playReceipt('Your subscription from Nymph GmbH on Google Play has renewed. Manage your\nsubscriptions',
    'Nymph Plus (Nymph: Open-Minded Dating App) ₹179.00/month', '₹179.00/month', 'Auto-renewing subscription\n')));
check('Unknown app: found as "Nymph Plus" (was "Could not identify the service")', nymph.isSubscription && nymph.serviceName === 'Nymph Plus', `${nymph.serviceName} ${nymph.rejectedReason}`);
check('Unknown app: ₹179 a month, next charge 29 Dec 2026', nymph.amount === 179 && nymph.nextPaymentDate === '2026-12-29', `${nymph.amount} ${nymph.nextPaymentDate}`);

// 4. Every-3-months price, plain text and HTML table layout
const boo = p.analyzeEmail(email('t4', '2026-11-10', ...PLAY, 'Your Google Play Order Receipt from 10 Nov 2026',
  playReceipt('Your subscription from Boo Enterprises, Inc. on Google Play has renewed.',
    'Boo Infinity - 3 Months (Boo Dating App: Date & Friends) ₹100.00/3 months', '₹100.00/3 months', 'Auto-renewing subscription\n')));
check('3-monthly: "Boo Infinity", ₹100 Quarterly', boo.serviceName === 'Boo Infinity' && boo.amount === 100 && boo.billingCycle === 'Quarterly', `${boo.serviceName} ${boo.amount} ${boo.billingCycle}`);
const html = '<div>Your subscription from <span>Boo Enterprises, Inc.</span> on Google Play has renewed.</div><table><tr><td>Item </td><td>Price </td></tr></table>' +
  '<table><tr><td><span>Boo Infinity - 3 Months (Boo Dating App: Date &amp; Friends)</span></td><td><span>₹100.00/3 months</span></td></tr><tr><td>Auto-renewing subscription</td></tr></table>' +
  '<table><tr><td>Total: ₹100.00/3 months</td></tr></table><div>By subscribing, you authorise us to charge you the subscription cost automatically until cancelled.</div>';
const booHtml = p.analyzeGmailMessage({ id: 't4h', threadId: 't4h', labelIds: ['INBOX'], internalDate: String(Date.parse('2026-11-10T12:00:00Z')),
  payload: { mimeType: 'text/html', headers: [{ name: 'From', value: 'Google Play <googleplay-noreply@google.com>' }, { name: 'Subject', value: 'Your Google Play Order Receipt from 10 Nov 2026' }], body: { data: Buffer.from(html).toString('base64url') } } });
check('3-monthly (HTML table, as the website reads it): same result', booHtml.serviceName === 'Boo Infinity' && booHtml.billingCycle === 'Quarterly', `${booHtml.serviceName} ${booHtml.billingCycle} ${booHtml.rejectedReason}`);

// 5. One-time in-app purchase is not a subscription
const once = p.analyzeEmail(email('t5', '2026-05-13', ...PLAY, 'Your Google Play Order Receipt from 13 May 2026',
  "Google Play\nThank you\nYou've made a purchase from SCHMOOZE PRIVATE LIMITED on Google Play.\nOrder number: GPA.0000\nItem Price\n2 Compliments (Schmooze: Dating, Memes & Meet) ₹69.00\nTotal: ₹69.00\nPayment method:\nUPI: GPay"));
check('In-app purchase (₹69, no renewal) is rejected', !once.isSubscription && /one-time/i.test(once.rejectedReason || ''), once.rejectedReason);

// 6. A YouTube channel membership is not YouTube Premium
const member = p.analyzeEmail(email('t6', '2026-09-28', 'YouTube', 'noreply-purchases@youtube.com', 'Your membership to Samay Raina ends on Sep 4, 2026',
  "Sorry to see you go!\nYour payment for Samay Raina\n<http://www.youtube.com/channel/x> couldn't\nbe processed, so your membership has been canceled."));
check('Channel membership: named after the channel, not YouTube Premium', member.serviceName === 'YouTube membership: Samay Raina', member.serviceName);
check('Channel membership: cancelled', member.status === 'Cancelled', member.status);

// 7. "Your payment was unsuccessful" is a failed payment
const netflix = p.analyzeEmail(email('t7', '2026-06-15', 'Netflix', 'info@account.netflix.com', 'Your payment was unsuccessful',
  "Your payment didn't go through\nHeads up, there was a problem processing your payment.\nRetry Payment\nUpdate Payment Method\nThis message was emailed by Netflix as part of your Netflix membership."));
check('Netflix "payment was unsuccessful": Payment failed', netflix.isSubscription && netflix.status === 'Payment failed', `${netflix.status} ${netflix.rejectedReason}`);

// 8. A trial that ended (downgraded to free) is an ending, not a trial
const perplexity = p.analyzeEmail(email('t8', '2026-08-18', 'Perplexity', 'team@mail.perplexity.ai', 'Your Perplexity Pro trial has ended', "You've been downgraded to our free tier."));
check('"Trial has ended / downgraded to free": Cancelled', perplexity.status === 'Cancelled', perplexity.status);

// 9. Plan change: the newest plan (a trial started after the last payment) is what you have now
const plan100 = p.analyzeEmail(email('t9a', '2026-11-29', ...PLAY, 'Your Google Play Order Receipt from 29 Nov 2026',
  playReceipt("Your subscription from Google Digital Inc. on Google Play continues and\nyou've been charged.", '100 GB (Google One) (by Google LLC) ₹130.00/month', '₹130.00/month', 'Auto-renewing subscription\n')));
const plan400 = p.analyzeEmail(email('t9b', '2026-12-15', ...PLAY, 'Your Google Play Order Receipt from 15 Dec 2026',
  playReceipt('You have signed up for a trial subscription from Google Digital Inc. on\nGoogle Play. Your trial will end on 15 Dec 2027. You will be automatically\ncharged the subscription cost (currently ₹399.00/month) at the end of your\ntrial unless cancelled.',
    'Google AI Plus (400 GB) (Google One) (by Google LLC) ₹0.00', '₹0.00', 'Auto-renewing subscription\n')));
const merged = p.mergeDetections([plan100, intro, plan400], { today: TODAY });
const g1 = merged.find((s) => s.serviceName === 'Google One') || {};
check('Plan change: one Google One row', merged.filter((s) => s.serviceName === 'Google One').length === 1);
check('Plan change: newest plan shown (Google AI Plus 400 GB, Trial)', g1.plan === 'Google AI Plus (400 GB)' && g1.status === 'Trial', `${g1.plan} ${g1.status}`);
check('Plan change: ₹399 a month from 15 Dec 2027; old price rise not shown', g1.amount === 399 && g1.nextPaymentDate === '2027-12-15' && !g1.priceChange, `${g1.amount} ${g1.nextPaymentDate} ${JSON.stringify(g1.priceChange)}`);

console.log(`\nRESULT: ${passed}/${passed + failed} real-world checks passed`);
process.exit(failed ? 1 : 0);
