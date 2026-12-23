import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import API from "../services/api";
import "./Login.css";

export default function Recovery() {
  const token = useLocation().hash.slice(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const password = fields.get("password");
    if (token && password !== fields.get("confirm")) return setError("Passwords must match.");
    setBusy(true);
    setError("");
    try {
      const { data } = token
        ? await API.post("/auth/reset-password", { token, password })
        : await API.post("/auth/forgot-password", { email: fields.get("email") });
      if (token) {
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        window.history.replaceState(null, "", "/forgot-password");
      }
      setDone(data.message);
    } catch (err) {
      setError(err.response?.data?.message || "Could not reach Lumora. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="login-page">
    <div className="login-card">
      <div className="login-brand"><h1><img src="/lumora.svg" alt="" />Lumora</h1></div>
      <div className="login-heading">
        <h2>{token ? "Choose a new password" : "Forgot password?"}</h2>
        <p role="status">{done || (token ? "Use at least 8 characters." : "Enter your account email to receive a reset link.")}</p>
      </div>
      {!done && <form onSubmit={submit}>
        {token ? ["password", "confirm"].map(name => <div key={name} className="form-group">
          <label htmlFor={name}>{name === "password" ? "New password" : "Confirm password"}</label>
          <input id={name} name={name} type="password" autoComplete="new-password" minLength={8} required />
        </div>) : <div className="form-group">
          <label htmlFor="email">Email address</label>
          <input id="email" name="email" type="email" autoComplete="email" required />
        </div>}
        {error && <p role="alert" className="login-error">{error}</p>}
        <button className="login-button" disabled={busy}>{busy ? "Please wait…" : token ? "Change password" : "Email reset link"}</button>
      </form>}
      <div className="login-footer">
        {token && !done && <p><Link to="/forgot-password" onClick={() => setError("")}>Request another link</Link></p>}
        <Link to="/login">Back to sign in</Link>
      </div>
    </div>
  </div>;
}
