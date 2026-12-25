import type { NodeLayout, RenderedMap } from './pele-renderer';
import type { NodePlacement, PelePlacement } from './layout';

interface Row {
	id: string;
	old?: NodeLayout;
	el: Element;
	edge: Element;
}

interface Section {
	group: Element;
	rows: Row[];
}

/** Preserve DOM order for tabbing and export, without detaching rows that are already in place. */
function place(parent: Element, cursor: Element | null, el: Element): Element | null {
	if (cursor === el) return cursor.nextElementSibling;
	parent.insertBefore(el, cursor);
	return cursor;
}

/**
 * Pele still computes all coordinates, including wrapping and the first edge after a fold.
 * Only new or changed rows need to enter the live SVG for getBBox and decoration. Validate
 * the detached structure completely before trimming it. Other layouts use the normal path.
 */
export function prepareOutlineUpdate(
	previous: RenderedMap,
	incoming: Element,
	keys: ReadonlyMap<string, string>,
	customSpacing: boolean,
	parsePosition: (transform: string | null) => { x: number; y: number },
) {
	if (previous.nodes.size <= 300 || !previous.svg.isConnected || previous.svg.classList.contains('sm-focus-mode')) return;
	const svg = previous.svg;
	const root = svg.querySelector(':scope > g[transform]');
	const next = incoming.querySelector(':scope > g[transform]');
	if (!root || !next || root.childElementCount !== next.childElementCount ||
		root.getAttribute('transform') !== next.getAttribute('transform') ||
		!root.lastElementChild?.matches('.pele-root') || !next.lastElementChild?.matches('.pele-root')) return;

	const sections: Section[] = [];
	const kept = new Set<string>();
	const changed: string[] = [];
	const before = Array.from(root.children);
	const after = Array.from(next.children);
	for (let i = 0; i < after.length - 1; i++) {
		const group = before[i]!, fresh = after[i]!;
		if (!group.matches('.pele-branch') || group.getAttribute('class') !== fresh.getAttribute('class') ||
			!group.firstElementChild?.matches('.pele-edges') || !fresh.firstElementChild?.matches('.pele-edges')) return;
		const edges = Array.from(fresh.firstElementChild.children);
		const labels = Array.from(fresh.children).slice(1);
		if (labels.length !== edges.length) return;
		const rows: Row[] = [];
		for (const [j, el] of labels.entries()) {
			const id = el.getAttribute('data-id');
			const edge = edges[j]!;
			if (!id || !el.hasAttribute('transform') || !edge.hasAttribute('d')) return;
			const old = previous.nodes.get(id);
			if (old?.cache && (!customSpacing || old.cache.row) && old.edge && old.cache.key === keys.get(id) && old.el.parentElement === group) {
				kept.add(id);
				rows.push({ id, el, edge, old });
			} else {
				changed.push(id);
				rows.push({ id, el, edge });
			}
		}
		sections.push({ group, rows });
	}
	if (kept.size < previous.nodes.size / 2) return;

	for (const { rows } of sections) {
		for (const row of rows) {
			if (!row.old) continue;
			row.el.remove();
			row.edge.remove();
		}
	}

	return {
		changed,
		restoreRowSizes(placed: Map<string, PelePlacement>) {
			for (const id of kept) {
				const { x, y, cache } = previous.nodes.get(id)!;
				placed.set(id, { x, y, box: cache!.row });
			}
		},
		finish(measured: SVGSVGElement, fresh: Map<string, NodeLayout>, positions: ReadonlyMap<string, NodePlacement> | undefined,
			pathsById: ReadonlyMap<string, string>): Map<string, NodeLayout> {
			// Dominant geometry stays in the old SVG. Cross-link lanes and transient selection
			// are rebuilt by the caller after all rows have their final coordinates.
			svg.querySelector(':scope > .sm-cross-links')?.remove();
			root.querySelectorAll('.sm-add-btn').forEach(el => el.remove());
			root.querySelectorAll('.sm-selected,.sm-cross-related,.sm-editing,.sm-dragging,.sm-drop-target,.sm-search-hit')
				.forEach(el => el.classList.remove('sm-selected', 'sm-cross-related', 'sm-editing', 'sm-dragging', 'sm-drop-target', 'sm-search-hit'));
			for (const old of previous.nodes.values()) {
				if (old.edge && !kept.has(old.id)) {
					old.el.remove();
					old.edge.remove();
				}
			}
			const nodes = new Map<string, NodeLayout>();
			for (const { group, rows } of sections) {
				const paths = group.firstElementChild!;
				let path = paths.firstElementChild, label = paths.nextElementSibling;
				for (const { id, old, el, edge } of rows) {
					let node = fresh.get(id);
					if (old) {
						const at = positions?.get(id);
						const transform = at ? `translate(${Math.round(at.x * 100) / 100},${Math.round(at.y * 100) / 100})` : el.getAttribute('transform')!;
						const d = pathsById.get(id) ?? edge.getAttribute('d')!;
						const { x, y } = parsePosition(transform);
						if (x !== old.x || y !== old.y) old.el.setAttribute('transform', transform);
						if (old.edge!.getAttribute('d') !== d) old.edge!.setAttribute('d', d);
						node = { ...old, x, y, svgX: previous.rootOffsetX + x, svgY: previous.rootOffsetY + y };
					}
					if (!node) continue;
					nodes.set(id, node);
					label = place(group, label, node.el);
					path = place(paths, path, node.edge!);
				}
			}
			const center = measured.querySelector<SVGGElement>('g.pele-root')!;
			root.lastElementChild!.replaceWith(center);
			const id = center.getAttribute('data-id')!;
			nodes.set(id, fresh.get(id)!);
			for (const key of ['width', 'height', 'viewBox']) svg.setAttribute(key, measured.getAttribute(key)!);
			measured.remove();
			return nodes;
		},
	};
}
