import { topicInline, tagColorIndex } from './inline';
import { createNode } from './parse';
import { headingLevel } from './sections';
import { MapDoc, MapNode } from './types';

/** Nodes from the root down to the node with `id`, or `null`. */
export function pathTo(root: MapNode, id: string): MapNode[] | null {
	if (root.id === id) return [root];
	for (const child of root.children) {
		const p = pathTo(child, id);
		if (p) return [root, ...p];
	}
	return null;
}

export function findNode(root: MapNode, id: string): MapNode | null {
	const p = pathTo(root, id);
	return p ? (p[p.length - 1] ?? null) : null;
}

export function parentOf(root: MapNode, id: string): MapNode | null {
	const p = pathTo(root, id);
	return p && p.length >= 2 ? (p[p.length - 2] ?? null) : null;
}

export function countDescendants(node: MapNode): number {
	let n = 0;
	for (const c of node.children) n += 1 + countDescendants(c);
	return n;
}

export interface TaskProgress {
	done: number;
	total: number;
}

export function taskState(task: string | null): 'none' | 'open' | 'done' | 'cancelled' | 'custom' {
	if (task === null) return 'none';
	if (task === ' ') return 'open';
	if (task === 'x' || task === 'X') return 'done';
	return task === '-' ? 'cancelled' : 'custom';
}

export interface SubtreeStats extends TaskProgress {
	count: number;
}

/** One post-order pass, including descendants hidden behind collapsed topics. Excludes self. */
export function indexSubtrees(root: MapNode): Map<string, SubtreeStats> {
	const index = new Map<string, SubtreeStats>();
	const visit = (node: MapNode): SubtreeStats => {
		const stats = { count: 0, done: 0, total: 0 };
		for (const child of node.children) {
			const sub = visit(child);
			const state = taskState(child.task);
			stats.count += sub.count + 1;
			stats.total += sub.total + Number(state !== 'none' && state !== 'cancelled');
			stats.done += sub.done + Number(state === 'done');
		}
		index.set(node.id, stats);
		return stats;
	};
	visit(root);
	return index;
}

/** Counts completed and total descendant tasks (`- [ ]` / `- [x]`) under `node`. */
export function descendantTaskStats(node: MapNode): TaskProgress {
	let done = 0;
	let total = 0;
	const visit = (n: MapNode) => {
		for (const c of n.children) {
			const state = taskState(c.task);
			if (state !== 'none' && state !== 'cancelled') {
				total += 1;
				if (state === 'done') done += 1;
			}
			visit(c);
		}
	};
	visit(node);
	return { done, total };
}

export interface TagSummary {
	tag: string;
	count: number;
	colorIndex: number;
}

/** Collects all unique `#tag` occurrences across the tree with counts. */
export function collectMapTags(root: MapNode, refs?: MapDoc['references']): TagSummary[] {
	const map = new Map<string, TagSummary>();
	walk(root, (n) => {
		if (!n.text.includes('#')) return;
		for (const tag of topicInline(n, refs).tags) {
			const key = tag.toLowerCase();
			const existing = map.get(key);
			if (existing) {
				existing.count += 1;
			} else {
				map.set(key, { tag, count: 1, colorIndex: tagColorIndex(tag) });
			}
		}
	});
	return Array.from(map.values()).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function contains(ancestor: MapNode, id: string): boolean {
	return pathTo(ancestor, id) !== null;
}

export function walk(node: MapNode, fn: (n: MapNode, depth: number) => void, depth = 0): void {
	fn(node, depth);
	for (const c of node.children) walk(c, fn, depth + 1);
}

export function cloneTree(node: MapNode): MapNode {
	return { ...node, notes: [...node.notes], children: node.children.map(cloneTree) };
}

/** Copy with fresh ids, for pasting. */
export function cloneFresh(node: MapNode): MapNode {
	return createNode({
		section: node.section,
		separators: node.separators,
		block: node.block,
		taskGap: node.taskGap,
		sourceNotes: node.sourceNotes,
		text: node.text,
		marker: node.marker,
		task: node.task,
		notes: [...node.notes],
		blankBefore: false,
		children: node.children.map(cloneFresh),
	});
}

/** A new empty node that follows the list style of `like`. */
export function siblingLike(like: MapNode | undefined): MapNode {
	if (!like) return createNode();
	return createNode({
		marker: like.marker,
		block: like.block,
		task: like.task !== null ? ' ' : null,
		blankBefore: like.blankBefore,
	});
}

/** Keeps a sibling group consistently tight or loose after a move. */
export function fixBlankBefore(nodes: MapNode[]): void {
	if (nodes.some(headingLevel)) return;
	for (let i = 0; i < nodes.length;) {
		const first = nodes[i]!;
		first.blankBefore = false;
		let end = i + 1;
		while (end < nodes.length && nodes[end]?.block === first.block) end++;
		const rest = nodes.slice(i + 1, end);
		if (rest.some(n => n.blankBefore)) for (const n of rest) n.blankBefore = true;
		i = end;
	}
}
