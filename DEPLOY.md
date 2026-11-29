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
