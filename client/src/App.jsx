
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation, useParams } from "react-router-dom";

import Recovery from "./pages/Recovery";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Home from "./pages/Home";
import Profile from "./pages/Profile";
import Explore from "./pages/Explore";
import Messages from "./pages/Messages";
import Activity from "./pages/Activity";
import Navbar from "./components/Navbar";
import { Wellbeing, WellbeingProvider } from "./pages/Wellbeing";
import "./App.css";

function RequireSession() {
  return localStorage.getItem("token") ? <Outlet /> : <Navigate to="/login" replace />;
}

function ProfileRoute() {
  const { username } = useParams();
  return <Profile key={username} />;
}

function Screens() {
  const location = useLocation();
  const background = location.pathname === "/activity" && localStorage.getItem("token")
    ? location.state?.background : null;
  return <>
      <Navbar />
      <WellbeingProvider>
      <Routes location={background || location}>
        <Route path="/forgot-password" element={<Recovery />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/profile/:username" element={<ProfileRoute />} />
        <Route path="/explore" element={<Explore />} />
        <Route element={<RequireSession />}>
          <Route path="/" element={<Home />} />
          <Route path="/wellbeing" element={<Wellbeing />} />
          <Route path="/activity" element={<Activity />} />
          <Route path="/posts/:postId" element={<Home key="single-post" />} />
          <Route path="/profile" element={<ProfileRoute />} />
          <Route path="/messages/:conversationId?" element={<Messages />} />
        </Route>
        <Route path="*" element={<Navigate to="/explore" replace />} />
      </Routes>
      {background && <Activity drawer />}
      </WellbeingProvider>
  </>;
}

function App() {
  return <BrowserRouter><Screens /></BrowserRouter>;
}

export default App;
