# Footbridge Exercises

A private iPhone web app for filming home exercises with a client. It turns what the physio says into exercise cards (sets, reps, hold, tempo, frequency, cues). After review, it emails the client a program with videos and a PDF, and gives a short summary to paste into Jane.

- **Setup guide (start here):** [SETUP.md](SETUP.md)
- **Draft consent wording:** [CONSENT.md](CONSENT.md)

## How it works

| Step | Where it runs |
|---|---|
| Video recorded in the app, uploaded directly to private storage | Amazon S3, ca-central-1 |
| Speech-to-text | Amazon Transcribe, ca-central-1 |
| Transcript text → exercise fields | Claude (Opus 5.5) via Amazon Bedrock. The call is made from ca-central-1 and may be routed outside Canada. Text only: no names, video or email. Falls back to a built-in rule-based reader. |
| Records (clients, exercises, history, sessions) | DynamoDB, ca-central-1, encrypted, point-in-time recovery |
| Emails (program + PDF, sign-in links) | Amazon SES, ca-central-1 |
| App and API | CloudFront → S3 (web), API Gateway → Lambda (ca-central-1) |

Client videos are tagged at upload. An S3 lifecycle rule deletes them after 1 year unless they're marked **Keep**. Sign-in uses emailed one-time links, so there are no passwords. Only `ADMIN_EMAIL` can sign in as the physio. Clients reach their own page by a private link, or by signing in with their email.

## Layout

```
api/      Node/TypeScript API (one Lambda). src/app.ts has all routes.
web/      React app (Vite). Installable on iPhone via "Add to Home Screen".
infra/    AWS CDK stack (ca-central-1). Settings in infra/cdk.json "context".
bootstrap/github-deploy-role.yaml   One-time AWS role so GitHub Actions can deploy.
.github/workflows/deploy.yml        Test on every push; deploy on main.
```

## Try it locally (demo mode, no AWS)

```bash
npm install
npm run dev        # API on :8787 (demo data in api/.local-data), web on :5173
```

Open http://localhost:5173 and sign in as `dmonkman@footbridgeclinic.com`. In demo mode the sign-in link appears on screen. Transcription returns sample sentences. Emails are saved to `api/.local-data/outbox/` instead of being sent.

```bash
npm test           # API unit tests
npm run build      # type-check + production build of the web app
```
