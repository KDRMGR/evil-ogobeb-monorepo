# Saba Live — Admin

React + Vite admin panel for the Saba Live platform. It talks to the same
Supabase project as the consumer app and is protected entirely by Postgres
RLS — it only ever holds the **anon / publishable** key.

Panels, chosen by the signed-in user's `staff_roles.role`:

| Role | Panel | Scope |
| --- | --- | --- |
| `super_admin` | Super Admin (`/super`) | everything + staff accounts + system |
| `admin` | Master / Admin (`/admin`) | day-to-day app management |
| `global_admin` | Global Admin (`/global-admin`) | the whole tree below: every country admin, sub admin, agency and host |
| `country_admin` | Country Admin (`/country-admin`) | the sub admins it owns, their agencies and hosts |
| `sub_admin` | Sub Admin (`/sub-admin`) | the agencies it owns |
| `agency_manager` | Agency (`/panel-agency`) | one agency only (`manages_agency`); a standalone login |

The ladder is Super > Master/Admin > Global > Country > Sub > Agency. Coins move
down it wallet-to-wallet; account creation stays Super Admin only.
`super_admin` can open every panel; the others are locked to their own.

The old Agency / Manager panel now lives at `/agency-manager` (it was previously
filed under `/global-admin`). No role logs in there and it is not in the panel
switcher.

The public marketing site (`sabalive.in`) lives alongside this app in
[`landing/`](landing/README.md) — a separate Vite project, deployed together
with this one from a single Vercel project (see
[below](#public-site--admin-panel-one-vercel-project)).

## Local development

```bash
cp .env.example .env.local   # then fill in real values
npm install
npm run dev                  # http://localhost:5173
```

### Environment variables

Set in `.env.local` (git-ignored) for local dev, and in the Vercel project
settings for deploys:

| Variable | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | the project's anon / publishable key (`sb_publishable_…`) |

**Never** put the `service_role` key in this app or in any `VITE_` variable —
it would ship to the browser. Privileged operations run in Postgres
(`SECURITY DEFINER` RPCs) or in the `invite-staff` Edge Function.

## Database

The schema and its migrations live in the **consumer app repo**
(`sabalive/supabase/migrations/`). This repo contains no migrations. To
inspect or change the schema, work there and `supabase db push`.

## Bootstrapping the first Super Admin

`staff_roles` can only be written by an existing `super_admin`, so the very
first one has to be inserted by hand.

1. Have the person **sign up through the consumer app** (or the Supabase
   dashboard → Authentication → Add user) so an `auth.users` + `profiles`
   row exists.
2. In the Supabase dashboard → **SQL Editor**, run:

   ```sql
   insert into public.staff_roles (user_id, role, agency_id)
   select id, 'super_admin', null
   from auth.users
   where email = 'you@example.com'
   on conflict (user_id) do update set role = 'super_admin', agency_id = null;
   ```

3. Sign in to this panel with that account. From then on, add staff from
   **Super Admin → Admin Accounts / Agency Staff**:
   - **Grant Role** — attach a role to someone who already has an account.
   - **Invite by email** — create a brand-new login *and* grant the role in
     one step (see below).

## `invite-staff` Edge Function

Lives in the consumer app repo at `supabase/functions/invite-staff/`.
It runs with the `service_role` key (which never leaves the server), and:

- resolves the caller from their JWT and **rejects anyone who is not a
  `super_admin`**;
- calls `auth.admin.createUser` (email pre-confirmed) — a `profiles` row is
  created by the existing `on_auth_user_created` trigger;
- inserts the `staff_roles` row (rolling the auth user back if that fails);
- writes an `audit_logs` entry;
- returns `{ user_id, email, role, temp_password }` — `temp_password` is set
  only when the server generated one (i.e. the caller didn't supply a
  password). Share it over a secure channel; the invitee should change it
  on first sign-in.

### Deploy

```bash
cd ../sabalive
supabase functions deploy invite-staff --project-ref <project-ref>
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are
injected by the Edge runtime — no secrets to configure.

## Public site + Admin panel: one Vercel project

`sabalive.in` (the public marketing site, in `landing/`) and
`admin.bebogolive.com` (this admin panel; it was `admin.sabalive.in` until 2026-12-15) are two independent frontends —
different `package.json`, different source, no shared components — but
they deploy from **one repo and one Vercel project**, split by hostname.

**How the combined build works** (`npm run build:site`, what Vercel runs):

1. `build:admin:zone` — builds *this* app with `vite build --base /admin/
   --outDir dist-combined/admin`. Only the asset base path changes; the
   app's own routes (`/login`, `/super`, `/agency/...`) and all source are
   untouched — React Router still sees the real browser URL, the `base`
   flag only changes where the JS/CSS bundle physically lives.
2. `build:landing:zone` — builds `landing/` normally into the same
   `dist-combined/` root (`--outDir ../dist-combined --emptyOutDir false`,
   so it doesn't wipe the admin build sitting next to it).
3. Result:
   ```
   dist-combined/
     index.html, assets/…            ← landing (served at sabalive.in)
     admin/index.html, admin/assets/… ← this app (served at admin.bebogolive.com)
   ```

**Domain routing** (`vercel.json`, `routes` with a `host` condition — the
full/legacy config format, not the simplified `rewrites` field): a request
to `admin.bebogolive.com` for anything other than `/admin/*` itself is routed
to `/admin/index.html` (or `/admin/robots.txt`); every other host falls
through to `/index.html` (the landing page). This has to use `routes` +
an explicit `{ "handle": "filesystem" }` marker, not the simpler
`rewrites` array — Vercel's static layer resolves an exact path like `/`
to its matching `index.html` *before* `rewrites` are even considered
(confirmed by testing in production on the old host: `admin.sabalive.in/login` rewrote
correctly, but `admin.sabalive.in/` — matching the physical landing
`index.html` — did not, until the routing config was switched to `routes`
with the host rule placed *before* `{ "handle": "filesystem" }`). The host
rule's pattern (`/(?!admin/).*`) explicitly excludes anything already under
`/admin/`, so the admin app's own hashed JS/CSS still resolve as plain
static files with no rewrite involved.

**In the Vercel dashboard**: one project, pointed at this repo — already
done (`sabaliveadmin` project has `sabalive.in`, `www.sabalive.in` and
`admin.sabalive.in` attached, DNS fully on Vercel's nameservers, no
registrar-side records needed). **2026-12-15:** the panel host is now `admin.bebogolive.com`: attach it to the Vercel project and point its DNS at Vercel (the `host` rules in `vercel.json` match it AND the old `admin.sabalive.in`, which stays attached: both work). Build command and output directory are
already set in `vercel.json` (`npm run build:site` → `dist-combined`).

Local dev is unaffected either way — `npm run dev` here still serves just
the admin panel at `/`, and `npm --prefix landing run dev` serves the
landing page on its own port. The `--base`/`--outDir` overrides only apply
during `build:site`.
