# App Name]\: Video Platform with Live Meetings

A YouTube-style video platform built with the MERN stack. It combines video streaming (custom player, qualities, captions, comments) with subscription plans, controlled downloads, secure login and real-time video meetings.

Built as the integrated project for the ElevanceSkills Full Stack Web Development internship (six assigned tasks, one application).

|                |                                                                                     |
| -------------- | ----------------------------------------------------------------------------------- |
| **Live demo**  | https://vidmeet-8vjj.onrender.com                                                                      |
| **Repository** | https://github.com/C-Janani/Vidmeet                                                                    |
| **Demo video** | [Watch VIDMEET on YouTube](https://www.youtube.com/watch?v=Ix7lE8ruULA)                                 |
| **Author**     | Janani, B.Tech CSE, Sri Manakula Vinayagar Engineering College, Puducherry |

---

## Table of Contents

1. Screenshots
2. Features
3. Tech Stack
4. Project Structure
5. Getting Started
6. Environment Variables
7. Service Setup (Gmail, Razorpay, Google sign-in, video calls)
8. Admin Access
9. API Reference
10. Testing
11. Deployment
12. Troubleshooting
13. Security Notes
14. Author

---

## Screenshots

### Home Page
![VIDMEET Home Page](docs/screenshots/home.png)

### Sidebar
![VIDMEET Sidebar](docs/screenshots/sidebar.png)

### Video Player
![VIDMEET Video Player](docs/screenshots/player.png)

### Shorts
![VIDMEET Shorts](docs/screenshots/shorts.png)

### Comments
![VIDMEET Comments](docs/screenshots/comments.png)

### Meetings
![VIDMEET Meetings](docs/screenshots/meetings.png)

### Meeting Lobby
![VIDMEET Meeting Lobby](docs/screenshots/meetings-lobby.png)

### Live Meeting
![VIDMEET Live Meeting](docs/screenshots/meeting-call.png)

### Video Thumbnail
![VIDMEET Video Thumbnail](docs/screenshots/thumbnail.png)

---- | --------------------- |
| Home | Watch page            |

| Plans and Razorpay checkout | Subscription dashboard |
| --------------------------- | ---------------------- |
| Plans                       | Subscription           |

| Downloads | Account security |
| --------- | ---------------- |
| Downloads | Security         |

| Comments and translate | Meeting room |
| ---------------------- | ------------ |
| Comments               | Meeting      |

| Light theme | Dark theme |
| ----------- | ---------- |
| Light       | Dark       |

---

## Features

### Task 1: Real-time video calls

- Start an instant meeting (optional passcode), create a link for later, or join with a room ID or pasted link. Room IDs look like `abc-defg-hij` and cannot be guessed. Only signed-in users can join.
- Pre-join screen with camera and microphone preview, on/off toggles, device choice and passcode entry.
- In-call controls: mute, camera on/off, front/rear camera switch (phones), screen share, raise hand, participant list, in-call chat with emoji and files (up to 5 MB, risky file types blocked), leave, call duration.
- Live indicators: participant names, speaking indicator, microphone and camera status, connection quality (good, fair, poor), pin a person, recording notice.
- Host and co-host moderation: mute one or all, remove (and block re-entry), lock the meeting, assign co-host, allow or stop screen sharing and chat per person or for everyone, lower all hands, end for everyone. The host role moves to the next person if the host leaves.
- Optional recording (host only): recorded in the host's browser and saved as a `.webm` file on the host's device.
- Reliability: reconnect after network drops (25 s grace time, same seat and role), ICE restart, rejoin after browser refresh, move the call to a second tab or device, device change during a call, microphone or camera permission denied (join and listen, Retry button), noise suppression, echo cancellation, automatic video quality reduction on weak networks, Data saver and Audio only options, participant limit (`MEETING_MAX`, default 8).
- Security: sign-in required, unguessable room ID, optional passcode, host controls. Audio and video travel directly between browsers and are encrypted (WebRTC DTLS-SRTP). Chat and files pass through the server over HTTPS.

### Task 2: Controlled video downloads

| Plan   | Per day | Per month | Simultaneous | Download quality |
| ------ | ------- | --------- | ------------ | ---------------- |
| Free   | 1       | 10        | 1            | 480p             |
| Bronze | 5       | 60        | 2            | up to 720p       |
| Silver | 15      | 200       | 3            | up to 1080p      |
| Gold   | 50      | 600       | 5            | up to original   |

- Two-step flow: `POST /api/downloads/request` checks subscription, premium access, quota, repeat limit, running downloads and (optionally) trusted device, then returns a 30-minute ticket. `GET /api/downloads/file/:ticket` checks authorization again and streams the file with resume support.
- Expired plans use Free limits and Free quality.
- The same video within 24 hours does not use quota again (maximum 3 times), so free users cannot download without limit.
- Refresh and double click reuse the open ticket. Downloads started on two devices at once are serialized so quota is counted once.
- Interrupted downloads can be resumed for 30 minutes. A download that never really started (under 10% sent) gives its quota back.
- Quota resets at 12:00 AM IST. Optional "trusted browsers only" mode.
- Downloads page: quota meters (today and this month), filters, thumbnail, title, date and time, size, plan used, status, quota left, and Try again for failed or expired downloads.
- Audit record for every attempt (completed, interrupted, failed, blocked): user, video, time, IP, browser, OS, device type and model, plan, status, size, quota left. Admin view with filters and CSV export.

### Task 3: Subscriptions and Razorpay (test mode)

- Plans: Free, Bronze, Silver, Gold with monthly, quarterly and yearly pricing, feature comparison and renewal policy. `server/plans.js` is the single source for prices and limits.
- Plans page (`/premium`): compare plans, quote popup (price, credit for unused days, start and expiry dates), Razorpay Checkout.
- Subscription dashboard (`/subscription`): current plan, days left, next renewal date, scheduled change, features, billing history, printable invoice and PDF (`/invoice/:id`), cancel.
- Upgrade (starts now, unused value deducted), downgrade (starts after current plan ends), renew, cancel (active until expiry).
- Payment safety: the order amount is created on the server, the signature is verified before activation, duplicate orders are reused, double verification is safe, failed and cancelled attempts are recorded, interrupted payments are recovered from Razorpay. Optional webhook (`RAZORPAY_WEBHOOK_SECRET`).
- Stored per payment: payment ID, order ID, invoice number, amount, currency, status, start and expiry dates, renewal information.
- Emails: receipt with invoice PDF attached (retried automatically if the mail server was down), reminder 3 days before expiry, plan ended, cancellation.
- Expired plans fall back to Free automatically. Videos, history and data are kept.
- Premium videos need Bronze or higher. Free users can watch 60 minutes a day.
- Quality limits enforced on the server: Free 480p, Bronze 720p, Silver 1080p, Gold up to the original.

### Task 4: Custom HTML5 video player

- Play/pause, draggable volume slider, mute, speed (0.5x, 1x, 1.25x, 1.5x, 2x), 10-second seek, theater mode, full screen, Picture-in-Picture, captions toggle.
- Displays current time, duration, remaining time, buffering bar, progress, loading indicator, quality label, and an autoplay countdown for the next video with Cancel.
- Resumes from the last watched position (saved every 5 seconds), marks a video completed at 90%, only one video plays at a time.
- Timeline hover preview, controls auto-hide after inactivity and reappear on mouse move.
- Keyboard shortcuts: Space (play/pause), left/right arrows (seek), Shift + arrows (larger skip), up/down arrows (volume), plus keys for mute, speed, Picture-in-Picture, theater mode, captions (`C`), full screen and next video.
- Settings menu with Quality (Auto or fixed) and Speed. Captions can be uploaded as `.srt` or `.vtt` by the video owner.
- Video processing with ffmpeg: duration and size measured with ffprobe, automatic thumbnail, re-encoded 144p to 1080p MP4 copies (H.264 + AAC), never larger than the original.

### Task 5: Time-based theme and login security

- At every sign-in the server sets the light theme (5:00 AM to 11:59 AM IST) or the dark theme (all other times) and saves it in the user profile. The user can change it any time and the choice persists across sessions and devices until the next sign-in.
- Login records: public IP, browser and version, operating system, device type (Desktop, Mobile, Tablet) and model, time, city, state, country, approximate location.
- OTP by email (10 minute expiry, 5 attempts, resend after 30 seconds) when signing in from a new browser, new device, new IP, or a different city or state. Sign-up is also verified by OTP.
- "Trust this browser" for N days (default 30, adjustable from 1 to 90 on the Account security page).
- Account security page (`/security`): theme, trusted browsers, active sessions (sign out one or all others), full login history (success, failed, OTP sent, verified, wrong).
- Sign in with Google (ID token verified on the backend, then the same OTP rules apply).
- Admin accounts must enter an OTP on every sign-in.

### Task 6: Multilingual comments

- Comment with username, `@username`, profile picture, location, posted time and "(edited)" label, plus a writing-system label (Tamil, Hindi, Mixed and so on).
- Like, dislike, reply (one level deep), `@mention` suggestions, edit and delete by the author within 15 minutes (`COMMENT_EDIT_MINUTES`), sort by most relevant, newest, oldest, most liked.
- Translate: choose a language once, press Translate on any comment, press again to show the original. Results are cached. Translation uses the configured Groq provider with fallback translation providers when available. If every provider fails, the user sees an error (never the original text shown as a translation). Limited to 60 requests per minute per user.
- Safety filters before a comment is saved: profanity (including disguised spellings), spam phrases, repeated symbols or emojis, unsafe links (only `ALLOWED_LINK_DOMAINS` pass), duplicates, flooding (10 per minute, 60 per hour, 2 seconds apart).
- Self-made image CAPTCHA after 4 comments in a minute or 3 blocked attempts in 10 minutes.
- Reports with reasons (spam, harassment, offensive, other) and an optional note. One report per user per comment. A reported comment is marked "Under review" and stays visible until an admin decides. Dislikes never remove a comment.
- Admin Panel (`/admin`): review queue (keep, remove, restore), edit history, moderation log.
- Records kept: every comment with edit history, soft-deleted comments, report logs, moderation log.
- Edge cases: deleted parent with replies stays as a placeholder, duplicate reports rejected, simultaneous edits (second one gets a "changed elsewhere" message), mixed-language text, translation failure.

### Base platform

- Register and login (bcrypt, JWT), email verification, light/dark mode.
- Video upload with progress and cancel, automatic thumbnail, category, search by title, description, channel and category.
- Streaming with HTTP Range requests (seeking and buffering).
- Watch page: like, dislike, subscribe, share, download, save to Watch later or playlists, edit and delete for the owner, expandable description, Up next.
- Pages: Home with category chips, Shorts (separate Shorts upload option), Subscriptions, Your channel and channel pages, History, Playlists, Your videos, Watch later, Liked videos, Music, Movies and TV, Live, Meet.
- Admin dashboard: users, videos, reports, moderation log, user suspension.
- Responsive layouts, skeleton loading, empty and error states, bundled Roboto and Noto Sans Tamil fonts.

---

## Tech Stack

| Layer       | Technology                                        |
| ----------- | ------------------------------------------------- |
| Frontend    | React (Vite), Lucide icons                        |
| Backend     | Node.js, Express                                  |
| Database    | MongoDB (Atlas or local), GridFS for stored media |
| Real time   | Socket.io signaling, WebRTC                       |
| Payments    | Razorpay (test mode)                              |
| Email       | Resend API (email delivery)             |
| Media       | ffmpeg and ffprobe                                |
| Auth        | bcrypt, JWT, Google sign-in                       |
| Translation | Groq API with translation fallbacks                         |
| Deployment  | Docker on Render (single service)                 |

---

## Project Structure

```
.
├── client/              React (Vite) frontend
├── server/              Express API, Socket.io, models, tests
│   ├── plans.js         Plan prices, limits and features (single source)
│   ├── test/            Meeting, WebRTC and billing tests
│   └── uploads/         Uploaded files (not part of the repository)
├── Dockerfile           Single-service build (backend and website)
├── render.yaml          Render configuration
└── DEPLOY.md            Deployment guide
```

---

## Getting Started

### Prerequisites

- Node.js 18 or newer
- MongoDB (local) or a free MongoDB Atlas cluster
- ffmpeg and ffprobe installed and available on the PATH (run `ffmpeg -version` to check). Without ffmpeg the app still works but plays only the uploaded quality.

### 1. Backend

bash

```bash
cd server
cp .env.example .env     # fill in the values (see Environment Variables)
npm install
npm run dev              # http://localhost:5000
```

### 2. Frontend (new terminal)

bash

```bash
cd client
cp .env.example .env     # set VITE_API_URL and VITE_GOOGLE_CLIENT_ID
npm install
npm run dev              # http://localhost:5173
```

### 3. First run

1. Open `http://localhost:5173` and create an account (an OTP is emailed).
2. Choose **Create**, then **Upload video**.
3. The account whose email equals `ADMIN_EMAIL` becomes the admin and sees the Admin Panel.

Videos uploaded before ffmpeg was installed: run `cd server && npm run process-videos` once, or open the video and press **Create 144p-1080p qualities**.

---

## Environment Variables

### Server (`server/.env`)

**Required**

| Variable                                 | Purpose                                             |
| ---------------------------------------- | --------------------------------------------------- |
| `MONGO_URI`                              | MongoDB connection string                           |
| `JWT_SECRET`                             | Random string of 32 or more characters              |
| `CLIENT_URL`                             | Frontend URL (for CORS and links)                   |
| `RESEND_API_KEY`                         | Resend API key for email delivery                   |
| `ADMIN_EMAIL`                            | Email that becomes the admin after OTP verification |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Razorpay test keys (needed for payments)            |

**Optional**

| Variable                                   | Purpose                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------ |
| `FFMPEG_PATH`, `FFPROBE_PATH`, `TRANSCODE` | ffmpeg locations and switch                                                    |
| `UPLOAD_DIR`                               | Upload folder (default `server/uploads`)                                       |
| `SUPPORT_EMAIL`, `MAIL_FROM`, `APP_NAME`   | Email sender details                                                           |
| `OTP_EVERY_LOGIN`                          | Ask for OTP at every sign-in                                                   |
| `GOOGLE_CLIENT_ID`                         | Google sign-in                                                                 |
| `GROQ_API_KEY`, `GROQ_MODEL`           | Comment translation using Groq                         |
| `GOOGLE_TRANSLATE_API_KEY`                 | Official Google Translate (optional)                                           |
| `RAZORPAY_WEBHOOK_SECRET`                  | Razorpay webhook verification                                                  |
| `ICE_SERVERS`                              | TURN server for calls across different networks                                |
| `MEETING_MAX`                              | Maximum people per meeting (default 8)                                         |
| `COMMENT_EDIT_MINUTES`                     | Edit window for comments (default 15)                                          |
| `ALLOWED_LINK_DOMAINS`                     | Domains allowed inside comments                                                |
| `GEO_LOOKUP=off`                           | Disable location lookup                                                        |
| `MAIL_MODE=console`                        | Print emails in the terminal (offline development only, refused in production) |
| `NODE_ENV=production`                      | Production mode                                                                |

### Client (`client/.env`)

| Variable                | Purpose                                                  |
| ----------------------- | -------------------------------------------------------- |
| `VITE_API_URL`          | Backend API URL, for example `http://localhost:5000/api` |
| `VITE_GOOGLE_CLIENT_ID` | Google OAuth Client ID                                   |

> Never commit `.env` files. The `.env.example` files contain placeholders only.

---

## Service Setup

### Email delivery (Resend)

- Configure `RESEND_API_KEY` in the Render environment variables.
- Set the sender details using the environment variables supported by the server configuration.
- If an email seems missing, check the recipient's Spam folder and the Resend email logs.

### Razorpay (test mode)

1. Create a free account at razorpay.com and switch the dashboard to **Test Mode**.
2. Go to Settings, API Keys, Generate Test Key. Copy Key Id and Key Secret into `server/.env`, then restart the server.
3. In the payment popup use a test card: Mastercard `5267 3181 8797 5449` or Visa `4386 2894 0766 0153`, any future expiry, any CVV. Or choose UPI and enter `success@razorpay` (`failure@razorpay` simulates a failed payment).

### Google sign-in

1. Create an OAuth Client ID in Google Cloud.
2. Add `http://localhost:5173` (and your deployed URL) to Authorized JavaScript origins.
3. Set `GOOGLE_CLIENT_ID` in `server/.env` and `VITE_GOOGLE_CLIENT_ID` in `client/.env`, then restart both.

### Video calls

- Calls on the same Wi-Fi or one computer need nothing extra. Open two different browsers (or one normal and one incognito window), sign in with two accounts and join the same room ID.
- Calls between different networks (for example mobile data and home Wi-Fi) need a TURN server in `ICE_SERVERS` (see `.env.example`). Free options include the Open Relay project from Metered or Twilio's free trial.
- Camera, microphone and screen sharing need `localhost` or HTTPS.
- Calls are browser to browser. Very large meetings would need an SFU server (not included).

---

## Admin Access

- The account whose email equals `ADMIN_EMAIL` becomes admin after OTP verification.
- Or run `cd server && npm run make-admin -- user@example.com`.
- Roles cannot be changed through any API. Every `/api/admin/*` request re-checks the role in MongoDB.
- Admins can review reported comments, suspend users (their sessions are revoked at once), view the download audit and moderation log.

---

## API Reference

| Method                 | Path                                                                                         | Notes                                                            |
| ---------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| POST                   | `/api/auth/register`, `/api/auth/login`                                                      | Returns token and user                                           |
| POST                   | `/api/auth/google`, `/verify-otp`, `/resend-otp`, `/logout`                                  | Login security                                                   |
| GET                    | `/api/auth/me`                                                                               | Token required                                                   |
| PUT                    | `/api/auth/theme`                                                                            | Token required                                                   |
| GET, DELETE, PUT       | `/api/security/logins`, `/devices`, `/sessions`, `/settings`                                 | Token required                                                   |
| GET                    | `/api/subscription/plans` (public), `/me`, `/history`, `/invoice/:id`                        | Subscriptions                                                    |
| POST                   | `/api/subscription/quote`, `/order`, `/verify`, `/sync`, `/payment-failed`, `/cancel`        | Token required                                                   |
| GET, PUT, POST         | `/api/downloads`, `/settings`, `/request`, `/file/:ticket`, `/audit`                         | Downloads                                                        |
| GET, POST, PUT, DELETE | `/api/comments`, `/:id`, `/:id/react`, `/:id/report`, `/:id/translate`, `/captcha`, `/users` | Comments                                                         |
| GET, POST              | `/api/comments/admin/reports`, `/admin/:id/resolve`, `/admin/log`, `/admin/history/:id`      | Admin only                                                       |
| GET, POST              | `/api/meetings`, `/api/meetings/ice`, `/history`, `/:id`                                     | Meetings                                                         |
| GET                    | `/api/videos?q=`                                                                             | List and search                                                  |
| GET                    | `/api/videos/:id/access`                                                                     | Premium and watch-limit check                                    |
| POST                   | `/api/videos`                                                                                | Multipart: video, thumbnail, title, description, duration        |
| GET                    | `/api/videos/:id`, `/stream`, `/thumb`                                                       | Video details and streaming                                      |
| GET, PUT               | `/api/videos/:id/progress`                                                                   | Watch progress, token required                                   |
| GET                    | `/api/health`                                                                                | Health check (reports API health and configured service status) |

**Socket.io events (meetings):** `join`, `signal`, `state`, `hand`, `chat:msg`, `chat:file`, `mod:mute`, `mod:remove`, `mod:lock`, `mod:perm`, `mod:cohost`, `mod:end`, `rec`, `leave`.

---

## Testing

MongoDB must be running.

bash

```bash
cd server
npm test                      # 33 checks on the meeting server
node test/billing.test.js     # 106 checks for downloads and subscriptions
```

- Meeting tests cover join, lock, passcode, limits, mute, remove, permissions, co-host, reconnect, second device, host change, end meeting, files and chat history.
- `server/test/webrtc.test.cjs` checks the browser negotiation steps with two real WebRTC peers.
- Billing tests use a mock Razorpay API and a mail-provider test capture.

---

## Deployment

The app runs as a **single Render service** (backend and website together). Vercel is not needed. See `DEPLOY.md`, `render.yaml` and the `Dockerfile` at the root.

Requirements:

- A Node host with ffmpeg
- MongoDB Atlas
- A TURN server in `ICE_SERVERS`
- `GROQ_API_KEY` for translation
- `VITE_API_URL` and `VITE_GOOGLE_CLIENT_ID` for the frontend build

Notes:

- Videos, thumbnails and qualities are also stored in MongoDB (GridFS) and restored at start-up, so they survive restarts. Limits: 100 MB per video and 450 MB in total.
- On the free plan the server sleeps when idle. The app shows a "Server is waking up" message while it starts.
- Open `/api/health` after deploying to check the health response and Render logs for translation provider status.

---

## Troubleshooting

| Problem                                | Cause and fix                                                                                                                                                                                                                                                                      |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "This video can't be played right now" | The file is missing on the server disk (for example after re-extracting the project). Delete the video from **Your videos** and upload it again. The player shows the real reason (missing file, premium, daily limit, unsupported format, no connection) with a Try again button. |
| OTP email does not arrive              | Check `RESEND_API_KEY`, sender configuration, Resend delivery logs, and the Spam folder. The server reports the exact missing variable or SMTP error.                                                                                                          |
| Only one video quality available       | ffmpeg is not installed or not on the PATH. Install it and run `npm run process-videos`.                                                                                                                                                                                           |
| Translate fails                        | Check `GROQ_API_KEY` and open `/api/health`. If every provider fails, the user sees an error.                                                                                                                                                                                    |
| Calls do not connect across networks   | Add a TURN server in `ICE_SERVERS`.                                                                                                                                                                                                                                                |
| Camera or microphone blocked           | Use `localhost` or HTTPS and allow permission in the browser.                                                                                                                                                                                                                      |
| Razorpay popup does not open           | Check test keys in `server/.env` and restart the server.                                                                                                                                                                                                                           |

---

## Security Notes

- Passwords are hashed with bcrypt. API responses never contain passwords.
- Registration and every new-device login require an email OTP. There is no console fallback for OTP in production.
- Admin routes check the role in MongoDB on every request. Suspended users lose their sessions immediately.
- Payment amounts are created on the server and signatures are verified before a plan is activated.
- Download and quality limits are enforced on the server for every request.
- Comments pass profanity, spam, link, duplicate and flooding filters, with rate limiting and CAPTCHA.
- Translation requests treat comment text as data (prompt-injection guard).
- Never commit `.env` files or real keys.

---

## Author

**Janani**  
B.Tech Computer Science and Engineering, Sri Manakula Vinayagar Engineering College (SMVEC), Puducherry

### Connect with me

- **YouTube:** [Janani – YouTube](https://www.youtube.com/@Janani-o4o)
- **Demo video:** [Watch VIDMEET on YouTube](https://www.youtube.com/watch?v=Ix7lE8ruULA)
- **LinkedIn:** [Janani C](https://www.linkedin.com/in/janani-c-327ba0357)
- **Email:** [jananishanmugam110@gmail.com](mailto:jananishanmugam110@gmail.com)
- **GitHub:** [C-Janani](https://github.com/C-Janani)

Internship: Full Stack Web Development, ElevanceSkills Technology Private Limited.

## License

[ADD LICENSE, for example MIT, or write "For educational and internship use"]
