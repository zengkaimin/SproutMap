import type { Component } from 'obsidian';

/**
 * Keep gestures that start on the map inside this leaf. Obsidian's mobile drawers and
 * pull-down action listen for touch events independently of Pointer Events.
 */
export function registerMapGestures(owner: Component, content: HTMLElement, surface: HTMLElement): void {
	for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) {
		owner.registerDomEvent(content, type, (event) => {
			// Preserve native taps, text selection and scrolling inside editors, menus and tag lists.
			event.stopPropagation();
			if (type === 'touchmove' && event.cancelable && event.composedPath().includes(surface)) {
				event.preventDefault();
			}
		}, { passive: type !== 'touchmove' });
	}
}
