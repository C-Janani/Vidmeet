import ShortsViewer from "./pages/ShortsViewer.jsx";
import { Routes, Route } from "react-router-dom";
import Layout from "./components/Layout.jsx";
import Home from "./pages/Home.jsx";
import Watch from "./pages/Watch.jsx";
import Auth from "./pages/Auth.jsx";
import Upload from "./pages/Upload.jsx";
import Security from "./pages/Security.jsx";
import Premium from "./pages/Premium.jsx";
import Subscription from "./pages/Subscription.jsx";
import Invoice from "./pages/Invoice.jsx";
import Downloads from "./pages/Downloads.jsx";
import Admin from "./pages/Admin.jsx";
import Lobby from "./pages/Lobby.jsx";
import Room from "./pages/Room.jsx";
import Channel from "./pages/Channel.jsx";
import { Playlists, PlaylistPage } from "./pages/Playlists.jsx";
import { History, WatchLater, Liked, Subscriptions, YourVideos, Shorts, Category, PremiumVideos } from "./pages/Lists.jsx";
import { Link } from "react-router-dom";
import { Icon } from "./icons.jsx";

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="watch/:id" element={<Watch />} />
        <Route path="upload" element={<Upload />} />
        <Route path="security" element={<Security />} />
        <Route path="premium" element={<Premium />} />
        <Route path="downloads" element={<Downloads />} />
        <Route path="admin" element={<Admin />} />
        <Route path="meeting" element={<Lobby />} />
        <Route path="meeting/:id" element={<Room />} />
        <Route path="subscription" element={<Subscription />} />
        <Route path="invoice/:id" element={<Invoice />} />
        <Route path="login" element={<Auth mode="login" />} />
        <Route path="register" element={<Auth mode="register" />} />
        <Route path="shorts" element={<Shorts />} />
        <Route path="shorts/:id" element={<ShortsViewer />} />
        <Route path="subscriptions" element={<Subscriptions />} />
        <Route path="channel" element={<Channel />} />
        <Route path="channel/:id" element={<Channel />} />
        <Route path="history" element={<History />} />
        <Route path="playlists" element={<Playlists />} />
        <Route path="playlists/:id" element={<PlaylistPage />} />
        <Route path="your-videos" element={<YourVideos />} />
        <Route path="watch-later" element={<WatchLater />} />
        <Route path="liked" element={<Liked />} />
        <Route path="premium-videos" element={<PremiumVideos />} />
        <Route path="courses" element={<Category title="Exclusive courses" category="Learning" icon="learn" />} />
        <Route path="music" element={<Category title="Music" category="Music" icon="Music" />} />
        <Route path="movies" element={<Category title="Movies & TV" category="Movies & TV" icon="Movies & TV" />} />
        <Route path="live" element={<Category title="Live" category="Live" icon="Live" extra={<Link to="/meeting"><button className="red"><Icon n="Meeting" size={16} /> Start a live meeting</button></Link>} />} />
        <Route path="*" element={<div className="empty"><h3>Page not found</h3><p className="m">The page you are looking for does not exist.</p><Link to="/"><button className="red">Go home</button></Link></div>} />
      </Route>
    </Routes>
  );
}
