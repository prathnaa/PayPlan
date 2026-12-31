

import express from "express";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { google } from "googleapis";
import db from "./database.js";
import { JWT_SECRET } from "./config.js";
import gmailParser from "./gmailSubscriptionParser.cjs";

const { scanGmailForSubscriptions } = gmailParser;

const router = express.Router();


const FRONTEND_URL = "http://localhost:5173";

function getJwtSecret() {
  return JWT_SECRET;
}

function getGoogleConfig() {
  const {
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI,
    GMAIL_TOKEN_ENCRYPTION_KEY
  } = process.env;

  if (
    !GOOGLE_CLIENT_ID ||
    !GOOGLE_CLIENT_SECRET ||
    !GOOGLE_REDIRECT_URI ||
    !GMAIL_TOKEN_ENCRYPTION_KEY
  ) {
    throw new Error("Gmail configuration is incomplete.");
  }

  if (!/^[a-fA-F0-9]{64}$/.test(GMAIL_TOKEN_ENCRYPTION_KEY)) {
    throw new Error("Invalid Gmail encryption key.");
  }

  return {
    clientId: GOOGLE_CLIENT_ID,
    clientSecret: GOOGLE_CLIENT_SECRET,
    redirectUri: GOOGLE_REDIRECT_URI,
    encryptionKey: Buffer.from(GMAIL_TOKEN_ENCRYPTION_KEY, "hex")
  };
}

function createGoogleClient() {
  const config = getGoogleConfig();
  console.log("Google Client ID being used:", config.clientId);
  return new google.auth.OAuth2(
    config.clientId,
    config.clientSecret,
    config.redirectUri
  );
}

// ENCRYPT GMAIL TOKEN
function encryptToken(token) {
  const config = getGoogleConfig();
  const iv = crypto.randomBytes(12);

  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    config.encryptionKey,
    iv
  );

  const encrypted = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final()
  ]);

  return [
    iv.toString("hex"),
    cipher.getAuthTag().toString("hex"),
    encrypted.toString("hex")
  ].join(":");
}

// DECRYPT GMAIL TOKEN
function decryptToken(value) {
  const config = getGoogleConfig();

  const [iv, tag, encrypted] = value.split(":");

  if (!iv || !tag || !encrypted) {
    throw new Error("Invalid encrypted token.");
  }

  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    config.encryptionKey,
    Buffer.from(iv, "hex")
  );

  decipher.setAuthTag(Buffer.from(tag, "hex"));

  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, "hex")),
    decipher.final()
  ]).toString("utf8");
}

// AUTHENTICATE DECIVIO USER
function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      message: "Please login first."
    });
  }

  try {
    const decoded = jwt.verify(
      authHeader.split(" ")[1],
      getJwtSecret()
    );

    const user = db.prepare(
      "SELECT id, name, email FROM users WHERE id = ?"
    ).get(decoded.userId);

    if (!user) {
      return res.status(401).json({
        message: "User not found."
      });
    }

    req.user = user;
    next();

  } catch (error) {
    return res.status(401).json({
      message: "Invalid or expired login session."
    });
  }
}

// GET CONNECTED USER'S GMAIL CLIENT
function getGmailClient(userId) {
  const connection = db.prepare(`
    SELECT gmail_email, encrypted_refresh_token
    FROM gmail_connections
    WHERE user_id = ?
  `).get(userId);

  if (!connection) {
    throw new Error("Please connect your Gmail account first.");
  }

  const oauth2Client = createGoogleClient();

  oauth2Client.setCredentials({
    refresh_token: decryptToken(
      connection.encrypted_refresh_token
    )
  });

  return {
    gmail: google.gmail({
      version: "v1",
      auth: oauth2Client
    }),
    email: connection.gmail_email
  };
}

// SHAPE ONE DETECTED SUBSCRIPTION FOR THE "DETECTED SUBSCRIPTIONS" PANEL
// Keeps the field names the panel already uses (service, amount, currency,
// billingCycle, confidence) and adds the new details.
function toPanelItem(subscription) {
  const latestEmail = subscription.evidence[0] || {};

  return {
    id: subscription.id,
    service: subscription.serviceName,
    amount: subscription.amount,
    currency: subscription.currency || "INR",
    billingCycle: subscription.billingCycle,
    category: subscription.category,
    lastPaymentDate: subscription.lastPaymentDate,
    nextPaymentDate: subscription.nextPaymentDate,
    renewalDate: subscription.renewalDate,
    endDate: subscription.endDate,
    dateSources: {
      nextPaymentDate: subscription.nextPaymentSource,
      renewalDate: subscription.renewalSource
    },
    status: subscription.status,
    plan: subscription.plan || null,
    priceChange: subscription.priceChange || null,
    confidence: subscription.confidenceLevel,
    confidenceScore: subscription.confidence,
    verificationStatus: subscription.verificationStatus,
    paidVia: subscription.paidVia,
    paymentCount: subscription.paymentCount,
    emailCount: subscription.emailCount,
    emailDate: latestEmail.date || null,
    subject: latestEmail.subject || "",
    evidence: subscription.evidence,
    source: "Gmail"
  };
}

// CONNECT GMAIL
router.get("/connect", authenticateToken, (req, res) => {
  try {
    const oauth2Client = createGoogleClient();

    const state = jwt.sign(
      {
        userId: req.user.id,
        purpose: "gmail-oauth"
      },
      getJwtSecret(),
      { expiresIn: "10m" }
    );

    const authorizationUrl = oauth2Client.generateAuthUrl({
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: true,
      scope: [
        "https://www.googleapis.com/auth/gmail.readonly"
      ],
      state
    });

    res.json({ authorizationUrl });

  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Could not start Gmail connection."
    });
  }
});

// GOOGLE OAUTH CALLBACK
router.get("/callback", async (req, res) => {
  try {
    const { code, state, error } = req.query;

    if (error || !code || !state) {
      return res.redirect(`${FRONTEND_URL}/gmail?gmail=denied`);
    }

    const decoded = jwt.verify(state, getJwtSecret());

    if (decoded.purpose !== "gmail-oauth") {
      return res.redirect(`${FRONTEND_URL}/gmail?gmail=invalid`);
    }

    const user = db.prepare(
      "SELECT id FROM users WHERE id = ?"
    ).get(decoded.userId);

    if (!user) {
      return res.redirect(`${FRONTEND_URL}/gmail?gmail=invalid`);
    }

    const oauth2Client = createGoogleClient();

    const { tokens } = await oauth2Client.getToken(code);

    oauth2Client.setCredentials(tokens);

    const gmail = google.gmail({
      version: "v1",
      auth: oauth2Client
    });

    const profile = await gmail.users.getProfile({
      userId: "me"
    });

    const gmailEmail = profile.data.emailAddress;

    const existing = db.prepare(`
      SELECT encrypted_refresh_token
      FROM gmail_connections
      WHERE user_id = ?
    `).get(user.id);

    let encryptedRefreshToken;

    if (tokens.refresh_token) {
      encryptedRefreshToken = encryptToken(tokens.refresh_token);
    } else if (existing) {
      encryptedRefreshToken = existing.encrypted_refresh_token;
    } else {
      throw new Error("Google did not provide a refresh token.");
    }

    db.prepare(`
      INSERT INTO gmail_connections (
        user_id,
        gmail_email,
        encrypted_refresh_token,
        updated_at
      )
      VALUES (?, ?, ?, CURRENT_TIMESTAMP)

      ON CONFLICT(user_id)
      DO UPDATE SET
        gmail_email = excluded.gmail_email,
        encrypted_refresh_token = excluded.encrypted_refresh_token,
        updated_at = CURRENT_TIMESTAMP
    `).run(
      user.id,
      gmailEmail,
      encryptedRefreshToken
    );

    res.redirect(`${FRONTEND_URL}/gmail?gmail=connected`);

  } catch (error) {
    console.error("Gmail callback error:", error);

    res.redirect(`${FRONTEND_URL}/gmail?gmail=error`);
  }
});

// CHECK CONNECTION
router.get("/status", authenticateToken, (req, res) => {
  try {
    const connection = db.prepare(`
      SELECT gmail_email, created_at, updated_at
      FROM gmail_connections
      WHERE user_id = ?
    `).get(req.user.id);

    res.json({
      connected: Boolean(connection),
      connection: connection || null
    });

  } catch (error) {
    res.status(500).json({
      message: "Could not check Gmail connection."
    });
  }
});

// AUTOMATIC SUBSCRIPTION SCANNER
// gmailSubscriptionParser.cjs does the work: it skips adverts, newsletters,
// OTPs and one-time orders, finds real payment / subscription emails, reads
// the amount, billing cycle, billing / next payment / renewal dates, and
// returns ONE row per service (no duplicates). Gmail is only read.
router.post("/scan", authenticateToken, async (req, res) => {
  try {
    const { gmail, email } = getGmailClient(req.user.id);

    const result = await scanGmailForSubscriptions({
      gmail,
      maxEmails: 150
    });

    const subscriptions = result.subscriptions.map(toPanelItem);

    console.log(
      `Gmail scan for user ${req.user.id}: ${result.scannedEmails} emails read, ` +
      `${subscriptions.length} subscriptions found, ${result.skippedCount} emails skipped, ` +
      `${result.failedEmails} emails could not be read`
    );

    return res.json({
      success: true,
      gmailEmail: email,
      scannedEmails: result.scannedEmails,
      detectedCount: subscriptions.length,
      skippedCount: result.skippedCount,
      skippedReasons: result.skippedReasons,
      failedEmails: result.failedEmails,
      subscriptions,
      message: "Gmail scanning completed. Please review the detected subscriptions."
    });

  } catch (error) {
    console.error("Gmail scanning error:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Unable to scan Gmail."
    });
  }
});

// DISCONNECT GMAIL
router.delete("/disconnect", authenticateToken, async (req, res) => {
  try {
    const connection = db.prepare(`
      SELECT encrypted_refresh_token
      FROM gmail_connections
      WHERE user_id = ?
    `).get(req.user.id);

    if (!connection) {
      return res.json({
        message: "Gmail is not connected."
      });
    }

    try {
      const oauth2Client = createGoogleClient();

      const refreshToken = decryptToken(
        connection.encrypted_refresh_token
      );

      await oauth2Client.revokeToken(refreshToken);

    } catch (error) {
      console.error("Token revocation warning:", error.message);
    }

    db.prepare(`
      DELETE FROM gmail_connections
      WHERE user_id = ?
    `).run(req.user.id);

    res.json({
      message: "Gmail disconnected successfully."
    });

  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Could not disconnect Gmail."
    });
  }
});

export default router;
