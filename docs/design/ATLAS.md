# Atlas: the alternative design

The public site can wear two designs. **Original** is the scroll-led story (the lit room, the garden, section animations, the leaf transition into the island). **Atlas** draws the same content as a statistical atlas: static plates that chart every project, role, tool and language. The admin's **Design** page chooses which one every visitor sees.

## How a design is served

| Piece | Where |
| --- | --- |
| The list of designs, the preview cookie and query, the rewrite rules | `src/designs/registry.ts` |
| The setting | `settings.options.design` in the site document (`'original'` by default; read with `resolveDesign()`, so a document without it is Original) |
| Original's pages | `src/app/(site)` (unchanged) |
| Atlas's pages | `src/app/atlas` (layout, home, projects, a project, blog, a post, contact, not found) |
| Atlas's components and styles | `src/designs/atlas` |
| Metadata both designs share | `src/designs/metadata.ts` |
| The admin page | `src/admin/DesignAdmin.tsx`, `/admin/design` |

`next.config.ts` reads the published `content/published/site.json` at build and, when Atlas is the published design, rewrites the six public addresses (`/`, `/projects`, `/projects/:slug`, `/blog`, `/blog/:slug`, `/contact`) to `/atlas/...`. Visitors only ever see the public address; `/atlas/...` itself redirects to the public address unless a preview is on. `/world` is never rewritten: both designs link to the same island.

Because every design is its own route tree, the browser only downloads the active design's JavaScript and CSS. Atlas pages import nothing from the original's scenes, motion, scroll engine, cursor or styles: no three.js, GSAP, Lenis, React Three Fiber or garden code is sent with them, and they do not serialise the site document into the page (the original's client context does). The pages are prerendered from the committed content exactly as before (the blog stays dynamic).

One exception, measured: the Original's own not-found page (`src/app/not-found.tsx`) is the root 404 boundary, and Next attaches a root boundary's stylesheet to every page under the root layout, so Atlas pages also load that one stylesheet (about 1.5 KB of CSS, no JavaScript). Removing it would mean moving the Original's 404 to Next's experimental `global-not-found`, which was not worth the risk for that size.

An address no page answers gets the published design's 404, with a 404 status: `designFallbacks()` in `src/designs/registry.ts` adds `fallback` rewrites (checked only after every page, file and dynamic route, so they never shadow a real page) that send it to `src/app/atlas/[...missing]`, which renders Atlas's not-found page. The preview query and cookie choose the 404 the same way. `/_next`, `/api` and `/admin` are left alone.

### Previews

A preview never changes the published site:

- `?design=atlas` (or `?design=original`) on any public address renders that page in that design. The admin's preview frames use it.
- The `design-preview` cookie, set by **Preview in this browser** on the deployed admin, renders every public page in that design for this browser only, for 24 hours. A small note in the corner of each page says so and has **Leave preview**. The query wins over the cookie.

In the editor on your machine, the public pages are only served inside the admin's own frames, so the Design page shows the previews in frames there and has no "Preview in this browser" button. The editor's page and section previews always show the Original whatever is published (`publishedDesign()` in `next.config.ts`), because inline editing works on the Original's sections; the Design page's frames still show each design through `?design=`.

### Switching and restoring

Choose **Use Atlas** (or **Use Original**) on the Design page, then **Publish**. The choice is part of the site document: it is saved with the draft, kept in the revision history and published like every other setting (in the editor, Publish commits and pushes `content/published/site.json`; on the deployed admin, Publish commits the settings through the GitHub API). The website rebuilds and every visitor sees the new design a minute or two later. Restoring is the same move in the other direction; no content, project, image, animation setting or world data is touched by a switch.

Light and dark stay the visitor's own choice in either design (the same `data-theme` attribute and toggle storage).

### Adding a design

1. Add an entry to `DESIGNS` in `src/designs/registry.ts` with its prefix.
2. Give it a route tree at `src/app/<prefix>` with the same six pages, using `src/designs/metadata.ts` for metadata.
3. Put its components in `src/designs/<id>`.

The schema, the rewrites, the redirects and the admin page pick it up from the registry.

## Why Atlas looks the way it does

Three directions were explored before building:

1. **Atlas** (chosen). The work as a statistical atlas: one cool ground, one ink, ten field colours that only ever mean a field of work. The opening plate puts the name beside every project at once, filed by field and year, the way an atlas opens on its whole territory. Later plates zoom in. It answers a hiring reader's first question (what has this person built, in what, and when) on the first screen, and it scales as the GitHub catalogue grows.
2. **Drawing register.** Projects as engineering drawing sheets with title blocks and revision tables. Strong on product clarity, but its conventions read as mechanical engineering more than software, and the sheet frame repeats heavily across 40+ projects.
3. **Record-label catalogue.** Projects as catalogue numbers and sleeves. Distinctive, but it borrows music's identity for an engineer's portfolio and hides the field of work behind the metaphor.

What Atlas keeps from the brief: typography (the site's chosen typeface, set through `--font-display`) and every word of content. What it does not reuse: any animation, background, vegetation, room scene, scroll effect or the original's palette.

### The system

- **Colour.** An eleven-step neutral ramp (`--n0` ground to `--n10` ink) and ten field colours (`--f-ai-ml`, `--f-data`, ...). A field colour marks a field and nothing else; languages and tools are drawn in ink steps. Light field colours carry a hairline edge in light mode so a mark keeps 3:1 against the ground. Dark mode reverses the ramp and lifts the field hues.
- **Type.** One family at a modular scale (`--t-display` to `--t-micro`), tabular figures throughout, prose held to one 66ch measure at every width.
- **Surfaces.** Flat. No shadows, radii, gradients or blur; depth only from fields of colour against the ground.
- **Plates.** Every section is a plate: a title on a 2px rule, an optional note on the right, the content, and a foot line that numbers the plate and names its source (the portfolio's records, and GitHub with its sync date when the catalogue is present).
- **Motion.** None beyond hover and focus states (a square scales a little, the others step back). The home chart's readout is the only client script on the home page besides the navigation.

### The plates

| Page | Plates |
| --- | --- |
| Home | Every project by field and year (each square links to its project; a readout names the square under the pointer), selected work (each project's square enlarged, with its facts), websites made for clients (real screenshots and brand colours), work and study on a measured timeline, tools by how many projects used them, languages across the public repositories (only once the GitHub catalogue has three or more repositories) |
| Projects | The register: the whole body of work as one bar divided by field (the bar and its legend filter), search by name, tool or client, order by date or name. The full table is server-rendered, so it reads and indexes without a script |
| A project | Facts beside the picture (screenshots on the field's colour, or the project's square when there is none), then the account at one measure: about, my part, what it does, numbers, the author's own sections, the README excerpt when the sync has one, links, previous and next |
| Blog, a post, contact | The same plates and measure; the email address is a plain `mailto:` link |

### Where the fields come from

A project's field (its colour on every plate) follows the same rule as the GitHub catalogue (`projectGroup` in `src/cms/catalog.ts`): a handcrafted project keeps its own category unless the GitHub page assigns it a group, and a project made from a repository takes the group the sync worked out from its topics, languages and README. Projects that come from the GitHub catalogue appear on every plate like handcrafted ones, and their pages carry the repository's facts (stars, release, licence, last change) and its README.
