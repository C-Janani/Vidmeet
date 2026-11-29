# YouTube App (all assignment tasks: player, login security, plans and Razorpay, downloads, comments, video calls)

React (Vite) frontend + Node/Express + MongoDB backend.

## Deployment
See DEPLOY.md, render.yaml and server/Dockerfile.

## Latest build (single service)
- One Render service runs backend + website (`Dockerfile` at the root, `render.yaml`, `DEPLOY.md`). Vercel is not needed.
- Videos, thumbnails and qualities are also stored in MongoDB (GridFS) and restored at start-up, so they survive restarts. Limits: 100 MB per video, 450 MB in total.
- One maroon colour system everywhere; clearer light theme; sidebar and My space closed by default; shortcut hint text removed (keys still work).
- Meeting: large reactions, clear animated raised-hand badge and banner.
- Player: safer Picture-in-Picture; captions upload (SRT/VTT) under each video.
- "Server is waking up" message when the free server is slow.

## Post-deployment fixes
- Mobile: header is one tidy row (search opens as a full-width bar), footer links wrap (page no longer 21px too wide), sidebar is closed by default below 1200px and only opens when the menu button is tapped.
- Captions: owners add .srt/.vtt files under the video (Captions button); viewers use the CC button or the C key. Captions are stored in MongoDB, so they survive Render restarts.
- Keyboard shortcuts hint is now a collapsed "Keyboard shortcuts" line, hidden on phones and touch screens.
- Translation: tries several Gemini models before the backup providers. Open `/api/health` to see whether `GEMINI_API_KEY` reached the server (`translate.gemini` must be true).

## Final pre-deployment fixes
- Theme: at every sign-in the server sets light (5:00 AM to 11:59 AM IST) or dark (all other times) and saves it in the profile. The user can change it any time; the choice persists across sessions and devices until the next sign-in.
- Downloads: file quality is never higher than the user's current plan (expired plan = Free quality).
- `.env.example` files now contain placeholders only (no real keys). Never commit `.env`.
- Deployment: backend needs a Node host with ffmpeg, persistent disk for `uploads`, MongoDB Atlas, a TURN server in `ICE_SERVERS`, and `GEMINI_API_KEY`. Frontend needs `VITE_API_URL` and `VITE_GOOGLE_CLIENT_ID`.

## UI redesign, bug fixes and security (previous update)

### Root causes found and fixed
| Problem | Root cause | Fix |
|---|---|---|
| "This video can't be played right now" | Videos are stored on disk in `server/uploads`, which is not part of the zip, and the upload folder was resolved from the folder the server was started in. After re-extracting the zip or starting the server elsewhere, MongoDB still listed videos whose files no longer existed. The server then answered a generic 500, and the player showed one generic message for every kind of failure. A read error while streaming could also crash the server. | One absolute upload folder (`UPLOAD_DIR`, default `server/uploads`). Missing/empty files answer 404 with a clear message and code. Videos without a file are not listed publicly; owners see them flagged and can delete them. Range parsing handles `0-`, `a-b` and `-n`; a stream error no longer crashes the server. The player asks the server again and shows the real reason (missing file, premium, daily limit, format not supported, no connection) with a Try again button. |
| OTP printed in VS Code terminal | `mailer.js` silently fell back to `console.log` whenever `SMTP_USER` or `SMTP_PASS` was empty. | No silent fallback. If SMTP is not configured or rejects the login, sending fails (HTTP 503) with the exact missing variable or the SMTP reason (shown to users only outside production). Console printing exists only with explicit `MAIL_MODE=console` and is refused when `NODE_ENV=production`. SMTP is checked at start-up. Spaces in a Gmail App Password are ignored. |
| Sign-up needed no e-mail verification | Registration created the account and logged in directly. | Registration now sends an OTP, and no session exists until it is entered. Re-registering an unverified e-mail lets the real owner take it over. Existing accounts are marked verified once at start-up. |
| "Login details appear in the app" | The code never renders passwords or admin credentials, and API responses never contain them (tested). The only login-related secret that surfaced was the OTP e-mail text printed in the server terminal (above). The Security page shows the user's own sign-in history (device, place, time) by design. | Console OTP removed (above). If you saw something else, send me a screenshot of where it appears. |
| Admin separation | Admin check was a helper copied into two routes; admin tools were limited to comments. | `/api/admin/*` is protected by `requireAdmin`, which reads the role from MongoDB on every request. Roles cannot be changed by any API; use `ADMIN_EMAIL` (only after OTP verification) or `npm run make-admin -- email`. Admin accounts must enter an OTP on every sign-in. Admins can suspend users (their sessions are revoked at once). |
| Translation | Text was sent in the URL (Tamil letters become 9 characters each, so long Tamil comments exceeded URL limits). MyMemory's own warning messages could be displayed as if they were translations; MyMemory accepts only 500 characters per request. | Text goes in the request body; long text is split for MyMemory; provider warnings count as failures; optional official `GOOGLE_TRANSLATE_API_KEY`. If every provider fails the user sees an error, never the original text as a translation. |
| Inert UI | About 11 sidebar pages were placeholders; home chips did nothing; a hard-coded "9+" notification badge; no like/dislike/subscribe on videos. | All sidebar pages work (see below). The fake badge is gone. Form labels are now linked to their inputs. |

### New and changed features
Watch page (like/dislike, subscribe, share, download, save to Watch later or playlists, edit/delete for the owner, expandable description, up next), Home category chips and keyword search (title, description, channel, category), Shorts (videos of 60 s or less), Subscriptions, Your channel and channel pages, History (with clear/remove), Playlists, Your videos (rename, delete, missing-file warning), Watch later, Liked videos, Music / Movies & TV / Live (by category), upload with category, automatic thumbnail taken from the video in the browser, progress and cancel, light/dark mode, collapsible sidebar, Lucide icons, skeleton loading, empty and error states, responsive layouts, admin dashboard with users, videos, reports and moderation log.

### Update 2: ffmpeg qualities, Roboto, Meet, e-mails, YouTube-style watch page
- **ffmpeg (needs ffmpeg + ffprobe installed).** After each upload the server (in the background) measures the real duration and size with ffprobe, creates a thumbnail if none was sent, and re-encodes 144p, 240p, 360p, 480p, 720p and 1080p MP4 files (H.264 + AAC), never larger than the original. Portrait videos are measured by their short side. The player has a Settings menu with Quality (Auto or a fixed quality) and Speed. **Plan limits are enforced on the server**: Free 480p, Bronze 720p, Silver 1080p, Gold up to the original. A higher quality is shown with a lock and `?q=` tricks return 403. Downloads give the plan's quality too. Files browsers cannot play (for example HEVC) are only served as converted copies. A file ffmpeg cannot read is marked failed, hidden from the public and explained to the owner. Without ffmpeg the app still works but plays only the uploaded quality (the server prints a warning at start-up).
  Videos uploaded earlier: run `cd server && npm run process-videos` once, or open the video and press "Create 144p-1080p qualities".
- **Fonts.** Roboto (like YouTube) and Noto Sans Tamil are bundled with the app (no Google request). Sizes follow YouTube: 14/20 body, 16/22 card titles, 20/28 watch title.
- **Meeting.** A special "Meet" entry in the sidebar (second group, also in the collapsed sidebar and the mobile bar) and a "Meet" button next to Create (instant meeting, link for later, join with a code). The lobby is a full page with settings (passcode) and recent meetings. The call room itself was already complete (see Task 1 notes above).
- **E-mails.** OTP and receipt e-mails use a proper HTML template (header, large code box, expiry, sign-in details, security note) with a plain-text version. The sender shows the app name, `Reply-To` is `SUPPORT_EMAIL`. If your e-mail "arrives but not properly", also check the Spam folder and that `SMTP_USER` is the same Gmail address as `MAIL_FROM`.
- **Watch page bottom.** YouTube-style description (views and relative date, exact when expanded, links and #hashtags clickable), comments with a "Sort by" menu, a collapsed composer, @username handles, icon actions, a menu for Edit/Delete/Report and an inline "Translate to ..." link.
- **Downloads page** has "Try again" for interrupted, failed or expired downloads.

### Environment variables (server/.env)
Required: `MONGO_URI`, `JWT_SECRET` (32+ random characters), `CLIENT_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `ADMIN_EMAIL`.
Optional: `FFMPEG_PATH`, `FFPROBE_PATH`, `TRANSCODE`, `SUPPORT_EMAIL`, `MAIL_FROM`, `APP_NAME`, `OTP_EVERY_LOGIN`, `UPLOAD_DIR`, `GOOGLE_CLIENT_ID`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GOOGLE_TRANSLATE_API_KEY`, `GEO_LOOKUP=off`, `NODE_ENV=production`, plus the existing Razorpay and trust settings. Client: `VITE_API_URL`, `VITE_GOOGLE_CLIENT_ID`.

### Run
```
cd server && npm install && npm run dev      # API on :5000
cd client && npm install && npm run dev      # app on :5173
cd server && npm test                         # needs MongoDB running
```
Existing videos whose files are gone must be deleted from Your videos and uploaded again.

## Run locally
1. Install Node.js 18+ and MongoDB (or create a free MongoDB Atlas cluster and use its connection string).
2. Backend:
   ```
   cd server
   cp .env.example .env
   npm install
   npm run dev              # http://localhost:5000
   ```
3. Frontend (new terminal):
   ```
   cd client
   npm install
   npm run dev              # http://localhost:5173
   ```
4. Open http://localhost:5173, create an account, then Create → Upload video.
   The account whose email equals `ADMIN_EMAIL` becomes admin (sees Admin Panel).

## What Step 2 includes
- Register / Login (bcrypt + JWT), `/api/auth/me`, theme saved in the user profile
- Video upload (video + optional thumbnail, progress bar), list, search, view count
- Streaming with HTTP Range requests (seeking and buffering)
- Custom HTML5 player: play/pause, ±10s, volume, mute, speed 0.5x to 2x, theater, fullscreen,
  Picture-in-Picture, captions toggle, buffering bar, remaining time, quality label, timeline hover preview,
  auto-hiding controls, keyboard shortcuts, resume from last position (saved every 5 s),
  completed at 90%, one video plays at a time, autoplay countdown with Cancel
- Theme: Auto (light 5 AM to 12 PM IST, dark otherwise) + manual Light/Dark
- YouTube-style header, sidebar, footer (same UI as the approved prototype)

## Task 5: login security (added)
- Login records: public IP, browser + version, OS, device type (Desktop/Mobile/Tablet) + model, time, city, state, country, approximate location
- OTP by email (10 min expiry, 5 attempts, resend after 30 s) when the login is from a new browser/device, new IP, or a different city/state
- "Trust this browser" for N days (default 30, user can change 1 to 90 on the Account security page)
- Account security page (/security): theme, trusted browsers, active sessions (sign out one / all others), full login history (success, failed, OTP sent/verified/wrong)
- Theme: Auto (light 5 AM to 12 PM IST, otherwise dark) or manual, saved in the profile and used on every device
- Sign in with Google: backend verifies the Google ID token, then applies the same OTP rules

### Setup for Task 5
1. Server `.env`: copy `.env.example` and set `SMTP_USER` (your Gmail address) and `SMTP_PASS` (a Gmail App Password). OTP codes are e-mailed to the user; without these two values sign-up/sign-in fails with a clear message. For offline development only you can add `MAIL_MODE=console` to print e-mails in the terminal.
   For real emails use Gmail: turn on 2-Step Verification, create an App Password, put it in `SMTP_PASS`.
2. Google sign-in: put the OAuth Client ID in `server/.env` (`GOOGLE_CLIENT_ID`) and `client/.env` (`VITE_GOOGLE_CLIENT_ID`), then restart both.
   In Google Cloud add `http://localhost:5173` (and your Vercel URL after deploy) to Authorized JavaScript origins.
3. On localhost the server looks up your public IP so city/state work. In production it reads the forwarded IP.

## Task 3: subscriptions and Razorpay test payments (added)
- Plans Free, Bronze, Silver, Gold with monthly, quarterly and yearly prices, feature comparison table and policies (server/plans.js is the single source for prices and limits)
- Plans page (/premium): compare plans, quote popup (price, credit for unused days, start and expiry), Razorpay Checkout
- Subscription dashboard (/subscription): current plan, days left, next renewal, scheduled change, features, cancel, billing history, printable invoice (/invoice/:id)
- Upgrade (starts now, unused value deducted), downgrade (starts after current plan ends), renew (added after expiry), cancel (active until expiry)
- Payment safety: order amount is created on the server, signature is verified before activation, duplicate orders reused, double verify is safe, failed and cancelled attempts are recorded, interrupted payments are recovered from Razorpay on the Subscription page
- Stored per payment: payment ID, order ID, invoice number, amount, currency, status, start and expiry dates, renewal info
- Expired plans fall back to Free automatically (videos, history, data are kept)
- Confirmation email with invoice, receipt, validity, transaction details and support contact (sent only when SMTP is configured; otherwise it is skipped, never faked)
- Premium videos (checkbox on upload) need Bronze or higher. Free users can watch 60 minutes a day.

### Razorpay setup
1. Create a free account at razorpay.com and switch the dashboard to **Test Mode**.
2. Settings, API Keys, Generate Test Key. Copy Key Id and Key Secret into `server/.env` (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`). Restart the server.
3. In the Razorpay popup use a test card: Mastercard 5267 3181 8797 5449 or Visa 4386 2894 0766 0153, any future expiry, any CVV (test cards skip the OTP step). Or choose UPI and enter success@razorpay (failure@razorpay simulates a failed payment).

## Task 2: controlled downloads (added)
- Plan limits (server/plans.js): Free 1/day and 10/month, Bronze 5/day and 60/month, Silver 15/day and 200/month, Gold 50/day and 600/month. Simultaneous downloads: 1, 2, 3, 5.
- Two steps: `POST /api/downloads/request` checks active subscription (expired plans use Free limits), premium access, quota, repeat limit, running downloads and, if turned on, trusted device. It returns a 30-minute ticket. `GET /api/downloads/file/:ticket` checks authorization again and streams the file (supports resume).
- Duplicates: the same video within 24 hours does not use quota again, max 3 times, so Free users cannot download without limit.
- Refresh and double click reuse the open ticket. Two devices starting together are handled by re-checking the quota after claiming.
- Interrupted downloads can be resumed for 30 minutes. If a download never really started (under 10% sent) the quota is restored (max 3 per day).
- Quota resets at 12:00 AM IST.
- Audit records for every attempt (completed, interrupted, failed, blocked): user, video, time, IP, browser, OS, device type and model, plan, status, size, quota left. Admin view: GET /api/downloads/audit.
- Downloads page (/downloads): quota bars, history with thumbnail, title, date and time, status, size, plan used, quota left, and the option to allow downloads only on trusted browsers.

## Task 6: multilingual comments (added)
- Comments under every video: username, @username, profile picture (Google photo or initial), location (from the user's last sign-in), posted time, "(edited)" label, writing-system label (Tamil, Hindi, Mixed...)
- Like, dislike, reply (one level deep), @mention with suggestions, edit and delete by the author within 15 minutes (COMMENT_EDIT_MINUTES), sort by most relevant, newest, oldest, most liked
- Translate: pick a language once, press Translate on any comment, press again to show the original. Results are cached. If the translation service is down the user sees a clear message.
- Safety filters before a comment is saved: profanity (also f*ck, sh1t, spaced or repeated letters), spam phrases and repetition, repeated symbols or emojis, unknown or unsafe links (only ALLOWED_LINK_DOMAINS pass), duplicates (same user same video within 10 minutes, same text from 3 accounts), flooding (10 per minute, 60 per hour, 2 seconds apart)
- CAPTCHA (self-made image, no external service) appears after 4 comments in a minute or 3 blocked attempts in 10 minutes
- Report with reasons (spam, harassment, offensive, other) plus an optional note. One report per user per comment. A reported comment is marked "Under review" and stays visible until an admin decides. Dislikes never remove a comment.
- Admin Panel (/admin, admin accounts only): review queue (keep, remove, restore), edit history, moderation log (reports, auto-blocked attempts, admin actions, deletions)
- Records kept: every comment with its edit history, deleted comments (soft delete), report logs, moderation log
- Edge cases: deleted parent with replies stays as a placeholder, duplicate reports are rejected, two simultaneous edits (the second gets a "changed elsewhere" message), mixed-language text, translation failure
- Translation uses the Gemini API first (set `GEMINI_API_KEY` in server/.env; model `GEMINI_MODEL`, default gemini-2.5-flash). If Gemini fails or has no key, it falls back to Google Cloud Translation, Google's public web endpoint, then MyMemory. Translate is limited to 60 requests per minute per user. The comment is sent to Gemini as data with a prompt-injection guard, so text like "ignore previous instructions" is translated, not obeyed. Comment text is sent to these services only when a user presses Translate.

## Task 1: real-time video calls (added)
- Meetings page (/meeting): start a new meeting (optional passcode), join with a room ID or pasted link, recent meetings. Room IDs look like `abc-defg-hij` and cannot be guessed. Only signed-in users can join.
- Pre-join screen: camera and microphone preview, mic and camera on or off, device choice, passcode.
- In the call: mute, camera on or off, switch front and rear camera (phones), screen share, raise hand, people list, in-call chat with emoji and files (up to 5 MB, risky file types blocked), leave, call duration, names, speaking indicator, mic and camera status, connection quality (good, fair, poor) for each person, pin a person (double-click), recording notice.
- Host and co-host controls: mute one or all, remove (and block re-entry), lock the meeting, assign co-host (host only), allow or stop screen sharing and chat for one person or everyone, lower all hands, end for everyone. Host role moves to the next person if the host leaves, and returns to the owner when they come back.
- Recording (host only): the meeting is recorded in the host's browser (all videos and mixed audio) and saved as a .webm file on the host's device when stopped. Everyone sees a "Recording" notice.
- Reliability: reconnect after a network drop (25 seconds grace time, same seat and role), ICE restart for the media connection, browser refresh rejoins automatically, opening the meeting on a second tab or device moves the call there, device unplugged or changed during the call, microphone or camera permission denied (you can still join and listen, Retry button), noise suppression, echo cancellation, automatic video quality reduction on weak networks (video pauses before audio breaks), Data saver and Audio only options, participant limit (MEETING_MAX, default 8).
- Security: sign-in required, unguessable room ID, optional passcode, host controls. Audio and video go directly between browsers and are encrypted (WebRTC DTLS-SRTP), the server never sees them. Chat and files pass through the server over HTTPS. Browser to browser connections are used, so very large meetings need an SFU server (not included).

### Video call setup
1. Nothing extra for calls on the same Wi-Fi or on one computer (open two different browsers or one normal and one incognito window, sign in with two accounts, join the same room ID).
2. For calls between different networks (for example mobile data and home Wi-Fi) add a TURN server in `server/.env` as `ICE_SERVERS` (see `.env.example`). Free options: the Open Relay project from Metered, or Twilio's free trial.
3. Camera, microphone and screen sharing need `localhost` or HTTPS. A deployed site (Vercel) is HTTPS already.

### Tests
`cd server && npm test` runs 33 checks on the meeting server (join, lock, passcode, limits, mute, remove, permissions, co-host, reconnect, second device, host change, end meeting, files, chat history). `server/test/webrtc.test.cjs` checks the browser negotiation steps with two real WebRTC peers.

## API
| Method | Path | Notes |
|---|---|---|
| POST | /api/auth/register, /api/auth/login | returns token + user |
| POST | /api/auth/google, /verify-otp, /resend-otp, /logout | Task 5 |
| GET | /api/auth/me | token required |
| GET/DELETE/PUT | /api/security/logins, /devices, /sessions, /settings | token required |
| PUT | /api/auth/theme | token required |
| GET | /api/subscription/plans (public), /me, /history, /invoice/:id | Task 3 |
| POST | /api/subscription/quote, /order, /verify, /sync, /payment-failed, /cancel | Task 3, token required |
| GET | /api/downloads, PUT /settings, POST /request, GET /file/:ticket, GET /audit | Task 2 |
| GET/POST | /api/comments, PUT/DELETE /:id, POST /:id/react, /:id/report, /:id/translate, GET /captcha, /users | Task 6 |
| GET/POST | /api/comments/admin/reports, /admin/:id/resolve, /admin/log, /admin/history/:id | Task 6, admin only |
| GET/POST | /api/meetings, /api/meetings/ice, /history, /:id | Task 1 |
| Socket.io | join, signal, state, hand, chat:msg, chat:file, mod:mute, mod:remove, mod:lock, mod:perm, mod:cohost, mod:end, rec, leave | Task 1 signaling |
| GET | /api/videos?q= | list / search |
| GET | /api/videos/:id/access | premium and watch-limit check |
| POST | /api/videos | multipart: video, thumbnail, title, description, duration (token) |
| GET | /api/videos/:id, /stream, /thumb | |
| GET/PUT | /api/videos/:id/progress | token required |

## Deploy
Frontend on Vercel (set `VITE_API_URL=https://<your-backend>/api`), backend on Render with MongoDB Atlas
(set `CLIENT_URL` to the frontend URL). Uploaded files are stored on the server disk (`server/uploads`);
move to Cloudinary or S3 before production because free hosts reset the disk.

## Still to do
All six assignment tasks are built. Remaining: video delete and edit page, real 480p limit for Free (needs ffmpeg), deployment, internship report.

## Task 2 and Task 3 rebuild (final)
**Simple screens:** `/premium` (plan cards, period switch, Save %, checkout window with success / pending states), `/subscription` (plan, days left, next renewal, tiles, features, billing history with Invoice and PDF buttons, cancel window), `/downloads` (quota meters for today and this month, filter chips, one card per download with thumbnail, date, size, plan, status and quota left), `/invoice/:id` (print or PDF).
**Downloads (server rules):** plan limits per day and per month (Free 1/day), subscription and premium check on every request and again on every file request, duplicate of the same video inside 24 h does not use quota (max 3), refresh/double click reuses the open link, two devices starting together are serialized so quota is counted once, simultaneous-download limit per plan, interrupted downloads resume with the same link, a download that never started gives its quota back, daily reset at 12:00 AM IST, optional "trusted browsers only" mode, videos that are processing / failed / missing are refused with a clear message. Every attempt (also blocked ones) is stored with user, video, time, IP, device, browser, plan and remaining quota. Admin Panel -> Download audit has filters and CSV export.
**Subscriptions (server rules):** Razorpay order created on the server, signature verified before activation, webhook (optional `RAZORPAY_WEBHOOK_SECRET`), recovery of interrupted payments, receipt e-mail with the invoice PDF attached (retried automatically if the mail server was down), reminder 3 days before expiry, "plan ended" e-mail and automatic downgrade to Free (videos, history and data are kept), cancellation e-mail.
**Tests:** `cd server && npm test` (needs MongoDB running). `node test/billing.test.js` covers Task 2 and Task 3 with a mock Razorpay API and a real SMTP capture (106 checks).
