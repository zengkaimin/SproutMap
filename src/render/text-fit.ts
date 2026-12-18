/// <reference lib="es2022.intl" />

type Measure = (text: string) => number;
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;

function graphemes(text: string, limit = Infinity): string[] {
	const result: string[] = [];
	for (const part of segmenter?.segment(text) ?? text) {
		if (result.length >= limit) break;
		result.push(typeof part === 'string' ? part : part.segment);
	}
	return result;
}

/** Measure whole runs to keep kerning and ligatures. Bound the search even for very long lines. */
function fitEnd(chars: string[], start: number, limit: number, measure: Measure, suffix: string): number {
	let lo = start, hi = Math.min(start + 16, chars.length);
	const fits = (end: number) => measure(chars.slice(start, end).join('') + suffix) <= limit;
	while (fits(hi)) {
		if (hi === chars.length) return hi;
		lo = hi;
		hi = Math.min(start + (hi - start) * 2, chars.length);
	}
	while (hi - lo > 1) {
		const mid = Math.floor((lo + hi) / 2);
		if (fits(mid)) lo = mid;
		else hi = mid;
	}
	return lo;
}

export function clipLabel(text: string, limit: number, measure: Measure): string {
	if (text.length <= 128 && measure(text) <= limit) return text;
	const chars = graphemes(text, 128);
	return chars.slice(0, fitEnd(chars, 0, limit, measure, '…')).join('') + '…';
}

export function wrapLabel(text: string, limit: number, measure: Measure): string[] {
	const chars = graphemes(text);
	const lines: string[] = [];
	let start = 0;
	while (start < chars.length) {
		const end = Math.max(start + 1, fitEnd(chars, start, limit, measure, ''));
		lines.push(chars.slice(start, end).join(''));
		start = end;
	}
	return lines;
}
