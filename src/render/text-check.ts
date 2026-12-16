let canvas: CanvasRenderingContext2D | null | undefined;

/**
 * Relative difference between how wide the browser drew a topic label and how wide the same
 * text measures right now. Chromium can keep SVG text laid out with the metrics it had when the
 * map was inserted into a pane that was still hidden or unstyled, so labels overflow their boxes
 * until the next render. Returns null when nothing can be compared.
 */
export function labelTextDrift(svg: SVGSVGElement): number | null {
	const label = svg.querySelector<SVGTextElement>('g.pele-node:not(.sm-is-root) text.pele-label')
		?? svg.querySelector<SVGTextElement>('text.pele-label');
	const value = label?.textContent ?? '';
	if (!label || value.trim().length < 3) return null;
	if (canvas === undefined) canvas = svg.ownerDocument.createElement('canvas').getContext('2d');
	if (!canvas) return null;
	const style = getComputedStyle(label);
	canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
	const expected = canvas.measureText(value).width;
	const drawn = label.getComputedTextLength();
	if (expected <= 0 || drawn <= 0) return null;
	return Math.abs(drawn - expected) / expected;
}
