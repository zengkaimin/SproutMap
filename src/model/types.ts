/** One topic of the mind map. A Markdown heading or list item. */
export interface MapNode {
	/** Session-stable identifier. Never written to Markdown. */
	id: string;
	/** Inline Markdown after the list marker and checkbox. */
	text: string;
	/** Heading hashes or original list marker, e.g. `-`, `*`, `+`, `1.` or `1)`. */
	marker: string;
	/** Checkbox character (`' '`, `'x'`, …) or `null` when not a task. */
	task: string | null;
	taskGap?: string;
	/** Continuation lines of the item, stored without their indentation. */
	notes: string[];
	/** List block within the parent, and raw Markdown between this node's list blocks. */
	block?: number;
	separators?: string[][];
	/** Original heading spacing, optional closing hashes and prose following the section list. */
	section?: { prefix: string; gap: string; suffix: string; tail: readonly string[]; indent: string; hadList: boolean };
	/** Preserve original spacing, hard line breaks and numbering on unrelated edits. */
	sourceItem?: {
		ws: string;
		gap: string;
		suffix: string;
		depth: number;
		indent: string;
		ordinal?: { start: number; offset: number };
		blanks?: readonly string[];
	};
	/** Original continuation whitespace for lossless edits to neighboring topics. */
	sourceNotes?: { depth: number; indent: string; pad?: string; positions: readonly number[]; lines: readonly string[]; notes: readonly string[] };
	/** Whether a blank line preceded the item (loose list). */
	blankBefore: boolean;
	children: MapNode[];
}

/**
 * `item`: the document has a single heading or top-level list item with children; it is
 * the central topic.
 * `file`: the central topic is the note itself (its file name); top-level
 * list items are the main branches.
 */
export type RootMode = 'file' | 'item';

export interface MapDoc {
	references?: ReadonlyMap<string, string>;
	/** Lines before the list block (front matter, headings, prose…). */
	beforeLines: string[];
	/** Lines after the list block, kept verbatim. */
	afterLines: string[];
	/** Whether the source contained an editable outline. */
	hasList: boolean;
	/** Indent unit used for nesting (`\t` or spaces). */
	indent: string;
	eol: string;
	mode: RootMode;
	/** In `file` mode this node is virtual and never serialized itself. */
	root: MapNode;
}
