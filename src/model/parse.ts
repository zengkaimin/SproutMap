import { contentLines } from './blocks';
import { foldSeparators, headingLevel, headingSuffix } from './sections';
import { MapDoc, MapNode } from './types';

const LIST_RE = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:([ \t]+)(.*))?$/;
const TASK_RE = /^\[(.)\](?:([ \t]+)(.*))?$/;
const HR_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;

let seq = 0;
export function newId(): string {
	seq += 1;
	return 'n' + seq.toString(36);
}

export function createNode(partial: Partial<MapNode> = {}): MapNode {
	return {
		id: newId(),
		text: '',
		marker: '-',
		task: null,
		notes: [],
		blankBefore: false,
		children: [],
		...partial,
	};
}

/** Visual width of leading whitespace, with tabs expanding to 4 columns. */
export function indentCols(ws: string): number {
	let cols = 0;
	for (const ch of ws) {
		if (ch === '\t') cols += 4 - (cols % 4);
		else if (ch === ' ') cols += 1;
		else break;
	}
	return cols;
}

function leadingWs(line: string): string {
	const m = /^[ \t]*/.exec(line);
	return m ? m[0] : '';
}

/** Removes up to `cols` columns of leading whitespace. */
function stripCols(line: string, cols: number): string {
	let used = 0;
	let i = 0;
	while (i < line.length && used < cols) {
		const ch = line[i];
		if (ch === '\t') used += 4 - (used % 4);
		else if (ch === ' ') used += 1;
		else break;
		i += 1;
	}
	return line.slice(i);
}

interface ListMatch {
	ws: string;
	gap: string;
	taskGap?: string;
	suffix: string;
	marker: string;
	task: string | null;
	text: string;
}

export function matchListItem(line: string): ListMatch | null {
	if (HR_RE.test(line)) return null;
	const m = LIST_RE.exec(line);
	if (!m) return null;
	const ws = m[1] ?? '';
	const marker = m[2] ?? '-';
	const gap = m[3] ?? '';
	let rest = m[4] ?? '';
	let task: string | null = null;
	const t = TASK_RE.exec(rest);
	if (t) {
		task = t[1] ?? ' ';
		rest = t[3] ?? '';
	}
	const text = rest.trimEnd();
	return { ws, marker, gap, task, taskGap: t ? t[2] ?? '' : undefined, text, suffix: rest.slice(text.length) };
}

function detectIndent(frames: Frame[]): string {
	let minSpaces = Infinity;
	for (const { ws } of frames) {
		if (!ws.length) continue;
		if (ws.startsWith('\t')) return '\t';
		minSpaces = Math.min(minSpaces, ws.length);
	}
	if (minSpaces === Infinity) return '\t';
	return ' '.repeat(Math.max(2, Math.min(4, minSpaces)));
}

export function frontmatterEnd(lines: readonly string[]): number {
	if (lines[0] !== '---') return 0;
	for (let i = 1; i < lines.length; i++) {
		const l = lines[i];
		if (l === '---' || l === '...') return i + 1;
	}
	return 0;
}

interface Frame {
	node: MapNode;
	cols: number;
	ws: string;
	contentCols: number;
	notePad?: string;
	depth: number;
	raw: string[];
	positions: number[];
}

const HEADING_RE = /^( {0,3})(#{1,6})([ \t]+|$)(.*)$/;

export function linkDefinitions(lines: string[], visible?: ReadonlySet<number>): MapDoc['references'] {
	const refs = new Map<string, string>();
	const candidates = visible ?? Array.from(contentLines(lines, frontmatterEnd(lines)), ([i]) => i);
	for (const i of candidates) {
		const match = /^ {0,3}\[([^\]^]+)\]:\s*(?:<([^>]+)>|(\S+))/.exec(lines[i] ?? '');
		if (!match) continue;
		const id = match[1]!.trim().toLowerCase();
		if (!refs.has(id)) refs.set(id, match[2] ?? match[3]!);
	}
	return refs.size ? refs : undefined;
}

export function singleTopicRoot(items: MapNode[]): MapNode | undefined {
	const only = items.length === 1 ? items[0] : undefined;
	return only && (headingLevel(only) || only.children.length) ? only : undefined;
}

/** Prose between lists belongs to their container, never to a deletable list item. */
export function parseDoc(text: string): MapDoc {
	const eol = text.includes('\r\n') ? '\r\n' : '\n';
	const lines = text.split(/\r?\n/);
	const start = frontmatterEnd(lines);
	const visible = new Set<number>();
	for (const [i] of contentLines(lines, start)) visible.add(i);
	const file = createNode();
	const stack = [file];
	let end = lines.length;
	while (end > start && !lines[end - 1]?.trim()) end--;
	let cursor = 0;
	let indent = '';
	let beforeLines: string[] = [];
	const preserve = (stop: number, nextList: boolean) => {
		const parent = stack[stack.length - 1]!;
		const raw = lines.slice(cursor, stop);
		if (!parent.children.length) {
			if (parent === file) beforeLines = raw;
			else parent.notes = raw;
		} else if (!nextList && parent.section) {
			parent.section.tail = raw;
		} else if (raw.length) {
			(parent.separators ??= []).push(raw);
		}
	};
	for (let i = start; i < end; i++) {
		const line = lines[i] ?? '';
		if (!visible.has(i) || indentCols(line) > 3) continue;
		const match = HEADING_RE.exec(line);
		if (!match) {
			if (!matchListItem(line)) continue;
			preserve(i, true);
			const parent = stack[stack.length - 1]!;
			const list = parseList(lines, i, end, visible);
			indent ||= list.indent;
			if (parent.section) {
				if (!parent.section.hadList) parent.section.indent = list.indent;
				parent.section.hadList = true;
			}
			for (const item of list.items) {
				item.block = parent.separators?.length ?? 0;
				parent.children.push(item);
			}
			cursor = list.end;
			i = cursor - 1;
			continue;
		}
		preserve(i, false);
		cursor = i + 1;
		const raw = match[4] ?? '';
		const suffix = headingSuffix(raw);
		const title = raw.slice(0, raw.length - suffix.length);
		const task = TASK_RE.exec(title);
		const node = createNode({
			marker: match[2],
			task: task?.[1] ?? null,
			taskGap: task ? task[2] ?? '' : undefined,
			text: task ? task[3] ?? '' : title,
			section: {
				prefix: match[1] ?? '', gap: match[3] ?? '', suffix, tail: [],
				indent: indent || '\t', hadList: false,
			},
		});
		while (stack.length > 1 && headingLevel(stack[stack.length - 1]!) >= node.marker.length) stack.pop();
		stack[stack.length - 1]!.children.push(node);
		stack.push(node);
	}
	if (stack.length > 1) preserve(end, false);
	const root = singleTopicRoot(file.children) ?? file;
	return {
		references: text.includes(']:') ? linkDefinitions(lines, visible) : undefined,
		beforeLines: file.children.length ? beforeLines : lines,
		afterLines: file.children.length ? lines.slice(stack.length > 1 ? end : cursor) : [],
		hasList: file.children.length > 0, indent: indent || '\t', eol, root, mode: root === file ? 'file' : 'item',
	};
}

function parseList(lines: string[], begin: number, stop: number, visible: ReadonlySet<number>) {
	const items: MapNode[] = [];
	const stack: Frame[] = [];
	let end = stop;
	let pendingBlank = 0;
	let codeColumn = 0;
	const frames: Frame[] = [];
	const pushNote = (frame: Frame, line: string) => {
		const rel = line.startsWith(frame.ws) ? line.slice(frame.ws.length) : line.replace(/^[ \t]+/, '');
		frame.raw.push(line);
		frame.positions.push(frame.node.children.length);
		// The list marker, not the document's nesting style, determines the code block baseline.
		const note = stripCols(rel, frame.contentCols);
		if (line.trim()) frame.notePad ??= line.slice(0, line.length - note.length);
		frame.node.notes.push(note);
	};

	for (let i = begin; i < stop; i++) {
		const line = lines[i] ?? '';

		if (line.trim() === '') {
			pendingBlank += 1;
			continue;
		}

		const cols = indentCols(line);
		const last = stack[stack.length - 1];
		if (cols < codeColumn) codeColumn = 0;
		if (pendingBlank && last && cols >= last.cols + last.contentCols + 4) {
			codeColumn = last.cols + last.contentCols + 4;
		}
		const m = !codeColumn && visible.has(i) ? matchListItem(line) : null;
		const base = stack[0];
		if (base && visible.has(i) && cols < base.cols + base.contentCols && HEADING_RE.test(line)) {
			end = i - pendingBlank;
			break;
		}

		if (m) {
			const mCols = indentCols(m.ws);
			while (stack.length > 0 && (stack[stack.length - 1]?.cols ?? 0) >= mCols) stack.pop();
			const node = createNode({
				text: m.text,
				marker: m.marker,
				task: m.task,
				taskGap: m.taskGap,
				blankBefore: pendingBlank > 0,
			});
			const parent = stack[stack.length - 1];
			const siblings = parent?.node.children ?? items;
			const previous = siblings[siblings.length - 1];
			const prior = previous?.marker.slice(-1) === m.marker.slice(-1) ? previous.sourceItem?.ordinal : undefined;
			node.sourceItem = {
				ws: m.ws, gap: m.gap, suffix: m.suffix, depth: stack.length, indent: '',
				ordinal: m.marker.length > 1 ? {
					start: prior?.start ?? parseInt(m.marker, 10), offset: (prior?.offset ?? -1) + 1,
				} : undefined,
				blanks: pendingBlank ? lines.slice(i - pendingBlank, i) : undefined,
			};
			siblings.push(node);
			const contentCols = indentCols(m.ws + ' '.repeat(m.marker.length) + (m.gap || ' ')) - mCols;
			const frame = { node, cols: mCols, ws: m.ws, contentCols, depth: stack.length, raw: [], positions: [] };
			stack.push(frame);
			frames.push(frame);
			pendingBlank = 0;
			continue;
		}

		if (cols > 0 && stack.length > 0) {
			// Continuation content of an item.
			while (stack.length > 1 && (stack[stack.length - 1]?.cols ?? 0) >= cols) stack.pop();
			const owner = stack[stack.length - 1];
			if (owner) {
				for (let b = 0; b < pendingBlank; b++) {
					owner.node.notes.push('');
					owner.raw.push(lines[i - pendingBlank + b] ?? '');
					owner.positions.push(owner.node.children.length);
				}
				pendingBlank = 0;
				pushNote(owner, line);
				continue;
			}
		}

		// Anything else ends the list block.
		end = i - pendingBlank;
		pendingBlank = 0;
		break;
	}
	if (pendingBlank > 0 && end === stop) end = stop - pendingBlank;

	const indent = detectIndent(frames);
	for (const frame of frames) {
		if (frame.node.sourceItem) frame.node.sourceItem.indent = indent;
		if (frame.raw.length) frame.node.sourceNotes = {
			depth: frame.depth, indent, pad: frame.notePad, positions: frame.positions, lines: frame.raw, notes: [...frame.node.notes],
		};
	}
	return { items, end, indent };
}

/**
 * Parses pasted text into nodes. Each non-empty line becomes a topic; list
 * markers and checkboxes are kept, indentation decides the nesting.
 */
export function parseOutline(text: string): MapNode[] {
	const first = text.trimStart().split(/\r?\n/, 1)[0] ?? '';
	if (HEADING_RE.test(first) || matchListItem(first)) {
		const doc = parseDoc(text);
		if (doc.hasList && (HEADING_RE.test(first) || !doc.afterLines.some((line) => line.trim()))) {
			if (doc.mode === 'item') return [doc.root];
			foldSeparators(doc.root);
			return doc.root.children;
		}
	}
	const roots: MapNode[] = [];
	const stack: { node: MapNode; cols: number }[] = [];
	for (const raw of text.split(/\r?\n/)) {
		if (raw.trim() === '') continue;
		const m = matchListItem(raw);
		const ws = leadingWs(raw);
		const cols = indentCols(ws);
		const node = m
			? createNode({ text: m.text, marker: m.marker, task: m.task })
			: createNode({ text: raw.trim().replace(/^#{1,6}\s+/, '') });
		while (stack.length > 0 && (stack[stack.length - 1]?.cols ?? 0) >= cols) stack.pop();
		const parent = stack[stack.length - 1];
		if (parent) parent.node.children.push(node);
		else roots.push(node);
		stack.push({ node, cols });
	}
	return roots;
}
