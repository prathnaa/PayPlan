import React, { useState } from "react";
import "./Auth.css";
import { backendAccountService } from "./accountBackendService";
import { PayPlanMark } from "./PayPlanLogo";

/*
 * PAYPLAN - Login / Register page (same look as the dashboard)
 *
 * authService (optional): where accounts live. Your PC backend by default;
 *   the Claude-hosted version passes its own.
 * notice (optional): a message shown when the page opens, e.g.
 *   { type: "success", text: "You have logged out." }
 *   { type: "info", text: "Your session has expired. Please log in again." }
 */

const FEATURES = [
  { icon: "✉", title: "Gmail Import", text: "Find the subscriptions you pay for in your inbox" },
  { icon: "◷", title: "Renewal Tracker", text: "See every renewal date before it charges you" },
  { icon: "◉", title: "Screen Time & Value", text: "Check if each app is worth its price" },
  { icon: "⌕", title: "Waste Detector", text: "Spot subscriptions that waste money" }
];

export default function Auth({ onLogin, notice, authService = backendAccountService }) {
  const [isLogin, setIsLogin] = useState(true);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState(notice?.text || "");
  const [messageType, setMessageType] = useState(notice?.type || "error");
  const [loading, setLoading] = useState(false);

  function switchTo(loginMode) {
    setIsLogin(loginMode);
    setMessage("");
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setMessage("");
    setLoading(true);

    try {
      // Registration: return to login page.
      if (!isLogin) {
        await authService.register(name, email, password);
        setMessage(
          "Account created successfully! Please login with your email and password."
        );
        setMessageType("success");
        setIsLogin(true);
        setPassword("");
        return;
      }

      // Login: the service checks the password and remembers the login.
      const user = await authService.login(email, password);
      onLogin(user);
    } catch (error) {
      setMessage((error && error.message) || "Something went wrong. Please try again.");
      setMessageType("error");
    } finally {
      setLoading(false);
    }
  }

  const messageClass =
    messageType === "success"
      ? "auth-message auth-success"
      : messageType === "info"
        ? "auth-message auth-info"
        : "auth-message";

  return (
    <div className="auth-page">
      <aside className="auth-showcase">
        <div className="auth-brand">
          <div className="auth-logo"><PayPlanMark title="PayPlan" /></div>
          <div>
            <h1>Pay<em className="brand-accent">Plan</em></h1>
            <p>SUBSCRIPTION PLANNER</p>
          </div>
        </div>

        <section className="auth-banner">
          <p className="auth-eyebrow">WELCOME TO PAYPLAN</p>
          <h2>Take Control of Your Subscriptions</h2>
          <p>Track spending, manage renewals and make smarter subscription decisions.</p>
          <span className="auth-banner-star" aria-hidden="true"><PayPlanMark className="logo-watermark" /></span>
        </section>

        <ul className="auth-features">
          {FEATURES.map((feature) => (
            <li key={feature.title}>
              <span className="auth-feature-icon" aria-hidden="true">{feature.icon}</span>
              <div>
                <h3>{feature.title}</h3>
                <p>{feature.text}</p>
              </div>
            </li>
          ))}
        </ul>

        <div className="auth-bottom">PAYPLAN © 2026</div>
      </aside>

      <main className="auth-main">
        <div className="auth-card">
          <div className="auth-heading">
            <p className="auth-eyebrow">{isLogin ? "SIGN IN" : "NEW ACCOUNT"}</p>
            <h2>
              {isLogin ? "Welcome Back!" : "Create Your Account"}
            </h2>
            <p>
              {isLogin
                ? "Sign in to manage your subscriptions."
                : "Join PayPlan and manage your subscriptions smarter."}
            </p>
          </div>

          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={isLogin}
              className={isLogin ? "active" : ""}
              onClick={() => switchTo(true)}
            >
              Login
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={!isLogin}
              className={!isLogin ? "active" : ""}
              onClick={() => switchTo(false)}
            >
              Register
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            {!isLogin && (
              <div className="auth-field">
                <label htmlFor="auth-name">Full Name</label>
                <input
                  id="auth-name"
                  type="text"
                  placeholder="Enter your full name"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  minLength={2}
                />
              </div>
            )}

            <div className="auth-field">
              <label htmlFor="auth-email">Email Address</label>
              <input
                id="auth-email"
                type="email"
                placeholder="Enter your email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="auth-field">
              <label htmlFor="auth-password">Password</label>
              <input
                id="auth-password"
                type="password"
                placeholder="Enter your password"
                autoComplete={isLogin ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
              />
              {!isLogin && <small className="auth-hint">At least 8 characters.</small>}
            </div>

            {message && (
              <div className={messageClass} role="status">
                {message}
              </div>
            )}

            <button
              type="submit"
              className="auth-submit"
              disabled={loading}
            >
              {loading
                ? "Please wait..."
                : isLogin
                  ? "Login to PayPlan →"
                  : "Create Account →"}
            </button>
          </form>

          <div className="auth-footer">
            <p>
              {isLogin
                ? "Don't have an account?"
                : "Already have an account?"}
              {" "}
              <button
                type="button"
                onClick={() => switchTo(!isLogin)}
              >
                {isLogin ? "Register here" : "Login here"}
              </button>
            </p>
          </div>
        </div>

        <div className="auth-legal">© 2026 PayPlan Subscription Planner</div>
      </main>
    </div>
  );
}
