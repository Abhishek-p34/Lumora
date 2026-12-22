import { useEffect, useId, useRef, useState } from "react";

function Preview({ file }) {
  const ref = useRef(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <img ref={ref} alt={file.name} />;
}

function PhotoArt() {
  const gradient = useId();
  return <svg viewBox="0 0 144 98" width="132" height="90" aria-hidden="true">
    <defs>
      <linearGradient id={gradient} x2="0" y2="1">
        <stop stopColor="#8054fa"/><stop offset=".6" stopColor="#fa8db5"/><stop offset="1" stopColor="#ffd07c"/>
      </linearGradient>
    </defs>
    <g transform="rotate(-13 62 48)">
      <rect x="21" y="13" width="81" height="66" rx="10" fill="#cdbbff" stroke="#fff" strokeWidth="3"/>
      <path d="M23 66L49 31l22 30 15-17 14 20v6q0 7-8 7H30q-7 0-7-7" fill="#956afa"/>
    </g>
    <g transform="rotate(10 87 50)">
      <rect x="44" y="17" width="84" height="68" rx="10" fill="#fff"/>
      <rect x="49" y="22" width="74" height="58" rx="6" fill={"url(#" + gradient + ")"}/>
      <circle cx="95" cy="49" r="12" fill="#fff3bd"/>
      <path d="M49 60L65 47l27 17 17-12 14 8v14q0 6-6 6H55q-6 0-6-6Z" fill="#9d4cad"/>
      <path d="M49 65Q72 74 93 62T123 49v25q0 6-6 6H55q-6 0-6-6Z" fill="#522a91"/>
    </g>
    <path d="M16 8q1 9 10 10-9 1-10 10-1-9-10-10 9-1 10-10" fill="#ff789b"/>
    <path d="M124 5q1 8 9 9-8 1-9 9-1-8-9-9 8-1 9-9" fill="#8454fc"/>
  </svg>;
}

export default function PhotoPicker({ files, onChange, limit = 1, disabled }) {
  const input = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  function select(list) {
    setDragging(false);
    if (disabled || !list.length) return;
    const next = limit === 1 ? [...list] : [...files, ...list];
    if (next.length > limit) return setError("Choose up to " + limit + (limit === 1 ? " photo." : " photos."));
    if (next.some((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 5242880)) {
      return setError("Choose a JPEG, PNG or WebP photo up to 5 MB.");
    }
    setError("");
    onChange(next);
  }
  return <div className="photo-picker" onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
    onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); select(event.dataTransfer.files); }}>
    <input hidden ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple={limit > 1}
      onChange={(event) => { select(event.target.files); event.target.value = ""; }} />
    {!files.length ? <button type="button" disabled={disabled} className={"photo-drop" + (dragging ? " dragging" : "")}
      onClick={() => input.current.click()}>
      <PhotoArt />
      <strong>{limit > 1 ? "Add photos" : "Choose a photo"}</strong>
      <small>JPEG, PNG or WebP · Up to 5 MB{limit > 1 ? " each" : ""}</small>
      <span>Browse files</span>
    </button> : <>
      <div className={"photo-previews" + (files.length === 1 ? " single" : "")}>
        {files.map((file, index) => <div key={index}>
          <Preview file={file} />
          <button type="button" disabled={disabled} aria-label={"Remove photo " + (index + 1)}
            onClick={() => { setError(""); onChange(files.filter((_, i) => i !== index)); }}>×</button>
        </div>)}
      </div>
      {(limit === 1 || files.length < limit) && <button type="button" className="photo-change" disabled={disabled}
        onClick={() => input.current.click()}>{limit === 1 ? "Change photo" : "Add more photos"}</button>}
    </>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
