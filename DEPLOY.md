# Deploying the Cliprr backend

Two zero-config hosts that work great for this: **Render** and **Railway**. Pick one. Both have free tiers. Neither needs Git Bash.

---

## Option A — Render (recommended, free tier friendly)

### Step 1 — Put the backend on GitHub

Same drill as the frontend:
1. https://github.com/new → name it `cliprr-backend` → Public → Create
2. Click "uploading an existing file" → drag every file from the unzipped `cliprr-backend` folder (not the folder itself, the files inside). **Do NOT include `node_modules` or `data.db`** — both are in `.gitignore` already.
3. Commit.

### Step 2 — Create a Render Web Service

1. Sign up at https://render.com (use GitHub to sign in — easier).
2. Dashboard → **New → Web Service** → connect your GitHub → pick `cliprr-backend`.
3. Fill in:
   - **Name:** `cliprr-api`
   - **Region:** pick nearest
   - **Branch:** `main`
   - **Root Directory:** *(leave blank)*
   - **Runtime:** Node
   - **Build Command:** `npm install && npm run seed`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
4. Scroll to **Environment Variables** → add these:
   - `JWT_SECRET` → click "Generate" for a random value
   - `CORS_ORIGIN` → your Vercel frontend URL, e.g. `https://cliprr-xyz.vercel.app` (add your custom domain too, comma-separated)
   - `DEMO_FAUCET_AMOUNT` → `10000`
   - `NODE_VERSION` → `20`
5. Click **Create Web Service**.

Render builds + deploys. ~2 min later you get a URL like `https://cliprr-api.onrender.com`.

Sanity check: `https://cliprr-api.onrender.com/api/health` → should return `{"ok":true,...}`.

### ⚠️ SQLite persistence on Render's free tier

Render's free tier wipes the disk on every deploy. For the demo that's fine (you can re-seed), but for real data:
- Upgrade to a Starter ($7/mo) instance, OR
- Add a **Persistent Disk** to the service (Settings → Disks → Add) and set env var `DB_PATH=/data/cliprr.db`

---

## Option B — Railway (easier disk persistence, $5/mo hobby)

1. Sign up at https://railway.com with GitHub.
2. **New Project → Deploy from GitHub repo → cliprr-backend**
3. Railway auto-detects Node, runs `npm install` and `npm start`. Add a one-time build step:
   - Service → Settings → **Build command**: `npm install && npm run seed`
4. Add env vars under **Variables**: same as Render above (`JWT_SECRET`, `CORS_ORIGIN`, `DEMO_FAUCET_AMOUNT`).
5. Generate a public URL: Service → Settings → **Networking → Generate Domain**.
6. SQLite persistence: Service → **Volumes → New Volume** → mount at `/data`, then set env var `DB_PATH=/data/cliprr.db` (so the DB survives redeploys).

---

## Step 3 — Wire the frontend to the API

In the frontend repo, create `.env` (if it doesn't exist):

```
VITE_API_URL=https://cliprr-api.onrender.com
```

On Vercel, add the same variable: Project → Settings → Environment Variables → `VITE_API_URL` → paste your Render/Railway URL → save → redeploy.

Done — your frontend now talks to your live API.

---

## Updating the backend

- Edit files on github.com (or via GitHub Desktop)
- Commit → Render/Railway auto-redeploys in ~90 seconds
- If you changed `db.js` schema: delete the Render disk (or the Railway volume's DB file) so fresh schema is created; this drops data, fine in development

---

## Common issues

**"Cannot find module 'better-sqlite3'"** on Render
→ Set env var `NODE_VERSION=20`. The native binding needs a modern Node.

**CORS errors in the browser**
→ Your `CORS_ORIGIN` env var doesn't include the frontend URL. Add it (comma-separated if multiple).

**401 unauthorized on every request**
→ Frontend isn't sending the `Authorization: Bearer <token>` header, or the token expired (30d lifetime). Re-login / get a new demo session.

**Database locked**
→ Too many concurrent writes. `better-sqlite3` handles this in-process, but if you run multiple instances they'll fight over the file. For a free-tier demo you want one instance; scale via a managed DB (Postgres) when you outgrow it.

---

## Future: migrating to Postgres

When SQLite stops making sense, swap to Postgres:
1. Add a Postgres addon in Render/Railway — they'll inject `DATABASE_URL`
2. Replace `better-sqlite3` with `pg` in `db.js` (schema is already written in standard SQL, minor dialect tweaks: `AUTOINCREMENT` → `SERIAL`, `datetime('now')` → `now()`)
3. Everything else stays the same

The API route shapes and pricing math are database-agnostic.
