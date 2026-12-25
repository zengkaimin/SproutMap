const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i;
const ATTACHMENT_EXT = /\.(?:pdf|mp[34]|m4[av]|mov|webm|ogg|wav|flac|aac|zip|canvas|base|excalidraw|docx?|xlsx?|pptx?|csv|txt)$/i;
const COLOR = /^(?:fff|[a-f\d]{6}|[a-f\d]{8})$/i;

export interface NodeLink {
	linktext?: string;
	url?: string;
}

export interface NodeImage {
	linkpath?: string;
	url?: string;
	alt: string;
}

export interface InlineToken {
	kind: 'text' | 'literal' | 'code' | 'math' | 'link' | 'embed' | 'tag' | 'delimiter';
	text: string;
	link?: NodeLink;
	image?: NodeImage;
	noteTarget?: string;
	/** Source span of a link, including its Markdown delimiters. */
	range?: { start: number; end: number; destination?: { start: number; end: number } };
}

function linked(target: string, label: string, embed: boolean, wiki: boolean): InlineToken {
	const external = !wiki && /^[a-z][a-z0-9+.-]*:/i.test(target);
	if (!wiki && !external) {
		try { target = decodeURI(target); } catch { /* Keep literal percent signs. */ }
	}
	const file = target.split('/').pop() || target;
	const image = IMAGE_EXT.test(target);
	const size = image && /^\d+(?:x\d+)?$/.test(label);
	const fallback = wiki
		? image ? file.replace(IMAGE_EXT, '') : target.replace(/\.md$/, '').replace(/#\^?/g, ' › ')
		: embed ? file.split('?')[0] || 'Image' : target;
	const text = label && !size ? label : fallback;
	if (embed) {
		const alt = label && !size ? label : file;
		if (!wiki && /^https?:\/\//i.test(target)) return { kind: 'embed', text, image: { url: target, alt } };
		if (image) return { kind: 'embed', text, image: { linkpath: target, alt } };
		const path = target.split('#')[0] ?? '';
		const note = !external && (/\.md$/i.test(path) || (wiki && !ATTACHMENT_EXT.test(path) && !IMAGE_EXT.test(path)));
		return { kind: 'embed', text, noteTarget: note ? target : undefined };
	}
	return { kind: 'link', text, link: external ? { url: target } : { linktext: target } };
}

function destination(md: string, start: number) {
	let depth = 0;
	let end = start;
	const angle = md[start] === '<';
	for (; end < md.length; end++) {
		const ch = md[end];
		if (ch === '\\') { end++; continue; }
		if (angle) {
			if (ch === '>') { end++; break; }
		} else if (ch === '(') depth++;
		else if (ch === ')' && depth-- === 0) break;
		else if (/\s/.test(ch ?? '')) break;
	}
	const close = /^(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/.exec(md.slice(end));
	if (!close || end === start) return null;
	const target = md.slice(start, end).replace(/^<(.+)>$/, '$1').replace(/\\([()\\])/g, '$1');
	return { target, end: end + close[0].length, to: end - Number(angle), from: start + Number(angle) };
}

function bareUrl(raw: string): string {
	let depth = 0;
	for (let i = 0; i < raw.length; i++) {
		if (raw[i] === '(') depth++;
		if (raw[i] === ')' && depth-- === 0) return raw.slice(0, i);
	}
	return raw.replace(/[.,;:!?。，；：！？）]+$/, '');
}

const TOKEN = /\\[!-/:-@[-`{-~]|`+|%%|<!--|\${1,2}|!?\[\[([^\]|]+)(?:\|([^\]]*))?\]\]|!?\[((?:\\.|[^\]\\])*)\]\(|\[\^[^\]]+\]|\s\^[\w-]+$|<(https?:\/\/[^\s<>]+)>|!?\[([^\]]+)\]\[([^\]]*)\]|\bhttps?:\/\/[^\s<>\]]+|#[\p{L}\p{N}_/-]+|==|~~/gu;

/** Consume literal regions once so that display, tags, links and embeds have identical boundaries. */
export function inlineTokens(md: string, refs?: ReadonlyMap<string, string>): InlineToken[] {
	const result: InlineToken[] = [];
	let start = 0;
	TOKEN.lastIndex = 0;
	let m: RegExpExecArray | null;
	while ((m = TOKEN.exec(md))) {
		const raw = m[0];
		const pos = m.index;
		let end = TOKEN.lastIndex;
		let token: InlineToken | undefined;
		let destRange: { start: number; end: number } | undefined;
		if (raw === '%%' || raw === '<!--') {
			const close = raw === '%%' ? '%%' : '-->';
			const i = md.indexOf(close, end);
			end = i < 0 ? md.length : i + close.length;
		} else if (raw.startsWith('\\')) {
			token = { kind: 'literal', text: raw.slice(1) };
		} else if (raw.startsWith('`')) {
			const i = md.indexOf(raw, end);
			if (i < 0) continue;
			token = { kind: 'code', text: md.slice(end, i) };
			end = i + raw.length;
		} else if (raw.startsWith('$')) {
			let i = md.indexOf(raw, end);
			while (i > 0 && md[i - 1] === '\\') i = md.indexOf(raw, i + 1);
			if (i <= end) continue;
			const inner = md.slice(end, i);
			if (inner.includes('\n') || (raw === '$' && (/^\d+(?:[.,]\d+)?$/.test(inner) || inner.trim() !== inner))) continue;
			token = { kind: 'math', text: '$$' + inner + '$$' };
			end = i + raw.length;
		} else if (m[1]) {
			token = linked(m[1], m[2] ?? '', raw.startsWith('!'), true);
			destRange = { start: 2, end: 2 + m[1].length };
		} else if (m[3] !== undefined) {
			const dest = destination(md, end);
			if (!dest) continue;
			destRange = { start: dest.from - pos, end: dest.to - pos };
			token = linked(dest.target, m[3].replace(/\\([[\]])/g, '$1'), raw.startsWith('!'), false);
			end = dest.end;
		} else if (m[4]) {
			token = linked(m[4], m[4], false, false);
		} else if (m[5]) {
			const target = refs?.get((m[6] || m[5]).trim().toLowerCase());
			if (!target) continue;
			token = linked(target, m[5], raw.startsWith('!'), false);
		} else if (raw.startsWith('http')) {
			let url = bareUrl(raw);
			const wrapper = /(?:\*{1,3}|_{1,3}|==|~~)$/.exec(md.slice(Math.max(0, pos - 3), pos))?.[0];
			if (wrapper && url.endsWith(wrapper)) url = url.slice(0, -wrapper.length);
			token = linked(url, url, false, false);
			end = pos + url.length;
		} else if (raw.startsWith('#')) {
			const wrapper = /(?:\*{1,3}|_{1,3}|==|~~)$/.exec(md.slice(Math.max(0, pos - 3), pos))?.[0];
			if (pos && !/[\s([（【]/.test(md[pos - 1] ?? '') && !wrapper) continue;
			if (wrapper && raw.endsWith(wrapper)) end -= wrapper.length;
			const name = md.slice(pos + 1, end).replace(/\/+$/, '');
			if (!name || /^\d+$/.test(name) || COLOR.test(name)) continue;
			token = { kind: 'tag', text: '#' + name };
		} else if (raw === '==' || raw === '~~') {
			token = { kind: 'delimiter', text: raw };
		}
		if (start < pos) result.push({ kind: 'text', text: md.slice(start, pos) });
		if (token?.link) token.range = { start: pos, end, destination: destRange };
		if (token) result.push(token);
		TOKEN.lastIndex = start = end;
	}
	if (start < md.length) result.push({ kind: 'text', text: md.slice(start) });
	return result;
}
