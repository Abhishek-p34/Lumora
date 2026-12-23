import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import Icon from "./Icon";
import { useEffect, useState } from "react";
import API from "../services/api";
import { getMessageSocket } from "../services/socket";
import "./Navbar.css";

export default function Navbar() {
  const location = useLocation();
  const { pathname, hash } = location;
  const navigate = useNavigate();
  const token = localStorage.getItem("token");
  const signedIn = Boolean(token);
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!token) return;
    const socket = getMessageSocket();
    let request;
    function clearBadge() {
      request?.abort();
      setUnread(0);
    }
    function refresh(event) {
      if (event?.type === "activity-read" && event.detail === "all") setUnread(0);
      request?.abort();
      request = new AbortController();
      API.get("/activity", { params: { count: 1 }, signal: request.signal })
        .then(({ data }) => setUnread(data.unread)).catch(() => {});
    }
    socket.on("activity:changed", refresh);
    socket.on("connect", refresh);
    window.addEventListener("activity-read", refresh);
    window.addEventListener("activity-clear", clearBadge);
    window.addEventListener("focus", refresh);
    const poll = setInterval(() => { if (!document.hidden && !socket.connected) refresh(); }, 20000);
    refresh();
    socket.connect();
    return () => {
      request?.abort();
      clearInterval(poll);
      socket.off("activity:changed", refresh);
      socket.off("connect", refresh);
      window.removeEventListener("activity-read", refresh);
      window.removeEventListener("activity-clear", clearBadge);
      window.removeEventListener("focus", refresh);
      socket.disconnect();
    };
  }, [token]);
  if (["/login", "/register", "/forgot-password"].includes(pathname)) return null;

  function logout() {
    setUnread(0);
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    navigate("/login", { replace: true });
  }

  const links = signedIn
    ? [["Home", "/"], ["Explore", "/explore"], ["Create", "/#create"], ["Messages", "/messages"], ["Activity", "/activity"], ["Wellbeing", "/wellbeing"], ["Profile", "/profile"]]
    : [["Explore", "/explore"], ["Sign in", "/login"], ["Register", "/register"]];

  return <nav className="rail" aria-label="Main navigation">
    <Link className="wordmark" to="/" aria-label="Lumora home">
      <img src="/lumora.svg" alt="" /><span>Lumora</span>
    </Link>
    <div className="destinations">
      {links.map(([name, to]) => (
        <NavLink key={name} to={to} aria-label={name}
          state={name === "Activity" ? { background: location } : undefined}
          onClick={(event) => {
            if (name === "Activity" && pathname === "/activity") {
              event.preventDefault();
              if (location.state?.background) navigate(-1);
              else navigate("/");
            }
          }}
          aria-current={pathname === "/" && (name === "Create") !== (hash === "#create") ? "false" : "page"}
          className={({ isActive }) => isActive && (pathname !== "/" || (name === "Create") === (hash === "#create")) ? "selected" : ""}>
          {signedIn && <span className="nav-glyph"><Icon name={name === "Activity" ? "Like" : name} />
            {name === "Activity" && unread > 0 && <b className="activity-count">{unread > 99 ? "99+" : unread}</b>}
          </span>}
          <span className={signedIn ? "rail-label" : ""}>{name}</span>
        </NavLink>
      ))}
    </div>
    {signedIn && <button aria-label="Log out" onClick={logout}><Icon name="Logout" /><span className="rail-label">Log out</span></button>}
  </nav>;
}
