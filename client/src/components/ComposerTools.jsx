import { useEffect, useEffectEvent, useRef, useState } from "react";
import API from "../services/api";
import { translateOnDevice } from "../services/deviceTranslation";
import { getMessageSocket } from "../services/socket";
import { getConversationMessages } from "../services/messages";
import Icon from "./Icon";

function localTime(date) {
  return new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function defaultDeliveryTime() {
  const date = new Date();
  date.setMinutes(date.getMinutes() + 60);
  return localTime(date);
}

export default function ComposerTools({ conversation, draft, setDraft, sending, replying, messages, onDelivered, onSend, children }) {
  const dialog = useRef(null);
  const [mode, setMode] = useState("");
  const [language, setLanguage] = useState("en");
  const [source, setSource] = useState("auto");
  const [preview, setPreview] = useState("");
  const [localAI, setLocalAI] = useState(false);
  const [text, setText] = useState("");
  const [due, setDue] = useState("");
  const [editing, setEditing] = useState("");
  const [jobs, setJobs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const path = "/schedules/" + conversation;
  const activeJobs = jobs.filter((job) => job.status !== "sent" &&
    !messages.some((message) => message.clientMessageId === "scheduled-" + job._id))
    .sort((a, b) => Date.parse(a.due) - Date.parse(b.due));

  // Recover the delivered bubble if a socket event was missed during delivery.
  const reconcile = useEffectEvent(async (updated, signal) => {
    const missing = activeJobs.filter((job) => updated.some((row) => row._id === job._id && row.status === "sent"));
    if (missing.length) {
      const { data } = await getConversationMessages(conversation, { limit: 30 });
      if (signal.aborted) return;
      onDelivered(data.messages);
    }
    if (!signal.aborted) setJobs(updated);
  });

  useEffect(() => {
    if (mode !== "translate" && busy) return;
    const socket = getMessageSocket();
    const controller = new AbortController();
    const { signal } = controller;
    let timer;
    let fetching = false;
    async function refresh() {
      if (fetching || signal.aborted) return;
      clearTimeout(timer);
      fetching = true;
      let delay = 15000;
      try {
        const { data } = await API.get(path, { signal });
        if (signal.aborted) return;
        if (data.jobs.some((job) => job.status === "sending" || job.status === "pending")) delay = 5000;
        await reconcile(data.jobs, signal);
        if (!signal.aborted) setOffline(false);
      } catch {
        if (!signal.aborted) setOffline(true);
      } finally {
        fetching = false;
        if (!signal.aborted) timer = setTimeout(refresh, delay);
      }
    }
    refresh();
    window.addEventListener("focus", refresh);
    socket.on("connect", refresh);
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      socket.off("connect", refresh);
    };
  }, [mode, path, busy]);

  function fill(job) {
    setEditing(job?._id || "");
    setText(job?.body ?? draft);
    setDue(job ? localTime(new Date(job.due)) : defaultDeliveryTime());
  }
  function open(next, job) {
    setMode(next);
    setError("");
    setPreview("");
    setLocalAI(false);
    fill(job);
    dialog.current.showModal();
  }
  async function run(action) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err.response?.data?.message || "Request failed. Check your connection.");
    } finally { setBusy(false); }
  }
  async function translate() {
    const local = await translateOnDevice(draft, source, language);
    if (local) {
      setPreview(local.translatedText);
      setLocalAI(true);
      return;
    }
    const { data } = await API.post("/messages/translate", {
      text: draft, sourceLanguage: source, targetLanguage: language,
    });
    setPreview(data.translation.translatedText);
    setLocalAI(data.translation.provider === "ollama");
  }
  async function save() {
    if (!(Date.parse(due) > Date.now())) {
      setError("Choose a future time in your local time zone.");
      return;
    }
    const payload = { body: text, due: new Date(due).toISOString() };
    const { data } = editing ? await API.patch(path + "/" + editing, payload) : await API.post(path, payload);
    setJobs((rows) => [data.job, ...rows.filter((row) => row._id !== data.job._id)]);
    if (!editing && text === draft && dialog.current?.open) setDraft("");
    dialog.current?.close();
  }
  function cancel(job) {
    run(async () => {
      await API.delete(path + "/" + job._id);
      setJobs((rows) => rows.filter((row) => row._id !== job._id));
      if (editing === job._id) fill();
    });
  }
  function retry(job) {
    run(async () => {
      const { data } = await API.post(path + "/" + job._id + "/retry");
      setJobs((rows) => rows.map((row) => row._id === job._id ? data.job : row));
    });
  }
  return <>
    {activeJobs.length > 0 && <section className="scheduled-strip" aria-label="Scheduled messages" aria-live="polite">
      {activeJobs.map((job) => <article className={"scheduled-item " + job.status} key={job._id}>
        <Icon name="Wellbeing" />
        <div>
          <strong>{job.status === "failed" ? "Failed to send" : job.status === "sending" && job.attempts > 1 ? "Retrying" : job.status === "sending" ? "Sending…" : "Scheduled"}</strong>
          <time dateTime={job.due}>{new Date(job.due).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>
          <p>{job.body}</p>
        </div>
        {job.status === "pending" && <button disabled={busy} onClick={() => open("schedule", job)}>Edit</button>}
        {job.status === "failed" && <button disabled={busy} onClick={() => retry(job)}>Retry</button>}
        {job.status !== "sending" && <button disabled={busy} onClick={() => cancel(job)}>Cancel</button>}
      </article>)}
    </section>}
    {offline && <small className="schedule-warning">Schedule unavailable. Retrying…</small>}
    {!mode && error && <small role="alert" className="schedule-warning">{error}</small>}
    <form className="messages-composer" onSubmit={onSend}>
      {children}
      <div className="composer-tools">
        <button type="button" title="Translate draft" aria-label="Translate draft"
          disabled={sending || !draft.trim()} onClick={() => open("translate")}><Icon name="Translate" /></button>
        <button type="button" title="Schedule message" aria-label="Schedule message"
          disabled={sending} onClick={() => open("schedule")}><Icon name="Wellbeing" /></button>
      </div>
      <button className="button-gradient messages-send-button" type="submit" disabled={!draft.trim() || sending}>
        {sending ? "Sending…" : "Send"}
      </button>
    </form>
    <div className="composer-dialog">
    <dialog ref={dialog} aria-label="Message tools" onClose={() => setMode("")}
      onCancel={(event) => { if (busy) event.preventDefault(); }}>
      <header><h3>{mode === "translate" ? "Translate draft" : "Scheduled messages"}</h3>
        <button disabled={busy} aria-label="Close" onClick={() => dialog.current.close()}>×</button>
      </header>
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy}>
        {mode === "translate" ? <>
          <p>{draft}</p>
          <label>Translate from
            <select value={source} onChange={(event) => { setSource(event.target.value); setPreview(""); setError(""); }}>
              <option value="auto">Automatic</option>
              <option value="en">English</option><option value="hi">Hindi</option><option value="mr">Marathi</option>
            </select>
          </label>
          <label>Translate to
            <select value={language} onChange={(event) => { setLanguage(event.target.value); setPreview(""); setError(""); }}>
              <option value="en">English</option><option value="hi">Hindi</option><option value="mr">Marathi</option>
            </select>
          </label>
          <small>Your browser may download a language pack. If unavailable, the draft goes to the configured translation service.</small>
          <button disabled={source === language} onClick={() => run(translate)}>{busy ? "Translating…" : "Preview translation"}</button>
          {localAI && preview && <small>Local AI translation · Review the wording before sending.</small>}
          <textarea aria-label="Editable translation" placeholder="Edit your translation here" value={preview}
            maxLength={5000} onChange={(event) => setPreview(event.target.value)} />
          <button className="button-gradient" disabled={!preview.trim() || preview.length > 5000}
            onClick={() => { setDraft(preview); dialog.current.close(); }}>Use in composer</button>
        </> : <>
          {replying && <small>Scheduled messages are sent without the reply quote.</small>}
          <textarea placeholder="Message" aria-label="Scheduled message" maxLength={5000} value={text}
            onChange={(event) => setText(event.target.value)} />
          <label>Delivery time · {Intl.DateTimeFormat().resolvedOptions().timeZone}
            <input type="datetime-local" value={due} onChange={(event) => setDue(event.target.value)} />
          </label>
          <button className="button-gradient" disabled={!text.trim() || !due} onClick={() => run(save)}>
            {editing ? "Save changes" : "Schedule message"}
          </button>
          {editing && <button onClick={() => fill()}>Stop editing</button>}
          {!jobs.length && <small>No scheduled messages yet.</small>}
          {jobs.map((job) => <article key={job._id}>
            <strong>{job.status}</strong> · {new Date(job.sentAt || job.due).toLocaleString()}
            <p>{job.body}</p>
            {job.status === "pending" && <button onClick={() => fill(job)}>Edit</button>}
            {job.status === "failed" && <button onClick={() => retry(job)}>Retry</button>}
            {["failed", "pending"].includes(job.status) && <button onClick={() => cancel(job)}>Cancel</button>}
          </article>)}
        </>}
      </fieldset>
    </dialog>
    </div>
  </>;
}
