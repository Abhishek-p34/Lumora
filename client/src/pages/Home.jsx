import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import WellbeingConsentCard from "../components/WellbeingConsentCard";
import API from "../services/api";
import "./Home.css";

const MAX_IMAGES = 5;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

function Home() {
  const user = JSON.parse(localStorage.getItem("user") || "null");
  const [caption, setCaption] = useState("");
  const [selectedImages, setSelectedImages] = useState([]);
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState("");
  const [editCaption, setEditCaption] = useState("");
  const [editImages, setEditImages] = useState([]);
  const [replaceImages, setReplaceImages] = useState(false);
  const [openComments, setOpenComments] = useState("");
  const [comments, setComments] = useState({});
  const [commentDrafts, setCommentDrafts] = useState({});
  const composerInput = useRef(null);

  useEffect(() => {
    let active = true;
    API.get("/posts/feed")
      .then(({ data }) => { if (active) setPosts(data?.posts || []); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.message || "Could not load your feed."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const validateImages = (files) => {
    if (files.length > MAX_IMAGES) return `Choose up to ${MAX_IMAGES} images.`;
    if (files.some((file) => !ACCEPTED_IMAGE_TYPES.includes(file.type))) return "Images must be JPEG, PNG, or WebP files.";
    if (files.some((file) => file.size > MAX_IMAGE_BYTES)) return "Each image must be 5 MB or smaller.";
    return "";
  };

  const handleImageSelection = (event, editing = false) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    const issue = validateImages(files);
    if (issue) { setError(issue); return; }
    setError("");
    if (editing) setEditImages(files);
    else setSelectedImages(files);
  };

  const makeFormData = (text, images) => {
    const form = new FormData();
    form.append("caption", text);
    images.forEach((image) => form.append("images", image));
    return form;
  };

  const handleSharePost = async (event) => {
    event.preventDefault();
    if (!caption.trim() && !selectedImages.length) return;
    setBusy(true);
    setError("");
    try {
      const { data } = await API.post("/posts", makeFormData(caption.trim(), selectedImages));
      setPosts((previous) => [data.post, ...previous]);
      setCaption("");
      setSelectedImages([]);
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Could not create the post.");
    } finally { setBusy(false); }
  };

  const toggleLike = async (post) => {
    const postId = post._id || post.id;
    if (!postId || String(postId).startsWith("local-")) return;
    const wasLiked = Boolean(post.isLiked);
    setPosts((previous) => previous.map((item) => (item._id || item.id) === postId
      ? { ...item, isLiked: !wasLiked, likes: Math.max(0, (item.likes || 0) + (wasLiked ? -1 : 1)) }
      : item));
    try {
      const { data } = await API[wasLiked ? "delete" : "post"](`/posts/${postId}/likes`);
      setPosts((previous) => previous.map((item) => (item._id || item.id) === postId
        ? { ...item, isLiked: data.isLiked ?? !wasLiked, likes: data.likes ?? item.likes }
        : item));
    } catch (requestError) {
      setPosts((previous) => previous.map((item) => (item._id || item.id) === postId
        ? { ...item, isLiked: wasLiked, likes: Math.max(0, (item.likes || 0) + (wasLiked ? 1 : -1)) }
        : item));
      setError(requestError.response?.data?.message || "Could not update the like.");
    }
  };

  const beginEdit = (post) => {
    setEditingId(post._id || post.id);
    setEditCaption(post.caption || "");
    setEditImages([]);
    setReplaceImages(false);
    setError("");
  };

  const saveEdit = async (event, post) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const form = makeFormData(editCaption.trim(), editImages);
      if (replaceImages) form.append("replaceImages", "true");
      const { data } = await API.patch(`/posts/${post._id || post.id}`, form);
      setPosts((previous) => previous.map((item) => (item._id || item.id) === (post._id || post.id) ? data.post : item));
      setEditingId("");
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Could not update this post.");
    } finally { setBusy(false); }
  };

  const deletePost = async (post) => {
    const postId = post._id || post.id;
    setBusy(true);
    setError("");
    try {
      await API.delete(`/posts/${postId}`);
      setPosts((previous) => previous.filter((item) => (item._id || item.id) !== postId));
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Could not delete this post.");
    } finally { setBusy(false); }
  };

  const showComments = async (post) => {
    const postId = post._id || post.id;
    if (openComments === postId) { setOpenComments(""); return; }
    setOpenComments(postId);
    setError("");
    try {
      const { data } = await API.get(`/posts/${postId}/comments`);
      setComments((previous) => ({ ...previous, [postId]: data.comments || [] }));
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Could not load comments.");
    }
  };

  const addComment = async (event, post) => {
    event.preventDefault();
    const postId = post._id || post.id;
    const text = (commentDrafts[postId] || "").trim();
    if (!text) return;
    try {
      const { data } = await API.post(`/posts/${postId}/comments`, { body: text });
      setComments((previous) => ({ ...previous, [postId]: [...(previous[postId] || []), data.comment] }));
      setCommentDrafts((previous) => ({ ...previous, [postId]: "" }));
      setPosts((previous) => previous.map((item) => (item._id || item.id) === postId ? { ...item, commentsCount: (item.commentsCount || 0) + 1 } : item));
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Could not add your comment.");
    }
  };

  const getInitials = (name = "User") => name.split(" ").filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase();

  return (
    <div className="home-page">
      <div className="dashboard-layout">
        <aside className="left-sidebar surface-card" aria-label="Main navigation">
          <h3>Menu</h3>
          <Link to="/">🏠 Home</Link>
          <Link to="/explore">🔎 Explore</Link>
          <Link to="/profile">👤 Profile</Link>
        </aside>
        <main className="main-feed">
          <div className="welcome-section"><span className="eyebrow">YOUR COMMUNITY, IN ONE PLACE</span><h1>Welcome back, {user?.name || "User"}!</h1><p>Share your moments with the LUMORA community.</p></div>
          <WellbeingConsentCard />
          {error && <p className="home-feedback" role="alert">{error}</p>}
          <form className="create-post-card surface-card" onSubmit={handleSharePost}>
            <h3>Create a post</h3>
            <textarea aria-label="Post caption" placeholder="What's on your mind?" value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={2200} />
            <input ref={composerInput} className="home-file-input" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={handleImageSelection} aria-label="Select post images" />
            {selectedImages.length > 0 && <div className="selected-images" aria-live="polite">{selectedImages.map((image) => <span key={`${image.name}-${image.lastModified}`}>{image.name}</span>)}</div>}
            <div className="composer-footer"><span>{caption.length}/2200 · {selectedImages.length}/{MAX_IMAGES} images</span><div className="composer-buttons"><button className="home-secondary-button" type="button" onClick={() => composerInput.current?.click()}>Add photos</button><button className="button-gradient" type="submit" disabled={busy || (!caption.trim() && !selectedImages.length)}>{busy ? "Sharing…" : "Share Post"}</button></div></div>
          </form>
          <section className="feed-section" id="feed">
            <div className="section-heading"><div><span className="eyebrow">WHAT'S HAPPENING</span><h2>Your Feed</h2></div></div>
            {loading ? <div className="feed-card empty-feed surface-card"><p>Loading your feed…</p></div> : posts.length === 0 ? <div className="feed-card empty-feed surface-card"><span aria-hidden="true">✨</span><h3>Your story starts here!</h3><p>Share a photo or note with the LUMORA community.</p></div> : posts.map((post) => {
              const postId = post._id || post.id;
              const author = post.author?.name || user?.name || "User";
              const owner = String(post.author?._id || post.author?.id || post.author) === String(user?.id || user?._id);
              return <article className="post-card surface-card" key={postId}>
                <div className="post-header">
                  {post.author?.profilePicture ? <img className="post-avatar post-avatar-image" src={post.author.profilePicture} alt="" /> : <div className="post-avatar">{getInitials(author)}</div>}
                  <div className="post-author"><strong>{author}</strong><span>@{post.author?.username || post.username || "creator"}</span></div>
                  <time className="post-date">{post.createdAt ? new Date(post.createdAt).toLocaleDateString() : "Just now"}</time>
                  {owner && <div className="post-owner-actions"><button type="button" onClick={() => beginEdit(post)}>Edit</button><button type="button" disabled={busy} onClick={() => deletePost(post)}>Delete</button></div>}
                </div>
                {editingId === postId ? <form className="post-edit-form" onSubmit={(event) => saveEdit(event, post)}><textarea aria-label="Edit post caption" value={editCaption} onChange={(event) => setEditCaption(event.target.value)} maxLength={2200} /><label className="replace-images-label"><input type="checkbox" checked={replaceImages} onChange={(event) => setReplaceImages(event.target.checked)} /> Replace existing photos with selected photos</label><label className="edit-photo-picker">Choose photos<input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => handleImageSelection(event, true)} /></label><span>{editImages.length} new photo(s) selected</span><div className="post-edit-actions"><button className="button-gradient" type="submit" disabled={busy}>Save</button><button type="button" className="home-secondary-button" onClick={() => setEditingId("")}>Cancel</button></div></form> : <>
                  {post.caption && <p className="post-caption">{post.caption}</p>}
                  {post.media?.length > 0 && <div className={`post-media-grid ${post.media.length === 1 ? "single" : ""}`}>{post.media.map((media) => <img key={media.publicId || media.url} src={media.url} alt="Post attachment" loading="lazy" />)}</div>}
                  <div className="post-actions"><button type="button" className={post.isLiked ? "liked" : ""} aria-pressed={Boolean(post.isLiked)} onClick={() => toggleLike(post)}>{post.isLiked ? "❤️" : "🤍"} Like</button><span>❤️ {post.likes || 0} likes</span><button type="button" onClick={() => showComments(post)}>💬 {post.commentsCount || 0} comments</button></div>
                  {openComments === postId && <div className="comments-panel"><div className="comment-list">{(comments[postId] || []).length ? comments[postId].map((comment) => <p key={comment._id || comment.id}><strong>{comment.author?.name || "Creator"}</strong> {comment.body}</p>) : <p className="no-comments">No comments yet.</p>}</div><form onSubmit={(event) => addComment(event, post)}><input aria-label="Write a comment" placeholder="Write a comment…" value={commentDrafts[postId] || ""} onChange={(event) => setCommentDrafts((previous) => ({ ...previous, [postId]: event.target.value }))} maxLength={2000} /><button className="button-gradient" type="submit" disabled={!(commentDrafts[postId] || "").trim()}>Comment</button></form></div>}
                </>}
              </article>;
            })}
          </section>
        </main>
        <aside className="right-sidebar" aria-label="Your profile and trends">
          <div className="sidebar-card surface-card"><span className="eyebrow">YOUR SPACE</span>{user?.profilePicture ? <img className="profile-avatar" src={user.profilePicture} alt="" /> : <div className="profile-avatar">{getInitials(user?.name)}</div>}<h4>{user?.name || "User"}</h4><p>@{user?.username || "username"}</p><Link to="/profile">View Profile</Link></div>
          <div className="sidebar-card surface-card"><span className="eyebrow">TRENDING NOW</span><h3>Find your people</h3><Link to="/explore?q=%23LumoraCommunity">#LumoraCommunity</Link><Link to="/explore?q=%23ConnectAndShare">#ConnectAndShare</Link><Link to="/explore?q=%23YourMoments">#YourMoments</Link></div>
        </aside>
      </div>
    </div>
  );
}

export default Home;
