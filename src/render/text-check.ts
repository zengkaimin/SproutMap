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

let measureCanvas: CanvasRenderingContext2D | null | undefined;

/** Canvas text width for hidden or detached panes, where SVG geometry is unavailable. */
export function measureTextWidth(doc: Document, font: string, text: string): number {
	if (measureCanvas === undefined) measureCanvas = doc.createElement('canvas').getContext('2d');
	if (!measureCanvas) return 0;
	measureCanvas.font = font;
	return measureCanvas.measureText(text).width;
}

export interface BoxedNode {
	width: number;
	el: SVGGElement;
}

/**
 * A render that ran while its pane was display:none froze minimum-size boxes (getBBox is zero
 * there) around labels that are really much wider. Healthy boxes keep at least ~16 units of
 * horizontal slack around the label, so a tighter box means the render needs a visible redo.
 */
export function hasStaleLabelBoxes(nodes: Iterable<BoxedNode>): boolean {
	for (const node of nodes) {
		const label = node.el.querySelector<SVGTextElement>('text.pele-label');
		if (!label) continue;
		let width = 0;
		try {
			width = label.getBBox().width;
		} catch {
			continue;
		}
		if (width > 0 && width + 12 > node.width) return true;
	}
	return false;
}
