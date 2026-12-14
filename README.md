# AI AGENTS website

A responsive, six-section company website using the supplied brand images and both complete, scroll-controlled image sequences. The frontend and consultation API run on Node.js without runtime dependencies.

## Run locally

Use Node.js 20 or later:

```powershell
node server.js
```

Open [http://localhost:3000](http://localhost:3000). To use another port, set `PORT` before starting the server.

## Publish the static site on GitHub Pages

This repository includes a GitHub Actions workflow that publishes the contents of `public/` whenever a commit is pushed to `main`. Create a public GitHub repository, push this project to its `main` branch, then open **Settings → Pages** and select **GitHub Actions** as the build and deployment source if it is not already selected. The first workflow run deploys the site; its URL appears in the workflow summary and under **Settings → Pages**.

GitHub Pages hosts static files only, so it does not run `server.js` or save consultation requests. On a Pages URL, the form offers a prefilled email draft instead; the visitor must open their email app and send it. To save requests and send automated receipts, run this project on a Node.js host using the instructions below, or connect a separately hosted API and configure that integration before publishing.

To reuse the site, clone the repository, replace the supplied brand assets and company contact details with your own, and push to `main`. The included 502 optimized frame images are about 40.7 MB in total.

## Consultation requests

`POST /api/consultations` validates the required fields, limits request size and frequency, checks same-origin requests, and appends accepted submissions to `.data/consultation-requests.jsonl`, outside the public directory. Keep `.data` private and do not commit it. Appointment times are requests; the API does not reserve a calendar slot.

Email delivery is available through the Resend API once the environment variables below are set. Use a sender address from a domain verified in your Resend account. The team receives each request, and the visitor receives a receipt message that clearly says the appointment time is not yet confirmed. Email delivery failures do not discard a saved consultation request.

```powershell
$env:RESEND_API_KEY = "your-server-side-api-key"
$env:RESEND_FROM_EMAIL = "AI AGENTS <consultations@your-verified-domain.com>"
$env:TEAM_EMAIL = "agenticai1635@gmail.com"
node server.js
```

Never put the Resend key in frontend code or commit it. `.env.example` lists the supported settings; the server reads process environment variables and does not require a dotenv package.

## Frame assets

- Scene 01: `public/frames/scene-01/frame-001.jpg` through `frame-251.jpg` (251 frames).
- Scene 02: `public/frames/scene-02/frame-001.jpg` through `frame-251.jpg` (251 frames).
- Both ZIP batches are preserved at the workspace root. Frames were re-encoded as 848×478 JPEG at quality 78, keeping their original numeric order; the resulting frame set is about 40.7 MB.
- Canvas rendering maps scroll progress onto each complete sequence, crossfades the two scenes at the handoff, preloads in the active scroll direction, caps concurrent downloads, and evicts older decoded frames. It renders with `contain` sizing to preserve the original composition. A reduced-motion setting shows a selected representative frame from either scene instead of scrubbing.

The provided 848×478 source sequences and the hero brand artwork are the visual assets used by the site; no third-party images, animation libraries, or external fonts are requested at runtime.
