import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import API from "../services/api";
import "./Stories.css";
import PhotoPicker from "./PhotoPicker";
import Icon from "./Icon";

function Portrait({ person, add }) {
  const [broken, setBroken] = useState("");
  return <b className={add ? "my-photo" : ""}>
    {person?.profilePicture && broken !== person.profilePicture
      ? <img src={person.profilePicture} onError={() => setBroken(person.profilePicture)} alt="" />
      : person?.username?.[0]?.toUpperCase() || "+"}
  </b>;
}

function StoryPhoto({ story, onReady }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let src;
    API.get("/stories/" + story._id + "/image", { responseType: "blob", signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        src = URL.createObjectURL(data);
        setUrl(src);
      })
      .catch(() => { if (!controller.signal.aborted) setUrl("error"); });
    return () => {
      controller.abort();
      if (src) URL.revokeObjectURL(src);
    };
  }, [story._id]);
  if (!url || url === "error") return <p role="status">{url ? "Photo unavailable" : "Loading photo…"}</p>;
  return <>
    <img className="story-blur" src={url} alt="" />
    <img className="story-image" src={url} onLoad={onReady} onError={() => setUrl("error")}
      alt={story.caption || "Story by " + story.author.username} />
  </>;
}

function Viewer({ story, items, previous, next, close }) {
  const stage = useRef(null);
  const [openedAt] = useState(Date.now);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);
  const [hidden, setHidden] = useState(document.hidden);
  useEffect(() => {
    stage.current.focus();
    const visibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, []);
  const position = items.findIndex((item) => item._id === story._id);
  const minutes = Math.max(0, Math.floor((openedAt - Date.parse(story.createdAt)) / 60000));
  return <section ref={stage} tabIndex={-1} className="story-stage" onKeyDown={(event) => {
    if (event.key === "ArrowLeft") previous?.();
    if (event.key === "ArrowRight") next();
  }}>
    <StoryPhoto story={story} onReady={() => setReady(true)} />
    <header>
      <div className="story-bars" aria-label={`Story ${position + 1} of ${items.length}`}>
        {items.map((item, i) => <span key={item._id}>
          {i < position && <i />}
          {i === position && ready && <i className="story-progress"
            style={{ animationPlayState: paused || hidden ? "paused" : "running" }}
            onAnimationEnd={next} />}
        </span>)}
      </div>
      <div className="story-byline">
        <Link to={"/profile/" + story.author.username} onClick={close}>
          <Portrait person={story.author} /><strong>{story.author.username}</strong>
        </Link>
        <time dateTime={story.createdAt}>{minutes >= 60 ? Math.floor(minutes / 60) + "h" : minutes ? minutes + "m" : "now"}</time>
        <button aria-label={paused ? "Play" : "Pause"} onClick={() => setPaused(!paused)}>
          <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path d={paused ? "M4 2L18 10 4 18Z" : "M4 3h4v14H4zM12 3h4v14h-4z"} />
          </svg>
        </button>
        <button aria-label="Close story" onClick={close}>×</button>
      </div>
    </header>
    {previous && <button className="story-prev" aria-label="Previous story" onClick={previous}><span>‹</span></button>}
    <button className="story-next" aria-label="Next story" onClick={next}><span>›</span></button>
    {story.caption && <p className="story-caption" onFocus={() => setPaused(true)} tabIndex={0}>{story.caption}</p>}
  </section>;
}

export default function Stories({ user, creators }) {
  const dialog = useRef(null);
  const [stories, setStories] = useState([]);
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);
  const [photos, setPhotos] = useState([]);
  const [caption, setCaption] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { data } = await API.get("/stories", { signal: controller.signal });
        if (controller.signal.aborted) return;
        setStories(data.stories);
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    load();
    window.addEventListener("focus", load);
    return () => {
      controller.abort();
      window.removeEventListener("focus", load);
    };
  }, [refresh]);

  useEffect(() => {
    if (!stories.length) return;
    const expiry = Math.min(...stories.map((item) => Date.parse(item.expiresAt)));
    const timer = setTimeout(() => {
      setStories((items) => items.filter((item) => Date.parse(item.expiresAt) > Date.now()));
    }, Math.max(0, expiry - Date.now()));
    return () => clearTimeout(timer);
  }, [stories]);

  const groups = new Map();
  for (const story of stories) {
    const name = story.author.username;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).unshift(story);
  }
  const sequence = [...groups.values()].flat();
  const index = sequence.findIndex((item) => item._id === selected);
  const current = sequence[index];

  function open(id) {
    setSelected(id);
    setError("");
    dialog.current.showModal();
  }

  async function publish(event) {
    event.preventDefault();
    if (!photos.length || busy) return;
    const form = new FormData();
    form.append("image", photos[0]);
    form.append("caption", caption.trim());
    setBusy(true);
    setError("");
    try {
      await API.post("/stories", form);
      dialog.current.close();
      setRefresh((value) => value + 1);
    } catch (err) {
      setError(err.response?.data?.message || "Could not share your story.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <div className="people" aria-label="Stories and profiles">
      <button onClick={() => open(null)}><Portrait person={groups.get(user?.username)?.[0].author || user} add />Add story</button>
      {[...groups].map(([name, items]) => (
        <button key={name} onClick={() => open(items[0]._id)}>
          <Portrait person={items[0].author} />{name === user?.username ? "Your story" : name}
        </button>
      ))}
      {creators.filter((person) => !groups.has(person.username)).map((person) => (
        <Link key={person.username} to={"/profile/" + person.username}>
          <Portrait person={person} />{person.username}
        </Link>
      ))}
    </div>
    {failed && <button className="comment-link" onClick={() => setRefresh(refresh + 1)}>Stories unavailable · Retry</button>}
    <dialog className={current ? "story-dialog viewing" : "story-dialog"} ref={dialog} aria-label="Stories"
      onCancel={(event) => { if (busy) event.preventDefault(); }}
      onClose={() => { setSelected(null); setPhotos([]); setCaption(""); }}>
      {!current && <button className="dismiss" disabled={busy} onClick={() => dialog.current.close()} aria-label="Close story">×</button>}
      {!selected ? <form className="share-form" onSubmit={publish}>
        <h2><img src="/lumora.svg" alt="" />Add story</h2>
        <div className="story-account">
          <Portrait person={user} />
          <div><strong>{user?.username}</strong><small><Icon name="Wellbeing" />Visible to followers for 24 hours</small></div>
        </div>
        <PhotoPicker files={photos} disabled={busy} onChange={(files) => { setPhotos(files); setError(""); }} />
        <div className="caption-field">
          <textarea name="caption" aria-label="Story caption" placeholder="Write a caption…" maxLength={500}
            value={caption} disabled={busy} onChange={(event) => setCaption(event.target.value)} />
          <small>{caption.length}/500</small>
        </div>
        {error && <p role="alert">{error}</p>}
        <button className="button-gradient" disabled={busy || !photos.length}>{busy ? "Sharing…" : "Share story"}</button>
      </form> : current ? <Viewer key={current._id} story={current} items={groups.get(current.author.username)}
        previous={index ? () => setSelected(sequence[index - 1]._id) : null}
        next={() => sequence[index + 1] ? setSelected(sequence[index + 1]._id) : dialog.current.close()}
        close={() => dialog.current.close()} /> : <p>This story has expired.</p>}
    </dialog>
  </>;
}
