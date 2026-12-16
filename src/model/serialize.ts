import { headingLevel } from './sections';
import { MapDoc, MapNode } from './types';

const ORDERED_RE = /^(\d{1,9})([.)])$/;

export interface Serialized {
	text: string;
	/** Line number (0-based, in the whole document) of every node. */
	lines: Map<string, number>;
}

function listMarkers(nodes: MapNode[]): string[] {
	const markers = nodes.map(n => n.marker);
	for (let i = 0; i < nodes.length;) {
		const first = ORDERED_RE.exec(markers[i] ?? '');
		if (!first) { i++; continue; }
		let start: number | undefined;
		let changed = false;
		let end = i;
		while (end < nodes.length && markers[end]?.endsWith(first[2] ?? '')) {
			const ordinal = nodes[end]?.sourceItem?.ordinal;
			start ??= ordinal?.start;
			if (ordinal?.offset !== end - i) changed = true;
			end++;
		}
		if (changed) {
			const base = start ?? Number(first[1]);
			for (let j = i; j < end; j++) markers[j] = `${base + j - i}${first[2]}`;
		}
		i = end;
	}
	return markers;
}

function writeContents(parent: MapNode, indent: string, out: string[], lineOf?: Map<string, number>): void {
	const separators = parent.separators ?? [];
	const section = parent.section;
	let cursor = 0;
	for (let block = 0; block <= separators.length; block++) {
		if (block) out.push(...(separators[block - 1] ?? []));
		const start = cursor;
		while (cursor < parent.children.length) {
			const node = parent.children[cursor]!;
			if (headingLevel(node) || (node.block ?? 0) > block) break;
			cursor++;
		}
		const list = parent.children.slice(start, cursor);
		const unit = list.find(n => n.sourceItem?.depth === 0)?.sourceItem?.indent ?? section?.indent ?? indent;
		writeList(list, unit, out, lineOf);
	}
	if (section) out.push(...section.tail);
	writeList(parent.children.slice(cursor), indent, out, lineOf);
}

/** Writes nodes as a Markdown list. */
export function writeList(nodes: MapNode[], indent: string, out: string[], lineOf?: Map<string, number>, depth = 0, afterItem?: (count: number) => void, fallback = '', shift = ''): void {
	const sameLevel = (item: MapNode) => item.sourceItem?.depth === depth && item.sourceItem.indent === indent;
	const siblingPad = nodes.find(sameLevel)?.sourceItem?.ws;
	const localPad = siblingPad !== undefined ? siblingPad + shift : fallback;
	const markers = listMarkers(nodes);
	nodes.forEach((node, index) => {
		const source = node.sourceItem;
		if (node.blankBefore && out.length > 0) out.push(...(source?.blanks ?? ['']));
		const marker = markers[index] ?? node.marker;
		const taskGap = node.taskGap || (node.text || node.taskGap === undefined ? ' ' : '');
		const task = node.task !== null ? `[${node.task}]${taskGap}` : '';
		lineOf?.set(node.id, out.length);
		if (headingLevel(node)) {
			const section = node.section;
			const gap = section?.gap || (task || node.text ? ' ' : '');
			out.push(`${section?.prefix ?? ''}${marker}${gap}${task}${node.text}${section?.suffix ?? ''}`);
			out.push(...node.notes);
			if (node.children.some(c => !headingLevel(c)) && node.notes[node.notes.length - 1]?.trim() && !section?.hadList) out.push('');
			writeContents(node, indent, out, lineOf);
			return;
		}
		const pad = source && sameLevel(node) ? source.ws + shift : localPad;
		const gap = source?.gap || (task || node.text || !source ? ' ' : '');
		out.push(`${pad}${marker}${gap}${task}${node.text}${source?.suffix ?? ''}`);
		const minimum = marker.length + Math.max(1, gap.length);
		const childPad = pad + (indent === '\t' || indent.length >= minimum ? indent : ' '.repeat(minimum));
		const childShift = shift + ' '.repeat(Math.max(0, marker.length - node.marker.length));
		const raw = node.sourceNotes;
		if (!raw && !node.notes.length) {
			if (node.children.length) writeList(node.children, indent, out, lineOf, depth + 1, undefined, childPad, childShift);
			afterItem?.(index + 1);
			return;
		}
		const local = raw && raw.depth === depth && raw.indent === indent;
		const notePad = local && raw.pad ? raw.pad + childShift : childPad;
		let cursor = 0;
		const writeNotes = (count: number) => {
			while (cursor < node.notes.length) {
				const position = Math.min(raw?.positions[cursor] ?? raw?.positions[raw.positions.length - 1] ?? 0, node.children.length);
				if (position > count) break;
				const note = node.notes[cursor] ?? '';
				out.push(local && !childShift && raw.notes[cursor] === note ? raw.lines[cursor] ?? '' : note === '' ? '' : notePad + note);
				cursor++;
			}
		};
		writeNotes(0);
		writeList(node.children, indent, out, lineOf, depth + 1, raw ? writeNotes : undefined, childPad, childShift);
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
	if (doc.mode === 'file') writeContents(doc.root, doc.indent, block, local);
	else writeList(items, doc.indent, block, local);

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
