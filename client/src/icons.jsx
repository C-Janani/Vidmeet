import { MessageCircle, FolderHeart, House, Clapperboard, MonitorPlay, CircleUserRound, History, ListVideo, Clock, ThumbsUp, ThumbsDown, SquarePlay, Download, Music, Film, Radio, Video, Crown, ShieldCheck, Settings, Menu, Search, Mic, Plus, Bell, SunMoon, Share2, ListPlus, Trash2, Pencil, EllipsisVertical, X, Check, Languages, MapPin, CornerDownRight, Flag, ChevronDown, ChevronUp, RefreshCw, Upload, User, LogOut, TriangleAlert, Users, Eye, Lock, ChartColumn, Mail, Info, Ban, CircleCheck, FileVideo, Gamepad2, GraduationCap, Code, Mic2, Folder, Smartphone, Library, Play, ListFilter } from "lucide-react";

// Lucide icon set for the whole app interface (names used by <Icon n="..." />).
// The player controls and the meeting room keep their own small SVG set (IC below).
const LU = {
  menu: Menu, search: Search, mic: Mic, plus: Plus, bell: Bell, theme: SunMoon,
  Home: House, Shorts: Clapperboard, Subscriptions: MonitorPlay, "Your channel": CircleUserRound, History, Playlists: ListVideo, "Watch later": Clock,
  "Liked videos": ThumbsUp, "Your videos": SquarePlay, Downloads: Download, Music, "Movies & TV": Film, Live: Radio, Meeting: Video, Premium: Crown, "Admin Panel": ShieldCheck, Security: ShieldCheck, "My space": FolderHeart, Settings,
  comment: MessageCircle, like: ThumbsUp, dislike: ThumbsDown, share: Share2, download: Download, save: ListPlus, trash: Trash2, edit: Pencil, more: EllipsisVertical, close: X, check: Check,
  translate: Languages, pin: MapPin, reply: CornerDownRight, flag: Flag, down: ChevronDown, up: ChevronUp, refresh: RefreshCw, upload: Upload, user: User, logout: LogOut,
  alert: TriangleAlert, users: Users, eye: Eye, lock: Lock, stats: ChartColumn, mail: Mail, info: Info, ban: Ban, ok: CircleCheck, filevideo: FileVideo, crown: Crown, video: Video,
  'play-fallback': Play, sort: ListFilter, gaming: Gamepad2, learn: GraduationCap, code: Code, podcast: Mic2, folder: Folder, phone: Smartphone, library: Library, bellring: Bell,
};

export const IC={menu:'<path d="M3 6h18M3 12h18M3 18h18"/>',search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',plus:'<path d="M12 5v14M5 12h14"/>',bell:'<path d="M6 17v-6a6 6 0 0 1 12 0v6l2 2H4zM10 21h4"/>',theme:'<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',Home:'<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',Shorts:'<rect x="6" y="3" width="12" height="18" rx="4"/><path d="m10.5 9 3.5 3-3.5 3z"/>',Subscriptions:'<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M6 5h12M9 2.5h6M11 12l3.5 2-3.5 2z"/>','Your channel':'<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="10" r="3"/><path d="M7 18c1-3 9-3 10 0"/>',History:'<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2"/>',Playlists:'<path d="M3 6h18M3 11h18M3 16h9M16 14v6l5-3z"/>','Watch later':'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>','Liked videos':'<path d="M3 11h4v9H3zM7 11l4-8c2 0 3 1.5 2.5 3.5L13 9h6a2 2 0 0 1 2 2.4l-1.2 6A3 3 0 0 1 17 20H7"/>','Your videos':'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 9 5 3-5 3z"/>',Downloads:'<path d="M12 4v11M7 11l5 5 5-5M4 20h16"/>',Music:'<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>','Movies & TV':'<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M3 11h18M7 7l3-4M13 7l3-4"/>',Live:'<circle cx="12" cy="12" r="2"/><path d="M8 8a5.7 5.7 0 0 0 0 8M16 8a5.7 5.7 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',Meeting:'<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 11 5-3v8l-5-3"/>',Premium:'<path d="M3 8l5 4 4-7 4 7 5-4-2 11H5z"/>','Admin Panel':'<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',Settings:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',Help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17v.5"/>'};
Object.assign(IC,{
play:'<path d="M7 4l13 8-13 8z" fill="currentColor"/>',
pause:'<rect x="6" y="4" width="4" height="16" fill="currentColor"/><rect x="14" y="4" width="4" height="16" fill="currentColor"/>',
next:'<path d="M6 4l10 8-10 8zM19 4v16"/>',
back10:'<path d="M12 5V2L7 6l5 4V7a6 6 0 1 1-6 6"/><text x="12" y="16" font-size="7" text-anchor="middle" fill="currentColor" stroke="none">10</text>',
fwd10:'<path d="M12 5V2l5 4-5 4V7a6 6 0 1 0 6 6"/><text x="12" y="16" font-size="7" text-anchor="middle" fill="currentColor" stroke="none">10</text>',
vol:'<path d="M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
mute:'<path d="M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6"/>',
cc:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 10a2 2 0 1 0 0 4M17 10a2 2 0 1 0 0 4"/>',
pip:'<rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="11" width="7" height="5" fill="currentColor"/>',
theater:'<rect x="2" y="6" width="20" height="12" rx="2"/>',
full:'<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
share:'<path d="M4 12v7h16v-7M12 3v12M7 8l5-5 5 5"/>'
});
Object.assign(IC,{
micoff:'<path d="M9 9v2a3 3 0 0 0 5 2.2M15 9V6a3 3 0 0 0-6-.9M5 11a7 7 0 0 0 11.5 5.3M19 11a7 7 0 0 1-.6 2.8M12 18v3M3 3l18 18"/>',
cam:'<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 11 5-3v8l-5-3"/>',
camoff:'<path d="M3 3l18 18M16 11l5-3v8M7 6h7a2 2 0 0 1 2 2v5M3 8v8a2 2 0 0 0 2 2h9"/>',
hand:'<path d="M8 12V5a1.5 1.5 0 0 1 3 0v6M11 11V4a1.5 1.5 0 0 1 3 0v7M14 11V6a1.5 1.5 0 0 1 3 0v8c0 4-2 7-6 7s-5-2-7-5l-1-3a1.5 1.5 0 0 1 3-1l2 2V7"/>',
screen:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M9 10l3-3 3 3M12 7v6"/>',
rec:'<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3" fill="currentColor"/>',
people:'<circle cx="9" cy="8" r="3"/><path d="M3 19c0-3 3-5 6-5s6 2 6 5M16 5a3 3 0 0 1 0 6M18 14c2 .5 3 2 3 5"/>',
chat:'<path d="M4 5h16v11H9l-5 4z"/>',
leave:'<path d="M3 14c4-4 14-4 18 0l-3 3-3-2v-2c-2-1-4-1-6 0v2l-3 2z" fill="currentColor"/>',
flip:'<path d="M4 8l3-3 3 3M7 5v8a4 4 0 0 0 4 4h2M20 16l-3 3-3-3M17 19v-8a4 4 0 0 0-4-4h-2"/>',
lock:'<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
smile:'<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 3 4 3 4-3 4-3M9 9.5v.5M15 9.5v.5"/>',
send:'<path d="M3 11l18-8-8 18-2-8z"/>',
clip:'<path d="M20 11l-8 8a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8"/>'
});
IC.speaker='<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>';
export const Icon = ({ n, size = 24, fill = false }) => {
  const L = LU[n];
  if (L) return <L className="i" size={size} strokeWidth={1.9} aria-hidden="true" fill={fill ? "currentColor" : "none"} />;
  return <svg className="i" viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: IC[n] || "" }} />;
};
