import { displayText } from './inline';
import { walk } from './tree';
import type { MapDoc } from './types';

/** Topics whose text contains `query` (case-insensitive), in outline order. */
export function findTopics(doc: MapDoc, query: string): string[] {
	const needle = query.trim().toLocaleLowerCase();
	if (!needle) return [];
	const hits: string[] = [];
	walk(doc.root, (node) => {
		if (doc.mode === 'file' && node === doc.root) return;
		// Raw Markdown too, so `#tag` and link targets are findable as typed.
		const haystack = `${displayText(node.text)}\n${node.text}`.toLocaleLowerCase();
		if (haystack.includes(needle)) hits.push(node.id);
	});
	return hits;
}
