import { SuggestModal, type App } from 'obsidian';
import { t } from '../i18n';
import { displayText } from '../model/inline';
import { headingLevel } from '../model/sections';
import { pathTo } from '../model/tree';
import type { MapDoc, MapNode } from '../model/types';
import type { ViewportController } from './viewport';

/** Match insertBranch's heading constraints without modifying any source markers. */
export function moveTargets(doc: MapDoc, source: string): Map<string, MapNode> {
	const targets = new Map<string, MapNode>();
	const chain = pathTo(doc.root, source);
	const node = chain?.pop();
	if (!node || !chain?.length) return targets;
	const current = chain[chain.length - 1];
	function headingDepth(n: MapNode): number {
		if (!headingLevel(n)) return 0;
		return 1 + n.children.reduce((depth, child) => Math.max(depth, headingDepth(child)), 0);
	}
	const depth = headingDepth(node);
	function visit(n: MapNode) {
		if (n.id === source) return;
		const level = headingLevel(n);
		const acceptsHeading = (level || (n === doc.root && doc.mode === 'file')) && level + depth <= 6;
		if (n !== current && (!depth || acceptsHeading)) targets.set(n.id, n);
		n.children.forEach(visit);
	}
	visit(doc.root);
	return targets;
}

export function chooseDestination(app: App, doc: MapDoc, title: string, targets: Map<string, MapNode>,
	choose: (id: string) => void, closed?: () => void, placeholder = t('moveDestination')): SuggestModal<string> {
	const paths = new Map<string, string>();
	const duplicates = new Map<string, string[]>();
	function visit(node: MapNode, prefix: string) {
		const name = node === doc.root && doc.mode === 'file' ? title : displayText(node.text, doc.references) || t('topicPlaceholder');
		const path = prefix ? `${prefix} › ${name}` : name;
		if (targets.has(node.id)) {
			paths.set(node.id, path);
			const ids = duplicates.get(path) ?? [];
			ids.push(node.id);
			duplicates.set(path, ids);
		}
		for (const child of node.children) visit(child, path);
	}
	visit(doc.root, '');
	for (const [path, ids] of duplicates) {
		if (ids.length > 1) ids.forEach((id, i) => paths.set(id, path + ' (' + (i + 1) + ')'));
	}
	class Destinations extends SuggestModal<string> {
		getSuggestions(query: string): string[] {
			const term = query.trim().toLowerCase();
			return [...paths.keys()].filter(id => paths.get(id)!.toLowerCase().includes(term));
		}
		renderSuggestion(id: string, el: HTMLElement): void {
			el.setText(paths.get(id)!);
		}
		onChooseSuggestion(id: string): void { choose(id); }
		onClose(): void {
			super.onClose();
			closed?.();
		}
	}
	const modal = new Destinations(app);
	modal.setPlaceholder(placeholder);
	modal.open();
	return modal;
}

/** Pixels per second. Stop at the extent of the map, leaving room to reach the outer topics. */
export function edgeVelocity(point: number, size: number, offset: number, extent: number): number {
	const band = Math.min(60, size / 4);
	if (band <= 0 || point < 0 || point > size) return 0;
	// Keep a still finger near the inner edge eligible for hover expansion.
	const speed = 480 * Math.max(0, 1 - Math.min(point, size - point) / band) ** 2;
	if (speed < 12) return 0;
	if (point < band && offset < band) return speed;
	if (point > size - band && offset + extent > size - band) return -speed;
	return 0;
}

/** Track a stationary finger as the map scrolls underneath it. No document edits during hover. */
export class BranchDrag {
	private frame?: number;
	private timer?: number;
	private previousTime = 0;
	private x = 0;
	private y = 0;
	private hovering: string | null = null;
	private shift = { x: 0, y: 0 };
	readonly opened = new Set<string>();

	constructor(private host: HTMLElement, private view: ViewportController,
		private size: () => { width: number; height: number } | null,
		private update: (x: number, y: number) => string | null,
		private folded: (id: string) => boolean, private expand: (id: string) => void) {}

	move(x: number, y: number): void {
		this.x = x;
		this.y = y;
		this.tick();
	}

	private tick(time?: number): void {
		const rect = this.host.getBoundingClientRect();
		const map = this.size();
		if (!map || !rect.width || !rect.height) return this.stop();
		const x = this.x - rect.left, y = this.y - rect.top;
		const inside = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height;
		const dx = inside && edgeVelocity(x, rect.width, this.view.tx, map.width * this.view.scale);
		const dy = inside && edgeVelocity(y, rect.height, this.view.ty, map.height * this.view.scale);
		if (dx || dy) {
			if (time !== undefined) {
				const dt = Math.min(32, time - this.previousTime) / 1000;
				this.view.panBy((dx || 0) * dt, (dy || 0) * dt, false);
				this.previousTime = time;
			}
			if (this.frame === undefined) this.frame = this.host.win.requestAnimationFrame(now => {
				this.frame = undefined;
				this.tick(now);
			});
		}
		const hit = this.update(this.x, this.y);
		const hover = !dx && !dy && hit && this.folded(hit) ? hit : null;
		if (hover === this.hovering) return;
		this.host.win.clearTimeout(this.timer);
		this.hovering = hover;
		if (hover) this.timer = this.host.win.setTimeout(() => {
			if (this.update(this.x, this.y) !== hover || !this.folded(hover)) return;
			this.opened.add(hover);
			const { tx, ty } = this.view;
			this.expand(hover);
			this.shift.x += this.view.tx - tx;
			this.shift.y += this.view.ty - ty;
			this.tick();
		}, 600);
	}

	/** Undo only the viewport adjustments made by temporary unfolding, keeping edge panning. */
	restorePosition(): void {
		this.view.panBy(-this.shift.x, -this.shift.y, false);
	}

	stop(): void {
		if (this.frame !== undefined) this.host.win.cancelAnimationFrame(this.frame);
		this.host.win.clearTimeout(this.timer);
		this.frame = this.timer = undefined;
		this.hovering = null;
	}
}
