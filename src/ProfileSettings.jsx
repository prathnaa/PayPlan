
import React, { useEffect, useState } from "react";

import { backendAccountService } from "./accountBackendService";

// service: where the account lives (your PC backend by default, or Claude when hosted there)
export default function ProfileSettings({ onClose, onUserUpdated, service = backendAccountService }) {
  const [profile, setProfile] = useState({
    name: "",
    email: "",
    created_at: ""
  });

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState("success");

  useEffect(() => {
    async function loadProfile() {
      try {
        const user = await service.getProfile();

        setProfile(user);
        setName(user.name);
        setEmail(user.email);

      } catch (error) {
        setMessage(error.message);
        setMessageType("error");
      } finally {
        setLoading(false);
      }
    }

    loadProfile();
  }, [service]);

  function showMessage(text, type = "success") {
    setMessage(text);
    setMessageType(type);
  }

  async function handleProfileUpdate(e) {
    e.preventDefault();
    setSaving(true);
    setMessage("");

    try {
      const data = await service.updateProfile(name, email);

      setProfile(data.user);

      if (onUserUpdated) {
        onUserUpdated(data.user);
      }

      showMessage(data.message);

    } catch (error) {
      showMessage(error.message, "error");
    } finally {
      setSaving(false);
    }
  }

  async function handlePasswordChange(e) {
    e.preventDefault();
    setMessage("");

    if (newPassword.length < 8) {
      showMessage("New password must contain at least 8 characters.", "error");
      return;
    }

    if (newPassword !== confirmPassword) {
      showMessage("New passwords do not match.", "error");
      return;
    }

    setSaving(true);

    try {
      const data = await service.changePassword(currentPassword, newPassword);

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");

      showMessage(data.message);

    } catch (error) {
      showMessage(error.message, "error");
    } finally {
      setSaving(false);
    }
  }

  const fieldStyle = {
    width: "100%",
    padding: "12px 14px",
    marginTop: "7px",
    borderRadius: "9px",
    border: "1px solid #333333",
    background: "#0d0d0d",
    color: "#ffffff",
    outline: "none",
    boxSizing: "border-box"
  };

  const labelStyle = {
    display: "block",
    marginTop: "17px",
    color: "#cbd5e1",
    fontSize: "14px",
    fontWeight: "600"
  };

  const buttonStyle = {
    padding: "11px 18px",
    background: "#6366f1",
    color: "white",
    border: "none",
    borderRadius: "9px",
    fontWeight: "600",
    cursor: "pointer"
  };

  if (loading) {
    return (
      <div style={overlayStyle}>
        <div style={panelStyle}>
          <h2>Loading your profile...</h2>
        </div>
      </div>
    );
  }

  return (
    <div style={overlayStyle}>
      <div style={panelStyle}>
        <div style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px"
        }}>
          <div>
            <h2 style={{ margin: 0, color: "white" }}>
              Account Settings
            </h2>
            <p style={{ color: "#94a3b8", marginTop: "7px" }}>
              Manage your PayPlan account
            </p>
          </div>

          <button
            onClick={onClose}
            style={{
              ...buttonStyle,
              background: "#262626"
            }}
          >
            Close
          </button>
        </div>

        {message && (
          <div style={{
            marginTop: "18px",
            padding: "12px",
            borderRadius: "9px",
            background: messageType === "error"
              ? "#451d2b"
              : "#123b30",
            color: messageType === "error"
              ? "#fca5a5"
              : "#86efac"
          }}>
            {message}
          </div>
        )}

        <div style={{
          marginTop: "22px",
          padding: "18px",
          borderRadius: "12px",
          background: "#141414"
        }}>
          <h3 style={{ color: "white", marginTop: 0 }}>
            My Profile
          </h3>

          <p style={{ color: "#94a3b8", fontSize: "13px" }}>
            Account ID: {profile.id}
          </p>

          <p style={{ color: "#94a3b8", fontSize: "13px" }}>
            Member since: {profile.created_at
              ? new Date(profile.created_at).toLocaleDateString()
              : "Not available"}
          </p>

          <form onSubmit={handleProfileUpdate}>
            <label style={labelStyle}>Full Name</label>
            <input
              style={fieldStyle}
              value={name}
              onChange={e => setName(e.target.value)}
              required
              minLength={2}
            />

            <label style={labelStyle}>Email Address</label>
            <input
              style={fieldStyle}
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
            />

            <button
              type="submit"
              disabled={saving}
              style={{ ...buttonStyle, marginTop: "18px" }}
            >
              {saving ? "Saving..." : "Save Profile"}
            </button>
          </form>
        </div>

        <div style={{
          marginTop: "20px",
          padding: "18px",
          borderRadius: "12px",
          background: "#141414"
        }}>
          <h3 style={{ color: "white", marginTop: 0 }}>
            Change Password
          </h3>

          <form onSubmit={handlePasswordChange}>
            <label style={labelStyle}>Current Password</label>
            <input
              style={fieldStyle}
              type="password"
              value={currentPassword}
              onChange={e => setCurrentPassword(e.target.value)}
              required
            />

            <label style={labelStyle}>New Password</label>
            <input
              style={fieldStyle}
              type="password"
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              minLength={8}
              required
            />

            <label style={labelStyle}>Confirm New Password</label>
            <input
              style={fieldStyle}
              type="password"
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              minLength={8}
              required
            />

            <button
              type="submit"
              disabled={saving}
              style={{ ...buttonStyle, marginTop: "18px" }}
            >
              {saving ? "Please wait..." : "Update Password"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

const overlayStyle = {
  position: "fixed",
  inset: 0,
  zIndex: 10000,
  background: "rgba(0, 0, 0, 0.85)",
  display: "flex",
  justifyContent: "center",
  alignItems: "center",
  padding: "20px",
  overflowY: "auto"
};

const panelStyle = {
  width: "100%",
  maxWidth: "620px",
  maxHeight: "90vh",
  overflowY: "auto",
  background: "#000000",
  border: "1px solid #333333",
  borderRadius: "18px",
  padding: "24px",
  color: "white",
  boxSizing: "border-box"
};
