import { headingLevel } from './sections';
import { MapDoc, MapNode } from './types';

const ORDERED_RE = /^(\d{1,9})([.)])$/;

export interface Serialized {
	text: string;
	/** Line number (0-based, in the whole document) of every node. */
	lines: Map<string, number>;
}

/** Writes nodes as a Markdown list. */
export function writeList(nodes: MapNode[], indent: string, out: string[], lineOf?: Map<string, number>, depth = 0, afterItem?: (count: number) => void): void {
	let orderedStart: number | null = null;
	for (const node of nodes) {
		const ordered = ORDERED_RE.exec(node.marker);
		if (ordered) {
			const n = parseInt(ordered[1] ?? '1', 10);
			orderedStart = orderedStart === null ? n : Math.min(orderedStart, n);
		}
	}
	const renumber = orderedStart !== null && nodes.some((node, i) => node.sourceItem?.index !== i);
	let orderedOffset = 0;
	nodes.forEach((node, index) => {
		const source = node.sourceItem;
		if (node.blankBefore && out.length > 0) out.push(...(source?.blanks ?? ['']));
		let marker = node.marker;
		const ordered = ORDERED_RE.exec(marker);
		if (renumber && ordered && orderedStart !== null) {
			marker = `${orderedStart + orderedOffset}${ordered[2] ?? '.'}`;
			orderedOffset += 1;
		}
		const pad = indent.repeat(depth);
		const task = node.task !== null ? `[${node.task}] ` : '';
		lineOf?.set(node.id, out.length);
		if (headingLevel(node)) {
			const section = node.section;
			const gap = section?.gap || (task || node.text ? ' ' : '');
			out.push(`${section?.prefix ?? ''}${marker}${gap}${task}${node.text}${section?.suffix ?? ''}`);
			out.push(...node.notes);
			const list = node.children.filter((child) => !headingLevel(child));
			if (list.length && node.notes.length && node.notes[node.notes.length - 1]?.trim() && !section?.hadList) out.push('');
			writeList(list, section?.indent ?? indent, out, lineOf);
			if (section) out.push(...section.tail);
			writeList(node.children.filter(headingLevel), indent, out, lineOf);
			return;
		}
		const original = source && source.depth === depth && source.indent === indent && marker === node.marker &&
			source.text === node.text && source.task === node.task;
		out.push(original ? source.line : `${pad}${marker} ${task}${node.text}`);
		const raw = node.sourceNotes;
		if (!raw && !node.notes.length) {
			if (node.children.length) writeList(node.children, indent, out, lineOf, depth + 1);
			afterItem?.(index + 1);
			return;
		}
		const notePad = indent.repeat(depth + 1);
		const unchanged = raw && raw.depth === depth && raw.indent === indent &&
			raw.notes.length === node.notes.length && raw.notes.every((v, i) => v === node.notes[i]);
		let cursor = 0;
		const writeNotes = (count: number) => {
			while (cursor < node.notes.length) {
				const position = Math.min(raw?.positions[cursor] ?? raw?.positions[raw.positions.length - 1] ?? 0, node.children.length);
				if (position > count) break;
				const note = node.notes[cursor] ?? '';
				out.push(unchanged ? raw.lines[cursor] ?? '' : note === '' ? '' : notePad + note);
				cursor++;
			}
		};
		writeNotes(0);
		writeList(node.children, indent, out, lineOf, depth + 1, raw ? writeNotes : undefined);
		afterItem?.(index + 1);
	});
}

export function topLevelItems(doc: MapDoc): MapNode[] {
	return doc.mode === 'item' ? [doc.root] : doc.root.children;
}

/** Serializes the whole document, keeping non-list content untouched. */
export function serializeDoc(doc: MapDoc): Serialized {
	const items = topLevelItems(doc);
	const block: string[] = [];
	const local = new Map<string, number>();
	writeList(items, doc.indent, block, local);

	let before = doc.beforeLines;
	let after = doc.afterLines;
	if (!doc.hasList && block.length > 0) {
		// Append a new list after the existing content.
		const trimmed = [...before];
		while (trimmed.length > 0 && (trimmed[trimmed.length - 1] ?? '').trim() === '') trimmed.pop();
		before = trimmed.length > 0 ? [...trimmed, ''] : [];
		after = [''];
	}

	const lines = new Map<string, number>();
	for (const [id, n] of local) lines.set(id, before.length + n);
	return { text: [...before, ...block, ...after].join(doc.eol), lines };
}
