const FENCE = /^(`{3,}|~{3,})/;
const ITEM = /^(?:[-*+]|\d{1,9}[.)])\s+(?:\[.\]\s+)?/;

function unclosedComment(line: string): string {
	if (!line.includes('%%') && !line.includes('<!--')) return '';
	const delimiters = /\\.|\[\[[^\]]+\]\]|\x60+|%%|<!--/g;
	let match: RegExpExecArray | null;
	while ((match = delimiters.exec(line))) {
		const open = match[0];
		if (open.startsWith('\\') || open.startsWith('[[')) continue;
		const end = open === '<!--' ? '-->' : open;
		const index = line.indexOf(end, delimiters.lastIndex);
		if (index >= 0) delimiters.lastIndex = index + end.length;
		else if (!open.startsWith('`')) return end;
	}
	return '';
}

/** Only the list marker itself is structural when a block starts on the item line. */
export function* contentLines(lines: readonly string[], start = 0, onCode?: (begin: number, end: number, info: string) => void): Generator<[number, string]> {
	let fence = '';
	let begin = 0;
	let info = '';
	let close = '';
	for (let i = start; i < lines.length; i++) {
		const line = lines[i] ?? '';
		const trimmed = line.trimStart();
		if (fence) {
			const f = FENCE.exec(trimmed)?.[1];
			if (f && f[0] === fence[0] && f.length >= fence.length && trimmed.trimEnd() === f) {
				onCode?.(begin, i, info);
				fence = '';
			}
			continue;
		}
		if (close) {
			const index = line.indexOf(close);
			if (index >= 0) close = unclosedComment(line.slice(index + close.length));
			continue;
		}
		const body = trimmed.replace(ITEM, '');
		const f = FENCE.exec(body)?.[1];
		if (f && !(f[0] === '\x60' && body.slice(f.length).includes('\x60'))) {
			fence = f;
			begin = i;
			info = body.slice(f.length).trim();
		} else {
			close = body.startsWith('$$') && !body.includes('$$', 2) ? '$$' : unclosedComment(body);
			if (!close || !/^(%%|<!--|\$\$)/.test(body)) {
				yield [i, line];
				continue;
			}
		}
		if (body !== trimmed) yield [i, line];
	}
	if (fence) onCode?.(begin, lines.length, info);
}
