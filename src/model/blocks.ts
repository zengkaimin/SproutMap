const FENCE = /^[ \t]*(`{3,}|~{3,})/;

/** Skip example Markdown inside fenced code, including fences longer than three characters. */
export function* contentLines(lines: readonly string[], start = 0): Generator<[number, string]> {
	let fence = '';
	let comment = false;
	for (let i = start; i < lines.length; i++) {
		const line = lines[i] ?? '';
		const f = FENCE.exec(line)?.[1];
		if (fence) {
			if (f && f[0] === fence[0] && f.length >= fence.length && line.trim() === f) fence = '';
			continue;
		}
		if (comment) {
			if (line.includes('%%')) comment = false;
			continue;
		}
		if (f) fence = f;
		else if (/^\s*%%/.test(line) && !line.trimStart().slice(2).includes('%%')) comment = true;
		else yield [i, line];
	}
}
