import test from 'node:test';
import assert from 'node:assert/strict';
import { registerMapGestures } from '../src/view/map-gestures';
import { ViewportController } from '../src/view/viewport';
import type { Component } from 'obsidian';

function controller() {
	const viewport = {
		addClass() {}, removeClass() {}, setPointerCapture() {}, releasePointerCapture() {},
		getBoundingClientRect: () => ({ width: 390, height: 500, left: 0, top: 0 }),
	} as unknown as HTMLElement;
	return new ViewportController(viewport, { setCssProps() {}, toggleClass() {} } as unknown as HTMLElement, () => {});
}

function point(pointerId: number, clientX: number, clientY = 100): PointerEvent {
	return { pointerId, clientX, clientY } as PointerEvent;
}

test('map touches stay local while text editing, scrolling tags and tapping buttons keep native defaults', () => {
	const surface = new EventTarget() as HTMLElement;
	const content = new EventTarget() as HTMLElement;
	const handlers = new Map<string, (e: TouchEvent) => void>();
	const owner = {
		registerDomEvent(el: HTMLElement, type: string, cb: (e: TouchEvent) => void, options: AddEventListenerOptions) {
			assert.equal(el, content);
			if (type === 'touchmove') assert.equal(options.passive, false);
			handlers.set(type, cb);
		},
	} as unknown as Component;
	registerMapGestures(owner, content, surface);
	for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
		for (const onMap of [true, false]) {
			const event = new Event(type, { cancelable: true });
			event.composedPath = () => onMap ? [surface, content] : [content];
			handlers.get(type)!(event as TouchEvent);
			assert.equal(event.cancelBubble, true);
			assert.equal(event.defaultPrevented, onMap && type === 'touchmove');
		}
	}
});

test('opening a sheet on pointerup consumes only the matching compatibility click', () => {
	const content = new EventTarget() as HTMLElement;
	const owner = { registerDomEvent: (el: EventTarget, type: string, cb: EventListener, options: AddEventListenerOptions) =>
		el.addEventListener(type, cb, options) } as unknown as Component;
	const handled = registerMapGestures(owner, content, content);
	const release = (type = 'pointerup') => handled({ ...point(2, 180), type, pointerType: 'touch', timeStamp: performance.now() } as PointerEvent);
	const click = (values = {}) => {
		const evt = Object.assign(new Event('click', { cancelable: true }), { detail: 1, clientX: 181, clientY: 100 }, values);
		return content.dispatchEvent(evt);
	};
	release();
	assert.equal(click({ detail: 0 }), true, 'keyboard or programmatic clicks');
	assert.equal(click({ pointerType: 'touch' }), false);
	assert.equal(click(), true, 'one-shot');
	release();
	assert.equal(click(), false, 'plain compatibility mouse event');
	release();
	content.dispatchEvent(new Event('pointerdown'));
	assert.equal(click({ pointerType: 'touch' }), true, 'new tap on the revealed row');
	release();
	assert.equal(click({ pointerType: 'mouse' }), true);
	release();
	assert.equal(click({ clientY: 140 }), true);
	release('pointercancel');
	assert.equal(click(), true);
});

test('overview recovers from pan and zoom on either axis without reacting to touch jitter', () => {
	const v = controller();
	v.fit(520, 400);
	const original = [v.tx, v.ty, v.scale];
	assert.ok(v.isFitted(520, 400));
	v.panBy(2, -1, false);
	assert.ok(v.isFitted(520, 400));
	v.panBy(1200, 600, false);
	assert.equal(v.isFitted(520, 400), false);
	v.zoomAt(50, 130, 2);
	v.fit(520, 400);
	assert.deepEqual([v.tx, v.ty, v.scale], original);
	v.zoomTo(0.4, false);
	assert.equal(v.isFitted(520, 400), false);
	v.fit(520, 400);
	v.zoomTo(1.2, false);
	assert.equal(v.isFitted(520, 400), false);
});

test('the overview control stays quiet near fit and expands only when the map leaves the screen', () => {
	const v = controller();
	v.fit(520, 400);
	v.panBy(9, 0, false);
	assert.equal(v.overviewState(520, 400, 'hidden'), 'hidden');
	v.panBy(10, 0, false);
	assert.equal(v.overviewState(520, 400, 'hidden'), 'icon');
	v.panBy(-12, 0, false);
	assert.equal(v.overviewState(520, 400, 'icon'), 'icon');
	v.tx = 390;
	assert.equal(v.overviewState(520, 400, 'icon'), 'lost');
	v.tx = 375;
	assert.equal(v.overviewState(520, 400, 'lost'), 'lost');
	v.tx = 340;
	assert.equal(v.overviewState(520, 400, 'lost'), 'icon');
	v.ty = -400;
	assert.equal(v.overviewState(520, 400, 'icon'), 'lost');
	v.fit(520, 400);
	assert.equal(v.overviewState(520, 400, 'lost'), 'hidden');
	v.fit(100, 16000);
	v.panBy(40, 0, false);
	assert.equal(v.overviewState(100, 16000, 'lost'), 'icon');
});

test('explicit overview fits very tall and wide maps below the opening zoom floor', () => {
	const v = controller();
	for (const [w, h] of [[500, 8000], [16000, 500]] as const) {
		v.fit(w, h, false, true);
		assert.equal(v.scale, 0.2);
		assert.equal(v.isFitted(w, h), false);
		v.fit(w, h);
		assert.ok(v.isFitted(w, h));
		assert.ok(v.tx > 0 && v.ty > 0 && v.scale < 0.2);
		assert.deepEqual(v.svgToViewport(w / 2, h / 2), { x: 195, y: 250 });
		const scale = v.scale;
		v.zoomBy(1.18, false);
		assert.ok(v.scale > scale && v.scale < 0.2);
		v.zoomBy(0.5, false);
		assert.equal(v.scale, scale);
	}
	v.fit(300, 200);
	v.zoomTo(0.01, false);
	assert.equal(v.scale, 0.2);
});

test('another pointer cannot move or cancel a one-finger pan', () => {
	const v = controller();
	v.startPan(point(1, 15));
	assert.equal(v.movePan(point(2, 90)), false);
	assert.equal(v.endPan(point(2, 90)), false);
	v.movePan(point(1, 100, 120));
	assert.deepEqual([v.tx, v.ty], [85, 20]);
	v.resetPointers();
	assert.equal(v.hasPointers, false);
	assert.equal(v.movePan(point(1, 150)), false);
});

test('pinch returns to a single-finger pan without jumping or dropping the remaining pointer', () => {
	const v = controller();
	v.startPan(point(1, 100));
	v.startPan(point(2, 200));
	v.movePan(point(2, 300));
	assert.equal(v.scale, 2);
	const before = [v.tx, v.ty];
	v.endPan(point(2, 300));
	v.movePan(point(1, 100));
	assert.deepEqual([v.tx, v.ty], before);
	v.movePan(point(1, 128, 112));
	assert.deepEqual([v.tx, v.ty], [before[0]! + 28, before[1]! + 12]);
	v.endPan(point(1, 128, 112));
	assert.equal(v.hasPointers, false);
});

test('device rotation keeps the center point even across a temporarily hidden pane', () => {
	const v = controller();
	v.setSize({ width: 390, height: 500 });
	v.startPan(point(1, 20));
	v.movePan(point(1, 50, 150));
	v.endPan(point(1, 50, 150));
	const center = v.viewportToSvg(195, 250);
	v.setSize({ width: 0, height: 0 }, true);
	v.setSize({ width: 760, height: 200 }, true);
	assert.deepEqual(v.viewportToSvg(380, 100), center);
});

test('a phone opening a one-sided map keeps the central topic at the edge so the branches fill the view', () => {
	const vp = controller();
	vp.showAt(1, 1200, 400, { x: 60, y: 200, width: 100, height: 40 });
	const margin = Math.min(24, 390 * 0.06, 500 * 0.06);
	assert.ok(Math.abs(vp.tx + 10 - margin) < 1e-9, 'root left edge sits on the margin');
	assert.equal(vp.ty, 50);
	assert.equal(vp.scale, 1);

	vp.showAt(1, 800, 400, { x: 400, y: 200, width: 100, height: 40 });
	assert.equal(vp.tx + 400, 195, 'a balanced map stays centred on the root');
});
