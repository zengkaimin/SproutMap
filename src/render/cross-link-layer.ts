import type { CrossLinks } from '../model/cross-links';
import type { CrossLinkMode, LayoutId } from '../settings';
import type { NodeLayout, RenderedMap } from './pele-renderer';
import { assignLanes, LinkRouter } from './cross-link-paths';

const NS = 'http://www.w3.org/2000/svg';
interface Edge {
	a: NodeLayout;
	b: NodeLayout;
	lane: number;
	d?: string;
	el?: SVGPathElement;
	hit?: SVGPathElement;
}

function rect(x: number, y: number, width: number, height: number) {
	return 'M' + x + ',' + y + 'h' + width + 'v' + height + 'h-' + width + 'Z';
}

/** The tree is already positioned. Only visible, distinct pairs can produce artwork. */
export class CrossLinkLayer {
	readonly exportWidth: number;
	private readonly edges: Edge[] = [];
	private readonly byId = new Map<string, Edge[]>();
	private readonly group: SVGGElement;
	private readonly router: LinkRouter;
	private active: Edge[] = [];
	private current?: string | null;

	constructor(map: RenderedMap, graph: CrossLinks, layout: LayoutId, private mode: CrossLinkMode, uid: string) {
		const { svg, nodes } = map;
		const doc = svg.ownerDocument;
		this.exportWidth = map.width;
		this.group = doc.createElementNS(NS, 'g');
		this.group.setAttribute('class', 'sm-cross-links');
		this.group.setAttribute('aria-hidden', 'true');
		this.router = new LinkRouter(layout, nodes.values(), map.width, map.height);
		for (const { from, to } of graph.links) {
			const a = nodes.get(from), b = nodes.get(to);
			if (!a || !b || (from > to && graph.neighbours.get(from)?.get(to)?.incoming)) continue;
			const edge = { a, b, lane: 0 };
			this.edges.push(edge);
			for (const id of [from, to]) {
				const list = this.byId.get(id) ?? [];
				list.push(edge);
				this.byId.set(id, list);
			}
		}
		if (!this.edges.length) return;

		if (layout === 'compact') {
			const slots = assignLanes(this.edges.map(({ a, b }) => ({
				low: Math.min(a.svgY, b.svgY), high: Math.max(a.svgY, b.svgY),
			})));
			for (const [i, edge] of this.edges.entries()) {
				edge.lane = slots[i]!;
				this.exportWidth = Math.max(this.exportWidth, this.router.rail + edge.lane * 10 + 16);
			}
			if (mode !== 'hidden' && map.width !== this.exportWidth) {
				this.group.setAttribute('data-tree-width', String(map.width));
				map.width = this.exportWidth;
				svg.setAttribute('width', String(map.width));
				svg.setAttribute('viewBox', '0 0 ' + map.width + ' ' + map.height);
			}
		} else {
			// Clip out the actual node rectangles. Organic leaves are transparent so
			// drawing behind the nodes alone would still strike through the text.
			const clip = doc.createElementNS(NS, 'clipPath');
			clip.id = uid + '-cross-clip';
			const path = doc.createElementNS(NS, 'path');
			path.setAttribute('clip-rule', 'evenodd');
			let d = rect(0, 0, map.width, map.height);
			for (const n of nodes.values()) d += rect(n.svgX - n.width / 2, n.svgY - n.height / 2, n.width, n.height);
			path.setAttribute('d', d);
			clip.appendChild(path);
			this.group.appendChild(clip);
			this.group.setAttribute('clip-path', 'url(#' + clip.id + ')');
		}
		if (mode === 'hidden') return;
		svg.prepend(this.group);
		if (mode === 'all') for (const edge of this.edges) edge.el = this.draw(this.group, edge);
	}

	get visibleCount(): number { return this.edges.length; }

	private draw(group: SVGGElement, edge: Edge) {
		edge.d ??= this.router.path(edge.a, edge.b, edge.lane);
		const path = group.ownerDocument.createElementNS(NS, 'path');
		path.setAttribute('class', 'sm-cross-line');
		path.setAttribute('d', edge.d);
		if (group === this.group) {
			// Keep the thin painted dashes legible. A continuous hit area also catches
			// taps between dashes, and is never included in a standalone image.
			const hit = edge.hit ??= group.ownerDocument.createElementNS(NS, 'path');
			hit.setAttribute('d', edge.d);
			hit.setAttribute('data-action', 'cross-line');
			hit.setAttribute('data-from', edge.a.id);
			hit.setAttribute('data-to', edge.b.id);
			group.appendChild(hit);
		}
		group.appendChild(path);
		return path;
	}

	/** Selection/hover work is proportional to the two topics' degrees. Never replace the SVG. */
	show(id: string | null, only?: string): void {
		if (this.mode === 'hidden') return;
		const key = only ? id + '/' + only : id;
		if (this.current === key) return;
		this.current = key;
		for (const edge of this.active) {
			edge.a.el.classList.remove('sm-cross-related');
			edge.b.el.classList.remove('sm-cross-related');
			if (this.mode === 'smart') {
				edge.el?.remove();
				edge.hit?.remove();
			}
			else edge.el?.classList.remove('is-active');
		}
		this.active = id ? this.byId.get(id) ?? [] : [];
		if (only) this.active = this.active.filter(e => e.a.id === only || e.b.id === only);
		this.group.classList.toggle('has-active', this.active.length > 0);
		for (const edge of this.active) {
			if (this.mode === 'smart') edge.el = this.draw(this.group, edge);
			// Lift the inspected path and its hit area together above shared outline lanes.
			else if (only && edge.el && edge.hit) this.group.append(edge.hit, edge.el);
			edge.el?.classList.add('is-active');
			edge.a.el.classList.add('sm-cross-related');
			edge.b.el.classList.add('sm-cross-related');
		}
	}

	/** Never capture a transient hover, an off-screen title, an anchor or a clickable control. */
	exportInto(svg: SVGSVGElement): void {
		if (!this.edges.length) return;
		const group = this.group.cloneNode(false) as SVGGElement;
		group.classList.remove('has-active');
		group.removeAttribute('data-tree-width');
		const clip = this.group.querySelector('clipPath');
		if (clip) group.appendChild(clip.cloneNode(true));
		for (const edge of this.edges) this.draw(group, edge);
		svg.prepend(group);
	}
}
