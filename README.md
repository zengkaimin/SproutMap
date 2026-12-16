# <img src="brand/sprout-map.svg" width="32" height="32" alt=""> Sprout Map

MindNode-style mind maps for Obsidian — rendered directly from standard Markdown multi-level lists using [Pele](https://pele.run), with live two-way sync and zero extra file formats.

## Features

- **Zero extra formats**: Works directly on regular `.md` files. Headings (`#` through `######`) and lists become topics, including lists separated by paragraphs or horizontal rules. If a list precedes the first heading, both appear under the file name. Frontmatter and intervening prose stay in the note.
- **Editing Markdown**: Renaming a topic or checking a task keeps its indentation, spacing and hard line breaks. Adding and moving topics can renumber the affected ordered list, starting at its original number. Code blocks, multiline comments and display math are not expanded into topics.
- **Live two-way sync**: Built on Obsidian's native `TextFileView`. Switch any note between Markdown and Sprout Map in one click, or open both side by side for instant real-time syncing.
- **Linked split view**: With the note open beside its mind map in an editing mode (Source or Live Preview), selecting a topic highlights and scrolls to its line, and moving the Markdown cursor selects the matching topic. Reading view shows no link because it has no cursor.
- **Pele mindmap engine**: Fast, lightweight, themeable SVG rendering with **6 automatic layouts** (**Balanced**, **Right tree**, **Left tree**, **Vertical top-down**, **Compact outline**, **Radial 360°**), curved or elbow branches, three visual style presets (**Organic underline**, **Soft pill**, **Crisp card**), and four light/dark palettes (**Sprout**, **MindNode classic**, **Nordic**, **Monochrome**).
- **Map style panel**: Select the brush button in the map toolbar to style the current note, like MindNode's style inspector.
  - **Style**: topic look, font size and max topic width
  - **Layout**: layout, spacing (**Compact**, **Normal**, **Loose**), branch type (**Curved**, **Elbow**) and branch width (**Even**, **Tapered**)
  - **Theme**: palette
  - Changes apply to that note only and are saved in the plugin's `data.json`, never in the Markdown. **Use defaults** returns the note to the defaults set in **Settings → Sprout Map**. Exports use the note's style. On phones the panel opens as a bottom sheet.
- **Smooth MindNode interactions**:
  - Spatial arrow-key navigation (`←` `→` `↑` `↓`) that respects left and right branches
  - Direct type-to-edit (including CJK IME), click-selected-node to edit, `Tab` for child, `Enter` for sibling, `Shift+Enter` for sibling above
  - **Find in map** (`⌘/Ctrl + F` or the toolbar search button): highlights every matching topic, `Enter` / `Shift + Enter` step through matches and unfold their branches, `Esc` closes
  - **Focus Mode** (`⌘/Ctrl + Shift + F`, `Esc` to exit): dims unrelated branches so only the active path and subtree stand out
  - **Topic Notes** (`⌘/Ctrl + Shift + N` or `Alt + Enter`, or click the small note mark at a topic's top-right corner): floating popover editing standard Markdown indented continuation lines
  - **Task Progress Rings**: parent topics automatically display a circular completion progress ring aggregated from descendant `- [ ]` / `- [x]` tasks
  - **Visual Tags & Tag Highlight Mode**: parses standard `#tag` syntax (including nested & CJK tags), renders colored tag dots on nodes + a top-left Tag Bar, and lets you spotlight matching branches with one click
  - **LaTeX Math**: renders inline `$...$` and `$$...$$` formulas inside topics via Pele + Obsidian's built-in MathJax
  - **Image Embed Preview**: detects `![[image.png]]` and Markdown image embeds with a clean icon and floating preview popover
  - **Table and code previews**: topics show the table header and up to two data rows, or the code language and first two lines. Click or tap a preview, or focus it and press `Enter` or `Space`, to see the full content. Use the arrows to browse other previews on that topic.
  - **Embedded notes**: `![[Note]]`, `![[Note#Heading]]` and `![[Note#^block]]` show up to two lines from the local Markdown target. The full preview shows Markdown as text, without opening nested embeds. Copied and exported PNGs and exported SVGs keep the note title or alias, not the excerpt. Table and code previews remain visible in images.
  - **Share & Export**: copy mind map as high-DPI PNG image, export standalone themed PNG or SVG, or copy Markdown lists. On desktop the export downloads the file. On phones and tablets it opens the system share sheet (save to Photos or Files, or send to another app); where sharing isn't available, the image is saved to your vault's attachment folder and the notice shows the path.
  - **Keyboard Shortcuts Cheat Sheet** (`?`, the **Shortcuts** chip in the bottom-left corner, or **More**): responsive 2-column bilingual guide with mechanical `<kbd>` keycaps. Hover the chip to peek at the most used keys.
  - **Desktop Status Bar Telemetry**: displays live topic count, task completion count, and active layout in Obsidian's native footer
  - **Localized UI**: English, Simplified Chinese and Traditional Chinese, following Obsidian's language setting (other languages use English). Shortcut hints show `⌘` symbols on macOS and iPadOS and `Ctrl+…` on Windows and Linux. **Create new mind map** writes its starter topics in the same language.
  - On desktop, drag a topic onto another to reparent it. Use `Alt + ↑ / ↓` to reorder siblings.
  - On touch screens, drag the background or an unselected topic to pan. Pinch to zoom and keep moving with one finger. To reparent a branch, tap to select it first, then drag it onto its new parent.
  - **Toolbar**: Find, Undo, a zoom menu (zoom in, zoom out, fit to view, actual size), Focus, one button that collapses or expands all branches, Map style, Share and **More**. As the pane narrows, lower-priority tools move into **More**. On phones the header keeps Find, Undo, Map style and **More**, and the bottom **More** menu acts on the selected topic.
  - MindNode-style branch controls that stay out of the way: hovering or selecting a topic shows a small dot, in the branch color, where its child branches start. Click it to collapse; a collapsed topic shows an outlined count of hidden topics. The selected topic gets a **+** at the end of a short faded branch to add a child.
  - Delete a topic with `⌫` / `Delete`, the context menu, a long press, or **Delete** in the phone action bar. The central topic can't be deleted.
  - One-click task checkbox toggle (`⌘/Ctrl + Enter` or click checkbox), collapse/expand (`⌘/Ctrl + .` or `/`), and full undo/redo (`⌘/Ctrl + Z`)
  - Copy/cut/paste branches as clean Markdown lists (`⌘/Ctrl + C / X / V`)
  - Native `[[wikilink]]` hover previews and `⌘/Ctrl + Click` navigation. When a topic has several links, click the individual label with the modifier held. Markdown links support balanced parentheses and explicit `[label][id]` references defined in the same note.
  - Trackpad pan & pinch-to-zoom, zoom controls, fit to view (`⌘/Ctrl + 0`)

## Commands & Entry Points

- **Ribbon button** (custom Sprout Map duotone icon): Toggle the active note between Markdown and Sprout Map
- **View header or pane menu**: Switch to Markdown or open Markdown beside the mind map
- **File / Editor context menu**: **Open as mind map**, **Open mind map beside**
- **Command palette**:
  - `Sprout Map: Toggle mind map view`
  - `Sprout Map: Open mind map beside active note`
  - `Sprout Map: Create new mind map`
  - `Sprout Map: Copy mind map as Markdown`
  - `Sprout Map: Copy mind map as image`
  - `Sprout Map: Export mind map as PNG`
  - `Sprout Map: Export mind map as SVG`
  - `Sprout Map: Toggle focus mode`
  - `Sprout Map: Cycle mind map layout`
  - `Sprout Map: Edit topic note`
  - `Sprout Map: Find in mind map`
  - `Sprout Map: Fit mind map to view`
  - `Sprout Map: Open keyboard shortcuts`
  - `Sprout Map: Switch mind map to Markdown`

## Development & Installation

```bash
npm install
npm run build
npm run lint
npm test
```

Copy `main.js`, `manifest.json`, and `styles.css` into:

```text
<YourVault>/.obsidian/plugins/sprout-map/
```

Then reload Obsidian and enable **Sprout Map** in **Settings → Community plugins**.

## License

Released under the [0BSD license](LICENSE).

Sprout Map bundles [Pele](https://github.com/obsidianmd/pele) (`pele/core`, `pele/diagrams/mindmap`) for mind map layout and rendering, used under the MIT License — Copyright (c) 2026 kepano.
