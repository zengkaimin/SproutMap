import type { MapNode } from './types';

export function headingSuffix(raw: string): string {
	return /(?:[ \t]+#+)?[ \t]*$/.exec(raw)?.[0] ?? '';
}

export function headingLevel(node: MapNode): number {
	return node.marker.startsWith('#') ? node.marker.length : 0;
}

/** A copied forest has no container to carry its inter-list prose into a nested list. */
export function foldSeparators(parent: MapNode): void {
	if (!parent.separators) return;
	let cursor = 0;
	for (const [block, lines] of parent.separators.entries()) {
		while (parent.children[cursor]?.block === block) cursor++;
		const prev = parent.children[cursor - 1];
		if (!prev) continue;
		const positions = prev.sourceNotes?.positions ?? prev.notes.map(() => 0);
		prev.sourceNotes = {
			depth: -1, indent: '', lines: [], notes: [],
			positions: [...positions, ...lines.map(() => prev.children.length)],
		};
		prev.notes.push(...lines);
	}
	delete parent.separators;
}

/** A section's list must precede all subheadings. Moving a list past one would silently change its parent. */
export function insertBranch(parent: MapNode, child: MapNode, virtual: boolean): boolean {
	const level = headingLevel(parent);
	const firstHeading = parent.children.findIndex(headingLevel);
	if (headingLevel(child)) {
		if (!level && !virtual) return false;
		if (!fitHeadings(child, level + 1)) return false;
	} else {
		const index = firstHeading >= 0 ? firstHeading : parent.children.length;
		child.block = parent.children[index - 1]?.block ?? 0;
		parent.children.splice(index, 0, child);
		return true;
	}
	parent.children.push(child);
	return true;
}

/** Check depth before changing any markers. List descendants don't count towards H6. */
function fitHeadings(node: MapNode, level: number): boolean {
	const levels = new Map<MapNode, number>();
	const visit = (current: MapNode, depth: number): boolean => {
		if (!headingLevel(current)) return true;
		if (depth > 6) return false;
		levels.set(current, depth);
		return current.children.every((n) => visit(n, depth + 1));
	};
	if (!visit(node, level)) return false;
	for (const [n, depth] of levels) n.marker = '#'.repeat(depth);
	return true;
}

/** Siblings can skip heading levels, but a later deeper heading would nest under its predecessor. */
export function alignHeadings(nodes: MapNode[]): void {
	let last = 6;
	for (const node of nodes) {
		const level = headingLevel(node);
		if (!level) continue;
		last = Math.min(last, level);
		node.marker = '#'.repeat(last);
	}
}
