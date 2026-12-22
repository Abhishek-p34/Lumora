import { useEffect, useRef, useState } from "react";
import Icon from "../components/Icon";
import Stories from "../components/Stories";
import PhotoPicker from "../components/PhotoPicker";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import API from "../services/api";
import "./Home.css";

const MAX_IMAGES = 5;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

function Home() {
  const { postId: singlePost } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const dialog = useRef(null);
  useEffect(() => {
    if (location.hash === "#create") dialog.current.showModal();
    else dialog.current.close();
  }, [location.hash]);

  const user = JSON.parse(localStorage.getItem("user") || "null");
  const [caption, setCaption] = useState("");
  const [selectedImages, setSelectedImages] = useState([]);
  const [posts, setPosts] = useState([]);
  const [morePosts, setMorePosts] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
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

  useEffect(() => {
    let active = true;
    API.get("/posts/feed", { params: { postId: singlePost } })
      .then(({ data }) => { if (active) { setPosts(data.posts); setMorePosts(data.posts.length === 20); } })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.message || "Could not load your feed."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [singlePost]);

  const loadMorePosts = async () => {
    setLoadingMore(true);
    try {
      const { data } = await API.get("/posts/feed", { params: { before: posts.at(-1)?.createdAt } });
      setPosts((current) => [...current, ...data.posts]);
      setMorePosts(data.posts.length === 20);
    } catch {
      setError("Could not load older posts.");
    } finally {
      setLoadingMore(false);
    }
  };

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
      navigate("/", { replace: true });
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
      setPosts((previous) => previous.map((item) => (item._id || item.id) === (post._id || post.id) ? { ...item, ...data.post } : item));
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

  const showComments = async (post, older = false) => {
    const postId = post._id || post.id;
    if (!older && openComments === postId) { setOpenComments(""); return; }
    setOpenComments(postId);
    setError("");
    try {
      const { data } = await API.get(`/posts/${postId}/comments`, {
        params: { before: older ? comments[postId]?.at(-1)?.createdAt : undefined },
      });
      setComments((previous) => ({ ...previous, [postId]: [...new Map([...(previous[postId] || []), ...data.comments].map((item) => [item._id, item])).values()] }));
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
      setComments((previous) => ({ ...previous, [postId]: [data.comment, ...(previous[postId] || [])] }));
      setCommentDrafts((previous) => ({ ...previous, [postId]: "" }));
      setPosts((previous) => previous.map((item) => (item._id || item.id) === postId ? { ...item, commentsCount: (item.commentsCount || 0) + 1 } : item));
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Could not add your comment.");
    }
  };

  const creators = [...new Map(posts.map(({ author }) => [author?.username, author])).values()]
    .filter((author) => author?.username && author.username !== user?.username);
  const getInitials = (name = "User") => name.split(" ").filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase();

  return (
    <div className="home-page">
      <div className="dashboard-layout">
        <main className="main-feed">
          {singlePost ? <header className="feed-title"><h1>Your post</h1><Link to="/activity">Back to activity</Link></header> : <>
            <header className="feed-title"><h1><img src="/lumora.svg" alt="" />Following</h1><Link to="/explore">Explore</Link></header>
            <Stories user={user} creators={creators} />
          </>}
          {error && <p className="home-feedback" role="alert">{error}</p>}
          <dialog ref={dialog} className="create-dialog" aria-label="Create post" onCancel={() => navigate("/", { replace: true })}>
            <button className="dismiss" aria-label="Close" disabled={busy} onClick={() => navigate("/", { replace: true })}>×</button>
          <form className="share-form" onSubmit={handleSharePost}>
            <h2><img src="/lumora.svg" alt="" />Create post</h2>
            <PhotoPicker files={selectedImages} limit={MAX_IMAGES} disabled={busy}
              onChange={(files) => { setSelectedImages(files); setError(""); }} />
            <div className="caption-field">
              <textarea aria-label="Post caption" placeholder="What's on your mind?" value={caption} disabled={busy}
                onChange={(event) => setCaption(event.target.value)} maxLength={2200} />
              <small>{caption.length}/2200</small>
            </div>
            {error && <p role="alert">{error}</p>}
            <button className="button-gradient" type="submit" disabled={busy || (!caption.trim() && !selectedImages.length)}>
              {busy ? "Sharing…" : "Share post"}
            </button>
          </form>
          </dialog>
          {singlePost && !loading && !posts.length ? <p>This post is no longer available.</p> : <section className="feed-section" id="feed">
            {loading ? <div className="feed-card empty-feed surface-card"><p>Loading your feed…</p></div> : posts.length === 0 ? <div className="feed-card empty-feed surface-card"><span aria-hidden="true">✨</span><h3>Your story starts here!</h3><p>Share a photo or note with the LUMORA community.</p></div> : posts.map((post) => {
              const postId = post._id || post.id;
              const author = post.author?.name || user?.name || "User";
              const owner = String(post.author?._id || post.author?.id || post.author) === String(user?.id || user?._id);
              return <article className="post-card surface-card" key={postId}>
                <div className="post-header">
                  {post.author?.profilePicture ? <img className="post-avatar post-avatar-image" src={post.author.profilePicture} alt="" /> : <div className="post-avatar">{getInitials(author)}</div>}
                  <Link className="post-author" to={"/profile/" + post.author?.username}>{post.author?.username || author}</Link>
                  <time className="post-date">{post.createdAt ? new Date(post.createdAt).toLocaleDateString() : "Just now"}</time>
                  {owner && <div className="post-owner-actions"><button type="button" onClick={() => beginEdit(post)}>Edit</button><button type="button" disabled={busy} onClick={() => deletePost(post)}>Delete</button></div>}
                </div>
                {editingId === postId ? <form className="post-edit-form" onSubmit={(event) => saveEdit(event, post)}><textarea aria-label="Edit post caption" value={editCaption} onChange={(event) => setEditCaption(event.target.value)} maxLength={2200} /><label className="replace-images-label"><input type="checkbox" checked={replaceImages} onChange={(event) => setReplaceImages(event.target.checked)} /> Replace existing photos with selected photos</label><label className="edit-photo-picker">Choose photos<input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => handleImageSelection(event, true)} /></label><span>{editImages.length} new photo(s) selected</span><div className="post-edit-actions"><button className="button-gradient" type="submit" disabled={busy}>Save</button><button type="button" className="home-secondary-button" onClick={() => setEditingId("")}>Cancel</button></div></form> : <>
                  {post.media?.length > 0 && <div className={`post-media-grid ${post.media.length === 1 ? "single" : ""}`}>{post.media.map((media) => <img key={media.publicId || media.url} src={media.url} alt="Post attachment" loading="lazy" />)}</div>}
                  <div className="post-actions">
                    <button type="button" aria-label={post.isLiked ? "Unlike" : "Like"} aria-pressed={Boolean(post.isLiked)} onClick={() => toggleLike(post)}><Icon name="Like" filled={post.isLiked} /></button>
                    <button type="button" aria-label="Comments" onClick={() => showComments(post)}><Icon name="Comment" /></button>
                  </div>
                  <strong>{post.likes || 0} likes</strong>
                  {post.caption && <p className="post-caption"><b>{post.author?.username}</b> {post.caption}</p>}
                  <button className="comment-link" onClick={() => showComments(post)}>{openComments === postId ? "Hide comments" : post.commentsCount ? "View comments (" + post.commentsCount + ")" : "Add a comment..."}</button>
                  {openComments === postId && <div className="comments-panel"><div className="comment-list">{(comments[postId] || []).length ? comments[postId].map((comment) => <p key={comment._id || comment.id}><strong>{comment.author?.name || "Creator"}</strong> {comment.body}</p>) : <p className="no-comments">No comments yet.</p>}</div>{comments[postId]?.length < post.commentsCount && <button type="button" onClick={() => showComments(post, true)}>Older comments</button>}<form onSubmit={(event) => addComment(event, post)}><input aria-label="Write a comment" placeholder="Write a comment…" value={commentDrafts[postId] || ""} onChange={(event) => setCommentDrafts((previous) => ({ ...previous, [postId]: event.target.value }))} maxLength={2000} /><button className="button-gradient" type="submit" disabled={!(commentDrafts[postId] || "").trim()}>Comment</button></form></div>}
                </>}
              </article>;
            })}
            {morePosts && <button className="button-gradient" disabled={loadingMore} onClick={loadMorePosts}>Load older posts</button>}
          </section>}
        </main>
        <aside className="right-sidebar">
          <Link to="/profile"><strong>{user?.username}</strong><small>{user?.name}</small></Link>
          <h3>Discover more</h3>
          <Link to="/explore">Find creators to follow</Link>
          <Link to="/messages">Start a conversation</Link>
          <p> &copy; Lumora</p>
        </aside>
      </div>
    </div>
  );
}

export default Home;
