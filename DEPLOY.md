# Aurelia Skies — Production Deployment Guide

This setup cleanly separates the GPU inference model from the web application:

- **Model GPU API:** Hugging Face **ZeroGPU Gradio Space** (free tier) at `deploy/hf-space/`
  - Single `@spaces.GPU(duration=10)` reservation per uploaded image so you use only **10s** per call instead of the default 60s block.
  - Checkpoints live in a separate **Hugging Face Model Repo** (not git).
- **Web App:** Deployed on **Vercel** from `web/`
  - **Frontend:** Vite + React 19 + TypeScript
  - **Backend:** Hono + TypeScript (Vercel Serverless Functions via `api/index.ts`)
  - **Database:** Neon Serverless Postgres + Drizzle ORM
  - **Object Storage:** Neon S3-compatible Object Storage (`@aws-sdk/client-s3`)
  - **Auth:** Clerk (`@clerk/clerk-react` + `@clerk/backend`)

---

## 1. Deploy Model + API to Hugging Face ZeroGPU

1. Create a **write** access token at https://huggingface.co/settings/tokens.
2. Sign in locally and publish both the model repo and ZeroGPU Space in one command:

```powershell
$env:HF_TOKEN="hf_YOUR_WRITE_TOKEN"
.venv\Scripts\python.exe deploy\hf-space\push_to_hf.py --username YOUR_HF_USERNAME --generate-api-key
```

*(Add `--private-models` if you want the checkpoint repo private. Copy the printed `INFERENCE_API_KEY` — you'll put it in Vercel as `HF_INFERENCE_API_KEY`.)*

3. Wait 1–2 minutes for the Space (`https://huggingface.co/spaces/YOUR_HF_USERNAME/aurelia-clouds-api`) to finish building and show **Running on ZeroGPU**.

---

## 2. Set Up Neon (Postgres + S3 Object Storage)

1. Create a project at https://console.neon.tech.
2. Copy your **Postgres `DATABASE_URL`** (pooled connection string with `?sslmode=require`).
3. Create an **Object Storage bucket** (e.g. `aurelia-skies`) in your Neon project and copy:
   - `S3_ENDPOINT`
   - `S3_REGION` (e.g. `us-east-1`)
   - `S3_BUCKET` (`aurelia-skies`)
   - `S3_ACCESS_KEY_ID`
   - `S3_SECRET_ACCESS_KEY`
4. Push the Drizzle schema to Neon:

```powershell
cd web
$env:DATABASE_URL="postgresql://..."
pnpm.cmd run db:push
```

---

## 3. Set Up Clerk Authentication

1. Create an app at https://dashboard.clerk.com.
2. Copy:
   - `VITE_CLERK_PUBLISHABLE_KEY` (`pk_test_...` / `pk_live_...`)
   - `CLERK_SECRET_KEY` (`sk_test_...` / `sk_live_...`)
3. Add your Vercel deployment domain (and `http://localhost:5173` for local dev) under **Paths / Domains / Allowed Origins** in Clerk.

---

## 4. Deploy `web/` on Vercel

1. Push this repo to GitHub.
2. Import it at https://vercel.com/new and set:
   - **Root Directory:** `web`
   - **Framework Preset:** `Vite` (auto-detected from `web/vercel.json`)
3. Add all environment variables from [`web/.env.example`](web/.env.example):
   - `VITE_CLERK_PUBLISHABLE_KEY`
   - `CLERK_SECRET_KEY`
   - `DATABASE_URL`
   - `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`
   - `HF_SPACE_ID` (`YOUR_HF_USERNAME/aurelia-clouds-api`)
   - `HF_TOKEN` (gives authenticated 5-min/day ZeroGPU quota & access to private Spaces)
   - `HF_INFERENCE_API_KEY` (matching the Space secret `INFERENCE_API_KEY`)
4. Click **Deploy**!

---

## Local Development (`web/`)

```powershell
cd web
copy .env.example .env   # leave blank keys for local dev fallback (JSON DB + disk storage + dev user)
pnpm.cmd install
pnpm.cmd run dev         # Vite on :5173 + Hono API on :3001
```

*(To test uploads locally against the Gradio Space without deploying to HF yet, run `.venv\Scripts\python.exe deploy\hf-space\app.py` and set `HF_SPACE_ID=http://127.0.0.1:7860` in `web/.env`.)*

---

## Swapping in Your Future 13-Class Segmentation Model

Once your full 13-class pixel-level model is trained:
1. Upload the new checkpoint to your HF Model Repo (`sky_cloud_bg_seg/best_model.pt` or a new path).
2. Update `deploy/hf-space/model_defs.py` & `app.py` to output the 13-class mask directly (no classifier needed).
3. **Zero changes required in `web/`** — the Vercel frontend, Hono API, Neon DB, Neon S3 storage, and soft two-layer pattern masks already speak the exact 13-class PNG mask contract!
