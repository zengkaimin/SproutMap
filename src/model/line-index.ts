import { serializeDoc } from './serialize';
import { walk } from './tree';
import type { MapDoc } from './types';

interface TopicStart {
	id: string;
	line: number;
	/** Headings own every line of their section; list items only their indented notes. */
	section: boolean;
}

/** Where each topic sits in the note, as the map would write it. Lines are 0-based. */
export interface LineIndex {
	lines: string[];
	starts: TopicStart[];
	byId: ReadonlyMap<string, number>;
	/** First line after the outline. */
	end: number;
}

export function buildLineIndex(doc: MapDoc): LineIndex {
	const { text, lines: byId } = serializeDoc(doc);
	const lines = text.split(doc.eol);
	const sections = new Set<string>();
	walk(doc.root, (n) => {
		if (n.section) sections.add(n.id);
	});
	const starts = [...byId]
		.map(([id, line]) => ({ id, line, section: sections.has(id) }))
		.sort((a, b) => a.line - b.line);
	const end = doc.hasList ? lines.length - doc.afterLines.length : lines.length;
	return { lines, starts, byId, end };
}

/**
 * The topic that owns `line`, or null for front matter, prose outside the outline, blank lines
 * between items, or when `lineText` shows the editor and the map disagree about that line.
 */
export function topicAtLine(index: LineIndex, line: number, lineText?: string): string | null {
	if (line < 0 || line >= index.end) return null;
	if (lineText !== undefined && index.lines[line] !== lineText) return null;
	const { starts } = index;
	let lo = 0;
	let hi = starts.length - 1;
	let found = -1;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if ((starts[mid]?.line ?? Infinity) <= line) {
			found = mid;
			lo = mid + 1;
		} else {
			hi = mid - 1;
		}
	}
	const entry = starts[found];
	if (!entry) return null;
	if (entry.line === line || entry.section) return entry.id;
	return /^\s+\S/.test(index.lines[line] ?? '') ? entry.id : null;
}
