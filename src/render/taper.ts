/**
 * Converts Pele's cubic Bézier branch path (`M x0,y0 C cx1,cy1 cx2,cy2 x3,y3`)
 * into a MindNode-style organic tapered filled path (thick at parent, fine at child).
 */

const CUBIC_RE =
	/^M\s*([+-]?\d*\.?\d+)\s*[,\s]\s*([+-]?\d*\.?\d+)\s*C\s*([+-]?\d*\.?\d+)\s*[,\s]\s*([+-]?\d*\.?\d+)\s*[,\s]\s*([+-]?\d*\.?\d+)\s*[,\s]\s*([+-]?\d*\.?\d+)\s*[,\s]\s*([+-]?\d*\.?\d+)\s*[,\s]\s*([+-]?\d*\.?\d+)\s*$/;

interface Pt {
	x: number;
	y: number;
}

function fmt(n: number): string {
	return (Math.round(n * 100) / 100).toString();
}

export interface TaperWidths {
	startRadius: number;
	endRadius: number;
}

export function taperWidthsForDepth(depth: number): TaperWidths {
	if (depth <= 1) return { startRadius: 2.1, endRadius: 1.05 };
	if (depth === 2) return { startRadius: 1.3, endRadius: 0.85 };
	return { startRadius: 1.0, endRadius: 0.75 };
}

/**
 * Samples a cubic Bézier and offsets symmetrically along its normal to form a
 * smooth closed tapered shape. Returns `null` if `d` is not a cubic Bézier.
 */
export function buildTaperedBranchPath(d: string, startRadius: number, endRadius: number, steps = 14): string | null {
	const m = CUBIC_RE.exec(d.trim());
	if (!m) return null;

	const p0: Pt = { x: Number(m[1]), y: Number(m[2]) };
	const p1: Pt = { x: Number(m[3]), y: Number(m[4]) };
	const p2: Pt = { x: Number(m[5]), y: Number(m[6]) };
	const p3: Pt = { x: Number(m[7]), y: Number(m[8]) };

	const fallbackDx = p3.x - p0.x;
	const fallbackDy = p3.y - p0.y;
	const fallbackLen = Math.hypot(fallbackDx, fallbackDy) || 1;

	const leftPts: Pt[] = [];
	const rightPts: Pt[] = [];

	for (let i = 0; i <= steps; i++) {
		const t = i / steps;
		const u = 1 - t;

		const x = u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x;
		const y = u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y;

		let dx = 3 * u * u * (p1.x - p0.x) + 6 * u * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x);
		let dy = 3 * u * u * (p1.y - p0.y) + 6 * u * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y);
		let len = Math.hypot(dx, dy);
		if (len < 1e-4) {
			dx = fallbackDx;
			dy = fallbackDy;
			len = fallbackLen;
		}

		const nx = -dy / len;
		const ny = dx / len;
		// Ease-out quadratic taper for natural MindNode branch silhouette.
		const ease = 1 - (1 - t) * (1 - t);
		const r = startRadius + (endRadius - startRadius) * ease;

		leftPts.push({ x: x + nx * r, y: y + ny * r });
		rightPts.push({ x: x - nx * r, y: y - ny * r });
	}

	const firstLeft = leftPts[0];
	const lastLeft = leftPts[steps];
	const lastRight = rightPts[steps];
	const firstRight = rightPts[0];
	if (!firstLeft || !lastLeft || !lastRight || !firstRight) return null;

	const parts: string[] = [`M${fmt(firstLeft.x)},${fmt(firstLeft.y)}`];
	for (let i = 1; i <= steps; i++) {
		const pt = leftPts[i];
		if (pt) parts.push(`L${fmt(pt.x)},${fmt(pt.y)}`);
	}
	// Smooth rounded cap at the child end.
	parts.push(`A${fmt(endRadius)},${fmt(endRadius)} 0 0 0 ${fmt(lastRight.x)},${fmt(lastRight.y)}`);
	for (let i = steps - 1; i >= 0; i--) {
		const pt = rightPts[i];
		if (pt) parts.push(`L${fmt(pt.x)},${fmt(pt.y)}`);
	}
	// Smooth rounded cap at the parent end.
	parts.push(`A${fmt(startRadius)},${fmt(startRadius)} 0 0 0 ${fmt(firstLeft.x)},${fmt(firstLeft.y)}Z`);

	return parts.join(' ');
}

/**
 * Generates an inline SVG fragment (inside Pele's 24x24 icon viewBox) for a
 * MindNode-style circular task progress indicator.
 */
export function buildProgressIconSvg(done: number, total: number): string {
	const safeTotal = Math.max(1, total);
	const clamped = Math.max(0, Math.min(safeTotal, done));

	if (clamped >= safeTotal) {
		return (
			'<circle cx="12" cy="12" r="9" fill="currentColor" stroke="none"/>' +
			'<path d="M8.2 12.3l2.5 2.5 5.1-5.3" stroke="var(--pele-bg, #ffffff)" stroke-width="2.2"/>'
		);
	}

	// Keep the same SVG bounds as the completed state so toggles preserve edge endpoints.
	const ring = '<circle cx="12" cy="12" r="9" stroke-width="1.9"/>';
	if (clamped === 0) return ring;

	const ratio = clamped / safeTotal;
	const angle = ratio * Math.PI * 2 - Math.PI / 2;
	const r = 6.3;
	const ex = 12 + r * Math.cos(angle);
	const ey = 12 + r * Math.sin(angle);
	const largeArc = ratio > 0.5 ? 1 : 0;
	const wedge = `<path d="M12,12 L12,${fmt(12 - r)} A${fmt(r)},${fmt(r)} 0 ${largeArc} 1 ${fmt(ex)},${fmt(ey)} Z" fill="currentColor" stroke="none"/>`;
	return ring + wedge;
}
