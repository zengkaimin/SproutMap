import { StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { editorInfoField, type TFile } from 'obsidian';

/** Receives cursor moves the user makes in a Markdown editor. Lines are 0-based. */
export interface EditorLinkHost {
	onEditorCursor(path: string, line: number, lineText: string): void;
	/** The note's text changed from outside the editor (e.g. the map saved). */
	onEditorReloaded(path: string): void;
}

const setLinkedLine = StateEffect.define<{ line: number | null; related: number[] }>();
const linkedLineDeco = Decoration.line({ class: 'sprout-map-linked-line' });
const relatedLineDeco = Decoration.line({ class: 'sprout-map-related-line' });

interface LinkedLine {
	deco: DecorationSet;
	/** The note the highlight belongs to; an editor can switch notes and keep its state. */
	file: TFile | null | undefined;
}

const linkedLineField = StateField.define<LinkedLine>({
	create: () => ({ deco: Decoration.none, file: undefined }),
	update(value, tr) {
		const file = tr.state.field(editorInfoField, false)?.file;
		const sameNote = value.file === undefined || value.file === file;
		let deco = sameNote ? value.deco.map(tr.changes) : Decoration.none;
		for (const effect of tr.effects) {
			if (!effect.is(setLinkedLine)) continue;
			const { line, related } = effect.value;
			deco = line === null || line >= tr.state.doc.lines
				? Decoration.none
				: Decoration.set([
					linkedLineDeco.range(tr.state.doc.line(line + 1).from),
					...related.map(n => relatedLineDeco.range(tr.state.doc.line(n + 1).from)),
				], true);
		}
		return deco === value.deco && file === value.file ? value : { deco, file };
	},
	provide: (field) => EditorView.decorations.from(field, (value) => value.deco),
});

/**
 * Starts the highlight at the list marker instead of the editor edge, so a nested topic is
 * outlined like an outliner block rather than as a full row of indentation.
 */
const linkedInset = ViewPlugin.fromClass(class {
	constructor(readonly view: EditorView) {
		this.schedule();
	}

	update(update: ViewUpdate): void {
		if (
			update.docChanged ||
			update.viewportChanged ||
			update.geometryChanged ||
			update.startState.field(linkedLineField) !== update.state.field(linkedLineField)
		) {
			this.schedule();
		}
	}

	private schedule(): void {
		this.view.requestMeasure({
			key: this,
			read: (view) => {
				let from = -1;
				view.state.field(linkedLineField).deco.between(0, view.state.doc.length, (start, _end, decoration) => {
					if (decoration !== linkedLineDeco) return;
					from = start;
					return false;
				});
				if (from < 0) return null;
				const line = view.state.doc.lineAt(from);
				const { node } = view.domAtPos(line.from);
				const lineEl = (node.instanceOf(HTMLElement) ? node : node.parentElement)?.closest<HTMLElement>('.cm-line');
				if (!lineEl?.hasClass('sprout-map-linked-line')) return null;
				// Live Preview draws its own bullet or checkbox; source mode only has the marker text.
				const drawn = Array.from(lineEl.querySelectorAll<HTMLElement>('.list-bullet, input.task-list-item-checkbox'))
					.map((el) => el.getBoundingClientRect())
					.find((rect) => rect.width > 0);
				const indent = /^\s*/.exec(line.text)?.[0].length ?? 0;
				const left = drawn?.left ?? view.coordsAtPos(line.from + indent, 1)?.left;
				if (left === undefined) return null;
				return { lineEl, inset: Math.max(0, Math.round(left - lineEl.getBoundingClientRect().left)) };
			},
			write: (measured) => {
				measured?.lineEl.setCssProps({ '--sm-linked-inset': `${measured.inset}px` });
			},
		});
	}
});
const liveEditors = new Set<EditorView>();

/** Focus inside the page, ignoring whether the app window itself is in front. */
function isEditing(view: EditorView): boolean {
	return view.root.activeElement === view.contentDOM;
}

function editorPath(view: EditorView): string | undefined {
	return view.state.field(editorInfoField, false)?.file?.path;
}

export function editorLinkExtension(host: EditorLinkHost): Extension {
	// Typing in one editor of a note updates every other editor of it on each keystroke; report
	// those reloads once the burst settles.
	const reloaded = new Set<string>();
	let reloadTimer: number | null = null;
	const noteReloaded = (view: EditorView, path: string) => {
		reloaded.add(path);
		if (reloadTimer !== null) view.dom.win.clearTimeout(reloadTimer);
		reloadTimer = view.dom.win.setTimeout(() => {
			reloadTimer = null;
			const paths = [...reloaded];
			reloaded.clear();
			for (const p of paths) host.onEditorReloaded(p);
		}, 100);
	};

	const tracker = ViewPlugin.fromClass(class {
		private pending: number | null = null;
		private path: string | undefined;

		constructor(readonly view: EditorView) {
			liveEditors.add(view);
			this.path = editorPath(view);
			// An editor that starts showing the note (opened, or switched to it) picks up the highlight.
			if (this.path) noteReloaded(view, this.path);
		}

		update(update: ViewUpdate): void {
			const path = editorPath(update.view);
			if (!path) return;
			if (path !== this.path) {
				this.path = path;
				noteReloaded(update.view, path);
			}
			if (update.docChanged && !isEditing(update.view)) {
				// Deferred, as CodeMirror must not be dispatched to mid-update.
				noteReloaded(update.view, path);
				return;
			}
			// Only cursor moves the user makes; programmatic selections never steal the map.
			if (!update.selectionSet || !isEditing(update.view)) return;
			// One report per burst of moves (held arrow keys, drag selection). A timer rather than a
			// frame, so it also arrives while the window is in the background.
			if (this.pending !== null) update.view.dom.win.clearTimeout(this.pending);
			this.pending = update.view.dom.win.setTimeout(() => {
				this.pending = null;
				const current = editorPath(this.view);
				if (!current) return;
				const state = this.view.state;
				const line = state.doc.lineAt(state.selection.main.head);
				host.onEditorCursor(current, line.number - 1, line.text);
			}, 16);
		}

		destroy(): void {
			if (this.pending !== null) this.view.dom.win.clearTimeout(this.pending);
			liveEditors.delete(this.view);
		}
	});
	return [linkedLineField, linkedInset, tracker];
}

export function hasLinkedEditor(path: string): boolean {
	for (const view of liveEditors) {
		if (editorPath(view) === path) return true;
	}
	return false;
}

/**
 * Highlights the topic's line in every editor showing `path`, scrolling it into view when asked.
 * An editor whose line no longer reads `lineText` (unsaved edits on either side) shows nothing.
 */
export function showLinkedLine(path: string, line: number | null, lineText: string | null, scroll: boolean,
	neighbours: ReadonlyArray<{ line: number; text: string }> = []): void {
	for (const view of liveEditors) {
		if (editorPath(view) !== path) continue;
		const doc = view.state.doc;
		const target = line !== null && line < doc.lines && doc.line(line + 1).text === lineText ? line : null;
		const related = target === null ? [] : neighbours.filter(n =>
			n.line !== target && n.line < doc.lines && doc.line(n.line + 1).text === n.text).map(n => n.line);
		const effects: StateEffect<unknown>[] = [setLinkedLine.of({ line: target, related })];
		// The user is typing here; leave their scroll position alone.
		if (target !== null && scroll && !isEditing(view)) {
			effects.push(EditorView.scrollIntoView(doc.line(target + 1).from, { y: 'nearest', yMargin: 64 }));
		}
		view.dispatch({ effects });
	}
}
