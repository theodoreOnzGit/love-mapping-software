# UI Testing Guidelines — `love-mapping-software`

Manual and automated verification checklist for `lovemap-ui/ui/` across **Web**, **Tauri (Desktop)**, and **Android WebView**.

> **Agent Visual-Check Rule (Screenshot-Only):** When an agent evaluates UI changes, **do not click around interactively** (to avoid repeated permission prompts). Capture and inspect **screenshots** of the pages at desktop (`1280px`) and mobile (`375px`) widths to verify layout, proportions, overflow, and styling, and **share the screenshots with the maintainer** so they can verify them too; leave interactive click-through verification to the maintainer.

## 1. Layout, Navigation & Overflow Checks
- **No overflowing tabs:** Test the top navigation bar (`New Post`, `Love Map`, `Couple Profile`, `Places`, `See Glossary`) and sub-tabs at both desktop (`1280px`) and mobile (`375px`) widths. Tabs must wrap or scroll cleanly with **zero horizontal page overflow** and no clipped/overlapping labels or badges.
- **No clipped modals/popovers:** Verify dropdowns (connector picker, modality picker, fuzzy-find lists) and the Undo toast stay inside the viewport on narrow screens.
- **Console hygiene:** Zero uncaught JS errors and zero 404s (including `favicon.ico`) in DevTools.

## 2. New Post (Timeline / Capture View — ADR-15, ADR-19)
- **Live autofill while typing:** Typing a partial word (`>= 2` chars) in the main post textarea updates up to **3 suggestions** in the tagbox live; clicking a suggestion attaches the pill and slides in the next unattached match.
- **Zero node dragging during capture:** Verify New Post stays text/pill/chip-based with no spatial dragging required to post.
- **Time(s), Place(s), Event(s) & Media:**
  - Attaching one or more photos updates the photo count and saves cleanly.
  - Time, Place, and Event anchors render on the saved feed card.
- **Inline connector & modality highlighting:** Built-in/custom connectors (`at`, `with`, `because of`) and modality words highlight inline and do **not** appear as noun nodes in Glossary or Live Map.
- **Edit & Delete post:** Editing a saved post reloads its text, tags, and confirmed connections; saving persists across reload.
- **Privacy toggle (ADR-11):** Private (`🔒`) vs. Public toggle matches the saved card badge, and private nodes cannot be promoted to `standard.toml`.

## 3. Thematic Love Map & Map Views (ADR-18, ADR-19)
- **Zoom In / Zoom Out / Recentralise:**
  - Zoom in and zoom out smoothly (buttons and wheel/pinch) without breaking node hit-targets or SVG edge alignment.
  - **Recentralise / Reset View** brings the canvas back to default zoom (`100%`) and centers the visible nodes inside the viewport.
  - Background pan works cleanly without accidentally dragging nodes.
- **Node dragging & persistence:** Dragging a node moves it smoothly with attached SVG edges following in real time; pinned `(x, y)` coordinates persist across reload.
- **Theme filtering:** Clicking each theme pill (`All`, `Memories`, `Wedding & Events`, `House Planning`, `Pets`, `Children`, `Finance & Budgeting`) filters both nodes and edges accurately.
- **Connect Nodes mode:** Clicking source → target draws a labeled dashed SVG edge; clicking the edge prompts to remove it.
- **Add node + Embedded Link:** Adding a node with a URL (YouTube, Google Maps, Sheets, vendor site) shows `🔗` on the card and **Open embedded link ↗** in the inspector.
- **Sync Posts & Tidy Layout:** **Sync Posts** imports saved posts without duplicating existing nodes; **Tidy Layout** spreads nodes without overlap.

## 4. Couple Profile, Places & Food
- **Couple Profile (`Us`, `The Guy`, `The Girl`):** Editing names/nicknames and dropping photos updates live highlighting in `New Post`, while keeping profile nodes excluded from the main Glossary list.
- **Places tab:** Category grouping (`Areas`, `Shops`, `Parks`, `Restaurant Chains`), drag-onto-area linking, photo dropzones, and embedded Google Maps preview work without API keys.
- **Food sub-tab:** Full CRUD and fuzzy search work and feed into `New Post` suggestions.

## 5. See Glossary (Self-Curating Lexicon — ADR-14)
- **Inline alias refinement:** Click an alias chip to edit inline (`Enter` saves, `Esc` cancels); duplicate/title collisions show inline feedback; `×` removes with an **8s Undo toast** that restores it cleanly.
- **1-tap quick-learn:** Searching a non-exact phrase and attaching a node shows `Remember "<phrase>" as alias for <Node>?`; saving updates the Glossary count and live matching immediately.
- **Common Words, Connectors & Modalities:** Adding/editing/deleting entries refreshes the main Glossary node list immediately.
- **Permanent promotion (`★` → `standard.toml`):** Non-private items promote cleanly; private-locked (`🔒`) items stay blocked.

## 6. Persistence & Import / Export
- **Reload resilience:** Posts, confirmed edges, compound nodes, aliases, and Love Map node positions survive browser reload / Tauri restart.
- **TOML Export / Import:** **Preview TOML**, **Copy TOML**, **Export `.toml`**, and **Import `.toml`** round-trip without duplicate nodes or aliases.
- **ZIP Import (`Import Photos (zip)`):** Imports Google Takeout / Meta JSON ZIPs in Tauri and shows a clean status toast in plain browser mode.
