import { contentLines } from './blocks';
const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i;
const TAG_RE = /(?:^|[\s([（【])#([\p{L}\p{N}_/-]+)/gu;
const HEX_COLOR_RE = /^[0-9a-fA-F]{3,8}$/;
const PURE_AMOUNT_RE = /^\d+(?:[.,]\d+)?$/;

/** Converts single-dollar Obsidian LaTeX `$...$` to Pele's `$$...$$` syntax (lookbehind-free for iOS). */
export function normalizeLatexForPele(text: string): string {
	if (!text.includes('$')) return text;
	let out = '';
	let i = 0;
	while (i < text.length) {
		const ch = text[i];
		if (ch === '\\' && text[i + 1] === '$') {
			out += '\\$';
			i += 2;
			continue;
		}
		if (ch === '$' && text[i + 1] === '$') {
			const end = text.indexOf('$$', i + 2);
			if (end > i + 2) {
				out += text.slice(i, end + 2);
				i = end + 2;
				continue;
			}
			out += '$$';
			i += 2;
			continue;
		}
		if (ch === '$') {
			const next = text[i + 1];
			if (next && !/\s/.test(next)) {
				let close = i + 1;
				while (close < text.length) {
					if (text[close] === '\n') {
						close = -1;
						break;
					}
					if (text[close] === '$' && text[close - 1] !== '\\') break;
					close += 1;
				}
				if (close > i + 1 && close < text.length && text[close] === '$') {
					const inner = text.slice(i + 1, close);
					const lastChar = inner[inner.length - 1] ?? '';
					if (!/\s/.test(lastChar) && !PURE_AMOUNT_RE.test(inner)) {
						out += `$$${inner}$$`;
						i = close + 1;
						continue;
					}
				}
			}
		}
		out += ch ?? '';
		i += 1;
	}
	return out;
}

export function hasLatex(md: string): boolean {
	if (!md.includes('$')) return false;
	const normalized = normalizeLatexForPele(md);
	return /\$\$[^$\n]+?\$\$/.test(normalized);
}

/** Extracts unique Obsidian `#tag` names (without leading `#`), preserving order. */
export function extractTags(md: string): string[] {
	if (!md.includes('#')) return [];
	// Ignore code spans, URLs, wikilinks, and markdown links when scanning tags.
	const cleaned = md
		.replace(/`[^`]*`/g, ' ')
		.replace(/!?\[\[[^\]]*\]\]/g, ' ')
		.replace(/!?\[[^\]]*\]\([^)]*\)/g, ' ')
		.replace(/\bhttps?:\/\/\S+/g, ' ');
	const tags: string[] = [];
	const seen = new Set<string>();
	TAG_RE.lastIndex = 0;
	let m: RegExpExecArray | null;
	while ((m = TAG_RE.exec(cleaned)) !== null) {
		const raw = (m[1] ?? '').replace(/\/+$/, '');
		if (!raw || /^\d+$/.test(raw) || HEX_COLOR_RE.test(raw)) continue;
		const key = raw.toLowerCase();
		if (!seen.has(key)) {
			seen.add(key);
			tags.push(raw);
		}
	}
	return tags;
}

/** Deterministic 0..7 palette index for a tag name. */
export function tagColorIndex(tag: string): number {
	let h = 2166136261;
	const lower = tag.toLowerCase();
	for (let i = 0; i < lower.length; i++) {
		h ^= lower.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return Math.abs(h) % 8;
}

/** Inline Markdown → label text understood by Pele (keeps bold/italic and LaTeX). */
export function displayText(md: string): string {
	let s = md;
	s = s.replace(/%%.*?%%/g, '');
	s = s.replace(/!?\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_m, target: string, alias?: string) => {
		if (alias && !(IMAGE_EXT_RE.test(target) && /^\d+(?:x\d+)?$/.test(alias))) return alias;
		const stripped = target.replace(/\.md$/, '').replace(/#\^?/g, ' › ');
		// Strip image extension for cleaner embedded image labels.
		if (IMAGE_EXT_RE.test(stripped)) {
			return stripped.split('/').pop()?.replace(IMAGE_EXT_RE, '') ?? stripped;
		}
		return stripped;
	});
	s = s.replace(/!?\[([^\]]*)\]\(([^)]*)\)/g, (m: string, label: string, url: string) =>
		label || (m.startsWith('!') ? url.split('/').pop()?.split('?')[0] || 'Image' : url));
	s = s.replace(/`([^`]+)`/g, '$1');
	s = s.replace(/~~(.+?)~~/g, '$1');
	s = s.replace(/==(.+?)==/g, '$1');
	s = s.replace(/\[\^[^\]]+\]/g, '');
	s = s.replace(/\s\^[\w-]+$/, '');
	s = normalizeLatexForPele(s);
	return s.trim();
}

export interface NodeLink {
	/** Internal link text, for `openLinkText`. */
	linktext?: string;
	/** External URL. */
	url?: string;
}

export interface NodeImage {
	/** Vault linkpath for `![[image.png]]` or relative `![](image.png)`. */
	linkpath?: string;
	/** External image URL for `![](https://...)`. */
	url?: string;
	alt: string;
}

/** The first embedded image inside a topic, if any. */
export function firstImage(md: string): NodeImage | null {
	if (!md.includes('![')) return null;
	md = md.replace(/(`+).+?\1|%%.*?%%/g, '');
	const wiki = /!\[\[([^\]|]+?\.(?:png|jpe?g|gif|webp|svg|bmp|avif|ico))(?:\|([^\]]*))?\]\]/i.exec(md);
	const mdImg = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/.exec(md);
	const candidates: { index: number; img: NodeImage }[] = [];

	if (wiki && wiki[1]) {
		const target = wiki[1].trim();
		if (IMAGE_EXT_RE.test(target)) {
			const alt = (wiki[2] ?? '').trim() || target.split('/').pop() || target;
			candidates.push({ index: wiki.index, img: { linkpath: target, alt } });
		}
	}
	if (mdImg && mdImg[2]) {
		let target = mdImg[2].trim();
		try {
			target = decodeURI(target);
		} catch {
			// Keep raw target if not valid URI encoding.
		}
		const alt = (mdImg[1] ?? '').trim() || target.split('/').pop() || 'Image';
		const external = /^https?:\/\//i.test(target);
		if (external || IMAGE_EXT_RE.test(target)) {
			candidates.push({
				index: mdImg.index,
				img: external ? { url: target, alt } : { linkpath: target, alt },
			});
		}
	}

	candidates.sort((a, b) => a.index - b.index);
	return candidates[0]?.img ?? null;
}

/** The first link inside a topic, if any (ignoring pure image embeds). */
export function firstLink(md: string): NodeLink | null {
	const candidates: { index: number; link: NodeLink }[] = [];

	const wikiRe = /(!?)\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g;
	let wm: RegExpExecArray | null;
	while ((wm = wikiRe.exec(md)) !== null) {
		if (wm[1] === '!') continue;
		if (wm[2]) {
			candidates.push({ index: wm.index, link: { linktext: wm[2] } });
			break;
		}
	}

	const mdRe = /(!?)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
	let mm: RegExpExecArray | null;
	while ((mm = mdRe.exec(md)) !== null) {
		if (mm[1] === '!') continue;
		if (mm[2]) {
			let target = mm[2];
			try {
				target = decodeURI(target);
			} catch {
				// Keep the raw target when it is not valid URI encoding.
			}
			const external = /^[a-z][a-z0-9+.-]*:/i.test(target);
			candidates.push({ index: mm.index, link: external ? { url: target } : { linktext: target } });
			break;
		}
	}

	const bare = /\bhttps?:\/\/[^\s)>\]]+/.exec(md);
	if (bare) {
		// Ensure bare URL wasn't part of a Markdown image embed `![](url)`.
		const before = md.slice(Math.max(0, bare.index - 2), bare.index);
		if (before !== '](' || !md.slice(0, bare.index).includes('![')) {
			candidates.push({ index: bare.index, link: { url: bare[0] } });
		}
	}

	candidates.sort((a, b) => a.index - b.index);
	return candidates[0]?.link ?? null;
}

/**
 * Normalizes multi-line note text into clean Markdown continuation lines.
 * Empty / whitespace-only notes become `[]`.
 */
export function normalizeNoteLines(raw: string): string[] {
	const lines = raw.replace(/\r\n/g, '\n').split('\n');
	while (lines.length > 0 && (lines[lines.length - 1] ?? '').trim() === '') {
		lines.pop();
	}
	while (lines.length > 0 && (lines[0] ?? '').trim() === '') {
		lines.shift();
	}
	return lines;
}

export type InlineStyle = 'mark' | 'strike' | 'code' | 'tag';

// Links, URLs, code and math are consumed whole so a `#` inside them never becomes a tag chip.
const STYLED_RE =
	/(`+)(.+?)\1|\$\$[^$]+\$\$|\$[^$]+\$|!?\[\[[^\]]*\]\]|!?\[[^\]]*\]\([^)]*\)|\bhttps?:\/\/\S+|==(.+?)==|~~(.+?)~~|(^|[\s([（【])#([\p{L}\p{N}_/-]+)/gu;

function isTagName(raw: string): boolean {
	const name = raw.replace(/\/+$/, '');
	return !!name && !/^\d+$/.test(name) && !HEX_COLOR_RE.test(name);
}

/** Protect code and math before interpreting span delimiters. Tags become `#name` chips. */
export function styledLabel(md: string, span: (kind: InlineStyle, value: string) => string): string {
	if (!/\x60|==|~~|#/.test(md)) return displayText(md);
	const parts: string[] = [];
	const hold = (part: string) => `\uE100${parts.push(part) - 1}\uE101`;
	const masked = md.replace(STYLED_RE,
		(raw: string, ticks?: string, code?: string, mark?: string, strike?: string, lead?: string, tag?: string) => {
			if (ticks) return hold(span('code', code ?? ''));
			if (mark !== undefined || strike !== undefined) {
				return hold(span(mark !== undefined ? 'mark' : 'strike', displayText(mark ?? strike ?? '')));
			}
			if (tag !== undefined && isTagName(tag)) return (lead ?? '') + hold(span('tag', '#' + tag.replace(/\/+$/, '')));
			return raw;
		});
	return displayText(masked).replace(/\uE100(\d+)\uE101/g, (_, i: string) => parts[Number(i)] ?? '');
}

export interface QuoteSummary {
	type: string;
	title: string;
	body: string;
}

/** Only actual quoted lines, never examples inside fenced code. */
export function quoteSummary(lines: readonly string[]): QuoteSummary | null {
	for (const [index, line] of contentLines(lines)) {
		const quote = /^\s*>\s?(.*)/.exec(line);
		if (!quote) continue;
		const first = quote[1] ?? '';
		const callout = /^\[!([\w-]+)\][+-]?\s*(.*)$/i.exec(first);
		const type = callout?.[1]?.toLowerCase() ?? 'quote';
		const title = callout ? callout[2] || type : '';
		const body = callout ? [] : [first];
		for (let i = index + 1; i < lines.length && body.length < 4; i++) {
			const next = /^\s*>\s?(.*)/.exec(lines[i] ?? '');
			if (!next) break;
			if (next[1]) body.push(next[1]);
		}
		return { type, title: displayText(title), body: displayText(body.join(' ')) };
	}
	return null;
}

export function topicImage(node: { text: string; notes: string[]; section?: { tail: readonly string[] } }): NodeImage | null {
	const direct = firstImage(node.text);
	if (direct) return direct;
	if (!node.notes.length && !node.section?.tail.length) return null;
	for (const [, line] of contentLines(node.section?.tail.length ? [...node.notes, ...node.section.tail] : node.notes)) {
		if (line.includes('![')) {
			const image = firstImage(line);
			if (image) return image;
		}
	}
	return null;
}
