import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobileItems, type MobileContext } from '../src/view/mobile-actions';
import { TouchAction, touchIntent, touchTarget } from '../src/view/touch-actions';
import { ViewportController } from '../src/view/viewport';
import type { RenderedMap } from '../src/render/pele-renderer';

const context: MobileContext = { id: '1', root: false, virtual: false, task: null, fold: null, branch: false };

test('file titles have no task, note, duplicate sibling or delete action', () => {
	const root = { ...context, root: true, virtual: true };
	assert.deepEqual(mobileItems(root).map(([action]) => action), ['edit', 'child', 'more']);
	assert.deepEqual(mobileItems({ ...root, fold: 'expand' })[2], ['expand', 'mobileExpand']);
	assert.deepEqual(mobileItems({ ...root, fold: 'collapse' })[2], ['collapse', 'mobileFold']);
	assert.deepEqual(mobileItems({ ...root, virtual: false }).map(([action]) => action), ['edit', 'child', 'task', 'note', 'more']);
});

test('task labels describe the next operation and branches keep deletion in the menu', () => {
	for (const [task, label] of [[null, 'mobileTask'], [' ', 'mobileComplete'], ['X', 'mobileReopen']] as const) {
		assert.deepEqual(mobileItems({ ...context, task })[3], ['task', label]);
	}
	assert.equal(mobileItems(context).some(([action]) => action === 'remove'), true);
	assert.equal(mobileItems({ ...context, branch: true }).some(([action]) => action === 'remove'), false);
});

test('quick swipes pan even on a selected topic, deliberate movement after a pause drags', () => {
	assert.equal(touchIntent(7, 250, true), 'wait');
	assert.equal(touchIntent(8, 80, true), 'pan');
	assert.equal(touchIntent(26, 110, true), 'pan');
	assert.equal(touchIntent(13, 240, true), 'wait');
	assert.equal(touchIntent(14, 240, true), 'drag');
	assert.equal(touchIntent(20, 240, false), 'pan');
});

const event = (type: string, clientX = 10) => ({ type, pointerId: 7, clientX, clientY: 20 }) as PointerEvent;

function press() {
	const control = { isConnected: true, classList: new Set<string>() };
	let runs = 0, holds = 0;
	let hold: (() => void) | undefined;
	const win = { setTimeout: (fn: () => void) => { hold = fn; return 1; }, clearTimeout: () => { hold = undefined; } };
	const tap = new TouchAction(win as unknown as Window, event('pointerdown'), {
		get isConnected() { return control.isConnected; },
		classList: { add: (s: string) => control.classList.add(s), remove: (s: string) => control.classList.delete(s) },
	} as unknown as Element, () => runs++, () => holds++);
	return { control, tap, hold: () => hold?.(), state: () => [runs, holds, control.classList.size] };
}

test('control presses commit only on release and never after a pan, cancellation or detachment', () => {
	for (const end of [event('pointercancel'), event('lostpointercapture'), event('pointermove', 21), event('pointerup', 18), undefined]) {
		const p = press();
		assert.deepEqual(p.state(), [0, 0, 1]);
		p.tap.finish(end);
		p.hold();
		assert.deepEqual(p.state(), [0, 0, 0]);
	}
	const p = press();
	p.control.isConnected = false;
	p.tap.finish(event('pointerup'));
	assert.deepEqual(p.state(), [0, 0, 0]);
});

test('pinch handoff uses the last touch coordinates while taps still measure from the start', () => {
	const p = press();
	assert.equal(p.tap.moved(event('pointermove', 17)), false);
	assert.deepEqual([p.tap.lastX, p.tap.lastY, p.tap.x], [17, 20, 10]);
	p.tap.finish(event('pointerup', 17));
	assert.deepEqual(p.state(), [1, 0, 0]);
	const long = press();
	long.hold();
	long.tap.finish(event('pointerup'));
	assert.deepEqual(long.state(), [0, 1, 0]);
});

test('touch padding picks the nearer control, leaves text alone and prioritizes selection at overview scale', () => {
	const button = (x: number) => ({ matches: () => false, querySelector: () => null,
		getBoundingClientRect: () => ({ left: x - 5, top: 5, width: 10, height: 10 }) });
	const fold = button(10), add = button(30);
	let editing = false;
	const group = { querySelectorAll: () => [fold, add], classList: { contains: () => editing } };
	const map = { nodes: new Map([['a', { el: group, svgX: 10, svgY: 10, width: 50, height: 40 }]]) } as unknown as RenderedMap;
	const stage = { setCssProps() {}, toggleClass() {} } as unknown as HTMLElement;
	const viewport = new ViewportController({} as HTMLElement, stage, () => {});
	const view = { ownerDocument: { elementFromPoint: () => null }, getBoundingClientRect: () => ({ left: 0, top: 0 }) } as unknown as HTMLElement;
	const bg = { closest: (sel: string) => sel === '.sprout-map-surface' ? group : null } as unknown as Element;
	assert.equal(touchTarget(view, map, viewport, bg, 18, 29), fold);
	assert.equal(touchTarget(view, map, viewport, bg, 22, 29), add);
	assert.equal(touchTarget(view, map, viewport, bg, 53, 10), bg);
	const text = { closest: (sel: string) => sel.startsWith('[') ? null : group } as unknown as Element;
	assert.equal(touchTarget(view, map, viewport, text, 18, 10), text);
	viewport.scale = 0.3;
	viewport.apply();
	const hit = { closest: (sel: string) => sel.startsWith('[') ? add : group } as unknown as Element;
	assert.equal(touchTarget(view, map, viewport, hit, 30, 10), group);
	viewport.scale = 0.44;
	viewport.apply();
	assert.equal(touchTarget(view, map, viewport, bg, 18, 29), bg);
	assert.equal(touchTarget(view, map, viewport, hit, 30, 10), group);
	viewport.scale = 0.49;
	viewport.apply();
	assert.equal(touchTarget(view, map, viewport, bg, 18, 29), fold);
	viewport.scale = 2.4;
	viewport.apply();
	editing = true;
	assert.equal(touchTarget(view, map, viewport, hit, 30, 10), view);
	assert.equal(touchTarget(view, map, viewport, bg, 18, 29), bg);
});

test('keyboard resize preserves a safe point, then keeps editing inside a short pane at the same zoom', () => {
	const stage = { setCssProps() {}, toggleClass() {} } as unknown as HTMLElement;
	const v = new ViewportController({} as HTMLElement, stage, () => {});
	v.setSize({ width: 390, height: 620 });
	v.scale = 0.2;
	v.keepEditingTopicVisible(950, 750, 100, 36);
	assert.deepEqual(v.svgToViewport(950, 750), { x: 190, y: 150 });
	v.setSize({ width: 320, height: 120 });
	v.keepEditingTopicVisible(950, 750, 100, 36);
	assert.deepEqual(v.svgToViewport(950, 750), { x: 190, y: 96 });
	v.setSize({ width: 280, height: 64 });
	v.keepEditingTopicVisible(950, 750, 100, 160);
	assert.deepEqual(v.svgToViewport(950, 750), { x: 190, y: 32 });
	assert.equal(v.scale, 0.2);
});
