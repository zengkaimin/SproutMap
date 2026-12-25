import type { MapNode } from '../model/types';

interface TopicPath {
	name: string;
	parent: string;
	full: string;
}

/** Number identical paths in document order before filtering. The picker, inspector
 * and removal confirmation must all give the same topic the same suffix. */
export function topicPaths(root: MapNode, title: (node: MapNode) => string): Map<string, TopicPath> {
	const paths = new Map<string, TopicPath>();
	const groups = new Map<string, TopicPath[]>();
	function visit(node: MapNode, parent: string) {
		const name = title(node);
		const full = parent ? parent + ' › ' + name : name;
		const path = { name, parent, full };
		paths.set(node.id, path);
		const group = groups.get(full) ?? [];
		group.push(path);
		groups.set(full, group);
		for (const child of node.children) visit(child, full);
	}
	visit(root, '');
	for (const group of groups.values()) {
		if (group.length < 2) continue;
		group.forEach((p, i) => {
			const suffix = ' (' + (i + 1) + ')';
			p.name += suffix;
			p.full += suffix;
		});
	}
	return paths;
}
