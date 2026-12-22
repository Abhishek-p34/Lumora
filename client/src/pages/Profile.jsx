import { useEffect, useRef, useState } from "react";
import Icon from "../components/Icon";
import { Link, useParams } from "react-router-dom";
import API from "../services/api";
import ProfilePosts from "../components/ProfilePosts";
import "./Profile.css";

function Profile() {
  const { username: routeUsername } = useParams();
  return <ProfileView key={routeUsername || ""} routeUsername={routeUsername} />;
}

function ProfileView({ routeUsername }) {
  const currentUser = JSON.parse(localStorage.getItem("user") || "null");
  const ownProfile = !routeUsername || routeUsername === currentUser?.username;
  const fileInput = useRef(null);
  const [profile, setProfile] = useState(null);
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    const loadProfile = async () => {
      try {
        const { data } = ownProfile
          ? await API.get("/users/me")
          : await API.get(`/users/${encodeURIComponent(routeUsername)}`);
        if (!active) return;
        const loaded = data.user;
        setProfile(loaded);
        setName(loaded.name || "");
        setBio(loaded.bio || "");
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.message || "Could not load this profile.");
      }
    };
    loadProfile();
    return () => { active = false; };
  }, [ownProfile, routeUsername]);

  const saveProfile = async (event) => {
    event.preventDefault();
    setNotice("");
    setBusy(true);
    setError("");
    try {
      const { data } = await API.patch("/users/me", { name, bio });
      setProfile((previous) => ({ ...previous, ...data.user }));
      const storedUser = JSON.parse(localStorage.getItem("user") || "{}");
      localStorage.setItem("user", JSON.stringify({ ...storedUser, ...data.user }));
      setEditing(false);
      setNotice("Profile updated.");
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Could not save your profile.");
    } finally { setBusy(false); }
  };

  const uploadPicture = async (event) => {
    const image = event.target.files?.[0];
    event.target.value = "";
    if (!image) return;
    const formData = new FormData();
    formData.append("image", image);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data } = await API.post("/users/me/profile-picture", formData);
      setProfile((previous) => ({ ...previous, ...data.user }));
      const storedUser = JSON.parse(localStorage.getItem("user") || "{}");
      localStorage.setItem("user", JSON.stringify({ ...storedUser, ...data.user }));
      setNotice(data.warning || "Profile picture updated.");
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Could not upload the selected image.");
    } finally { setBusy(false); }
  };

  const removePicture = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data } = await API.delete("/users/me/profile-picture");
      setProfile((previous) => ({ ...previous, ...data.user }));
      const storedUser = JSON.parse(localStorage.getItem("user") || "{}");
      localStorage.setItem("user", JSON.stringify({ ...storedUser, ...data.user }));
      setNotice("Profile picture removed.");
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Could not remove your profile picture.");
    } finally { setBusy(false); }
  };

  const toggleFollow = async () => {
    if (!profile) return;
    setBusy(true);
    setError("");
    try {
      const action = profile.isFollowing ? "delete" : "post";
      const { data } = await API[action](`/users/${profile.id}/follow`);
      setProfile((previous) => ({ ...previous, isFollowing: data.isFollowing,
        followersCount: Math.max(0, previous.followersCount + Number(data.isFollowing) - Number(previous.isFollowing)) }));
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Could not update follow status.");
    } finally { setBusy(false); }
  };

  return (
    <main className="profile-page">
      <section className="profile-card surface-card" aria-labelledby="profile-title">
        {error && <p className="profile-feedback is-error" role="alert">{error}</p>}
        {notice && <p className="profile-feedback" role="status">{notice}</p>}
        {!profile && !error && <p className="profile-loading">Loading profile...</p>}
        {profile && <>
          <div className="profile-cover" aria-hidden="true" />
          <div className="profile-content">
            <div className="profile-avatar-wrap">
              {profile.profilePicture
                ? <img className="profile-avatar" src={profile.profilePicture} alt={`${profile.name}'s profile`} />
                : <div className="profile-avatar profile-avatar-placeholder" aria-label="No profile picture">{profile.name?.slice(0, 1)?.toUpperCase() || "L"}</div>}
            </div>
            <div className="profile-heading">
              <h1 id="profile-title">{profile.name}</h1>
              <p className="profile-username">@{profile.username}</p>
            </div>
            <div className="profile-actions">
              {ownProfile ? editing ? <>
                <button className="profile-secondary" type="button" disabled={busy} onClick={() => fileInput.current?.click()}><Icon name="Camera" />Change photo</button>
                {profile.profilePicture && <button className="profile-remove" type="button" disabled={busy} onClick={removePicture}>Remove photo</button>}
                <input ref={fileInput} className="profile-file-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadPicture} aria-label="Choose a profile picture" />
                <small>Photo changes save immediately.</small>
              </> : (
                <button className="button-gradient" type="button" onClick={() => {
                  setName(profile.name || "");
                  setBio(profile.bio || "");
                  setNotice("");
                  setError("");
                  setEditing(true);
                }}><Icon name="Edit" />Edit profile</button>
              ) : <button className="button-gradient" type="button" disabled={busy || !localStorage.getItem("token")} onClick={toggleFollow}>{profile.isFollowing ? "Following" : "Follow"}</button>}
            </div>
            {editing && ownProfile ? (
              <form className="profile-edit-form" onSubmit={saveProfile}>
                <h2>Edit profile</h2>
                <label>Display name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required /></label>
                <label>
                  <span>Bio <small>{bio.length} / 160</small></span>
                  <textarea placeholder="Tell people a little about yourself" value={bio} onChange={(event) => setBio(event.target.value)} maxLength={160} rows={3} />
                </label>
                <div className="profile-save">
                  <button className="profile-secondary" type="button" disabled={busy} onClick={() => { setEditing(false); setError(""); }}>Cancel</button>
                  <button className="button-gradient" type="submit" disabled={busy || !name.trim()}>Save changes</button>
                </div>
              </form>
            ) : <>
              {profile.bio && <p className="profile-bio">{profile.bio}</p>}
              <div className="profile-stats">
                <span><strong>{profile.followersCount ?? "-"}</strong> {profile.followersCount === 1 ? "follower" : "followers"}</span>
                <span><strong>{profile.followingCount ?? "-"}</strong> following</span>
                {ownProfile && <Link to="/explore">Find creators</Link>}
              </div>
            </>}
          </div>
        </>}
      </section>
      {profile && <ProfilePosts ownProfile={ownProfile} author={profile.id || profile._id} />}
    </main>
  );
}

export default Profile;
