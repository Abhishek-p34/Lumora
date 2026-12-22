import Icon from "./Icon";
import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import API from "../services/api";

export default function ProfilePosts({ author, ownProfile }) {
  const [posts, setPosts] = useState([]);
  const [error, setError] = useState(false);
  const [before, setBefore] = useState();
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    API.get("/posts/explore", { params: { author, before, limit: 12 }, signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setPosts((current) => before ? [...current, ...data.posts] : data.posts);
        setMore(data.posts.length === 12);
      })
      .catch(() => { if (!controller.signal.aborted) setError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [author, before]);

  return (
    <section className="profile-posts" aria-label="Posts">
      <h2><Icon name="Grid" />Posts</h2>
      <div className="profile-grid">
        {posts.map((post) => (
          <article className="surface-card" key={post._id}>
            {post.media?.[0] && <img loading="lazy" src={post.media[0].url} alt={post.media[0].altText || "Post attachment"} />}
            {post.caption && <p>{post.caption}</p>}
            <small>{post.likes} likes &middot; {post.commentsCount} comments</small>
          </article>
        ))}
      </div>
      {loading && <p role="status">Loading posts...</p>}
      {error && <p role="alert">Could not load posts. Refresh to try again.</p>}
      {!loading && !error && !posts.length && <div className="profile-empty">
        <Icon name="Camera" />
        <h3>No posts yet</h3>
        {ownProfile && <Link to="/#create">Create your first post</Link>}
      </div>}
      {more && !loading && !error && <button className="button-gradient" onClick={() => {
        setLoading(true);
        setBefore(posts.at(-1).createdAt);
      }}>Load older posts</button>}
    </section>
  );
}
