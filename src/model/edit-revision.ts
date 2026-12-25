import { parseDoc, singleTopicRoot } from './parse';
import { serializeDoc, topLevelItems, type Serialized } from './serialize';
import { pathTo, walk } from './tree';
import { blockId } from './cross-links';
import type { MapDoc, MapNode } from './types';

/** Unlike a selection, a live editor must not follow a reused array position.
 * Require a unique, unchanged subject under the same named ancestors. */
export function matchEditingTopic(previous: MapDoc, next: MapDoc, id: string, field: 'title' | 'notes' | 'tail' | 'anchor' | 'sibling') {
	const old = pathTo(previous.root, id);
	const source = old?.[old.length - 1];
	if (!source || !old) return;
	if (previous.mode === 'file' && source === previous.root) return next.mode === 'file' ? next.root : undefined;
	const names = (doc: MapDoc, path: MapNode[]) => JSON.stringify(path.slice(doc.mode === 'file' ? 1 : 0)
		.map(n => [n.marker, n.text]));
	const path = names(previous, old);
	const anchor = blockId(source.text);
	const matches = (doc: MapDoc) => {
		const candidates: MapNode[] = [];
		const chain: MapNode[] = [];
		walk(doc.root, (node, depth) => {
			chain.length = depth;
			chain.push(node);
			if (anchor && blockId(node.text) !== anchor) return;
			if (!anchor && node.text !== source.text) return;
			if ((anchor && field !== 'sibling') || names(doc, chain) === path) candidates.push(node);
		});
		return candidates.length === 1 ? candidates[0] : undefined;
	};
	const target = matches(next);
	if (!target || matches(previous) !== source || target.text !== source.text || target.marker !== source.marker) return;
	if (field === 'sibling' && (source === previous.root || target === next.root)) return;
	if (field === 'title' && source.task !== target.task) return;
	if (field === 'notes' && JSON.stringify(source.notes) !== JSON.stringify(target.notes)) return;
	if (field === 'tail' && (!target.section || JSON.stringify(source.section?.tail) !== JSON.stringify(target.section.tail))) return;
	return target;
}

/** A file root is synthetic. Reuse the parser's rule when the first/last branch changes it. */
export function needsNewRoot(doc: MapDoc): boolean {
	return (doc.mode === 'item') !== !!singleTopicRoot(topLevelItems(doc));
}

/** Reparse only after a structural boundary changes. Carry IDs by the lines we just
 * wrote, even for duplicate titles. No IDs or view state are added to the note. */
export function parseRevision(doc: MapDoc, serialized: Serialized): MapDoc {
	const fresh = parseDoc(serialized.text);
	const previous = new Map<number, string>();
	for (const [id, line] of serialized.lines) previous.set(line, id);
	const positions = serializeDoc(fresh).lines;
	walk(fresh.root, node => {
		const line = positions.get(node.id);
		if (line !== undefined) node.id = previous.get(line) ?? node.id;
	});
	if (doc.mode === 'file' && fresh.mode === 'file') fresh.root.id = doc.root.id;
	return fresh;
}
