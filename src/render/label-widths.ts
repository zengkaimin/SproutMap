import type { TextMeasurer } from 'pele/core';

// Pele's style bits and sub/superscript scale (pele/dist/text/measurer).
const BOLD = 1, ITALIC = 2, MONO = 4, SCRIPT = 8 | 16;

export class LabelWidths implements TextMeasurer {
	private doc?: Document;
	private ctx?: CanvasRenderingContext2D | null;
	private family = '';
	private fontCount?: number;
	private cache = new Map<string, Map<string, number>>();
	private pending = new Map<string, Set<string>>();

	clear(): void {
		this.cache.clear();
		this.pending.clear();
	}

	begin(doc: Document, family: string): TextMeasurer | undefined {
		const fontCount = 'size' in doc.fonts && typeof doc.fonts.size === 'number' ? doc.fonts.size : undefined;
		if (this.doc !== doc || this.family !== family || fontCount !== this.fontCount) this.clear();
		if (this.doc !== doc) this.ctx = doc.createElement('canvas').getContext('2d');
		this.doc = doc;
		this.family = family;
		this.fontCount = fontCount;
		return this.ctx ? this : undefined;
	}

	width(text: string, size: number, style: number): number {
		const px = style & SCRIPT ? size / 1.2 : size;
		const font = `${style & ITALIC ? 'italic ' : ''}${style & BOLD ? 'bold ' : ''}${px}px ${style & MONO ? 'monospace' : this.family}`;
		let widths = this.cache.get(font);
		if (!widths) {
			widths = new Map();
			this.cache.set(font, widths);
		}
		const cached = widths.get(text);
		if (cached !== undefined) return cached;
		const ctx = this.ctx!;
		ctx.font = font;
		const width = ctx.measureText(text).width;
		if (widths.size >= 10000) widths.clear();
		widths.set(text, width);
		let glyphs = this.pending.get(font);
		if (!glyphs) this.pending.set(font, glyphs = new Set());
		for (const char of text) glyphs.add(char);
		return width;
	}

	finish(): void {
		// FontFaceSet.check can take milliseconds per call. Only cache a batch if all
		// its glyphs were ready; never replace whole-string shaping with glyph sums.
		const fonts = this.doc?.fonts;
		if (fonts) {
			for (const [font, glyphs] of this.pending) {
				try {
					if (!fonts.check(font, [...glyphs].join(''))) this.cache.delete(font);
				} catch {
					this.cache.delete(font);
				}
			}
		}
		this.pending.clear();
	}
}
