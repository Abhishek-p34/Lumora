import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import API from "../services/api";
import "./Explore.css";

function Explore() {
  const [params] = useSearchParams();
  return <ExploreResults key={params.get("q") || ""} />;
}

function ExploreResults() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get("q") || "";
  const [query, setQuery] = useState(initialQuery);
  const [people, setPeople] = useState([]);
  const [posts, setPosts] = useState([]);
  const [busyUser, setBusyUser] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const loadExplore = async () => {
      try {
        const requests = [initialQuery.startsWith("#") ? null : API.get("/posts/explore")];
        if (initialQuery.trim()) {
          requests.push(API.get("/users/search", { params: { q: initialQuery.trim() } }));
          const hashtag = initialQuery.trim().replace(/^#/, "");
          if (initialQuery.startsWith("#") && hashtag) requests.push(API.get("/posts/hashtags", { params: { q: hashtag } }));
        }
        const [postResponse, userResponse, hashtagResponse] = await Promise.all(requests);
        if (!active) return;
        setPeople(userResponse?.data?.users || []);
        const defaultPosts = postResponse?.data?.posts || [];
        const tagPosts = hashtagResponse?.data?.posts || [];
        setPosts(initialQuery.trim().startsWith("#") ? tagPosts : defaultPosts);
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.message || "Could not load Explore right now.");
      } finally { if (active) setLoading(false); }
    };
    loadExplore();
    return () => { active = false; };
  }, [initialQuery]);

  const submitSearch = (event) => {
    event.preventDefault();
    const term = query.trim();
    if (term === initialQuery) return;
    setLoading(true);
    setError("");
    setSearchParams(term ? { q: term } : {});
  };

  const toggleFollow = async (person) => {
    setBusyUser(person.id);
    setError("");
    try {
      const action = person.isFollowing ? "delete" : "post";
      const { data } = await API[action](`/users/${person.id}/follow`);
      setPeople((previous) => previous.map((item) => item.id === person.id ? { ...item, isFollowing: data.isFollowing } : item));
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Could not update follow status.");
    } finally { setBusyUser(""); }
  };

  return (
    <main className="explore-page">
      <header className="explore-header">
        <div><span className="eyebrow">DISCOVER LUMORA</span><h1>Explore</h1><p>Find creators and moments from across the community.</p></div>
        <form className="explore-search" onSubmit={submitSearch} role="search">
          <label className="visually-hidden" htmlFor="explore-query">Search creators or hashtags</label>
          <input id="explore-query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Creator name or #hashtag" />
          <button className="button-gradient" type="submit">Search</button>
        </form>
      </header>
      {error && <p className="explore-error" role="alert">{error}</p>}
      {people.length > 0 && <section className="explore-section"><h2>Creators</h2><div className="creator-grid">
        {people.map((person) => <article className="creator-card surface-card" key={person.id}>
          <Link className="creator-identity" to={`/profile/${encodeURIComponent(person.username)}`}>
            {person.profilePicture ? <img src={person.profilePicture} alt="" /> : <span className="creator-avatar-placeholder">{person.name?.slice(0, 1)?.toUpperCase() || "L"}</span>}
            <span><strong>{person.name}</strong><small>@{person.username}</small></span>
          </Link>
          <p>{person.bio || "A LUMORA creator"}</p>
          <button className={person.isFollowing ? "follow-button is-following" : "follow-button"} type="button" disabled={busyUser === person.id || !localStorage.getItem("token")} onClick={() => toggleFollow(person)}>{person.isFollowing ? "Following" : "Follow"}</button>
        </article>)}
      </div></section>}
      <section className="explore-section"><h2>{initialQuery.startsWith("#") ? `Posts for ${initialQuery}` : "Latest posts"}</h2>
        {loading ? <p className="explore-empty">Loading posts…</p> : posts.length ? <div className="post-grid">
          {posts.map((post) => <article className="explore-post surface-card" key={post._id || post.id}>
            {post.media?.[0]?.url && <img className="explore-post-image" src={post.media[0].url} alt="Post" loading="lazy" />}
            <div className="explore-post-copy">
              <Link className="explore-author" to={`/profile/${encodeURIComponent(post.author?.username || "")}`}>{post.author?.name || "LUMORA creator"} <span>@{post.author?.username}</span></Link>
              {post.caption && <p>{post.caption}</p>}
              <small>{post.likes || 0} likes · {post.commentsCount || 0} comments</small>
            </div>
          </article>)}
        </div> : <p className="explore-empty">No posts to show yet. Try a different search or check back soon.</p>}
      </section>
    </main>
  );
}

export default Explore;
