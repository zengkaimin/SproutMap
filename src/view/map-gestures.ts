import type { Component } from 'obsidian';

/**
 * Keep gestures that start on the map inside this leaf. Obsidian's mobile drawers and
 * pull-down action listen for touch events independently of Pointer Events.
 */
export function registerMapGestures(owner: Component, content: HTMLElement, surface: HTMLElement): (event: PointerEvent) => void {
	for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) {
		owner.registerDomEvent(content, type, (event) => {
			// Preserve native taps, text selection and scrolling inside editors, menus and tag lists.
			event.stopPropagation();
			if (type === 'touchmove' && event.cancelable && event.composedPath().includes(surface)) {
				event.preventDefault();
			}
		}, { passive: type !== 'touchmove' });
	}

	// A handled pointerup can put a sheet (even its unlink button) under the same finger.
	// Discard only its compatibility click. A new press, a keyboard click or a tap elsewhere
	// must still work immediately. Some WebKit versions deliver a plain MouseEvent.
	let handled: Pick<PointerEvent, 'timeStamp' | 'clientX' | 'clientY'> | undefined;
	owner.registerDomEvent(content, 'pointerdown', () => { handled = undefined; }, { capture: true });
	owner.registerDomEvent(content, 'click', event => {
		if (!handled || !event.detail) return;
		const tap = handled;
		handled = undefined;
		if (event.timeStamp - tap.timeStamp > 500 || Math.abs(tap.clientX - event.clientX) > 8 ||
			Math.abs(tap.clientY - event.clientY) > 8) return;
		if ('pointerType' in event && event.pointerType && event.pointerType !== 'touch') return;
		event.preventDefault();
		event.stopImmediatePropagation();
	}, { capture: true });
	return ({ type, pointerType, timeStamp, clientX, clientY }) => {
		if (type === 'pointerup' && pointerType === 'touch') handled = { timeStamp, clientX, clientY };
	};
}
