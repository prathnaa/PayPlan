
// config.js must be first: it loads .env and the login secret before anything else.
import { JWT_SECRET } from "./config.js";
import express from "express";
import cors from "cors";
import jwt from "jsonwebtoken";
import db from "./database.js";
import authRoutes from "./auth.js";
import gmailRoutes from "./gmail.js";

const app = express();
const PORT = 5001;

// Allowed data categories
const ALLOWED_DATA_KEYS = [
  "decivio-subscriptions",
  "decivio-monthly-budget",
  "decivio-weekly-usage",
  "decivio-payment-records"
];

// MIDDLEWARE
app.use(cors({
  origin: "http://localhost:5173",
  credentials: true
}));

app.use(express.json({ limit: "2mb" }));

app.use((req, res, next) => {
  console.log("REQUEST:", req.method, req.url);
  next();
});
console.log("REQUEST LOGGER REGISTERED");
// AUTHENTICATION MIDDLEWARE
function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      message: "Please login to access your data."
    });
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, JWT_SECRET);

    const user = db.prepare(
      "SELECT id, name, email FROM users WHERE id = ?"
    ).get(decoded.userId);

    if (!user) {
      return res.status(401).json({
        message: "User account not found."
      });
    }

    req.user = user;
    next();

  } catch (error) {
    return res.status(401).json({
      message: "Your session is invalid or expired. Please login again."
    });
  }
}

// AUTHENTICATION ROUTES
app.use("/api/auth", authRoutes);

// GMAIL INTEGRATION ROUTES
app.use("/api/gmail", gmailRoutes);

// LOGGED-IN USER PROFILE
app.get("/api/auth/me", authenticateToken, (req, res) => {
  res.json({
    message: "User authenticated successfully.",
    user: req.user
  });
});

// GET USER DATA
app.get("/api/data/:dataKey", authenticateToken, (req, res) => {
  try {
    const { dataKey } = req.params;

    if (!ALLOWED_DATA_KEYS.includes(dataKey)) {
      return res.status(400).json({
        message: "Invalid data category."
      });
    }

    const record = db.prepare(`
      SELECT data_json
      FROM user_data
      WHERE user_id = ? AND data_key = ?
    `).get(req.user.id, dataKey);

    if (!record) {
      return res.json({
        data: null
      });
    }

    return res.json({
      data: JSON.parse(record.data_json)
    });

  } catch (error) {
    console.error("Data retrieval error:", error);

    return res.status(500).json({
      message: "Unable to retrieve your data."
    });
  }
});

// SAVE OR UPDATE USER DATA
app.put("/api/data/:dataKey", authenticateToken, (req, res) => {
  try {
    const { dataKey } = req.params;
    const { data } = req.body;

    if (!ALLOWED_DATA_KEYS.includes(dataKey)) {
      return res.status(400).json({
        message: "Invalid data category."
      });
    }

    if (data === undefined) {
      return res.status(400).json({
        message: "Data is required."
      });
    }

    const dataJson = JSON.stringify(data);

    if (dataJson === undefined) {
      return res.status(400).json({
        message: "Data must be valid JSON."
      });
    }

    db.prepare(`
      INSERT INTO user_data (
        user_id,
        data_key,
        data_json,
        updated_at
      )
      VALUES (?, ?, ?, CURRENT_TIMESTAMP)

      ON CONFLICT(user_id, data_key)
      DO UPDATE SET
        data_json = excluded.data_json,
        updated_at = CURRENT_TIMESTAMP
    `).run(req.user.id, dataKey, dataJson);

    return res.json({
      message: "Your data has been saved successfully."
    });

  } catch (error) {
    console.error("Data saving error:", error);

    return res.status(500).json({
      message: "Unable to save your data."
    });
  }
});

// HOME ROUTE
app.get("/", (req, res) => {
  res.json({
    message: "PayPlan Backend is running successfully!"
  });
});

// DATABASE HEALTH CHECK
app.get("/api/health", (req, res) => {
  try {
    db.prepare("SELECT 1").get();

    res.json({
      message: "PayPlan database is connected successfully!",
      database: "SQLite",
      status: "Connected"
    });

  } catch (error) {
    res.status(500).json({
      message: "Database connection failed"
    });
  }
});

// START SERVER
app.listen(PORT, () => {
  console.log(
    "PayPlan backend running at http://localhost:" + PORT
  );
});
