# <img src="brand/sprout-map.svg" width="32" height="32" alt=""> Sprout Map

MindNode-style mind maps for Obsidian — rendered directly from standard Markdown multi-level lists using [Pele](https://pele.run), with live two-way sync and zero extra file formats.

![Sprout Map syncs a Kyoto trip checklist with a mind map as you edit a destination, check off a task, add a topic and zoom back out.](https://github.com/zengkaimin/SproutMap/releases/download/1.2.0/sprout-map-demo.gif)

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
  - On touch screens, swipe to pan, pinch to zoom, or double-tap empty space to fit the map. To move a branch, select it, pause briefly with your finger on it, then drag it onto its new parent. A longer press opens the topic menu. During a drag, pause over a folded branch to expand it or hold near an edge to pan. Release over empty space to cancel. You can also select **Move to…** in the topic menu and search for a parent by name or path.
  - Select the four inward arrows to center the whole map, or press `Ctrl/Cmd + 0`. The button appears at the top right on desktop and bottom right on mobile. It shows **Fit** when the map slides out of view and fades away once the map fits. On phones and tablets, use the compass (**Navigate map**) to center the main topic or the selection, fit the map, or adjust zoom. In **Focus** mode, tap a topic in the path to go up a level. **Exit** restores the previous view. Find centers each match at a readable scale.
  - Use the topic menu to choose a link when a topic contains several. You can enlarge an image preview and scroll it, or cancel a note edit to discard the changes.
  - On mobile, type in the field below the map. The topic stays highlighted while you pan or zoom. Type a new topic before selecting **Sibling** or **Child** to keep writing. **Parent** saves and selects the parent. **Done** saves and closes the field. **Cancel** discards the current edit. On an existing task, **Complete** and **Reopen** keep the checkbox.
  - **Toolbar**: Find, Undo, a zoom menu (zoom in, zoom out, fit to view, actual size), Focus, one button that collapses or expands all branches, Map style, Share and **More**. As the pane narrows, lower-priority tools move into **More**. On phones the header keeps Find, Navigate map, Undo, Map style and **More**. The topic toolbar acts on the selection and shares the top row in short landscape panes.
  - MindNode-style branch controls that stay out of the way: hovering or selecting a topic shows a small dot, in the branch color, where its child branches start. Click it to collapse; a collapsed topic shows an outlined count of hidden topics. The selected topic gets a **+** at the end of a short faded branch to add a child.
  - Delete a topic with `⌫` / `Delete` or the topic menu. On mobile, open **More** to see how many topics **Delete branch** will remove. Leaf topics also have a **Delete** button when space allows. Use **Undo** to restore a deletion. The central topic can't be deleted.
  - One-click task checkbox toggle (`⌘/Ctrl + Enter` or click checkbox), collapse/expand (`⌘/Ctrl + .` or `/`), and full undo/redo (`⌘/Ctrl + Z`)
  - Copy/cut/paste branches as clean Markdown lists (`⌘/Ctrl + C / X / V`)
  - Native `[[wikilink]]` hover previews and `⌘/Ctrl + Click` navigation. When a topic has several links, click the individual label with the modifier held. Markdown links support balanced parentheses and explicit `[label][id]` references defined in the same note.
  - Trackpad pan & pinch-to-zoom, zoom controls, fit to view (`⌘/Ctrl + 0`)

## Editing and reading an outline

A new topic stays on the canvas as a draft until you confirm a title. **Esc** discards it without adding an undo step. Cutting a branch waits for clipboard confirmation. If the file, selection, editing permissions or content change while the clipboard is busy, the original branch stays in the map.

When Markdown changes in a split editor, Sprout Map keeps your input and selection if it can still identify the same topic and field. If the edits conflict, copy your text from **Unsaved draft** before closing the dialog. When a note contains list items, choose **Keep as text** or **Create topics**. Sprout Map only offers conversions that preserve existing topics and their parents.

Long compact outlines open at a readable scale. **Find in map** zooms in when a match would be too small to read. Use **Fit to view** to see the entire map. On this device, Sprout Map remembers the reading position for up to 40 outlines per vault. It stores paths, line numbers, line counts, offsets and zoom in local storage. No topic text is stored there.

## Cross-links between topics

Right-click or long-press a topic and choose **Link to topic…**. Select another topic on the map, or use the search button to find it by name or branch path. Press **Esc** to cancel. The two topics keep their positions in the outline.

The blue count shows how many other topics are connected, including topics inside folded branches. Below 85% zoom, the selected topic also has a full-size count button beside **Fit to view**. Select a count or a dashed line to see **Links to** and **Linked from**. Hover over a row or use **Tab** to highlight its endpoints. Select the row to reveal the topic, or press **Esc** to return to the map. **Back to** restores your previous position and closes branches the jump opened. In a side-by-side Markdown editor, the selected topic and related topic lines are highlighted together.

Under **Map style → Layout → Cross-links**, choose **Smart** to show lines for the selected or hovered topic, **Show all** to see every pair of visible topics, or **Hide** to clear the overlay. The compact outline draws links along the right edge. The other five layouts use curves. **Export all links between expanded topics** shows how many lines a PNG or SVG will include when enabled. In Smart mode this includes pairs beyond the current selection. Images omit the count buttons.

Open **More → Cross-links in this note** to inspect connections even when the lines are hidden. Select a pair to see its endpoints, or select an unresolved reference to open its line in Markdown. Identical topic paths are numbered in document order.

Links live in the Markdown itself. For example, `[[#Research]]` points to a heading and `[[#^tools|Tools]]` points to a list item ending in `^tools`. Sprout Map adds a reference to the source topic’s notes and supplies a block ID when needed. It uses explicit links within this note and skips ambiguous targets. In the link list, **Remove link** removes references in that direction, keeps surrounding text and leaves block IDs in place for other notes. When the change affects a title or several occurrences, review the references before confirming. Renaming a target updates matching standalone labels and preserves custom captions and inline prose.

Before deleting or cutting a branch, check the list of other topics that refer to it. Those references stay in the note. You can undo the removal or repair the references in Markdown. Read-only maps support browsing and jumping.

## Read-only mode

Maps open read-only on phones and tablets and editable on desktop. Select the lock in the toolbar to switch modes. Change either default under **Settings → Sprout Map → Canvas**. In versions of Obsidian with plugin settings search, you can also search for **read-only**, **layout** or **cross-links**. Your choice for a specific map is stored in the plugin's `data.json` separately for mobile and desktop. Choose **More → Use default mode for this map** to follow the platform setting again.

While locked, drag from any topic to pan, double-tap a topic to center and enlarge it, or select a note to read and copy its text without opening the keyboard. Search, focus, folding, links, previews, copying and exporting still work. Unlock to edit, check tasks, move branches, change styles or use undo and redo. The lock applies to the map view. Edits made in Markdown still appear on the map.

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
  - `Sprout Map: Toggle read-only mode`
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

To check large outlines in a local Chromium browser, run `node scripts/check-outline.mjs` from this directory. Pass the browser executable path as the first argument if needed. The check compares positions, paths and SVG exports with a full redraw at each spacing setting. It also checks that the focused cross-link stays visible when you switch between short and tall panes. It uses a temporary profile and generated topics.

Copy `main.js`, `manifest.json`, and `styles.css` into:

```text
<YourVault>/.obsidian/plugins/sprout-map/
```

Then reload Obsidian and enable **Sprout Map** in **Settings → Community plugins**.

## Support

Sprout Map is free and open source. If it helps your thinking, you can [buy me a coffee](https://buymeacoffee.com/zengkaimin). Thanks for keeping the next idea alive.

## License

Released under the [0BSD license](LICENSE).

Sprout Map bundles [Pele](https://github.com/obsidianmd/pele) (`pele/core`, `pele/diagrams/mindmap`) for mind map layout and rendering, used under the MIT License — Copyright (c) 2026 kepano.
