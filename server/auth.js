
import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import db from "./database.js";
import { JWT_SECRET } from "./config.js";

const router = express.Router();


// AUTHENTICATION MIDDLEWARE
function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      message: "Please login to access your profile."
    });
  }

  try {
    const token = authHeader.split(" ")[1];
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

// REGISTER
router.post("/register", async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        message: "Please fill in all fields."
      });
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2) {
      return res.status(400).json({
        message: "Name must contain at least 2 characters."
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({
        message: "Please enter a valid email address."
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        message: "Password must contain at least 8 characters."
      });
    }

    const existingUser = db.prepare(
      "SELECT id FROM users WHERE email = ?"
    ).get(cleanEmail);

    if (existingUser) {
      return res.status(409).json({
        message: "An account with this email already exists."
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const result = db.prepare(`
      INSERT INTO users (name, email, password)
      VALUES (?, ?, ?)
    `).run(cleanName, cleanEmail, hashedPassword);

    const token = jwt.sign(
      { userId: result.lastInsertRowid },
      JWT_SECRET,
      { expiresIn: "7d" }
    );

    return res.status(201).json({
      message: "Your PayPlan account has been created successfully!",
      token,
      user: {
        id: result.lastInsertRowid,
        name: cleanName,
        email: cleanEmail
      }
    });

  } catch (error) {
    console.error("Registration error:", error);

    return res.status(500).json({
      message: "Something went wrong during registration."
    });
  }
});

// LOGIN
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        message: "Please enter your email and password."
      });
    }

    const cleanEmail = email.trim().toLowerCase();

    const user = db.prepare(`
      SELECT id, name, email, password
      FROM users
      WHERE email = ?
    `).get(cleanEmail);

    if (!user) {
      return res.status(401).json({
        message: "Invalid email or password."
      });
    }

    const passwordMatches = await bcrypt.compare(
      password,
      user.password
    );

    if (!passwordMatches) {
      return res.status(401).json({
        message: "Invalid email or password."
      });
    }

    const token = jwt.sign(
      { userId: user.id },
      JWT_SECRET,
      { expiresIn: "7d" }
    );

    return res.json({
      message: "Login successful!",
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email
      }
    });

  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      message: "Something went wrong during login."
    });
  }
});

// GET PROFILE
router.get("/profile", authenticateToken, (req, res) => {
  try {
    const user = db.prepare(`
      SELECT id, name, email, created_at
      FROM users
      WHERE id = ?
    `).get(req.user.id);

    if (!user) {
      return res.status(404).json({
        message: "User account not found."
      });
    }

    return res.json({ user });

  } catch (error) {
    console.error("Profile error:", error);

    return res.status(500).json({
      message: "Could not load your profile."
    });
  }
});

// UPDATE PROFILE
router.put("/profile", authenticateToken, (req, res) => {
  try {
    const { name, email } = req.body;

    if (!name || !email) {
      return res.status(400).json({
        message: "Name and email are required."
      });
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2) {
      return res.status(400).json({
        message: "Name must contain at least 2 characters."
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({
        message: "Please enter a valid email address."
      });
    }

    const existingEmail = db.prepare(`
      SELECT id FROM users
      WHERE email = ? AND id != ?
    `).get(cleanEmail, req.user.id);

    if (existingEmail) {
      return res.status(409).json({
        message: "This email is already being used by another account."
      });
    }

    db.prepare(`
      UPDATE users
      SET name = ?, email = ?
      WHERE id = ?
    `).run(cleanName, cleanEmail, req.user.id);

    return res.json({
      message: "Profile updated successfully!",
      user: {
        id: req.user.id,
        name: cleanName,
        email: cleanEmail
      }
    });

  } catch (error) {
    console.error("Update profile error:", error);

    return res.status(500).json({
      message: "Could not update your profile."
    });
  }
});

// CHANGE PASSWORD
router.put("/change-password", authenticateToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        message: "Please fill in both password fields."
      });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        message: "New password must contain at least 8 characters."
      });
    }

    const user = db.prepare(`
      SELECT password FROM users
      WHERE id = ?
    `).get(req.user.id);

    if (!user) {
      return res.status(404).json({
        message: "User account not found."
      });
    }

    const passwordMatches = await bcrypt.compare(
      currentPassword,
      user.password
    );

    if (!passwordMatches) {
      return res.status(401).json({
        message: "Your current password is incorrect."
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 12);

    db.prepare(`
      UPDATE users
      SET password = ?
      WHERE id = ?
    `).run(hashedPassword, req.user.id);

    return res.json({
      message: "Password changed successfully!"
    });

  } catch (error) {
    console.error("Change password error:", error);

    return res.status(500).json({
      message: "Could not change your password."
    });
  }
});

export default router;
