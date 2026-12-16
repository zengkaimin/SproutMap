import type { MapNode } from './types';

type Visit = (node: MapNode, key: string, depth: number) => void;

/** Walks the tree with each node's position as a key of child indexes ("0.2.1"; the root is ""). */
function visit(node: MapNode, fn: Visit, key = '', depth = 0): void {
	fn(node, key, depth);
	node.children.forEach((child, i) => visit(child, fn, key ? `${key}.${i}` : String(i), depth + 1));
}

/**
 * Finds where topics of an earlier parse of the same note ended up after re-parsing, since every
 * parse hands out new ids. A topic matches the node at the same position with the same text, else
 * the only node with that text at the same depth (it moved). With `samePlace`, a topic whose text
 * changed still matches whatever now sits at its position.
 */
export function idRemapper(oldRoot: MapNode, newRoot: MapNode): (id: string, samePlace?: boolean) => string | null {
	const before = new Map<string, { key: string; text: string; depth: number }>();
	visit(oldRoot, (node, key, depth) => before.set(node.id, { key, text: node.text, depth }));
	const byKey = new Map<string, MapNode>();
	const byText = new Map<string, MapNode[]>();
	visit(newRoot, (node, key, depth) => {
		byKey.set(key, node);
		const textKey = `${depth}\u0000${node.text}`;
		const list = byText.get(textKey);
		if (list) list.push(node);
		else byText.set(textKey, [node]);
	});
	return (id, samePlace = false) => {
		const place = before.get(id);
		if (!place) return null;
		if (place.key === '') return newRoot.id;
		const there = byKey.get(place.key);
		if (there && there.text === place.text) return there.id;
		const twins = byText.get(`${place.depth}\u0000${place.text}`);
		if (twins?.length === 1 && twins[0]) return twins[0].id;
		return samePlace && there ? there.id : null;
	};
}
