import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import API from "../services/api";
import { dayKey, quietNow, weekTotals } from "../services/usage";
import "./Wellbeing.css";

const Context = createContext(null);
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const duration = (seconds) => Math.floor(seconds / 60) + "m " + seconds % 60 + "s";

export function WellbeingProvider({ children }) {
  const { pathname } = useLocation();
  const token = localStorage.getItem("token");
  if (!token || ["/login", "/register"].includes(pathname)) return children;
  return <Tracker key={token} section={pathname.split("/")[1] || "home"}>{children}</Tracker>;
}

function Tracker({ section, children }) {
  const [settings, setSettings] = useState(null);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [focus, setFocus] = useState(false);
  const [today, setToday] = useState(dayKey);
  const elapsed = useRef(0);
  const warned = useRef("");
  const week = weekTotals(rows);
  const used = week.at(-1).seconds;
  const enabled = settings?.tracking && (section === "home" ||
    (settings.allSections && ["explore", "profile", "messages"].includes(section)));

  useEffect(() => {
    let active = true;
    API.get("/wellbeing/settings").then(({ data }) => {
      if (active) setSettings(data.settings);
    }).catch(() => { if (active) setError("Could not load settings. Refresh to retry."); });
    const timer = setInterval(() => setToday(dayKey()), 15000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  useEffect(() => {
    let active = true;
    API.get("/wellbeing/week", { params: { zone } }).then(({ data }) => {
      if (active) setRows(data.rows);
    }).catch(() => { if (active) setError("Usage report unavailable."); });
    return () => { active = false; };
  }, [today]);

  useEffect(() => {
    if (!enabled || (focus && ["home", "explore"].includes(section))) return;
    const token = localStorage.getItem("token");
    let start = document.hidden ? null : Date.now();
    function flush(resume = false) {
      const from = start;
      start = resume && !document.hidden ? Date.now() : null;
      if (!from || token !== localStorage.getItem("token")) return;
      const durationSeconds = Math.min(3600, Math.floor((Date.now() - from) / 1000));
      if (!durationSeconds) return;
      const date = new Date(from);
      const day = dayKey(date);
      API.post("/wellbeing/sessions", { feature: section, startedAt: date.toISOString(), durationSeconds })
        .then(() => {
          setRows((items) => [...items, { feature: section, day, seconds: durationSeconds }]);
          elapsed.current += durationSeconds;
          if (elapsed.current >= settings.interval * 60) {
            elapsed.current = 0;
            if (settings.breaks && !focus && !quietNow(settings, new Date().toTimeString().slice(0, 5))) {
              setNotice("Time for a break. Try stepping away for a few minutes.");
            }
          }
        }).catch(() => setError("Some screen time could not be saved."));
    }
    const visibility = () => flush(!document.hidden);
    const hide = () => flush();
    const timer = setInterval(visibility, 30000);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      flush();
    };
  }, [enabled, section, settings, focus]);

  useEffect(() => {
    if (!settings?.tracking || !settings.reminders || focus || used < settings.goal * 60 ||
        warned.current === today || quietNow(settings, new Date().toTimeString().slice(0, 5))) return;
    warned.current = today;
    const timer = setTimeout(() => setNotice("You reached your daily screen-time goal."), 0);
    return () => clearTimeout(timer);
  }, [used, settings, today, focus]);

  const paused = focus && ["home", "explore"].includes(section);
  return <Context.Provider value={{ settings, setSettings, week, used, focus, setFocus, error, today }}>
    {notice && !focus && <aside className="usage-notice" role="status">{notice}
      <button onClick={() => setNotice("")}>Dismiss</button></aside>}
    {paused ? <main className="wellness"><h1>Focus mode</h1><p>Your feed and Explore are paused.</p>
      <button onClick={() => setFocus(false)}>Resume browsing</button> <Link to="/wellbeing">Wellbeing</Link>
    </main> : children}
  </Context.Provider>;
}

function Preferences({ settings, setSettings }) {
  const [form, setForm] = useState(settings);
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const update = (key, value) => { setForm({ ...form, [key]: value }); setStatus(""); };
  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try {
      await API.put("/wellbeing/settings", form);
      setSettings(form);
      setStatus("Settings saved.");
    } catch (err) { setStatus(err.response?.data?.message || "Could not save settings."); }
    finally { setSaving(false); }
  }
  return <form onSubmit={save}>
    <h2>Goals &amp; reminders</h2>
    <p>Opt in to save visible time, section and start time. Reminders appear inside Lumora.</p>
    {Object.entries({ tracking: "Track Home screen time", allSections: "Also track Explore, Messages and Profile",
      reminders: "Daily goal reminder", breaks: "Take-a-break reminders", quiet: "Quiet hours" }).map(([key, label]) =>
      <label key={key}>{label}<input type="checkbox" checked={form[key]} disabled={key === "allSections" && !form.tracking}
        onChange={(e) => update(key, e.target.checked)} /></label>)}
    {[["goal", "Daily goal (min)", 1440], ["interval", "Break every (min)", 180],
      ["quietStart", "Quiet from"], ["quietEnd", "Until"]].map(([key, label, max]) =>
      <label key={key}>{label}<input type={max ? "number" : "time"} min={max ? 1 : undefined} max={max} required
        value={form[key]} onChange={(e) => update(key, max ? Number(e.target.value) : e.target.value)} /></label>)}
    <button disabled={saving}>Save settings</button><p role="status">{status}</p>
  </form>;
}

function CheckIn({ today }) {
  const [history, setHistory] = useState([]);
  const [status, setStatus] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    API.get("/wellbeing/moods").then(({ data }) => {
      if (active) { setHistory(data.history); setReady(true); }
    }).catch(() => { if (active) setStatus("Could not load check-ins."); });
    return () => { active = false; };
  }, []);
  async function save(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const { data } = await API.put("/wellbeing/moods", { ...fields, day: today });
      setHistory([data.entry, ...history.filter((entry) => entry.day !== today)].slice(0, 30));
      setStatus("Check-in saved.");
    } catch { setStatus("Could not save check-in."); }
  }
  const current = history.find((item) => item.day === today);
  return <section>
    <h2>Daily check-in</h2>
    <p>Saved to your account. You can update today's entry.</p>
    {ready && <form onSubmit={save}>
      <label>How are you feeling?<select name="mood" defaultValue={current?.mood || "Okay"}>
        {["Great", "Good", "Okay", "Low", "Rough"].map((mood) => <option key={mood}>{mood}</option>)}
      </select></label>
      <textarea name="journal" aria-label="Optional journal" placeholder="Optional journal entry" maxLength={2000} defaultValue={current?.journal} />
      <button>Save check-in</button>
    </form>}
    <p role="status">{status}</p>
    <h3>Recent check-ins</h3>
    {history.map((entry) => <details key={entry.day}><summary>{entry.day} · {entry.mood}</summary>
      <p>{entry.journal || "No journal entry"}</p></details>)}
  </section>;
}

export function Wellbeing() {
  const { settings, setSettings, week, used, focus, setFocus, error, today } = useContext(Context);
  const total = week.reduce((sum, item) => sum + item.seconds, 0);
  const peak = Math.max(60, ...week.map((item) => item.seconds));
  return <main className="wellness">
    <h1>Wellbeing</h1>
    {error && <p role="alert">{error}</p>}
    <p>Focus mode pauses Home, Explore and reminders until you resume or reload.</p>
    <button onClick={() => setFocus(!focus)}>{focus ? "End focus mode" : "Start focus mode"}</button>
    <div className="usage-grid">
      <section>
        <h2>Today · {duration(used)}</h2>
        {settings && <p>{!settings.tracking ? "Tracking is off." : used >= settings.goal * 60
          ? "You've reached your goal. Try a screen-free break."
          : duration(settings.goal * 60 - used) + " remaining. Choose one thing to catch up on."}</p>}
        <h3>Last seven days · {duration(total)}</h3>
        {week.map(({ day, label, seconds }) => <div className="usage-day" key={day}>
          {label}<progress max={peak} value={seconds} />{duration(seconds)}
        </div>)}
        <h3>Weekly activity</h3>
        {["home", "explore", "profile", "messages"].map((feature) => <p key={feature}>
          {feature} · {duration(week.flatMap((item) => item.items).reduce((sum, item) =>
            sum + (item.feature === feature ? item.seconds : 0), 0))}
        </p>)}
      </section>
      {settings && <Preferences settings={settings} setSettings={setSettings} />}
      <CheckIn key={today} today={today} />
    </div>
  </main>;
}
