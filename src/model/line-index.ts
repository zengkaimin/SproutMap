import { serializeDoc } from './serialize';
import type { MapDoc, MapNode } from './types';
import type { LinkSpan } from './cross-links';

/** Track the actual writer of each line. A parent's note can follow a nested child. */
export interface LineIndex {
	lines: string[];
	owners: ReadonlyMap<number, string>;
	byId: ReadonlyMap<string, number>;
}

/** One writer pass per committed edit. Split the text only when a line lookup is needed. */
export function writeRevision(doc: MapDoc) {
	const owners = new Map<number, string>();
	const serialized = serializeDoc(doc, owners);
	let index: LineIndex | undefined;
	return {
		doc, serialized,
		index(): LineIndex {
			return index ??= { lines: serialized.text.split(doc.eol), owners, byId: serialized.lines };
		},
	};
}

export function buildLineIndex(doc: MapDoc): LineIndex {
	return writeRevision(doc).index();
}

export function topicAtLine(index: LineIndex, line: number, lineText?: string): string | null {
	if (lineText !== undefined && index.lines[line] !== lineText) return null;
	return index.owners.get(line) ?? null;
}

/** The writer emits a topic's own prose in note, separator, then tail order.
 * Children can intervene, so adding a line offset to the title is unreliable. */
export function referenceLine(index: LineIndex, node: MapNode, span: LinkSpan): number | undefined {
	const start = index.byId.get(node.id);
	if (start === undefined || span.where === 'title') return start;
	const parts = [node.notes, ...(node.separators ?? []), node.section?.tail ?? []];
	const slot = span.where === 'notes' ? 0 : span.where === 'tail' ? parts.length - 1 : span.where + 1;
	let skip = 0;
	for (let i = 0; i <= slot; i++) {
		const part = parts[i] ?? [];
		skip += (i === slot ? part.slice(0, span.line) : part).filter(line => line.trim()).length;
	}
	for (let line = start + 1; line < index.lines.length; line++) {
		if (index.owners.get(line) !== node.id || !index.lines[line]?.trim()) continue;
		if (skip-- === 0) return index.lines[line]?.includes(span.raw) ? line : start;
	}
	return start;
}
