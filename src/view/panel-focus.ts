/** Keep the label and controls together. Scroll only the panel, never the map behind it. */
export function revealPanelRow(body: HTMLElement, control: HTMLElement, row: HTMLElement): void {
	const bounds = body.getBoundingClientRect();
	const whole = row.getBoundingClientRect();
	const target = whole.height + 12 <= body.clientHeight ? whole : control.getBoundingClientRect();
	const gap = Math.min(6, Math.max(0, (body.clientHeight - target.height) / 2));
	if (target.top < bounds.top + gap) body.scrollTop += target.top - bounds.top - gap;
	else if (target.bottom > bounds.bottom - gap) body.scrollTop += target.bottom - bounds.bottom + gap;
}

/** A dialog has one Tab stop per radio group. Escape returns to its opener. */
export function cyclePanelFocus(panel: HTMLElement, evt: KeyboardEvent): void {
	if (evt.key !== 'Tab' || evt.altKey || evt.metaKey || evt.ctrlKey) return;
	// WebKit can skip every ordinary button, sending the next Tab to the editable canvas.
	const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled):not([tabindex="-1"])'));
	if (!buttons.length) return;
	evt.preventDefault();
	const index = buttons.findIndex(button => button === evt.target);
	const next = evt.shiftKey ? (index <= 0 ? buttons.length - 1 : index - 1) : (index + 1) % buttons.length;
	buttons[next]?.focus({ preventScroll: true });
}
