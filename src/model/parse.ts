import { contentLines } from './blocks';
import { headingLevel } from './sections';
import { MapDoc, MapNode } from './types';

const LIST_RE = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:[ \t]+(.*))?$/;
const TASK_RE = /^\[(.)\](?:[ \t]+(.*))?$/;
const HR_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const FENCE_RE = /^[ \t]*(`{3,}|~{3,})/;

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
	let rest = m[3] ?? '';
	let task: string | null = null;
	const t = TASK_RE.exec(rest);
	if (t) {
		task = t[1] ?? ' ';
		rest = t[2] ?? '';
	}
	return { ws, marker, task, text: rest.replace(/[ \t]+$/, '') };
}

function detectIndent(lines: string[]): string {
	let minSpaces = Infinity;
	for (const line of lines) {
		const m = matchListItem(line);
		if (!m || m.ws.length === 0) continue;
		if (m.ws.startsWith('\t')) return '\t';
		minSpaces = Math.min(minSpaces, m.ws.length);
	}
	if (minSpaces === Infinity) return '\t';
	return ' '.repeat(Math.max(2, Math.min(4, minSpaces)));
}

function frontmatterEnd(lines: string[]): number {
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
	depth: number;
	raw: string[];
	positions: number[];
}

const HEADING_RE = /^( {0,3})(#{1,6})([ \t]+|$)(.*)$/;

/** Heading outlines and list maps share the same nodes, editing and line-number map. */
export function parseDoc(text: string): MapDoc {
	const eol = text.includes('\r\n') ? '\r\n' : '\n';
	const lines = text.split(/\r?\n/);
	const start = frontmatterEnd(lines);
	const headings: { index: number; match: RegExpExecArray; list: number }[] = [];
	let listIndent = 0;
	for (const [i, line] of contentLines(lines, start)) {
		if (!line.trim()) continue;
		const cols = indentCols(line);
		if (listIndent && cols >= listIndent) continue;
		const m = matchListItem(line);
		listIndent = 0;
		if (m && cols <= 3) {
			const section = headings[headings.length - 1];
			if (!section) return parseList(lines, i, eol);
			if (section.list < 0) section.list = i;
			listIndent = cols + m.marker.length + 1;
			continue;
		}
		const h = HEADING_RE.exec(line);
		if (h) headings.push({ index: i, match: h, list: -1 });
	}
	const first = headings[0];
	if (!first) return parseList(lines, -1, eol);

	let end = lines.length;
	while (end > first.index + 1 && !lines[end - 1]?.trim()) end--;
	const roots: MapNode[] = [];
	const stack: MapNode[] = [];
	const indent = detectIndent(lines.slice(first.index));
	headings.forEach(({ index, match, list: startList }, i) => {
		const stop = headings[i + 1]?.index ?? end;
		const body = lines.slice(index + 1, stop);
		const list = parseList(body, startList - index - 1, eol);
		const raw = match[4] ?? '';
		const suffix = /(?:[ \t]+#+)?[ \t]*$/.exec(raw)?.[0] ?? '';
		const title = raw.slice(0, raw.length - suffix.length);
		const task = TASK_RE.exec(title);
		const node = createNode({
			marker: match[2],
			task: task?.[1] ?? null,
			text: task ? task[2] ?? '' : title,
			notes: list.beforeLines,
			children: list.mode === 'item' ? [list.root] : list.root.children,
			section: {
				prefix: match[1] ?? '', gap: match[3] ?? '', suffix, tail: list.afterLines,
				indent: list.hasList ? list.indent : indent, hadList: list.hasList,
			},
		});
		while (stack.length && (stack[stack.length - 1]?.marker.length ?? 0) >= node.marker.length) stack.pop();
		(stack[stack.length - 1]?.children ?? roots).push(node);
		stack.push(node);
	});
	return finish({ beforeLines: lines.slice(0, first.index), afterLines: lines.slice(end), items: roots, hasList: true, indent, eol });
}

function parseList(lines: string[], begin: number, eol: string): MapDoc {
	const items: MapNode[] = [];
	if (begin < 0) {
		return finish({ beforeLines: lines, afterLines: [], items, hasList: false, indent: '\t', eol });
	}

	const indent = detectIndent(lines.slice(begin));
	const unitCols = indentCols(indent);
	const stack: Frame[] = [];
	let end = lines.length;
	let pendingBlank = 0;
	let noteFence: string | null = null;
	let noteOwner: Frame | null = null;

	const frames: Frame[] = [];
	const pushNote = (frame: Frame, line: string) => {
		const rel = line.startsWith(frame.ws) ? line.slice(frame.ws.length) : line.replace(/^[ \t]+/, '');
		frame.raw.push(line);
		frame.positions.push(frame.node.children.length);
		frame.node.notes.push(stripCols(rel, Math.max(frame.contentCols, unitCols)));
	};

	for (let i = begin; i < lines.length; i++) {
		const line = lines[i] ?? '';

		if (noteFence && noteOwner) {
			const f = FENCE_RE.exec(line);
			pushNote(noteOwner, line);
			if (f && f[1] && f[1][0] === noteFence[0] && f[1].length >= noteFence.length && line.trim() === f[1]) noteFence = null;
			continue;
		}

		if (line.trim() === '') {
			pendingBlank += 1;
			continue;
		}

		const m = matchListItem(line);
		const cols = indentCols(leadingWs(line));

		if (m) {
			const mCols = indentCols(m.ws);
			while (stack.length > 0 && (stack[stack.length - 1]?.cols ?? 0) >= mCols) stack.pop();
			const node = createNode({
				text: m.text,
				marker: m.marker,
				task: m.task,
				blankBefore: pendingBlank > 0,
			});
			const parent = stack[stack.length - 1];
			const siblings = parent?.node.children ?? items;
			node.sourceItem = {
				line, depth: stack.length, indent, index: siblings.length, text: m.text, task: m.task,
				blanks: pendingBlank ? lines.slice(i - pendingBlank, i) : undefined,
			};
			siblings.push(node);
			const frame = { node, cols: mCols, ws: m.ws, contentCols: m.marker.length + 1, depth: stack.length, raw: [], positions: [] };
			stack.push(frame);
			frames.push(frame);
			pendingBlank = 0;
			noteOwner = null;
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
				noteOwner = owner;
				const f = FENCE_RE.exec(line);
				if (f && f[1]) noteFence = f[1];
				continue;
			}
		}

		// Anything else ends the list block.
		end = i - pendingBlank;
		pendingBlank = 0;
		break;
	}
	if (pendingBlank > 0 && end === lines.length) end = lines.length - pendingBlank;

	for (const frame of frames) {
		if (frame.raw.length) frame.node.sourceNotes = { depth: frame.depth, indent, positions: frame.positions, lines: frame.raw, notes: [...frame.node.notes] };
	}
	const blockLines = lines.slice(begin, end);
	return finish({
		beforeLines: lines.slice(0, begin),
		afterLines: lines.slice(end),
		items,
		hasList: true,
		indent: blockLines.length > 0 ? indent : '\t',
		eol,
	});
}

function finish(p: {
	beforeLines: string[];
	afterLines: string[];
	items: MapNode[];
	hasList: boolean;
	indent: string;
	eol: string;
}): MapDoc {
	const only = p.items.length === 1 ? p.items[0] : undefined;
	if (only && (headingLevel(only) || only.children.length > 0)) {
		return { ...p, mode: 'item', root: only };
	}
	return { ...p, mode: 'file', root: createNode({ children: p.items }) };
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
			return doc.mode === 'item' ? [doc.root] : doc.root.children;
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
