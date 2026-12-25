import type { NodeStyleId } from '../settings';
import type { CrossLinkLayer } from './cross-link-layer';

export class PngSizeError extends Error {}

/** Bound both canvas memory and long, narrow outlines. Below 0.5× prefer the vector export. */
export function pngSize(width: number, height: number, mobile: boolean) {
	const edge = mobile ? 8192 : 16384;
	const pixels = (mobile ? 8 : 16) * 1024 * 1024;
	const scale = Math.min(2, edge / width, edge / height, Math.sqrt(pixels / (width * height)));
	if (!(width > 0 && height > 0 && scale >= 0.5)) throw new PngSizeError();
	return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function readVar(styles: CSSStyleDeclaration, name: string, fallback: string): string {
	const value = styles.getPropertyValue(name).trim();
	return value || fallback;
}

function imageWidth(svg: SVGSVGElement, links?: CrossLinkLayer): number {
	// The optional rail is prepended to the tree. Preflight stays constant-time.
	const original = svg.firstElementChild?.getAttribute('data-tree-width');
	return links?.exportWidth ?? (Number.parseFloat(original ?? svg.getAttribute('width') ?? '800') || 800);
}

/**
 * Produces a self-contained SVG string with resolved Obsidian/Pele theme colors
 * and interactive chrome stripped, suitable for SVG download or PNG rasterization.
 */
export function buildStandaloneSvg(
	svgEl: SVGSVGElement,
	containerEl: HTMLElement,
	nodeStyle: NodeStyleId,
	raster?: { width: number; height: number },
	crossLinks?: CrossLinkLayer,
): { svg: string; width: number; height: number } {
	const styles = getComputedStyle(containerEl);
	const bg = readVar(styles, '--background-primary', '#ffffff');
	const bgSec = readVar(styles, '--background-secondary', '#f5f5f5');
	const fg = readVar(styles, '--text-normal', '#1f1f1f');
	const muted = readVar(styles, '--text-muted', '#6e6e6e');
	const faint = readVar(styles, '--text-faint', '#999999');
	const border = readVar(styles, '--background-modifier-border-hover', '#cccccc');
	const accent = readVar(styles, '--interactive-accent', '#4c78a8');
	const font = readVar(styles, '--font-interface', 'sans-serif');
	const mono = readVar(styles, '--font-monospace', 'monospace');

	const seriesVars: string[] = [];
	const fallbacks = ['#2f9e66', '#2b7de9', '#e8772e', '#8a5be2', '#1796a8', '#d94c7a', '#c99714', '#5c7c99'];
	for (let i = 0; i < 8; i++) {
		const name = `--pele-series-${i + 1}`;
		seriesVars.push(`${name}: ${readVar(styles, name, fallbacks[i] ?? '#4c78a8')};`);
	}

	const clone = svgEl.cloneNode(true) as SVGSVGElement;
	clone.classList.remove('sm-focus-mode');
	clone.querySelector('.sm-cross-links')?.remove();
	clone.querySelectorAll('.sm-cross-badge').forEach(el => (el.closest('svg.pele-math') ?? el).remove());
	clone.querySelectorAll('.sm-cross-related').forEach(el => el.classList.remove('sm-cross-related'));
	crossLinks?.exportInto(clone);
	// Remove transcluded text, rather than hiding it with CSS: SVG files are searchable.
	clone.querySelectorAll('.sm-embed-excerpt').forEach(el => el.remove());
	clone.querySelectorAll('.sm-preview-note').forEach(group => {
		const height = Number(group.querySelector('.sm-preview-bg')?.getAttribute('height'));
		group.querySelector('.sm-preview-heading')?.setAttribute('transform', `translate(0 ${(height - 10) / 3})`);
	});
	clone.querySelectorAll('.sm-preview').forEach(group => {
		for (const attr of ['role', 'tabindex', 'data-action', 'aria-label', 'data-index']) group.removeAttribute(attr);
	});
	// Never serialize a vault resource path or a signed remote URL. Rasterize only
	// already loaded, readable thumbnails, without making another network request.
	const originals = svgEl.querySelectorAll<SVGImageElement>('image.sm-thumbnail');
	clone.querySelectorAll<SVGImageElement>('image.sm-thumbnail').forEach((image, i) => {
		image.removeAttribute('href');
		image.removeAttribute('aria-label');
		const source = originals.item(i);
		try {
			const canvas = svgEl.ownerDocument.createElement('canvas');
			canvas.width = Math.ceil(source.width.baseVal.value * 2);
			canvas.height = Math.ceil(source.height.baseVal.value * 2);
			const context = canvas.getContext('2d');
			if (!context) return;
			context.drawImage(source, 0, 0, canvas.width, canvas.height);
			image.setAttribute('href', canvas.toDataURL('image/png'));
		} catch {
			// Cross-origin or undecoded images keep the topic caption and icon.
			image.remove();
		}
	});

	// Strip interactive-only overlays from exported artwork.
	const stripSelectors = [
		'.sm-preview-arrow',
		'rect.sm-ring',
		'circle.sm-hit-area',
		'g.sm-add-btn',
		'g.sm-collapse-btn.sm-is-expanded',
		'g.sm-note-btn',
	];
	for (const sel of stripSelectors) {
		clone.querySelectorAll(sel).forEach((el) => el.remove());
	}
	clone.querySelectorAll('.sm-editing, .sm-dragging, .sm-drop-target, .sm-selected').forEach((el) => {
		el.classList.remove('sm-editing', 'sm-dragging', 'sm-drop-target', 'sm-selected');
	});

	const width = imageWidth(svgEl, crossLinks);
	const height = Number.parseFloat(clone.getAttribute('height') ?? '500') || 500;
	if (width !== Number.parseFloat(clone.getAttribute('width') ?? '')) {
		clone.setAttribute('width', String(width));
		clone.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
	}
	clone.setAttribute('xmlns', SVG_NS);
	// Bound the SVG decoder's intrinsic size too. Its viewBox and artwork stay in map units.
	if (raster) {
		clone.setAttribute('width', String(raster.width));
		clone.setAttribute('height', String(raster.height));
	}

	const doc = svgEl.ownerDocument;
	const styleEl = doc.createElementNS(SVG_NS, 'style');
	const leafBgCss =
		nodeStyle === 'card'
			? `rect.sm-leaf-bg { fill: ${bg}; stroke: ${border}; stroke-width: 1.2px; }`
			: `rect.sm-leaf-bg { fill: transparent; stroke: none; }`;

	styleEl.textContent = `
		svg.pele-mindmap {
			--pele-bg: ${bg};
			--pele-fg: ${fg};
			--pele-muted: ${muted};
			--pele-line: ${faint};
			--pele-surface: ${bgSec};
			--pele-border: ${border};
			--pele-accent: ${accent};
			--pele-font: ${font};
			--pele-font-mono: ${mono};
			${seriesVars.join('\n\t\t\t')}
			font-family: ${font};
		}
		.pele-edges { stroke-linecap: round; stroke-linejoin: round; }
		.sm-cross-line { fill: none; stroke: ${readVar(styles, '--sm-cross-color', '#2975d1')}; stroke-width: 1.6; stroke-dasharray: 5 5; stroke-linecap: round; }
		.pele-edge { stroke-width: 1.6px; stroke-opacity: 0.85; }
		.pele-edge.sm-edge-primary { stroke-width: 2.1px; stroke-opacity: 0.92; }
		.pele-edge.sm-edge-deep { stroke-width: 1.35px; stroke-opacity: 0.78; }
		.pele-edge.sm-edge-tapered { stroke-width: 0; fill-opacity: 0.86; }
		.pele-edge.sm-edge-tapered.sm-edge-primary { fill-opacity: 0.92; }
		g.pele-root > rect { fill: ${bg}; stroke: ${border}; stroke-width: 1.5px; }
		g.pele-root .pele-label { font-weight: 650; }
		g.pele-shape-branch > rect { fill-opacity: 0.16; stroke-width: 1.4px; stroke-opacity: 0.78; }
		g.sm-depth-1 .pele-label { font-weight: 560; }
		${leafBgCss}
		line.sm-underline { stroke-width: 1.8px; stroke-linecap: round; stroke-opacity: 0.78; }
		g.sm-task-cancelled .pele-label { opacity: 0.6; }
		g.sm-task-done .pele-label, g.sm-task-done .sm-inline:not(.sm-tag) text { opacity: 0.56; text-decoration: line-through; }
		g.sm-task-done .sm-tag { opacity: 0.56; }
		rect.sm-tag-chip { fill: currentColor; fill-opacity: 0.14; }
		g.sm-empty .pele-label { fill: ${faint}; font-style: italic; }
		.pele-math { color: ${fg}; }
		g.sm-collapse-btn.sm-is-collapsed > rect { fill: ${bg}; stroke: currentColor; stroke-width: 1.5px; }
		g.sm-collapse-btn.sm-is-collapsed > text { fill: currentColor; font-size: 10px; font-weight: 650; }
	`;

	const bgRect = doc.createElementNS(SVG_NS, 'rect');
	bgRect.setAttribute('x', '0');
	bgRect.setAttribute('y', '0');
	bgRect.setAttribute('width', String(width));
	bgRect.setAttribute('height', String(height));
	bgRect.setAttribute('fill', bg);

	clone.insertBefore(bgRect, clone.firstChild);
	clone.insertBefore(styleEl, clone.firstChild);

	return {
		svg: new XMLSerializer().serializeToString(clone),
		width,
		height,
	};
}

/** Both clipboard and download must preflight before cloning or decoding the SVG. */
export async function mapToPng(svg: SVGSVGElement, container: HTMLElement, style: NodeStyleId, mobile: boolean,
	crossLinks?: CrossLinkLayer): Promise<Blob> {
	const size = pngSize(imageWidth(svg, crossLinks), Number(svg.getAttribute('height')), mobile);
	const standalone = buildStandaloneSvg(svg, container, style, size, crossLinks);
	const dataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(standalone.svg);
	const img = new Image();
	await new Promise<void>((resolve, reject) => {
		img.onload = () => resolve();
		img.onerror = () => reject(new Error('Failed to render SVG to image.'));
		img.src = dataUrl;
	});

	const canvas = createEl('canvas');
	canvas.width = size.width;
	canvas.height = size.height;
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('Canvas 2D context unavailable.');
	ctx.drawImage(img, 0, 0, size.width, size.height);

	return new Promise<Blob>((resolve, reject) => {
		canvas.toBlob((blob) => {
			if (blob) resolve(blob);
			else reject(new Error('PNG encoding failed.'));
		}, 'image/png');
	});
}

export function triggerFileDownload(blob: Blob, filename: string): void {
	const url = URL.createObjectURL(blob);
	const a = createEl('a');
	a.href = url;
	a.download = filename;
	a.click();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyPngBlobToClipboard(blob: Blob): Promise<void> {
	const item = new ClipboardItem({ 'image/png': blob });
	await navigator.clipboard.write([item]);
}
