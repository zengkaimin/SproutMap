import { t } from '../i18n';
import { createNode } from '../model/parse';
import { alignHeadings, foldSeparators, headingLevel, insertBranch } from '../model/sections';
import { taskState, cloneFresh, contains, fixBlankBefore, findNode, parentOf, siblingLike, walk } from '../model/tree';
import { MapDoc, MapNode } from '../model/types';
import type { NodeLayout } from '../render/pele-renderer';
import type { LayoutId } from '../settings';

export function addChildNode(doc: MapDoc, targetId: string, initialText = ''): MapNode | null {
	const parent = findNode(doc.root, targetId);
	if (!parent) return null;
	const template = parent.children[parent.children.length - 1];
	const child = siblingLike(template);
	const level = headingLevel(parent);
	if (!template && level > 0 && level < 6) child.marker = '#'.repeat(level + 1);
	child.text = initialText;
	parent.children.push(child);
	return child;
}

export function addSiblingNode(doc: MapDoc, targetId: string, before = false, initialText = ''): MapNode | null {
	// Adding a sibling on the central topic adds a child branch (MindNode behavior).
	if (doc.root.id === targetId) {
		return addChildNode(doc, targetId, initialText);
	}
	const parent = parentOf(doc.root, targetId);
	if (!parent) return null;
	const idx = parent.children.findIndex((c) => c.id === targetId);
	if (idx < 0) return null;
	const ref = parent.children[idx];
	const sibling = siblingLike(ref);
	sibling.text = initialText;
	parent.children.splice(before ? idx : idx + 1, 0, sibling);
	fixBlankBefore(parent.children);
	return sibling;
}

export function deleteNodeById(doc: MapDoc, targetId: string): { deleted: boolean; nextSelectedId: string } {
	if (doc.root.id === targetId) {
		return { deleted: false, nextSelectedId: doc.root.id };
	}
	const parent = parentOf(doc.root, targetId);
	if (!parent) return { deleted: false, nextSelectedId: doc.root.id };
	const idx = parent.children.findIndex((c) => c.id === targetId);
	if (idx < 0) return { deleted: false, nextSelectedId: doc.root.id };

	parent.children.splice(idx, 1);
	fixBlankBefore(parent.children);

	const next = parent.children[idx] ?? parent.children[idx - 1] ?? parent;
	return { deleted: true, nextSelectedId: next.id };
}

export function moveNodeAmongSiblings(doc: MapDoc, targetId: string, delta: -1 | 1): boolean {
	if (doc.root.id === targetId) return false;
	const parent = parentOf(doc.root, targetId);
	if (!parent) return false;
	const idx = parent.children.findIndex((c) => c.id === targetId);
	const nextIdx = idx + delta;
	if (idx < 0 || nextIdx < 0 || nextIdx >= parent.children.length) return false;
	const current = parent.children[idx];
	const other = parent.children[nextIdx];
	if (!current || !other || !!headingLevel(current) !== !!headingLevel(other)) return false;
	[current.block, other.block] = [other.block, current.block];
	parent.children[idx] = other;
	parent.children[nextIdx] = current;
	alignHeadings(parent.children);
	fixBlankBefore(parent.children);
	return true;
}

export function reparentNode(doc: MapDoc, dragId: string, newParentId: string): boolean {
	if (dragId === doc.root.id || dragId === newParentId) return false;
	const dragged = findNode(doc.root, dragId);
	const newParent = findNode(doc.root, newParentId);
	const oldParent = parentOf(doc.root, dragId);
	if (!dragged || !newParent || !oldParent) return false;
	if (oldParent.id === newParent.id) return false;
	if (contains(dragged, newParent.id)) return false;

	const idx = oldParent.children.findIndex((c) => c.id === dragId);
	if (idx < 0) return false;
	const loose = newParent.children.some((c) => c.blankBefore);
	if (!insertBranch(newParent, dragged, doc.mode === 'file' && newParent === doc.root)) return false;
	oldParent.children.splice(idx, 1);
	fixBlankBefore(oldParent.children);

	// Equal tree depth does not imply equal indentation under a different list marker.
	if (!headingLevel(dragged)) walk(dragged, node => {
		if (node.sourceItem) node.sourceItem = { ...node.sourceItem, depth: -1, ordinal: undefined };
		if (node.sourceNotes) node.sourceNotes = { ...node.sourceNotes, depth: -1 };
	});
	dragged.blankBefore = !headingLevel(dragged) && loose;
	fixBlankBefore(newParent.children);
	return true;
}

export function cycleNodeTask(doc: MapDoc, targetId: string, checkboxClickOnly = false): boolean {
	if (doc.mode === 'file' && targetId === doc.root.id) return false;
	const node = findNode(doc.root, targetId);
	if (!node) return false;
	if (checkboxClickOnly) {
		if (node.task === null) return false;
		node.task = taskState(node.task) === 'done' ? ' ' : 'x';
		return true;
	}
	if (node.task === null) node.task = ' ';
	else if (taskState(node.task) !== 'done') node.task = 'x';
	else node.task = null;
	return true;
}

function asBullet(node: MapNode): void {
	if (!headingLevel(node)) return;
	foldSeparators(node);
	node.marker = '-';
	if (node.section?.tail.length) {
		const count = node.children.filter((n) => !headingLevel(n)).length;
		const positions = [...node.notes.map(() => 0), ...node.section.tail.map(() => count)];
		node.notes.push(...node.section.tail);
		node.sourceNotes = { positions, depth: -1, indent: '', lines: [], notes: [] };
	}
	delete node.section;
	node.children.forEach(asBullet);
}

export function pasteSubtree(doc: MapDoc, targetId: string, incoming: MapNode[]): MapNode | null {
	if (incoming.length === 0) return null;
	const parent = findNode(doc.root, targetId);
	if (!parent) return null;
	let firstAdded: MapNode | null = null;
	for (const raw of incoming) {
		const copy = cloneFresh(raw);
		if (!insertBranch(parent, copy, doc.mode === 'file' && parent === doc.root)) {
			// Pasting into a list or below H6 keeps the outline as nested bullets.
			if (!headingLevel(copy)) copy.marker = '#';
			else asBullet(copy);
			if (!insertBranch(parent, copy, doc.mode === 'file' && parent === doc.root)) continue;
		}
		if (!firstAdded) firstAdded = copy;
	}
	fixBlankBefore(parent.children);
	return firstAdded;
}

export function createStarterMarkdown(topic: string): string {
	const root = createNode({
		text: topic || t('starterCentral'),
		children: [
			createNode({
				text: t('starterIdeas'),
				children: [createNode({ text: t('starterThought1') }), createNode({ text: t('starterThought2') })],
			}),
			createNode({
				text: t('starterNextSteps'),
				children: [createNode({ text: t('starterExplore'), task: ' ' })],
			}),
		],
	});
	const lines: string[] = [];
	const write = (n: MapNode, depth: number) => {
		const task = n.task !== null ? `[${n.task}] ` : '';
		lines.push(`${'\t'.repeat(depth)}${n.marker} ${task}${n.text}`);
		for (const c of n.children) write(c, depth + 1);
	};
	write(root, 0);
	return lines.join('\n') + '\n';
}

export type NavDirection = 'up' | 'down' | 'left' | 'right';

/**
 * MindNode-style spatial keyboard navigation based on Pele's actual rendered coordinates.
 */
export function findSpatialNeighbor(
	doc: MapDoc,
	layouts: ReadonlyMap<string, NodeLayout>,
	currentId: string,
	dir: NavDirection,
	collapsedIds: ReadonlySet<string>,
	layout: LayoutId = 'balanced',
): string | null {
	const currentLayout = layouts.get(currentId);
	const currentNode = findNode(doc.root, currentId);
	if (!currentLayout || !currentNode) return null;

	// Vertical (top-down org chart): Down = children, Up = parent, Left/Right = siblings/cousins.
	if (layout === 'vertical') {
		if (dir === 'down') {
			if ((currentId !== doc.root.id && collapsedIds.has(currentId)) || currentNode.children.length === 0) return null;
			const visible = currentNode.children
				.map((c) => layouts.get(c.id))
				.filter((l): l is NodeLayout => l !== undefined);
			if (visible.length === 0) return null;
			visible.sort((a, b) => Math.abs(a.x - currentLayout.x) - Math.abs(b.x - currentLayout.x));
			return visible[0]?.id ?? null;
		}
		if (dir === 'up') {
			return parentOf(doc.root, currentId)?.id ?? null;
		}
		const parent = parentOf(doc.root, currentId);
		if (parent) {
			const siblings = parent.children
				.map((c) => layouts.get(c.id))
				.filter((l): l is NodeLayout => l !== undefined)
				.sort((a, b) => a.x - b.x);
			const pos = siblings.findIndex((l) => l.id === currentId);
			const target = siblings[pos + (dir === 'left' ? -1 : 1)];
			if (target) return target.id;
		}
		let best: NodeLayout | null = null;
		let bestScore = Infinity;
		for (const cand of layouts.values()) {
			if (cand.id === currentId) continue;
			const dx = cand.x - currentLayout.x;
			if (dir === 'left' && dx >= -2) continue;
			if (dir === 'right' && dx <= 2) continue;
			const dy = Math.abs(cand.y - currentLayout.y);
			const score = Math.abs(dx) + dy * 1.4;
			if (score < bestScore) {
				bestScore = score;
				best = cand;
			}
		}
		return best?.id ?? null;
	}

	// Compact outline tree: Up/Down walks visual row order; Right enters first child; Left goes to parent.
	if (layout === 'compact') {
		if (dir === 'right') {
			if ((currentId !== doc.root.id && collapsedIds.has(currentId)) || currentNode.children.length === 0) return null;
			return currentNode.children[0]?.id ?? null;
		}
		if (dir === 'left') {
			return parentOf(doc.root, currentId)?.id ?? null;
		}
		const ordered = Array.from(layouts.values()).sort((a, b) => a.y - b.y || a.x - b.x);
		const idx = ordered.findIndex((l) => l.id === currentId);
		const target = ordered[idx + (dir === 'up' ? -1 : 1)];
		return target?.id ?? null;
	}

	// Radial: directional vector matching across all visible nodes so arrows follow visual geometry.
	if (layout === 'radial') {
		const vx = dir === 'right' ? 1 : dir === 'left' ? -1 : 0;
		const vy = dir === 'down' ? 1 : dir === 'up' ? -1 : 0;
		let best: NodeLayout | null = null;
		let bestScore = Infinity;
		for (const cand of layouts.values()) {
			if (cand.id === currentId) continue;
			const dx = cand.x - currentLayout.x;
			const dy = cand.y - currentLayout.y;
			const dist = Math.hypot(dx, dy);
			if (dist < 1) continue;
			const align = (dx * vx + dy * vy) / dist;
			if (align < 0.35) continue;
			const score = dist / (align * align);
			if (score < bestScore) {
				bestScore = score;
				best = cand;
			}
		}
		return best?.id ?? null;
	}

	// Horizontal trees (balanced / right / left).
	// Root: Left / Right enters the nearest branch on that side.
	if (currentId === doc.root.id) {
		if (dir === 'left' || dir === 'right') {
			const wantSide = dir === 'right' ? 1 : -1;
			const sideKids = currentNode.children
				.map((c) => layouts.get(c.id))
				.filter((l): l is NodeLayout => l !== undefined && l.side === wantSide);
			if (sideKids.length === 0) return null;
			sideKids.sort((a, b) => Math.abs(a.y) - Math.abs(b.y));
			return sideKids[0]?.id ?? null;
		}
		return null;
	}

	const side = currentLayout.side;
	const goingDeeper = (side === 1 && dir === 'right') || (side === -1 && dir === 'left');
	const goingParent = (side === 1 && dir === 'left') || (side === -1 && dir === 'right');

	if (goingDeeper) {
		if (collapsedIds.has(currentId) || currentNode.children.length === 0) return null;
		const visible = currentNode.children
			.map((c) => layouts.get(c.id))
			.filter((l): l is NodeLayout => l !== undefined);
		if (visible.length === 0) return null;
		visible.sort((a, b) => Math.abs(a.y - currentLayout.y) - Math.abs(b.y - currentLayout.y));
		return visible[0]?.id ?? null;
	}

	if (goingParent) {
		return parentOf(doc.root, currentId)?.id ?? null;
	}

	// Up / Down: sibling on the same side first, then closest visible node on the same side.
	const parent = parentOf(doc.root, currentId);
	if (parent) {
		const sameSideSiblings = parent.children
			.map((c) => layouts.get(c.id))
			.filter((l): l is NodeLayout => l !== undefined && l.side === side)
			.sort((a, b) => a.y - b.y);
		const pos = sameSideSiblings.findIndex((l) => l.id === currentId);
		const step = dir === 'up' ? -1 : 1;
		const target = sameSideSiblings[pos + step];
		if (target) return target.id;
	}

	// Cross-branch vertical jump on the same side so Up/Down feels effortless.
	let best: NodeLayout | null = null;
	let bestScore = Infinity;
	for (const candidate of layouts.values()) {
		if (candidate.id === currentId || candidate.side !== side) continue;
		const dy = candidate.y - currentLayout.y;
		if (dir === 'up' && dy >= -2) continue;
		if (dir === 'down' && dy <= 2) continue;
		const dx = Math.abs(candidate.x - currentLayout.x);
		const score = Math.abs(dy) + dx * 0.45;
		if (score < bestScore) {
			bestScore = score;
			best = candidate;
		}
	}
	return best?.id ?? null;
}
