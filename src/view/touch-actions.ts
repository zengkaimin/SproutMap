import type { RenderedMap } from '../render/pele-renderer';
import type { ViewportController } from './viewport';

export const TAP_SLOP = 8;
export const DRAG_DELAY = 180;
const CONTROL = '[data-action="cross-links"], [data-action="cross-line"], [data-action="add-child"], [data-action="toggle-collapse"], [data-action="edit-note"], ' +
	'[data-action="highlight-tag"], [data-action="preview-image"], svg.pele-icon[data-icon="image"], svg.pele-icon[data-icon^="task-"]';

export function touchIntent(distance: number, elapsed: number, movable: boolean): 'wait' | 'pan' | 'drag' {
	if (distance < TAP_SLOP) return 'wait';
	if (!movable || elapsed < DRAG_DELAY) return 'pan';
	return distance >= 14 ? 'drag' : 'wait';
}

/** Keep the exact control under the finger. Only grow into free space, never across another label. */
export function touchTarget(view: HTMLElement, map: RenderedMap | null, viewport: ViewportController,
	raw: Element, x: number, y: number): Element {
	const hit = view.ownerDocument.elementFromPoint(x, y);
	const target = hit && view.contains(hit) ? hit : raw;
	if (!map || !target.closest('.sprout-map-surface')) return target;
	const group = target.closest('g.pele-node');
	// The editor replaces its SVG topic. Hidden controls still have non-zero client rects.
	if (group?.classList.contains('sm-editing')) return view;
	const exact = target.closest(CONTROL);
	// At overview scale tiny icons select their topic. The action bar remains full size.
	const overview = viewport.isOverview;
	if (overview && group && exact) return group;
	if (exact || overview || target.closest('text, .sm-preview, .sm-inline')) return target;

	const bounds = view.getBoundingClientRect();
	const local = viewport.viewportToSvg(x - bounds.left, y - bounds.top);
	let best = target;
	let nearest = Infinity;
	// Use existing geometry to avoid a DOM measurement for every topic on a large map.
	for (const node of map.nodes.values()) {
		if (group && group !== node.el) continue;
		if (Math.abs(local.x - node.svgX) > node.width / 2 + 90 / viewport.scale ||
			Math.abs(local.y - node.svgY) > node.height / 2 + 90 / viewport.scale) continue;
		if (node.el.classList.contains('sm-editing')) continue;
		for (const control of Array.from(node.el.querySelectorAll(CONTROL))) {
			if (control.matches('.sm-is-expanded') && !node.el.classList.contains('sm-selected')) continue;
			const box = (control.querySelector('.sm-hit-area') ?? control).getBoundingClientRect();
			if (!box.width || !box.height) continue;
			const dx = x - box.left - box.width / 2, dy = y - box.top - box.height / 2;
			if (Math.abs(dx) > Math.max(22, box.width / 2) || Math.abs(dy) > Math.max(22, box.height / 2)) continue;
			const distance = Math.hypot(dx, dy);
			if (distance < nearest) {
				nearest = distance;
				best = control;
			}
		}
	}
	return best;
}

/** A pending tap owns no document changes. A pan, another pointer or cancellation can take over. */
export class TouchAction {
	private timer?: number;
	private held = false;
	readonly x: number;
	readonly y: number;
	readonly id: number;
	lastX: number;
	lastY: number;
	constructor(private win: Window, event: PointerEvent, private control: Element,
		private run: () => void, hold?: () => void) {
		this.lastX = this.x = event.clientX;
		this.lastY = this.y = event.clientY;
		this.id = event.pointerId;
		control.classList.add('sm-touch-pressed');
		if (hold) this.timer = win.setTimeout(() => {
			this.held = true;
			if (control.isConnected) hold();
		}, 500);
	}

	moved(event: PointerEvent): boolean {
		this.lastX = event.clientX;
		this.lastY = event.clientY;
		return Math.hypot(this.lastX - this.x, this.lastY - this.y) >= TAP_SLOP;
	}

	finish(event?: PointerEvent): void {
		this.win.clearTimeout(this.timer);
		this.control.classList.remove('sm-touch-pressed');
		if (event?.type === 'pointerup' && !this.held && !this.moved(event) && this.control.isConnected) this.run();
	}
}
