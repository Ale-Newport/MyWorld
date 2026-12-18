# The admin (`/admin`)

The portfolio has its own content management. You can edit the website's text and its section animations, the projects, the media, a few site-wide settings and the 3D world in the browser. Everything is kept as revisions: a draft you can preview, publish when it is ready, and restore later.

**Where it runs.** There are two admins, with different jobs:

| | Editor (your machine) | Deployed admin (the website's `/admin`) |
| --- | --- | --- |
| How to open it | `npm run dev`, then `localhost:3000` (it opens the editor) | `/admin` on the live site |
| What it shows | Only what the deployed admin cannot do: **Website** (pages, projects, media, history), **World** and **Site images** (the favicon and share image, which come from the media library), plus **Design** and **GitHub** | **Settings**, **Blog**, **Audience**, **Design** and **GitHub** |
| What **Publish** does | Writes the result into the repository (`content/published/site.json`, `public/media`, the world in `content/world`), commits it and pushes | Commits the settings to `content/published/site.json` on GitHub |
| When visitors see it | After the host rebuilds from the push: a minute or two | The same |

The editor is an app, not the website: on your machine `/`, `/projects` and `/world` send you to the editor, and the pages appear only inside the editor's own previews. **View site** opens the deployed website. To work on the site's own code with the pages showing, use `npm run dev:site`.

The deployed site has no content store. It is **prerendered at build** from the files in the repository, so visiting a page reads no database: Publish is a commit, and a deploy is what makes it live. The database (Supabase) only holds what the deployed admin needs: sessions, the audit log and the audience's events.

The admin has these places:

| Place | Path | What it is for |
| --- | --- | --- |
| **Website** (editor only) | `/admin/pages` | The pages' text and section animations, section by section, with a live preview |
| ↳ Projects | `/admin/projects` | Create, edit, order, hide, publish, archive and delete projects |
| ↳ Media | `/admin/media` | Uploads, alt text, where each file is used, safe deletion |
| ↳ History | `/admin/history` | Every revision of the website and the world, restore, the activity log, storage clean-up, **Reload from git** |
| **World** (editor only) | `/admin/world` | The world editor (map, 3D, terrain, test drive) inside the admin |
| **Audience** | `/admin/analytics` | First-party, cookieless statistics: what was actually recorded |
| **Design** | `/admin/design` | Choose Original or Atlas and preview both designs. Under **Opening animation**, select Composición, Pórtico, Meridiano, Bloom, Impact or Ribbons for the Original homepage. Use **Replay opening** to preview it, then **Publish** to deploy it. |
| **GitHub** | `/admin/github` | The daily GitHub sync: status, history, **Sync now**, rules and per-project overrides; see [GitHub projects](#github-projects) |
| **Settings** (deployed only) | `/admin/settings` | Title, description, typeface, navigation, world entrance, leaf transition, analytics. In the editor this place is **Site images**: the favicon and the share image |

The website editor edits **content**, not layout. Where each section's text and animation sit, how big the type is and how everything adapts from a 320 px phone to a 3440 px ultrawide screen is the site's code; nothing in the admin can move, resize or restyle it. (The world editor is different: there, moving, rotating and scaling 3D objects and painting terrain is the point.)

**Typeface.** Settings → Appearance → Typeface changes the type of the whole public site (text and labels), in either design: Space Grotesk (the site's own), or the free grotesques Inter Tight (close to Akzidenz-Grotesk), Hanken Grotesk (close to Neue Montreal), Instrument Sans and Schibsted Grotesk, or Geist (the previous type). All are open-licence and served from the site itself: only the chosen one is downloaded. The paid Akzidenz-Grotesk Pro and Neue Montreal are not offered. Like every setting it goes live on publish. The admin's own interface keeps Geist.

The admin is not linked from the public site. That is not what protects it; see [Security](#security).

---

## First administrator

There is no sign-up page and no default account. Create the first administrator from a shell on the machine that runs the site, using the same data directory:

```bash
npm run admin:create -- --email you@example.com --name "Your Name"
```

The password is asked for interactively and is never echoed. It must be at least 12 characters and must not contain your email address. For an unattended first boot (for example in a container), set `ADMIN_PASSWORD` in the environment of that one command. The script never reads the password from its arguments, so it cannot end up in shell history.

To reset a password:

```bash
npm run admin:create -- --reset you@example.com
```

Sign in at `/admin/login`.

---

## Configuration

Copy `.env.example` to `.env.local` (development) or set the variables on the Cloudflare Worker as Secrets (production).

| Variable | Required | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | In production | Supabase Postgres connection string (the transaction pooler, port 6543). A `HYPERDRIVE` binding, when configured, is used instead. Unset: the local SQLite file. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | In production | The private storage bucket for world documents and uploads (`SUPABASE_STORAGE_BUCKET`, default `cms`). The key is secret and server-only. Unset: files on disk. |
| `CMS_SECRET` | In production | 32 or more random characters. Used to salt the daily audience visitor key. Without it in production nothing is recorded, and the server logs why. Generate one with `openssl rand -base64 48`. |
| `CMS_DATA_DIR` | No | Development only: where the local SQLite database and files live. Default: `.data/cms` (git-ignored). |

### Hosting

Production runs on **Cloudflare Workers** (OpenNext: `wrangler.jsonc`, `open-next.config.ts`). The site's pages, the projects, the world and the uploads are **files in the repository**, built into each deploy; the host (Workers Builds) rebuilds on every push to `main`.

- `content/published/site.json` is the published website: profile, projects, sections, settings.
- `content/world/*` is the published world, as compact plain JSON (git keeps a new version as a small difference). The gzip that is served, and its hashes, are made from it by `npm run world:seed` and are not committed.
- `public/media/<id>/<name>` are the uploads that the website uses.

Pages are prerendered at build and served from Workers Static Assets (`open-next.config.ts` configures the read-only static-assets cache; `npm run cf:build` fills it), so a visit runs no query. **Supabase** (Postgres, through Hyperdrive) is only for what the deployed admin writes: users, sessions, the audit log, the audience's events — and the **blog**. Posts are written in the deployed admin (Blog) and kept as one revisioned document, `blog`, in the `documents`/`revisions` tables; their pictures go into the media library (`media` table, private bucket) and are served at `/blog-media/<id>/<name>`. `/blog`, `/blog/<slug>` and the sitemap are the only public pages rendered on request, from the published revision; everything else stays prerendered. A published post is on the site at the next request: no commit, no build. The schema is `supabase/migrations/` (the blog needs no table of its own). Row Level Security is on for every table with no policies, so Supabase's public API exposes nothing; only the site's server connects.

Create the first administrator against Supabase from your machine: `DATABASE_URL=… npm run admin:create`. Back up with Supabase's own database backups.

The editor needs none of this: without those variables it uses the SQLite file and the files in `CMS_DATA_DIR`. A production build turns the editor on with `CMS_EDITOR=1` (for checking it); the deployed site has no draft, no media library, no world studio, and their routes answer 404.

A world document is about 118 MB once unzipped, more than a Worker can parse, which is one more reason the world is edited and checked on your machine: the studio's own **Validate World** runs in the browser before you save.

**Settings from the deployed admin** need three settings on the Worker (they are how Publish becomes a commit): `GITHUB_TOKEN` (a fine-grained personal access token with *Contents: read and write* on this one repository; set it as a secret with `npx wrangler secret put GITHUB_TOKEN`), `GITHUB_REPO` (`owner/name`, in `wrangler.jsonc`) and optionally `GITHUB_BRANCH` (default `main`). Without them the Settings page says so and Publish is off.

**The token expires.** Settings shows how long is left (GitHub reports the date), every deployed admin page warns from 30 days before, and Settings → *GitHub token* has the steps: regenerate it on GitHub (Settings → Developer settings → Fine-grained tokens → `portfolio-admin-settings` → Regenerate token), then `npx wrangler secret put GITHUB_TOKEN` from the project folder, then *Check again*.

**Old content data.** Settings → *Old content data* (shown while anything is left) deletes what the previous, database-backed content store left in Supabase: revisions of the site and the world, the media library and the stored files. The live website does not read any of it. Users, sessions, the activity log, the audience's events and the blog (its document, its revisions and every picture a version of it uses) are kept.

---

## The editor as a Mac app

`npm run dev` is for working on the site's code. To use the editor day to day without a terminal:

```bash
npm run editor:install
```

It builds the editor once, registers it with launchd (it starts when you log in and comes back if it stops) and creates **~/Applications/Portfolio Editor.app**. Open that app, or drag it to the Dock: it opens the editor at <http://127.0.0.1:41873> (starting it first if needed). The address is deliberately unusual: a port no other tool uses, and `127.0.0.1` rather than `localhost`, because browsers share cookies between all ports of `localhost`. The editor listens only on this Mac, uses the same local drafts (`.data/cms`) and the same git login as `npm run dev`, and logs to `~/Library/Logs/portfolio-editor.log`.

Content changes (pages, projects, the world) need nothing more. When the **code** of the site changes (after a `git pull` that brings new code), or `npm install` brings another Next.js, rebuild with `npm run editor:update` (`-- --no-pull` rebuilds what is checked out without pulling). A build only runs on the Next.js it was made with, so the editor records that version and `restart` and `status` say when a rebuild is needed. `npm run editor:uninstall` removes the app and the launchd entry (drafts and the repository are untouched).

`npm run editor:status` shows the launchd job and its pid, the port, whether the editor answers there (and how slowly, if it does), and, when it does not, why: still starting, exiting repeatedly, or the port held by another program (named by pid, command and folder). The port is chosen only when `install`, `update` or `restart` start the service: the one asked for (`-- --port <n>` or `EDITOR_PORT`), else the one it already had (41873 at first), else the next free port above it if another program holds that one. Nothing else is ever stopped. The choice is written to the launchd plist (`EnvironmentVariables.PORT`), which the app reads each time it opens, so it always opens the editor's real address and never another program on that port. To move the editor off a taken port: `npm run editor:restart` (or `npm run editor:restart -- --port <n>`).

---

## Publishing is a commit

In the editor, **Publish** moves the local store's published pointer and then writes what visitors will see into the repository and pushes it:

1. Checks that the remote has no newer version of the same files (for example settings published from the deployed admin). If it has, nothing is published: run `git pull`, then History → **Reload from git**, and publish again.
2. Publishes the revision in the local store, as before.
3. Writes `content/published/site.json` (and copies the uploads it uses to `public/media`), or compacts the world into the seed files.
4. Commits **only those paths** with a message such as `content: publish the site`, and pushes the current branch. The rest of your working tree is never staged.

A toast says what happened. If the push fails (offline, a newer remote), the commit is kept and the toast gives the command to finish it. The website changes when the host has rebuilt, a minute or two after the push.

The editor's own store (`.data/cms`) is a scratch space: the repository is the truth. After pulling changes made elsewhere, History → **Reload from git** makes the committed website and world this editor's draft and live revision. Do it before editing whenever the repository may have moved: publishing from a stale store would write that stale state over what is live. `CMS_REPO_DIR` points the editor at a different checkout (a scratch clone, to try publishing out).

---

## Drafts, publishing and history

- **Save draft** (<kbd>⌘S</kbd>) stores a new draft revision on top of the one you loaded. The public site does not change.
- **Publish** validates the draft, makes it live in the editor and commits it (see [Publishing is a commit](#publishing-is-a-commit)).
- If someone else saved in the meantime (another tab or another administrator), saving is refused instead of overwriting their work. You can either load their version or explicitly keep yours.
- **History** lists every revision of the site and of the world. *Restore* copies an old revision forward as the new draft, and nothing is ever overwritten. The activity log shows who did what and when.
- **Retention.** The store keeps:
  - the live and draft revisions
  - the first import
  - the last 20 publications
  - the last 40 site drafts and 12 world drafts (a world document is about 17 MB)

  Older revisions, and files nothing refers to, are removed after saves. History → *Clean up now* does the same on demand. A file is only removed once it is six hours old, so an upload for a save still in progress is never collected.

### Previewing

Every editor shows the real public page in a frame, rendered in Next's Draft Mode: the same components and the same responsive layout a visitor gets, at a real phone (390 × 844), tablet (820 × 1180), laptop (1280 × 800), desktop (1440 × 900) or ultrawide (2560 × 1080) viewport, scaled to fit. The server re-checks your session before it serves a draft; the cookie alone is not enough. The edits you make appear in the frame before you save.

**View site** in the navigation leaves Draft Mode first, so it shows the live site as visitors see it; signing out ends Draft Mode too.

---

## Website › Pages

Pages → a section → its text and its animation → the preview → save or publish.

- **Left:** the page (Home or the Projects page) and its sections, in their order, each with a line saying what it holds. On narrower screens this is a choice at the top of the form.
- **Middle:** the selected section's form.
  - **Text** — every piece of text in the section, named in words (*Summary*, *Chapter tag*, *Closing answer*…), with a line of help where it matters. Text that belongs to the portfolio's data (your summary, your contact links) is edited at its source, so it changes everywhere it appears. A counter shows the length the design expects; longer text is accepted and the layout adapts to it (it is set smaller or wrapped), but the counter says so. Optional lines (corner notes, hints, the colophon) have a *Show on the site* switch. *Default* puts back the site's own text.
  - **Lists** — through-lines, rotating roles, universities and their modules, contact links.
  - **Animation** — for *A little about me* and *Project universe* (see below). *End of journey* has no section animation: its closing words stand alone above the links.
  - **Technology details** — for the Tech Toolbox (see below).
  - **Section** — whether it is shown, and its name, label and subtitle in the index.
- **Right:** the live preview, with the screen-size switch. Selecting a section scrolls the preview to it; clicking a section in the preview selects it in the form. On narrow screens the preview opens with the **Preview** button.

**Save draft** (<kbd>⌘S</kbd>), undo and redo (<kbd>⌘Z</kbd> / <kbd>⇧⌘Z</kbd>) and **Publish** are in the header, with the draft's state in words: *Unsaved changes*, *Draft differs from the live site* or *Live site is up to date*.

### Section animations

Three sections have a choice of five animations each. Each option has a still thumbnail and a sentence; the chosen one plays in the preview. Two knobs adjust it: **intensity** (what it changes is named under the slider for each option) and **speed**. Visitors who ask their device for reduced motion see a still, composed version of whichever option is chosen.

| Section | Options |
| --- | --- |
| A little about me | Journey ribbon (default) · Assembling identity · Layered profile frame · Interest constellation · Typographic identity |
| Project universe | Orbital system (default) · Project constellation · Dimensional gallery · Magnetic mosaic · Layered field |

The animations draw only real content — your milestones, roles, skills and projects — and keep clear of the section's text at every size. The leaf transition into the world, at the end of the page, is not a section animation; **Test it in the preview** runs it inside the frame.

A choice that no longer exists (a retired option in an old revision) falls back to the section's default when the page is shown.

### Tech Toolbox details

Two independent switches decide what the wall says about each technology when it is pointed at, focused or tapped: **project counts** (the number on each tile and the "3 projects" line) and **project names** (the list of projects in the readout). Under *Per-technology overrides* each technology can inherit the section's setting, always show or always hide either detail. A detail that is off is not rendered at all — no badge, no line, no label, no tooltip. Only published, listed projects are ever counted or named. Hovering a technology never fades the others.

### Content from the old page builder

Schema v1 had a visual page builder. Documents saved with it are migrated when they are read: edited text, hidden lines and link targets are kept; per-element styles, positions, locks and groups are dropped, because the layout is the code's. Elements that had been added to a section are kept, with their text, in a content section of their own right after it, where they read in one responsive column; their text stays editable and they can be removed.

## Projects

`/admin/projects` lists every project in display order. Drag rows or use the arrows to reorder them.

| Status | Effect |
| --- | --- |
| Published | Shown on the public site |
| Draft | Visible only in the admin preview |
| Archived | Kept, but off the public site |
| Hidden (option on a published project) | Its page keeps working at its address, but it leaves every listing |

Each project has one editor covering:
- content, facts and numbers
- details and status, slug, classification and colours
- media and motion
- links and SEO
- page sections: text, facts, numbers, gallery, video, links and tables
- stack evidence

The same entity feeds:
- the home page cards
- the universe
- `/projects`
- the project's own page at `/projects/<slug>`
- the case-study overlay

The preview can show the project page, the listing or the home page.

## World editor

`/admin/world` loads the real HelloWorld world studio from this site, with:
- the 2D map editor and 3D editing
- the asset library, transforms and multi-selection
- experience groups
- terrain painting
- roads and paths, slabs and surfaces
- spawn points, and the drive spawn: where `/world` starts (the Central Plaza unless *Set drive spawn here* pins another place)
- the recovery anchors that put the car back near where it went off the island, shown on request
- static and dynamic physics, and the ice-prop presets
- undo and redo, import and export
- test drive

The studio is part of the admin, not a separate application: it is served by this site from `/admin/world-studio` (behind the same sign-in), wears the admin's colours and type, and sits under the admin's own header. On a narrow window, **Library** and **Properties** open the asset library and the inspector as drawers; <kbd>Escape</kbd> or a click on the canvas closes them.

- **Full screen** gives the canvas the whole window. **Back to the admin** returns, and *Save draft* stays at hand.
- **More** holds *Check the draft*, *Export world files*, *Import world files…*, *World history* and *Open /world*.
- Leaving the page with unsaved edits in the studio asks first.

**Save draft** gzips the world in the browser, uploads it with SHA-256 checks and stores it as a draft revision. If someone saved in between, saving is refused instead of overwriting their work: you choose to reload their version or overwrite it with yours.

**Publish world** validates the scene, then switches what `/world` serves. Its M map is drawn from the same scene, so it follows automatically.

`/world` never depends on HelloWorld's development server, on a path on this Mac or on a symbolic link. The studio and the player are files in `public/archipelago`, and the world document is stored here.

### Activities

An activity is an experience group whose data includes `activity: { type, … }`. The runtime (`public/archipelago/preview/activities.js`) reads everything else from the group's members, so moving the group or its objects in the editor moves the activity with them.

- **Infield slalom** (`type: 'slalom'`) uses objects named:
  - `Slalom start · left` and `Slalom start · right`
  - `Slalom gate N · left` and `Slalom gate N · right`
  - `Slalom finish · left` and `Slalom finish · right`
  - optionally a `Slalom timing screen`

  The gate cones are light rigid bodies. Missing a gate costs 3 s and knocking a cone costs 1 s.
- **Penguin round-up** (`type: 'roundup'`, with `radius` and `seconds`): the pen is drawn on the ice where the group stands. The herd is made of the lake's pushable penguins.

`scripts/world/author-areas.mjs` built the current areas: the slalom, the round-up, the paddock grove and the coastal lookout. It used the studio itself, so they are ordinary groups you can edit there.

`scripts/world/export-seed.mjs` makes a published world the one the repository ships (`content/world`); `npm run world:seed` builds the served seed from it.

## Media

Uploads are identified by their bytes, not their file name, and are size-limited per type. Accepted types:

- PNG, JPEG, WebP, AVIF and GIF images
- SVG and ICO icons
- MP4 and WebM video
- GLB models

SVGs are rebuilt from an allow-list: no scripts, event handlers, external references or `javascript:` links. They are served with a sandboxing Content-Security-Policy. Every file is served with `nosniff`.

The media page shows where each file is used, in both the draft and the live site. A file in use cannot be deleted.

## Audience

The site counts:
- page views
- how far visitors read
- project opens
- entering the world, how long it took to load, and load errors
- the M map
- world activities

It never collects:
- cookies, or any identifier that outlives the day
- IP addresses or full user agents
- query strings, or the full address a visitor came from (only the host name is kept)

"Visitors" are daily-unique estimates: someone returning tomorrow counts again. These visits are never recorded:
- signed-in administrators and anything rendered in Draft Mode
- automation and bots
- browsers sending Do Not Track or Global Privacy Control

A period with no visits says so. Nothing is estimated or filled in. Collection can be switched off in Settings, and when it is off, the collector refuses every event.

## Design

`/admin/design`. The public site can wear one of two designs; the choice applies to every visitor. How designs are built and served is in [docs/design/ATLAS.md](design/ATLAS.md).

| Design | What it is |
| --- | --- |
| **Original** | The scroll-led story: the lit room, the garden, the section animations and the leaf transition into the island |
| **Atlas** | The same content drawn as a statistical atlas: static plates that chart every project by field and year, selected work, client websites, career, tools and languages. No 3D, no scroll engine: only its own small scripts load |

Each design has a card with a live preview of the homepage. **Look around** opens a larger, clickable preview where you can switch design and page; links you follow inside it stay in that design.

- **Use Atlas** (or **Use Original**) changes the draft only. The card says *In the draft*; the live site does not change.
- **Publish** applies it like any other setting: it is saved as a revision, published (a commit), and every visitor sees the new design once the site has rebuilt, a minute or two later.
- **Restore** is the same move in the other direction. Switching never touches content, projects, media, section animations or the world, and *History* can bring back any earlier revision.
- **Preview in this browser** (deployed admin only) shows the drafted design on the real public pages for this browser only, for 24 hours, with a note in the corner and **Leave preview**. Nobody else sees it. **Stop previewing** on the Design page ends it too.

Light and dark mode stay the visitor's own choice in either design, and `/world` is the same island from both. In the editor on your machine the page previews always show the Original, because inline editing works on its sections; the Design page's own frames show both.

---

## GitHub projects

`/admin/github` (deployed admin and editor). Every public repository of the GitHub account (the owner in `GITHUB_REPO`, or `GITHUB_SYNC_USER`) is read once a day and shown on the site; code in `src/server/github-sync`.

**How it flows.**
1. Cloudflare's Cron Trigger (`wrangler.jsonc`, every hour at minute 17 UTC) calls `worker.ts`, which makes one in-process request to `/api/internal/github-sync` with `CRON_SECRET`. Any other caller is refused.
2. The route runs a sync when one is due: by the frequency set here (default every 24 hours), or at once when the last run stopped early.
3. The sync lists the account's public repositories (`GET /users/{login}/repos`, which never returns a private one), with ETags, and reads the languages, README, latest release and root manifests only of repositories pushed since they were last read. Everything is kept in the database: `github_repos` (the snapshot, by GitHub's repository id), `github_sync_runs` (history and errors), `github_sync_state` (lease and state), and the settings document `github`.
4. It builds the catalogue and, only when it differs from the published one, commits `content/published/github.json` with `GITHUB_TOKEN`. Workers Builds then rebuilds the site: **a change shows a few minutes after the sync** (the time a deploy takes). Visitors never cause a request to GitHub.

In the editor (your machine, its own SQLite store) there is no scheduler: **Sync now** writes `content/published/github.json` in the checkout, and it goes live with your next commit and push.

**Which repositories are projects.** Left out by default (each rule can be switched off on the page): forks, archived, empty, the `<login>/<login>` profile README, repositories with neither a description nor a README text, and names matching `homebrew-*`, `*.github.io`, `*-support`, `dotfiles`, `.github`. Per repository you can override the rules: **Always** or **Never**.

**What a repository becomes.**
- **Linked**: its URL is a handcrafted project's `repository` (or it was linked before a rename). The handcrafted project keeps every word, picture, page and world location; it only gains the repository's facts.
- **Its own project** at `/projects/<slug>` (id `gh-<slug>`): title from the README's own title or the name, summary from the description (else the README's first paragraph), features verbatim from a README "Features" section, technologies only from languages, topics, manifests and the README's stack section, the first README picture, and the sanitised README on its page. Its address is given once and kept through renames.
- **Group**: a fixed rule table (`GROUP_WORDS` in `extract.ts`: topics 3, topic words, technologies, description and name words 2, README introduction 1; at least 3 wins, else the main language). A handcrafted project is always filed by its own category (a `3d` one by its repository's evidence), unless you choose a group for it here.

**Your changes win.** Per repository: featured, hidden from listings (its page still answers), the order of the GitHub projects, and overrides of the title, summary, group, live address, picture (an https address, or an upload in the deployed admin) and picture description. An override is never written by the sync; **Restore GitHub's value** removes it. Each save is a new version of the settings, is recorded in the activity log, and is published at once without asking GitHub.

**When things go wrong.** A run that cannot list the account changes nothing and publishes nothing. A rate limit or a slow run stops early, keeps what it read, and the next hourly call goes on. A repository missing from the listing is checked by id before it leaves the site. A deleted, private or transferred repository leaves the site on the next run. Only one run at a time (a lease in the database). README text is treated as data: no HTML, script or `javascript:`/`data:` link survives (`sanitiseReadme`), and it is rendered as React elements, never as HTML.

**Setting it up (deployed).**
1. Apply `supabase/migrations/20261208000000_github_sync.sql` (`supabase db push`, or paste it into the SQL Editor).
2. `npx wrangler secret put CRON_SECRET` with 32+ random characters (`openssl rand -base64 48`).
3. If Settings does not publish yet: `npx wrangler secret put GITHUB_TOKEN` with a fine-grained token for **only** the site's repository (`GITHUB_REPO`), **Contents: Read and write**. Without it syncs are stored but never reach the site (the page says so). The site must redeploy on a push to `main` (Workers Builds).
4. Optional: `npx wrangler secret put GITHUB_SYNC_TOKEN` with a fine-grained token, **Public repositories (read-only)**, no permissions. Without it the public API allows 60 requests an hour, and the first import takes a few hourly runs.
5. Deploy. The cron trigger is in `wrangler.jsonc`; check that it is listed under the Worker's **Settings → Triggers**.
6. Wait for the next hour (minute 17) and open `/admin/github`: **Scheduler: last call** must show a time. Until it does, scheduled syncs are not confirmed to run.

---

## Security

Not linking the admin is not what protects it. These do:

- **Server-side checks on every request.**
  - There is no middleware in front of the admin: signed-out browsers are redirected to the login page by the page itself, and the admin responses carry no-index, same-origin-frame and no-referrer headers from `next.config.ts`.
  - Every admin page verifies the session on the server (`requireAdmin`).
  - Every admin API verifies it again (`adminApi`), together with a CSRF token sent in a header on every write.
- **Sessions.**
  - The token is random. Only its SHA-256 is stored.
  - The cookie is `HttpOnly`, `SameSite=Strict`, `Secure`, and named with the `__Host-` prefix in production.
  - Sessions end after 14 days without activity and after 30 days at most. Sign-out deletes them.
- **Sign-in.**
  - Passwords are salted scrypt hashes with N = 2^15, r = 8, p = 3: OWASP's equal-strength alternative to N = 2^17, at the 32 MiB a Worker can afford (N = 2^17 needs 128 MiB, a whole Worker isolate). Hashes made with the earlier p = 1 are replaced at the next correct sign-in; sessions are kept. A sign-in for an unknown email costs the same, so timing does not reveal which accounts exist.

    | Setting (r = 8) | Memory | Node 26 | workerd |
    | --- | --- | --- | --- |
    | N = 2^15, p = 1 (before) | 32 MiB | 84 ms | 62 ms |
    | N = 2^16, p = 1 | 64 MiB | 452 ms | 132 ms |
    | N = 2^17, p = 1 | 128 MiB | 1206 ms | 405 ms |
    | **N = 2^15, p = 3 (now)** | **32 MiB** | 521 ms | 252 ms |

    Measured on 2026-11-19 on an Apple-silicon Mac (Node 26.13, `wrangler dev`); one hash per sign-in.
  - Five failures in 15 minutes lock that account and address (the address is Cloudflare's `cf-connecting-ip`). Locks escalate: failing again soon after a lock ends doubles the next one.
  - A correct password is still refused during a lock, so a lock cannot be used to test guesses.
- **No open registration.** Administrators exist only through `npm run admin:create`.
- **Validation.** Every saved document is checked against a schema and for broken references before it is stored, and again before it is published:
  - Links must be `http(s)`, `mailto`, `tel` or site paths, never `javascript:` or `data:`.
  - Style values must match CSS length and colour patterns, so they cannot break out of their declaration.
  - Text is rendered as text, never as HTML.
- **Uploads.** See [Media](#media).
- **Other protections.**
  - Admin responses are `noindex` and can only be framed by this origin.
  - Drafts are never public. The world draft is served only through an authenticated route.
  - No endpoint reads arbitrary paths. Blob names must be SHA-256 hex, and media ids are random.

---

## Checking it

```bash
npm run lint && npm run typecheck && npm test   # unit tests (tests/)
npm run build
```

The end-to-end checks in `scripts/qa/` drive a real browser against `npm run dev` on port 3210. They need the QA administrator in `.data/qa-admin.json`.

| Script | What it checks |
| --- | --- |
| `admin-auth.mjs` | Sign-in, CSRF, sessions, lockout |
| `admin-projects-e2e.mjs` | Projects: create, edit, table sections, publish |
| `content-editor-e2e.mjs` | No layout tools; text in the preview, not live after saving, live after publishing; five animations per section; Toolbox counts/names and per-tool overrides; refused unauthenticated and CSRF-less writes |
| `admin-settings-e2e.mjs` | Settings reach the public site, including the leaf-growth speed |
| `admin-media-e2e.mjs` | Uploads, SVG sanitising, usage, delete safeguards |
| `analytics.mjs` | What the browser sends; what the server refuses |
| `world-editor-e2e.mjs`, `world-studio.mjs` | Studio save, publish, map |
| `world-studio-drive.mjs` | The studio's drive spawn and recovery anchors (serves the studio itself; no session needed) |
| `world-activities.mjs` | Both activities, start to finish |
| `world-terrain.mjs` | Painted land collides; erased land is sea |
| `world-batching.mjs` | Instancing of the new areas |
| `transition.mjs` | `--w`/`--h`, `--reduced`, `--slow`, `--warm`, `--via index` |
| `transition-edges.mjs` | Fling, reverse scroll, resize, back and forward, direct entry, error and retry |
