import type { MapNode } from './types';

export function headingLevel(node: MapNode): number {
	return node.marker.startsWith('#') ? node.marker.length : 0;
}

/** A section's list must precede all subheadings. Moving a list past one would silently change its parent. */
export function insertBranch(parent: MapNode, child: MapNode, virtual: boolean): boolean {
	const level = headingLevel(parent);
	const firstHeading = parent.children.findIndex(headingLevel);
	if (headingLevel(child)) {
		if (!level && (!virtual || parent.children.some((n) => !headingLevel(n)))) return false;
		if (!fitHeadings(child, level + 1)) return false;
	} else if (firstHeading >= 0) {
		if (virtual) return false;
		parent.children.splice(firstHeading, 0, child);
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
