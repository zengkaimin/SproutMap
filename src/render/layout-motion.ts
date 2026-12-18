import type { RenderedMap } from './pele-renderer';

const TIMING = { duration: 190, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };
const translate = (x: number, y: number) => `translate(${x}px, ${y}px)`;

/** Use the old screen position in the new root's coordinates, after viewport anchoring. */
export function layoutDelta(before: RenderedMap, after: RenderedMap, anchor: string | null) {
	const a = anchor ? before.nodes.get(anchor) : undefined;
	const b = anchor ? after.nodes.get(anchor) : undefined;
	return a && b ? { x: b.x - a.x, y: b.y - a.y } : {
		x: before.rootOffsetX - after.rootOffsetX,
		y: before.rootOffsetY - after.rootOffsetY,
	};
}

/** Only animate presentation. SVG attributes, hit-test data and exports already have final geometry. */
export function animateLayout(before: RenderedMap, after: RenderedMap, anchor: string | null): Animation[] {
	const win = after.svg.ownerDocument.defaultView;
	if (!win || after.svg.ownerDocument.hidden || Math.max(before.nodes.size, after.nodes.size) > 300 ||
		!after.svg.animate || win.matchMedia('(prefers-reduced-motion: reduce)').matches) return [];
	const offset = layoutDelta(before, after, anchor);
	const animations: Animation[] = [];
	const fade = (el: SVGElement) => animations.push(el.animate([{ opacity: 0 }, {}], TIMING));
	for (const node of after.nodes.values()) {
		const old = before.nodes.get(node.id);
		const edge = node.edge;
		if (!old) {
			fade(node.el);
			if (edge) fade(edge);
			continue;
		}
		const x = old.x + offset.x, y = old.y + offset.y;
		if (Math.abs(x - node.x) > 0.01 || Math.abs(y - node.y) > 0.01) {
			animations.push(node.el.animate([
				{ transform: translate(x, y) }, { transform: translate(node.x, node.y) },
			], TIMING));
		}
		if (!edge || !old.edge) continue;
		const from = old.edge.getAttribute('d'), to = edge.getAttribute('d');
		if (!from || !to || (from === to && !offset.x && !offset.y)) continue;
		// Elbows can become straight lines. CSS path interpolation needs matching commands.
		if (from.replace(/[^a-z]/gi, '') !== to.replace(/[^a-z]/gi, '') || !win.CSS.supports('d', 'path("M0,0L1,1")')) {
			fade(edge);
			continue;
		}
		animations.push(edge.animate([
			{ d: `path("${from}")`, transform: translate(offset.x, offset.y) },
			{ d: `path("${to}")`, transform: translate(0, 0) },
		], TIMING));
	}
	return animations;
}
