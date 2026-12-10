# Chrome Extension: Quire Anywhere

The source code for [Quire Anywhere](https://chrome.google.com/webstore/detail/quire-anywhere/nojpnnfpfaepolalpokjlblonedknfgf), a chrome extension that easily allows you to add tasks from around the web easily. 


Right-click a page or selected text and choose "Add links on this page/in selected text to Quire…" to open a dialog listing its links grouped by domain: tick whole domains or single links, choose whether each task is titled by link text or URL (remembered), and add them as one task each (cleaned URL and source page in the description; project per Site Rules/adapter sites). Domains owned by an enabled adapter have an "Enrich" checkbox (on by default): each of their links is opened in a background tab (3 at a time) and added like a page with the adapter's title, tags and fields (the title choice then doesn't apply); the browser asks once for permission to read those domains. Other links are plain tasks. Links to the page's own site (same host, parent domains, subdomains; not sibling subdomains; on an adapter site such as name.bandcamp.com, only the parent domains), links on a Bandcamp site that are not albums or tracks, and hosts in Settings → Add Links (ignored everywhere, or only when adding from a given site), are listed at the bottom, unchecked, so you can still tick them; each group has "Ignore here" / "Ignore everywhere" buttons. The selected count turns red above 50.

Keyboard shortcuts: Alt+Shift+Q adds the current page, Alt+Shift+L opens the Add Links dialog for the whole page (rebind at chrome://extensions/shortcuts).

Settings has Site Rules: tasks added from a site (e.g. bandcamp.com) go to the project you choose instead of the default.

Settings has two tabs: Global (default project, Site Rules, Add Links) and Adapters. Custom Fields, Ignored Tags and Tag Aliases in an adapter card start collapsed, with a count; "?" buttons show longer help. The Adapters tab has Site Adapters (off until enabled), grouped into collapsible categories (Music, Games). Each card collapses. Enabling one covers its sites (e.g. bandcamp.com) without a Site Rule: each starts on "Default" and can be given its own project, and you can add more sites. Each adapter also has a task title format (e.g. "{name} [{year}]") and Text (single-line) custom field rows (e.g. Year = "{year}", none by default). Bandcamp sets the title ("Artist - Album"; on a track page `{album}` is the track name; if you saved Bandcamp settings earlier, change the format there or clear it), strips `ref` and `utm_*` tracking parameters from the URL and fills due date, estimate, priority, the year (if you add a field row for it) and tags (with your tag aliases, minus tags you ignore; Ignored Tags are chips sorted A-Z, aliases are one row per your tag (or several, comma separated, to apply them all) with its page texts separated by ";", filterable, an unmatched multi-word tag is split into known tags or aliases when every part matches, and a location alias like "Los Angeles, California" never falls back to its parts; an alias's tag is created in the project if it doesn't exist yet, but page tags are never created); HowLongToBeat game pages set the title ("Game [year]") and Estimate (Main Story, Main + Extras, Completionist or All Styles). Steam app pages set the title ("Game [year]"), Estimate (HowLongToBeat time via Augmented Steam's API; Main Story, Main + Extras or Completionist) plus the HowLongToBeat link under the Steam URL in the description, the Steam tag (if the project has one) and the custom fields Platform = Windows and Own on = Steam (editable). Epic Games product pages set the title ("Game [year]", from Epic's content API), the Epic tag (if the project has one) and a HowLongToBeat search link under the Epic URL in the description (no Estimate: HowLongToBeat can't be searched by name). Battle.net shop product and family pages replace the URL with the family page (all editions; from `returnFamilyUrl`, else the URL minus its query), set the title ("Game [year]", the year scraped from the page when it shows one) and the Battle.net tag (if the project has one), plus a HowLongToBeat search link. Spotify album and playlist pages drop the URL query (share and autoplay tracking), then set the title ("1:36 Artist – Album [year]"; a duration of 1 hr 36 min shows as 1:36, 42 min 10 sec as 42:10), due date (the release date, if the page shows it) and Estimate (the total length). Several album artists are joined with ", "; `{album}` is the same as `{name}`. A playlist is titled "Playlist – Name" (no year or due date; "Playlist" is a setting).

`tools/retitle-bandcamp.mjs` renames a project's Bandcamp tasks from "Album | Artist" (label pages: "Album | Artist | Label") to "Artist - Album" (dry run unless given `--apply`; usage in the comments at the top of the file).

`tools/batch-enrich-bandcamp.mjs` is a standalone Node script (not part of the extension) that moves Bandcamp tasks from an inbox project into your Bandcamp project and enriches them like the extension does. It is a dry run unless given `--apply`; see the comments at the top of the file.

## OAuth relay deployment

`quire-anywhere/` contains the TypeScript Vercel Functions for OAuth code exchange and token refresh. The extension uses
`chrome.identity.launchWebAuthFlow` and validates OAuth `state` locally; the API keeps no login session or handoff data. Set the Vercel
project root to this directory and configure:

- `QUIRE_CLIENT_SECRET`: the Quire OAuth app client secret.
- `QUIRE_CLIENT_ID`: the same Quire OAuth app client ID configured in `app/modules/app.config.js`.

Register the redirect URL in the Quire OAuth app. The extension supplies its Chrome identity redirect URL during token exchange, and Quire
validates it against the authorization code. Use the published extension ID for production; unpacked installs have a different ID, so a fresh login from one fails unless its
manifest has the store listing's public key as `key` (don't commit it).
The relay accepts CORS requests from Chrome extension origins, so no separate origin setting is needed. If you deploy the API elsewhere, update `app/modules/app.config.js`
and its host permission in `app/manifest.json`. Run `npm install` and `npm run typecheck` in `quire-anywhere/`. The extension source remains
JavaScript and has no build step. Never commit environment values.
