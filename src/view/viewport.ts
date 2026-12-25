export type OverviewState = 'hidden' | 'icon' | 'lost';

export interface ViewportState {
	tx: number;
	ty: number;
	scale: number;
}

export class ViewportController {
	private viewportEl: HTMLElement;
	private stageEl: HTMLElement;
	private onChange: (state: ViewportState) => void;

	tx = 0;
	ty = 0;
	scale = 1;
	private minScale = 0.2;
	readonly maxScale = 3.0;

	private panning = false;
	private panStartX = 0;
	private panStartY = 0;
	private panOriginTx = 0;
	private panOriginTy = 0;
	private activePointers = new Map<number, { x: number; y: number }>();
	private pinchStartDist = 0;
	private pinchStartScale = 1;
	private pinchMidSvgX = 0;
	private pinchMidSvgY = 0;
	private size: Pick<DOMRect, 'width' | 'height'> | null = null;
	private animateTimer: number | null = null;
	private overview = false;

	get isOverview(): boolean {
		return this.overview;
	}

	get viewportSize(): Pick<DOMRect, 'width' | 'height'> {
		return this.size ?? this.viewportEl.getBoundingClientRect();
	}

	constructor(viewportEl: HTMLElement, stageEl: HTMLElement, onChange: (state: ViewportState) => void) {
		this.viewportEl = viewportEl;
		this.stageEl = stageEl;
		this.onChange = onChange;
	}

	apply(animate = false): void {
		if (animate) {
			this.stageEl.addClass('sm-animating');
			if (this.animateTimer !== null) window.clearTimeout(this.animateTimer);
			this.animateTimer = window.setTimeout(() => {
				this.stageEl.removeClass('sm-animating');
				this.animateTimer = null;
			}, 220);
		} else if (this.animateTimer !== null) {
			window.clearTimeout(this.animateTimer);
			this.animateTimer = null;
			this.stageEl.removeClass('sm-animating');
		}
		// A small dead band prevents flicker around the overview threshold during a pinch.
		const overview = this.scale < (this.overview ? 0.48 : 0.4);
		if (overview !== this.overview) {
			this.overview = overview;
			this.stageEl.toggleClass('sm-overview', overview);
		}
		this.stageEl.setCssProps({
			'--sm-tx': `${this.tx}px`,
			'--sm-ty': `${this.ty}px`,
			'--sm-scale': `${this.scale}`,
		});
		this.onChange({ tx: this.tx, ty: this.ty, scale: this.scale });
	}

	private fitScale(rect: Pick<DOMRect, 'width' | 'height'>, width: number, height: number): number {
		const margin = Math.min(48, rect.width * 0.06, rect.height * 0.08);
		return Math.min((rect.width - margin * 2) / width, (rect.height - margin * 2) / height, 1.12);
	}

	/** Use cached dimensions during gestures. Small finger movements should not flash the button. */
	isFitted(width: number, height: number, tolerance = 8): boolean {
		const rect = this.size;
		if (!rect || width <= 0 || height <= 0) return false;
		const delta = Math.abs(this.scale - this.fitScale(rect, width, height));
		return delta * Math.max(width, height) <= tolerance &&
			Math.abs(this.tx + (width * this.scale - rect.width) / 2) <= tolerance &&
			Math.abs(this.ty + (height * this.scale - rect.height) / 2) <= tolerance;
	}

	/** Separate entry and exit thresholds keep the control steady while pinching near full extent. */
	overviewState(width: number, height: number, previous: OverviewState): OverviewState {
		const rect = this.size;
		if (!rect || this.isFitted(width, height, previous === 'hidden' ? 12 : 4)) return 'hidden';
		// Use the trailing edges, so a very thin map in the middle of the screen still counts as visible.
		const edgeX = Math.min(rect.width - this.tx, this.tx + width * this.scale);
		const edgeY = Math.min(rect.height - this.ty, this.ty + height * this.scale);
		return Math.min(edgeX, edgeY) <= (previous === 'lost' ? 24 : 8) ? 'lost' : 'icon';
	}

	fit(svgWidth: number, svgHeight: number, animate = false, initial = false): void {
		const rect = this.viewportEl.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0 || svgWidth <= 0 || svgHeight <= 0) return;
		this.setSize(rect);
		const scale = this.fitScale(rect, svgWidth, svgHeight);
		// Keep the normal opening floor. An explicit overview may need to go below 20%.
		this.minScale = initial ? 0.2 : Math.min(0.2, scale);
		this.scale = this.clampScale(scale);
		this.tx = (rect.width - svgWidth * this.scale) / 2;
		this.ty = (rect.height - svgHeight * this.scale) / 2;
		this.apply(animate);
	}

	centerOn(svgX: number, svgY: number, animate = true): void {
		const rect = this.viewportEl.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return;
		// The header or keyboard may have resized the pane before the observer runs.
		this.setSize(rect);
		this.tx = rect.width / 2 - svgX * this.scale;
		this.ty = rect.height / 2 - svgY * this.scale;
		this.apply(animate);
	}

	/**
	 * Zooms to `scale` and centres as much of the map as fits, while keeping the focus box
	 * fully on screen. A one-sided map then fills the view instead of leaving half of it empty.
	 */
	showAt(
		scale: number,
		svgWidth: number,
		svgHeight: number,
		focus: { x: number; y: number; width: number; height: number },
		animate = false,
	): void {
		const rect = this.viewportEl.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return;
		const s = this.clampScale(scale);
		const margin = Math.min(24, rect.width * 0.06, rect.height * 0.06);
		const place = (view: number, extent: number, center: number, size: number) => {
			const centred = (view - extent * s) / 2;
			const lo = margin - (center - size / 2) * s;
			const hi = view - margin - (center + size / 2) * s;
			return hi >= lo ? Math.min(Math.max(centred, lo), hi) : lo;
		};
		this.scale = s;
		this.tx = place(rect.width, svgWidth, focus.x, focus.width);
		this.ty = place(rect.height, svgHeight, focus.y, focus.height);
		this.apply(animate);
	}

	/** Keep the edited topic in view as the keyboard and input area resize the canvas. */
	keepEditingTopicVisible(svgX: number, svgY: number, width: number, height: number): void {
		const rect = this.size ?? this.viewportEl.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return;
		const current = this.svgToViewport(svgX, svgY);
		const place = (position: number, size: number, extent: number) => {
			const margin = Math.min(size / 2, Math.max(size * 0.2, extent * this.scale / 2 + 20));
			return Math.max(margin, Math.min(size - margin, position));
		};
		const x = place(current.x, rect.width, width), y = place(current.y, rect.height, height);
		if (x !== current.x || y !== current.y) this.panBy(x - current.x, y - current.y, false);
	}

	get hasPointers(): boolean {
		return this.activePointers.size > 0;
	}

	/** Seeds an already-pressed touch pointer so a 2nd finger immediately initiates pinch zoom. */
	handoffPinch(firstId: number, firstX: number, firstY: number, secondEvt: PointerEvent): void {
		this.panning = false;
		this.viewportEl.removeClass('sm-panning');
		this.activePointers.clear();
		this.activePointers.set(firstId, { x: firstX, y: firstY });
		this.activePointers.set(secondEvt.pointerId, { x: secondEvt.clientX, y: secondEvt.clientY });
		this.beginPinch();
	}

	setSize(size: Pick<DOMRect, 'width' | 'height'>, keepCenter = false): void {
		if (size.width <= 0 || size.height <= 0) return;
		const previous = this.size;
		this.size = size;
		if (!previous || !keepCenter || (size.width === previous.width && size.height === previous.height)) return;
		// Preserve the same point in the map when rotating the device or resizing a split.
		this.tx += (size.width - previous.width) / 2;
		this.ty += (size.height - previous.height) / 2;
		this.apply(false);
	}

	ensureVisible(svgX: number, svgY: number, width: number, height: number, animate = true): void {
		// Reading layout after each SVG mutation forces a synchronous reflow of the entire map.
		const rect = this.size ?? this.viewportEl.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return;
		const pad = Math.min(72, rect.width / 4, rect.height / 4);
		const left = this.tx + (svgX - width / 2) * this.scale;
		const right = this.tx + (svgX + width / 2) * this.scale;
		const top = this.ty + (svgY - height / 2) * this.scale;
		const bottom = this.ty + (svgY + height / 2) * this.scale;

		let dx = 0;
		let dy = 0;
		if (left < pad) dx = pad - left;
		else if (right > rect.width - pad) dx = rect.width - pad - right;
		if (top < pad) dy = pad - top;
		else if (bottom > rect.height - pad) dy = rect.height - pad - bottom;

		if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
			this.tx += dx;
			this.ty += dy;
			this.apply(animate);
		}
	}

	panBy(dx: number, dy: number, animate = true): void {
		this.tx += dx;
		this.ty += dy;
		this.apply(animate);
	}

	finishAnimation(): void {
		if (this.animateTimer !== null) this.apply(false);
	}

	zoomBy(factor: number, animate = true): void {
		const rect = this.viewportEl.getBoundingClientRect();
		this.zoomAt(rect.width / 2, rect.height / 2, this.scale * factor, animate);
	}

	zoomTo(targetScale: number, animate = true): void {
		const rect = this.viewportEl.getBoundingClientRect();
		this.zoomAt(rect.width / 2, rect.height / 2, targetScale, animate);
	}

	zoomAt(localX: number, localY: number, targetScale: number, animate = false): void {
		const next = this.clampScale(targetScale);
		if (Math.abs(next - this.scale) < this.scale * 0.0001) return;
		const svgX = (localX - this.tx) / this.scale;
		const svgY = (localY - this.ty) / this.scale;
		this.scale = next;
		this.tx = localX - svgX * this.scale;
		this.ty = localY - svgY * this.scale;
		this.apply(animate);
	}

	/** Converts an SVG point into coordinates relative to `viewportEl`. */
	svgToViewport(svgX: number, svgY: number): { x: number; y: number } {
		return {
			x: this.tx + svgX * this.scale,
			y: this.ty + svgY * this.scale,
		};
	}

	/** Converts viewport-local coordinates into SVG coordinates. */
	viewportToSvg(localX: number, localY: number): { x: number; y: number } {
		return {
			x: (localX - this.tx) / this.scale,
			y: (localY - this.ty) / this.scale,
		};
	}

	/** A new gesture starts at the visible transform, even halfway through a return animation. */
	private interruptAnimation(): void {
		if (this.animateTimer === null) return;
		const transform = this.stageEl.win.getComputedStyle(this.stageEl).transform;
		if (transform !== 'none') {
			const matrix = new DOMMatrixReadOnly(transform);
			this.tx = matrix.m41;
			this.ty = matrix.m42;
			this.scale = matrix.a;
		}
		this.apply(false);
	}

	handleWheel(evt: WheelEvent): void {
		evt.preventDefault();
		this.interruptAnimation();
		const rect = this.viewportEl.getBoundingClientRect();
		const localX = evt.clientX - rect.left;
		const localY = evt.clientY - rect.top;

		if (evt.ctrlKey || evt.metaKey) {
			// Pinch-to-zoom on trackpad or Ctrl/Cmd + wheel.
			const intensity = evt.deltaMode === 1 ? 0.08 : 0.008;
			const factor = Math.exp(-evt.deltaY * intensity);
			this.zoomAt(localX, localY, this.scale * factor, false);
		} else {
			// Smooth two-finger pan.
			const mult = evt.deltaMode === 1 ? 24 : 1;
			this.tx -= evt.deltaX * mult;
			this.ty -= evt.deltaY * mult;
			this.apply(false);
		}
	}

	startPan(evt: PointerEvent, x = evt.clientX, y = evt.clientY): void {
		if (this.activePointers.size >= 2) return;
		this.interruptAnimation();
		this.activePointers.set(evt.pointerId, { x: evt.clientX, y: evt.clientY });

		if (this.activePointers.size === 2) {
			this.panning = false;
			this.beginPinch();
			return;
		}

		this.panning = true;
		this.panStartX = x;
		this.panStartY = y;
		this.panOriginTx = this.tx;
		this.panOriginTy = this.ty;
		this.viewportEl.addClass('sm-panning');
		try {
			this.viewportEl.setPointerCapture(evt.pointerId);
		} catch {
			// Ignore synthetic pointer events.
		}
	}

	movePan(evt: PointerEvent): boolean {
		if (!this.activePointers.has(evt.pointerId)) return false;
		this.activePointers.set(evt.pointerId, { x: evt.clientX, y: evt.clientY });

		if (this.activePointers.size === 2 && this.pinchStartDist > 0) {
			const pts = Array.from(this.activePointers.values());
			const a = pts[0];
			const b = pts[1];
			if (a && b) {
				const dist = Math.hypot(b.x - a.x, b.y - a.y);
				const rect = this.viewportEl.getBoundingClientRect();
				const midX = (a.x + b.x) / 2 - rect.left;
				const midY = (a.y + b.y) / 2 - rect.top;
				this.scale = this.clampScale(this.pinchStartScale * (dist / this.pinchStartDist));
				this.tx = midX - this.pinchMidSvgX * this.scale;
				this.ty = midY - this.pinchMidSvgY * this.scale;
				this.apply(false);
				return true;
			}
		}

		if (!this.panning) return false;
		this.tx = this.panOriginTx + (evt.clientX - this.panStartX);
		this.ty = this.panOriginTy + (evt.clientY - this.panStartY);
		this.apply(false);
		return true;
	}

	endPan(evt: PointerEvent): boolean {
		if (!this.activePointers.delete(evt.pointerId)) return false;
		this.pinchStartDist = 0;
		const remaining = this.activePointers.values().next().value;
		if (remaining) {
			// Continue dragging from the current transform when one finger leaves a pinch.
			this.panStartX = remaining.x;
			this.panStartY = remaining.y;
			this.panOriginTx = this.tx;
			this.panOriginTy = this.ty;
			this.panning = true;
			this.viewportEl.addClass('sm-panning');
		} else {
			this.panning = false;
			this.viewportEl.removeClass('sm-panning');
		}
		try {
			this.viewportEl.releasePointerCapture(evt.pointerId);
		} catch {
			// Ignore if not captured.
		}
		return true;
	}

	private beginPinch(): void {
		this.interruptAnimation();
		const pts = Array.from(this.activePointers.values());
		const a = pts[0];
		const b = pts[1];
		if (!a || !b) return;
		this.pinchStartDist = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
		this.pinchStartScale = this.scale;
		const rect = this.viewportEl.getBoundingClientRect();
		const midX = (a.x + b.x) / 2 - rect.left;
		const midY = (a.y + b.y) / 2 - rect.top;
		const svg = this.viewportToSvg(midX, midY);
		this.pinchMidSvgX = svg.x;
		this.pinchMidSvgY = svg.y;
	}

	private clampScale(s: number): number {
		return Math.min(this.maxScale, Math.max(this.minScale, s));
	}

	resetPointers(): void {
		this.activePointers.clear();
		this.pinchStartDist = 0;
		this.panning = false;
		this.viewportEl.removeClass('sm-panning');
	}

	destroy(): void {
		this.resetPointers();
		if (this.animateTimer !== null) {
			window.clearTimeout(this.animateTimer);
			this.animateTimer = null;
		}
	}
}
