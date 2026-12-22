import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import API from "../services/api";
import { getMessageSocket } from "../services/socket";
import Icon from "../components/Icon";
import "./Activity.css";

const labels = { follow: "started following you.", like: "liked your post.",
  comment: "commented on your post.", message: "sent you a message." };
const filters = { all: "All", follow: "Follows", like: "Likes", comment: "Comments", message: "Messages" };

function group(item, now) {
  const date = new Date(item.createdAt);
  const today = new Date(now).setHours(0, 0, 0, 0);
  if (date >= today) return "Today";
  if (date >= today - 86400000) return "Yesterday";
  if (date >= today - 6 * 86400000) return "This week";
  if (date >= today - 30 * 86400000) return "This month";
  return "Earlier";
}

function age(item, now) {
  const minutes = Math.floor((now - Date.parse(item.createdAt)) / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return minutes + "m";
  if (minutes < 1440) return Math.floor(minutes / 60) + "h";
  return Math.floor(minutes / 1440) + "d";
}

export default function Activity({ drawer = false }) {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState("");
  const request = useRef(null);
  const panel = useRef(null);
  const synced = useRef(false);

  const load = useCallback(async (before) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    try {
      let warning = "";
      if (!synced.current) {
        try {
          await API.post("/activity/sync", {}, { signal });
          synced.current = true;
        } catch {
          if (signal.aborted) return;
          warning = "Older activity could not be restored.";
        }
      }
      const { data } = await API.get("/activity", { params: { before }, signal });
      if (signal.aborted) return;
      setItems((current) => before ? [...current, ...data.items] : data.items);
      setUnread(data.unread);
      setMore(data.more);
      setNow(Date.now());
      setError(warning);
    } catch {
      if (!signal.aborted) setError("Could not load notifications.");
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const socket = getMessageSocket();
    function refresh() { load(); }
    function escape(event) {
      if (drawer && event.key === "Escape") navigate(-1);
    }
    panel.current.focus();
    refresh();
    socket.on("activity:changed", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("keydown", escape);
    const timer = setInterval(() => {
      if (!document.hidden && !socket.connected) refresh();
      setNow(Date.now());
    }, 30000);
    return () => {
      request.current?.abort();
      clearInterval(timer);
      socket.off("activity:changed", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("keydown", escape);
    };
  }, [load, drawer, navigate]);

  async function read(id) {
    if (id === "all") {
      setUnread(0);
      setItems((rows) => rows.map((row) => ({ ...row, read: true })));
      window.dispatchEvent(new Event("activity-clear"));
    }
    try {
      await API.patch("/activity/" + id + "/read");
      window.dispatchEvent(new CustomEvent("activity-read", { detail: id }));
      setItems((rows) => rows.map((row) => id === "all" || row._id === id ? { ...row, read: true } : row));
      if (id === "all") setUnread(0);
    } catch {
      window.dispatchEvent(new Event("activity-read"));
      if (id === "all") await load();
      setError("Could not mark notifications as read.");
    }
  }

  async function toggle(item) {
    const id = item.actor._id;
    setBusy(id);
    try {
      const { data } = await API[item.isFollowing ? "delete" : "post"]("/users/" + id + "/follow");
      setItems((rows) => rows.map((row) => row.actor?._id === id ? { ...row, isFollowing: data.isFollowing } : row));
      if (!item.read) await read(item._id);
    } catch { setError("Couldn't update this follow. Try again."); }
    finally { setBusy(""); }
  }

  const visible = items.filter((item) => filter === "all" || filter === item.type);
  const close = () => drawer ? navigate(-1) : navigate("/");
  return <>
    {drawer && <div className="activity-shade" onClick={close} />}
    <aside ref={panel} tabIndex={-1} className={"activity-page" + (drawer ? " activity-drawer" : "")}
      aria-label="Notifications">
      <header>
        <div><h1>Notifications</h1><button onClick={close} aria-label="Close notifications">×</button></div>
        <div className="activity-filters">{Object.entries(filters).map(([key, label]) =>
          <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}</div>
        {unread > 0 && <div className="activity-summary"><strong>{unread} unread</strong>
          <button onClick={() => read("all")}>Mark all as read</button></div>}
      </header>
      {error && <p role="alert">{error} <button onClick={() => load()}>Retry</button></p>}
      {!loading && !error && !visible.length && <section>
        <Icon name="Like" />
        <h2>{filter === "all" ? "No notifications yet" : "No matching notifications"}</h2>
        <p>{more ? "Load older activity to see more." : "New follows, likes, comments and messages will appear here."}</p>
        <Link to="/explore">Find people to follow</Link>
      </section>}
      {visible.map((item, index) => {
        const name = item.actor?.username || "Former member";
        const profile = item.actor && "/profile/" + name;
        const target = item.conversation ? "/messages/" + item.conversation :
          item.post ? "/posts/" + item.post._id : profile || "/";
        const mark = () => { if (!item.read) read(item._id); };
        const image = item.post?.media?.[0]?.url;
        const heading = group(item, now);
        return <div key={item._id}>
          {(!index || group(visible[index - 1], now) !== heading) && <h2>{heading}</h2>}
          <article className={"activity-row" + (item.read ? "" : " unread")}>
            <Link to={profile || target} aria-label={name} onClick={mark}>
              {item.actor?.profilePicture ? <img src={item.actor.profilePicture} alt="" /> : <b>{name[0].toUpperCase()}</b>}
            </Link>
            <Link className="activity-copy" to={target} onClick={mark}>
              <strong>{name}</strong> {item.preview ? "commented: " + item.preview : labels[item.type]}
              {["like", "comment"].includes(item.type) && !item.post && " Post removed."}
              {" "}<time dateTime={item.createdAt} title={new Date(item.createdAt).toLocaleString()}>{age(item, now)}</time>
            </Link>
            {item.type === "follow" && item.actor &&
              <button className="activity-follow" aria-pressed={item.isFollowing} disabled={!!busy} onClick={() => toggle(item)}>
                {item.isFollowing ? "Following" : "Follow back"}
              </button>}
            {image && <Link to={target} onClick={mark}><img className="activity-thumb" src={image} alt="View post" /></Link>}
            {!item.read && <i aria-label="Unread" />}
          </article>
        </div>;
      })}
      {loading && <p role="status">Loading notifications…</p>}
      {more && <button className="older-activity" disabled={loading} onClick={() => {
        setLoading(true); load(items.at(-1)._id);
      }}>Load older activity</button>}
    </aside>
  </>;
}

