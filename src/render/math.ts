import { finishRenderMath, loadMathJax, renderMath } from 'obsidian';
import type { MathMarkup } from 'pele/core';

let ready = false;
let loadPromise: Promise<boolean> | null = null;
const cache = new Map<string, MathMarkup>();

/** Lazily loads Obsidian's built-in MathJax once. Resolves `true` when ready. */
export async function ensureMathJaxLoaded(): Promise<boolean> {
	if (ready) return true;
	if (!loadPromise) {
		loadPromise = loadMathJax()
			.then(() => {
				ready = true;
				return true;
			})
			.catch(() => {
				loadPromise = null;
				return false;
			});
	}
	return loadPromise;
}

export function isMathJaxReady(): boolean {
	return ready;
}

function parseExDimension(raw: string | null, fontSize: number): number | null {
	if (!raw) return null;
	const ex = /^([+-]?\d*\.?\d+)\s*ex$/i.exec(raw.trim());
	if (ex) {
		return Number.parseFloat(ex[1] ?? '0') * fontSize * 0.48;
	}
	const px = /^([+-]?\d*\.?\d+)(?:\s*px)?$/i.exec(raw.trim());
	if (px) {
		return Number.parseFloat(px[1] ?? '0');
	}
	return null;
}

interface ObsidianMathJaxWindow {
	MathJax?: {
		tex2mml?: (tex: string, options?: { display?: boolean }) => string;
	};
}

function measureMathMl(tex: string, size: number): MathMarkup | null {
	const mjx = (activeWindow as unknown as ObsidianMathJaxWindow).MathJax;
	if (typeof mjx?.tex2mml !== 'function') return null;

	const mml = mjx.tex2mml(tex, { display: false });
	const parsed = new DOMParser().parseFromString(mml, 'application/xml');
	if (parsed.querySelector('parsererror')) return null;

	const doc = activeDocument;
	const host = doc.body.createDiv({ cls: 'sprout-map-math-measure' });
	host.setCssProps({ '--sm-math-size': `${size}px` });
	try {
		const mathEl = doc.importNode(parsed.documentElement, true);
		host.appendChild(mathEl);
		const rect = mathEl.getBoundingClientRect();
		const finalW = Math.max(8, Math.ceil(rect.width || size * 2.2));
		const finalH = Math.max(10, Math.ceil(rect.height || size * 1.2));
		return {
			html: new XMLSerializer().serializeToString(mathEl),
			width: finalW,
			height: finalH,
		};
	} finally {
		host.remove();
	}
}

/**
 * Pele `MathResolver` powered by Obsidian's native MathJax engine.
 * Supports both MathJax SVG output and Obsidian 1.x's built-in MathJax MathML (`tex2mml`)
 * via Pele's `{ html, width, height }` `<foreignObject>` path.
 */
export function resolveObsidianMath(tex: string, size: number): MathMarkup | null {
	if (!ready) return null;
	const key = `${size}:${tex}`;
	const hit = cache.get(key);
	if (hit) return hit;

	try {
		let markup: MathMarkup | null = measureMathMl(tex, size);

		if (!markup) {
			const container = renderMath(tex, false);
			void finishRenderMath();
			const svg = container.querySelector('svg');
			if (!svg) return null;

			let width = parseExDimension(svg.getAttribute('width'), size);
			let height = parseExDimension(svg.getAttribute('height'), size);

			if (!width || !height) {
				const vb = (svg.getAttribute('viewBox') ?? '')
					.trim()
					.split(/[\s,]+/)
					.map((v) => Number.parseFloat(v));
				const vbW = vb[2] ?? 0;
				const vbH = vb[3] ?? 0;
				if (vbW > 0 && vbH > 0) {
					height = size * 1.15;
					width = (vbW / vbH) * height;
				}
			}

			if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height)) {
				return null;
			}

			const finalW = Math.max(8, Math.ceil(width));
			const finalH = Math.max(10, Math.ceil(height));

			svg.setAttribute('width', `${finalW}`);
			svg.setAttribute('height', `${finalH}`);
			svg.removeAttribute('style');

			markup = {
				svg: new XMLSerializer().serializeToString(svg),
				width: finalW,
				height: finalH,
			};
		}

		if (cache.size >= 240) {
			const firstKey = cache.keys().next().value;
			if (firstKey !== undefined) cache.delete(firstKey);
		}
		cache.set(key, markup);
		return markup;
	} catch {
		return null;
	}
}
