# Lumoedge

Greenfield non-Pro rebuild of [lumoedge.com](https://lumoedge.com) / [lumoedge.vercel.app](https://lumoedge.vercel.app).

## Stack

- **Next.js** (App Router) + TypeScript + Tailwind CSS
- **Supabase** for auth/data (env wired; no secrets committed)
- **Vercel** production deploy via GitHub Actions → existing project

## Local setup

```bash
cp .env.example .env.local
# fill NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY
npm install
npm run dev
```

## Environment

See `.env.example`:

| Name | Where |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Browser + server |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser + server |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only |
| `NEXT_PUBLIC_SITE_URL` | Optional site origin for metadata/auth redirects |

Deploy secrets already expected by Actions: `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID`.

## Routes

| Path | Purpose |
| --- | --- |
| `/` | Brand landing + CTA |
| `/waitlist` | Waitlist capture (Supabase `waitlist` table) |
| `/sign-in` | Access cover (name/email → Capepulse payment → pending approve → license → EA) |
| `/app` | Robot console (first-screen host UI) |

## Notes

- Lumoedge-pro is out of scope and untouched.
- Prior shutdown stub and legacy product UX are not restored.
