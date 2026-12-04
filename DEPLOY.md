# Deploy (free, one service)

One Render service runs the backend AND the website. Videos are also saved inside MongoDB, so they survive restarts.
Vercel is not needed.

## 1. GitHub
Create a new empty repo. In the extracted `youtube-app` folder:
```
git init
git add .
git commit -m "YouTube app"
git branch -M main
git remote add origin https://github.com/YOUR_NAME/YOUR_REPO.git
git push -u origin main
```
Check on GitHub that `server/.env` and `client/.env` are NOT there (they are git-ignored).

## 2. MongoDB Atlas
Free M0 cluster. Database Access: create a user. Network Access: `0.0.0.0/0`.
Connect > Drivers: copy the string, add `/youtube` before the `?`. This is `MONGO_URI`. (Free Atlas = 512 MB total, shared by data and videos.)

## 3. Render
New > Blueprint > pick the repo (uses `render.yaml`). Open the service > Environment > "Add from .env" and paste your local `server/.env`, then change only:
- `NODE_ENV=production`
- `MONGO_URI` = Atlas string
- `CLIENT_URL` = your Render URL (e.g. `https://youtube-app-xxxx.onrender.com`, no trailing slash)
Keep `GEMINI_API_KEY`, SMTP, Razorpay, `GOOGLE_CLIENT_ID`, `ICE_SERVERS` from your local file (see `server/.env.render.example`).
Open `https://YOUR-URL/api/health`: it must show `{"ok":true,...}`. The site itself is at `https://YOUR-URL/`.

## 4. Google sign-in
Google Cloud Console > Credentials > your OAuth client > Authorized JavaScript origins: add your Render URL.

## 5. Keep it awake (free plan sleeps after 15 min)
UptimeRobot or cron-job.org: HTTP monitor on `https://YOUR-URL/api/health`, every 5 minutes.

## 6. Test
Register + OTP mail, theme (5 AM to 12 PM IST light), upload a video, restart the service (Manual Deploy > Restart) and check the video is still there, download limit, Razorpay test payment, video call in 2 browsers, comment translate, captions, PiP.

## Limits
Videos up to 100 MB each; about 450 MB of videos in total (Atlas free tier). Delete old videos to free space.


## E-mail on Render free (OTP and receipts)
Render free web services block outbound SMTP (ports 25, 465, 587), so Gmail SMTP cannot work there. Use the Brevo HTTPS API:
1. brevo.com -> free account -> SMTP & API -> API Keys -> create a key.
2. Senders, domains & dedicated IPs -> Senders -> add your Gmail and verify it from the mail Brevo sends.
3. Render -> your service -> Environment: BREVO_API_KEY=<key>, BREVO_SENDER=<that Gmail>. Save (it redeploys).
4. Open https://YOUR-APP.onrender.com/api/health : it must show "mail":"brevo-api".
If a receipt still fails, the real reason is in the Render logs (line starting with [receipt] or [mail]) and the invoice page has an "Email me this receipt" button.

## Subtitles
CC on the player turns subtitles on/off. If a video has no subtitle file, the first signed-in viewer who presses CC makes them automatically (needs GEMINI_API_KEY; first time takes about a minute). Settings -> Subtitles / CC -> Translate shows them in another language. Turn off Chrome's own "Live Caption" (chrome://settings/accessibility) to remove Chrome's separate caption box.
