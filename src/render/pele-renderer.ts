import { RichLabels } from './rich-label';
import { prepareOutlineUpdate } from './outline-update';
import type { QueueExcerpt } from './block-preview';
import { topicPreviews } from '../model/previews';
import { parse, register, render } from 'pele/core';
import type { MathResolver } from 'pele/core';
import mindmap from 'pele/diagrams/mindmap';
import { t } from '../i18n';
import { topicInline, topicImage, type NodeImage } from '../model/inline';
import { indexSubtrees, pathTo, taskState, type SubtreeStats } from '../model/tree';
import { hasQuotedLabel, reuseTopics, type CachedTopic, type MeasuredBox } from './node-cache';
import { MapDoc, MapNode } from '../model/types';
import type { CrossLinks } from '../model/cross-links';
import type { BranchShapeId, BranchStyleId, LayoutId, NodeStyleId, SpacingId } from '../settings';
import { type BoxSize, type LabelPart, type NodePlacement, type PelePlacement, computeCustomLayout, peleTextHeight, recoverPeleBoxes } from './layout';
import { buildProgressIconSvg, buildTaperedBranchPath, taperWidthsForDepth } from './taper';
import { measureTextWidth } from './text-check';
import type { LabelWidths } from './label-widths';

type PeleMindmapModel = Parameters<typeof mindmap.render>[0];
type PeleMindmapNode = PeleMindmapModel['nodes'][number];

let registered = false;
function ensureRegistered(): void {
	if (!registered) {
		register(mindmap);
		registered = true;
	}
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const TRANSLATE_RE = /translate\(\s*([+-]?\d*\.?\d+)\s*[,\s]\s*([+-]?\d*\.?\d+)\s*\)/;

const STATIC_ICONS: Record<string, string> = {
	// MindNode circular task iconography matching the circular parent progress ring.
	'task-custom': '<circle cx="12" cy="12" r="10" stroke-width="1.5"/>',
	'task-cancelled': '<circle cx="12" cy="12" r="9" stroke-width="1.5"/><path d="M7 12h10"/>',
	'task-open': buildProgressIconSvg(0, 1),
	'task-done': buildProgressIconSvg(1, 1),
	image:
		'<rect x="3" y="4" width="18" height="16" rx="3" stroke-width="1.8"/><circle cx="8.8" cy="9.5" r="1.6" fill="currentColor" stroke="none"/><path d="M21 15.5l-4.4-4.4a1.4 1.4 0 0 0-2 0L7.5 18.2" stroke-width="1.8"/>',
	link: '<path d="M10 13a5 5 0 0 0 7.54.54l2.5-2.5a5 5 0 0 0-7.07-7.07l-1.4 1.4"/><path d="M14 11a5 5 0 0 0-7.54-.54l-2.5 2.5a5 5 0 0 0 7.07 7.07l1.4-1.4"/>',
};

function resolveIcon(name: string): string | null {
	if (name.startsWith('progress:')) {
		const parts = name.split(':');
		const done = Number.parseInt(parts[1] ?? '0', 10) || 0;
		const total = Number.parseInt(parts[2] ?? '1', 10) || 1;
		return buildProgressIconSvg(done, total);
	}
	return STATIC_ICONS[name] ?? null;
}

export interface RenderParams {
	doc: MapDoc;
	/** Counts include topics inside collapsed branches. */
	related?: CrossLinks;
	fileTitle: string;
	selectedId: string | null;
	collapsedIds: ReadonlySet<string>;
	focusedIds: ReadonlySet<string> | null;
	layout: LayoutId;
	nodeStyle: NodeStyleId;
	branchStyle: BranchStyleId;
	branchShape: BranchShapeId;
	spacing: SpacingId;
	math?: MathResolver;
	imageSource?: (image: NodeImage) => string | undefined;
	queueExcerpt?: QueueExcerpt;
	fontFamily: string;
	widths: LabelWidths;
	previousSplit?: number;
	previous?: RenderedMap;
	fontSize: number;
	maxNodeWidth: number;
	idPrefix: string;
}

export interface NodeLayout {
	id: string;
	/** Center X in SVG user units (relative to root transform group). */
	x: number;
	/** Center Y in SVG user units (relative to root transform group). */
	y: number;
	/** Absolute X in SVG viewBox coordinates. */
	svgX: number;
	/** Absolute Y in SVG viewBox coordinates. */
	svgY: number;
	width: number;
	height: number;
	/** -1 = left side of root, 1 = right side of root, 0 = root. */
	side: -1 | 0 | 1;
	/** Branch section index (0..7) or -1 for root. */
	section: number;
	el: SVGGElement;
	cache?: CachedTopic;
	edge?: SVGPathElement;
	/** Where the selected-topic + sits, relative to the node center, and its ghost-branch stub. */
	addHandle?: AddHandleSpec;
}

export interface AddHandleSpec {
	x: number;
	y: number;
	/** Hit-area radius; it stops short of the collapse control and of child topics. */
	hit: number;
	/** Ghost-branch stub in the handle's own coordinates: x1, y1, x2, y2. */
	stub: [number, number, number, number];
}

/** Visible radius of the + handle. */
const ADD_R = 9;
const DOT_R = 3.5;
/**
 * The collapse dot is centered on the topic's border where its branches start. Only topics with
 * children get one, and those always have a drawn box, so it never sits on label text. Keeping it
 * on the border leaves room for the + in the tightest fans (children 25 units out).
 */
const DOT_AT = 0;
const DOT_HIT = 9;

/** Direction child branches leave a topic, and the point on its edge where they start. */
interface BranchAxis {
	ux: number;
	uy: number;
	px: number;
	py: number;
}

export function branchAxis(
	layout: LayoutId,
	depth: number,
	pos: { x: number; y: number },
	width: number,
	height: number,
	side: -1 | 0 | 1,
): BranchAxis {
	if (layout === 'vertical') return { ux: 0, uy: 1, px: 0, py: height / 2 };
	if (layout === 'radial' && depth > 0) {
		const len = Math.hypot(pos.x, pos.y) || 1;
		const ux = pos.x / len;
		const uy = pos.y / len;
		const t = Math.min(
			Math.abs(ux) > 1e-4 ? width / 2 / Math.abs(ux) : Infinity,
			Math.abs(uy) > 1e-4 ? height / 2 / Math.abs(uy) : Infinity,
		);
		return { ux, uy, px: ux * t, py: uy * t };
	}
	// Compact (outline) children hang below, so its controls use the free right-hand side.
	const dir = side !== 0 ? side : layout === 'left' ? -1 : 1;
	return { ux: dir, uy: 0, px: (dir * width) / 2, py: 0 };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface CollapseGeometry {
	/** Center distance from the branch start along the branch direction. */
	at: number;
	/** Badge size when collapsed; the expanded dot has none. */
	badge: { width: number; height: number } | null;
	hit: number;
	/** Where the visible control and its hit area end along the branch direction. */
	tail: number;
	tailHit: number;
}

/** `hiddenCount` is null for an expanded topic, which shows only a dot. */
export function collapseGeometry(axis: BranchAxis, hiddenCount: number | null): CollapseGeometry {
	if (hiddenCount === null) {
		return { at: DOT_AT, badge: null, hit: DOT_HIT, tail: DOT_AT + DOT_R, tailHit: DOT_AT + DOT_HIT };
	}
	const width = hiddenCount >= 100 ? 28 : hiddenCount >= 10 ? 22 : 16;
	const height = 16;
	const half = Math.abs(axis.ux) * (width / 2) + Math.abs(axis.uy) * (height / 2);
	const hit = Math.max(12, half + 4);
	const at = 3 + half;
	return { at, badge: { width, height }, hit, tail: at + half, tailHit: at + hit };
}

/**
 * The + sits at the end of a short ghost branch. With visible children it stays inside the
 * fan where their branches split, short of the nearest child; otherwise it reaches past the
 * collapse control into free space.
 */
export function addHandleSpec(axis: BranchAxis, tail: number, tailHit: number, reach: number, inFan: boolean): AddHandleSpec {
	const { ux, uy, px, py } = axis;
	const along = inFan
		? Math.max(tail + ADD_R + 1.5, Math.min(24, reach - 11))
		: tail + (tail > 0 ? 12 : 14) + ADD_R;
	const hit = Math.max(ADD_R + 1, Math.min(16, along - tailHit, reach - along));
	const from = tail > 0 ? tail + 1.5 : 0;
	const to = along - ADD_R - 1.5;
	// Too short to read as a branch; a zero-length line would still draw a round-cap dot.
	const stubFrom = to - from >= 4 ? from - along : 0;
	const stubTo = to - from >= 4 ? to - along : 0;
	return {
		x: round2(px + ux * along),
		y: round2(py + uy * along),
		hit: round2(hit),
		stub: [round2(ux * stubFrom), round2(uy * stubFrom), round2(ux * stubTo), round2(uy * stubTo)],
	};
}

export interface RenderedMap {
	svg: SVGSVGElement;
	width: number;
	height: number;
	rootOffsetX: number;
	rootOffsetY: number;
	nodes: Map<string, NodeLayout>;
	stats: Map<string, SubtreeStats>;
}

interface FlatEntry {
	mapNode: MapNode;
	parentId: string | null;
	depth: number;
	isVirtualRoot: boolean;
	edge?: SVGPathElement;
	progressDone: number;
	progressTotal: number;
	hasNote: boolean;
	hasLink: boolean;
	empty: boolean;
	image: NodeImage | null;
	tags: string[];
}

function buildSkeleton(
	root: MapNode,
	subtrees: ReadonlyMap<string, SubtreeStats>,
	collapsedIds: ReadonlySet<string>,
	isVirtualRoot: boolean,
	refs?: MapDoc['references'],
): { source: string; entries: FlatEntry[] } {
	const lines: string[] = ['mindmap'];
	const entries: FlatEntry[] = [];

	const visit = (node: MapNode, parentId: string | null, depth: number) => {
		const indent = '  '.repeat(depth + 1);
		lines.push(`${indent}${node.id}[x]`);
		const stats = subtrees.get(node.id)!;
		const isVirt = depth === 0 && isVirtualRoot;
		const inline = isVirt ? null : topicInline(node, refs);
		entries.push({
			mapNode: node,
			parentId,
			depth,
			isVirtualRoot: isVirt,
			progressDone: stats.done,
			progressTotal: stats.total,
			hasNote: node.notes.some((line) => line.trim() !== '') || !!node.section?.tail.some((line) => line.trim()),
			hasLink: inline?.tokens.some(t => t.link) ?? false,
			empty: inline?.label() === '',
			image: isVirt ? null : topicImage(node, refs),
			tags: inline?.tags ?? [],
		});
		if (depth > 0 && collapsedIds.has(node.id)) return;
		for (const child of node.children) {
			visit(child, node.id, depth + 1);
		}
	};

	visit(root, null, 0);
	return { source: lines.join('\n'), entries };
}

function nodeClasses(
	entry: FlatEntry,
	collapsedIds: ReadonlySet<string>,
	focusedIds: ReadonlySet<string> | null,
): string {
	const { mapNode, depth, isVirtualRoot, progressDone, progressTotal, hasNote, image, tags } = entry;
	const classes = [`sm-depth-${Math.min(depth, 4)}`];
	if (isVirtualRoot) classes.push('sm-virtual-root');
	if (mapNode.children.length > 0) classes.push('sm-has-children');
	if (depth > 0 && collapsedIds.has(mapNode.id) && mapNode.children.length > 0) {
		classes.push('sm-collapsed');
	}
	if (mapNode.task !== null) {
		classes.push('sm-task');
		classes.push('sm-task-' + taskState(mapNode.task));
	} else if (progressTotal > 0) {
		classes.push('sm-has-progress');
		if (progressDone >= progressTotal) classes.push('sm-progress-complete');
	}
	if (image) classes.push('sm-has-image');
	if (entry.hasLink) classes.push('sm-has-link');
	if (hasNote) classes.push('sm-has-note');
	if (tags.length > 0) classes.push('sm-has-tags');
	if (entry.empty) classes.push('sm-empty');
	if (focusedIds && focusedIds.has(mapNode.id)) classes.push('sm-focused');
	return classes.join(' ');
}

function iconFor(entry: FlatEntry): string | undefined {
	const { mapNode, depth, isVirtualRoot, progressDone, progressTotal, image } = entry;
	if (isVirtualRoot) {
		return progressTotal > 0 ? `progress:${progressDone}:${progressTotal}` : undefined;
	}
	if (mapNode.task !== null) {
		return 'task-' + taskState(mapNode.task);
	}
	if (progressTotal > 0) {
		return `progress:${progressDone}:${progressTotal}`;
	}
	if (image) {
		return 'image';
	}
	if (depth > 0 && entry.hasLink) {
		return 'link';
	}
	return undefined;
}

function parseTranslate(transform: string | null): { x: number; y: number } {
	if (!transform) return { x: 0, y: 0 };
	const match = TRANSLATE_RE.exec(transform);
	if (!match) return { x: 0, y: 0 };
	return {
		x: Number.parseFloat(match[1] ?? '0') || 0,
		y: Number.parseFloat(match[2] ?? '0') || 0,
	};
}

function createSvgEl<K extends keyof SVGElementTagNameMap>(
	doc: Document,
	tag: K,
	attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
	const el = doc.createElementNS(SVG_NS, tag);
	for (const [k, v] of Object.entries(attrs)) {
		el.setAttribute(k, String(v));
	}
	return el;
}

/** Where Pele drew each line of a node's label, for rebuilding the height it gave the topic. */
function labelParts(nodeEl: SVGGElement, fontSize: number): LabelPart[] {
	const parts: LabelPart[] = [];
	const num = (el: Element, attr: string) => Number.parseFloat(el.getAttribute(attr) ?? '');
	// Pele sets text baselines 0.35 em below the line center.
	const addLine = (el: Element) => {
		const y = num(el, 'y');
		if (Number.isFinite(y)) parts.push({ center: y - fontSize * 0.35 });
	};
	nodeEl.querySelectorAll(':scope > text.pele-label').forEach((label) => {
		const spans = label.querySelectorAll('tspan[y]');
		if (spans.length > 0) spans.forEach(addLine);
		else addLine(label);
	});
	nodeEl.querySelectorAll(':scope > svg.pele-math').forEach((part) => {
		const y = num(part, 'y');
		const height = num(part, 'height');
		if (Number.isFinite(y) && Number.isFinite(height)) parts.push({ center: y + height / 2, partHeight: height });
	});
	return parts;
}

/** A right-angled branch with rounded corners; siblings share the trunk halfway along. */
function elbowPath(x0: number, y0: number, x1: number, y1: number, axis: 'h' | 'v'): string {
	const f = (n: number) => (Math.round(n * 100) / 100).toString();
	if (axis === 'v') {
		const my = (y0 + y1) / 2;
		const dx = x1 - x0;
		if (Math.abs(dx) < 0.5) return `M${f(x0)},${f(y0)}V${f(y1)}`;
		const sx = Math.sign(dx);
		const sy = Math.sign(y1 - y0) || 1;
		const r = Math.min(8, Math.abs(dx) / 2, Math.abs(my - y0));
		return `M${f(x0)},${f(y0)}V${f(my - sy * r)}Q${f(x0)},${f(my)} ${f(x0 + sx * r)},${f(my)}` +
			`H${f(x1 - sx * r)}Q${f(x1)},${f(my)} ${f(x1)},${f(my + sy * r)}V${f(y1)}`;
	}
	const mx = (x0 + x1) / 2;
	const dy = y1 - y0;
	if (Math.abs(dy) < 0.5) return `M${f(x0)},${f(y0)}H${f(x1)}`;
	const sx = Math.sign(x1 - x0) || 1;
	const sy = Math.sign(dy);
	const r = Math.min(8, Math.abs(dy) / 2, Math.abs(mx - x0));
	return `M${f(x0)},${f(y0)}H${f(mx - sx * r)}Q${f(mx)},${f(y0)} ${f(mx)},${f(y0 + sy * r)}` +
		`V${f(y1 - sy * r)}Q${f(mx)},${f(y1)} ${f(mx + sx * r)},${f(y1)}H${f(x1)}`;
}

/**
 * Renders the MapDoc with Pele and mounts the resulting SVG into `hostEl`.
 * Returns layout metrics for navigation, hit-testing, and inline editing.
 */
export function renderMindmapInto(hostEl: HTMLElement, params: RenderParams): RenderedMap {
	ensureRegistered();

	const {
		doc,
		fileTitle,
		selectedId,
		collapsedIds,
		focusedIds,
		layout,
		nodeStyle,
		branchStyle,
		branchShape,
		spacing,
		math,
		fontFamily,
		fontSize,
		maxNodeWidth,
		idPrefix,
	} = params;
	const isVirtualRoot = doc.mode === 'file';
	const stats = indexSubtrees(doc.root);
	const { source, entries } = buildSkeleton(doc.root, stats, collapsedIds, isVirtualRoot, doc.references);
	const keys = new Map<string, string>();

	const measurer = params.widths.begin(hostEl.ownerDocument, fontFamily);
	const labels = new RichLabels(params.widths, idPrefix, fontSize, maxNodeWidth, math, doc.references);
	const model = parse(source) as unknown as PeleMindmapModel;
	const entryById = new Map<string, FlatEntry>();
	for (const entry of entries) entryById.set(entry.mapNode.id, entry);

	model.nodes.forEach((pNode: PeleMindmapNode, idx: number) => {
		const entry = entries[idx];
		if (!entry) return;
		pNode.type = 0;
		const node = entry.mapNode;
		const previews = topicPreviews(doc, node);
		const direct = !entry.isVirtualRoot && !entry.image && (
			(previews[0]?.kind === 'code' && /^(`{3,}|~{3,})/.test(node.text)) ||
			(previews[0]?.kind === 'note' && /^!\[\[[^\]]+\]\]$/.test(node.text))
		);
		const count = params.related?.neighbours.get(node.id)?.size ?? 0;
		if (count && entry.hasNote && params.related?.onlyReferences(node)) entry.hasNote = false;
		const label = entry.isVirtualRoot ? fileTitle || t('untitledNote') : direct ? (count ? labels.crossLinkBadge(count) : '') :
			labels.label(node, entry.image, entry.image ? params.imageSource?.(entry.image) : undefined, count);
		pNode.descr = previews.length ? labels.withPreviews(label, previews, params.queueExcerpt) : label;
		pNode.class = nodeClasses(entry, collapsedIds, focusedIds);
		const icon = iconFor(entry);
		if (icon) pNode.icon = icon;
		// Preview callbacks, MathJax and vault URLs belong to this render only.
		if (!previews.length && !entry.image && !hasQuotedLabel(node) && !node.text.includes('$') &&
			!(doc.references?.size && node.text.includes('['))) {
			keys.set(node.id, JSON.stringify([entry.isVirtualRoot ? fileTitle : node.text, node.task, pNode.class,
				icon, count, entry.parentId, entry.depth, collapsedIds.has(node.id) ? stats.get(node.id)?.count : 0]));
		}
	});

	const PADDING = 68;
	const isCompact = layout === 'compact';
	const result = render(model, {
		measurer,
		fontFamily,
		fontSize,
		padding: PADDING,
		responsive: false,
		autoDirection: isCompact,
		maxWidth: isCompact ? Math.max(520, maxNodeWidth + 280) : undefined,
		directionBreakpoint: isCompact ? 100000 : undefined,
		idPrefix,
		icons: resolveIcon,
		math: labels.resolver,
		config: { mindmap: { maxNodeWidth } },
	});

	const parser = new DOMParser();
	const parsedDoc = parser.parseFromString(result.svg, 'image/svg+xml');
	const previous = params.previous;
	const update = previous && isCompact && !focusedIds
		? prepareOutlineUpdate(previous, parsedDoc.documentElement, keys, spacing !== 'normal', parseTranslate) : undefined;
	let imported = hostEl.ownerDocument.importNode(parsedDoc.documentElement, true) as unknown as SVGSVGElement;
	const reused = previous && !update ? reuseTopics(imported, previous, keys) : null;

	labels.mount(imported);
	params.widths.finish();
	if (focusedIds) imported.classList.add('sm-focus-mode');
	imported.setAttribute('data-layout', layout);

	if (update) {
		imported.setAttribute('aria-hidden', 'true');
		imported.classList.add('sm-measure-rows');
		hostEl.appendChild(imported);
	} else if (previous) {
		const svg = previous.svg;
		for (const name of ['viewBox', 'width', 'height', 'class']) svg.setAttribute(name, imported.getAttribute(name) ?? '');
		svg.replaceChildren(...Array.from(imported.childNodes));
		imported = svg;
	} else {
		hostEl.empty();
		hostEl.appendChild(imported);
	}

	// Inspect Pele's top-level root translation group.
	const rootGroup = imported.querySelector(':scope > g[transform]');
	let rootOffset = parseTranslate(rootGroup?.getAttribute('transform') ?? null);
	let svgWidth = result.width;
	let svgHeight = result.height;

	let nodes = new Map<string, NodeLayout>();
	const ownerDoc = hostEl.ownerDocument;
	const nodeGroups = imported.querySelectorAll<SVGGElement>('g.pele-node');

	// Pass 1: Measure every Pele-rendered node box before adding decorative overlays.
	let rightBranches = 0;
	const measuredBoxes = new Map<string, MeasuredBox>();
	nodeGroups.forEach((nodeEl) => {
		const id = nodeEl.getAttribute('data-id');
		if (!id) return;
		if (layout === 'balanced' && params.previousSplit !== undefined && entryById.get(id)?.depth === 1 &&
			parseTranslate(nodeEl.getAttribute('transform')).x > 0) rightBranches++;
		const cached = reused?.get(id);
		if (cached) {
			measuredBoxes.set(id, cached);
			return;
		}
		const existingRect = nodeEl.querySelector<SVGRectElement>(':scope > rect');
		if (existingRect) {
			const width = Number.parseFloat(existingRect.getAttribute('width') ?? '80') || 80;
			const height = Number.parseFloat(existingRect.getAttribute('height') ?? '30') || 30;
			const rx = Number.parseFloat(existingRect.getAttribute('rx') ?? '14') || 14;
			measuredBoxes.set(id, { width, height, rx, hasRect: true });
		} else {
			let width = 80;
			let height = 30;
			let rx = 10;
			try {
				const box = nodeEl.getBBox();
				// Hidden or detached panes report a zero bbox; fall through to the text estimate.
				if (box.width < 1 && box.height < 1) throw new Error('zero bbox');
				const symW = Math.max(Math.abs(box.x), Math.abs(box.x + box.width)) * 2;
				const symH = Math.max(Math.abs(box.y), Math.abs(box.y + box.height)) * 2;
				width = Math.max(box.width + 20, symW + 16, 44);
				height = Math.max(box.height + 10, symH + 8, 28);
				rx = Math.min(10, height / 2);
			} catch {
				// Canvas metrics work without a layout, so estimate the box from the label text.
				// The next visible render re-measures exactly and self-heals any slack.
				const entry = entryById.get(id);
				const weight = entry?.depth === 0 ? 650 : entry?.depth === 1 ? 560 : 400;
				const textWidth = measureTextWidth(ownerDoc, `${weight} ${fontSize}px ${fontFamily}`, nodeEl.textContent ?? '');
				width = Math.min(Math.max(textWidth + 20, 44), maxNodeWidth + 60);
				height = Math.max(peleTextHeight(fontSize, labelParts(nodeEl, fontSize)) + 10, 28);
				rx = Math.min(10, height / 2);
			}
			measuredBoxes.set(id, { width, height, rx, hasRect: false });
		}
	});

	// Pass 2: Lay out every arrangement except Pele's own two at normal spacing, which Pele already placed.
	let rowSizes: ReadonlyMap<string, BoxSize> | undefined;
	let customPositions: ReadonlyMap<string, NodePlacement> | undefined;
	const customEdgeByChild = new Map<string, string>();
	const customSideByNode = new Map<string, -1 | 0 | 1>();
	const peleLaidOut = layout === 'balanced' || layout === 'compact';

	const stabilize = layout === 'balanced' && params.previousSplit !== undefined && rightBranches !== params.previousSplit;
	if (!peleLaidOut || spacing !== 'normal' || stabilize) {
		let sizes: ReadonlyMap<string, BoxSize> = measuredBoxes;
		if (peleLaidOut) {
			// Re-spacing must start from the boxes Pele spaced, not the larger hit boxes drawn around text.
			const placed = new Map<string, PelePlacement>();
			const textHeights = new Map<string, number>();
			nodeGroups.forEach((nodeEl) => {
				const id = nodeEl.getAttribute('data-id');
				const measured = id ? measuredBoxes.get(id) : undefined;
				if (!id || !measured) return;
				const at = parseTranslate(nodeEl.getAttribute('transform'));
				placed.set(id, { ...at, box: measured.hasRect ? { width: measured.width, height: measured.height } : undefined });
				if (!measured.hasRect) textHeights.set(id, peleTextHeight(fontSize, labelParts(nodeEl, fontSize)));
			});
			update?.restoreRowSizes(placed);
			sizes = recoverPeleBoxes(doc.root, layout, collapsedIds, placed,
				(id) => textHeights.get(id) ?? Math.round(fontSize * 1.5));
		}
		const computed = computeCustomLayout(doc.root, layout, sizes, collapsedIds, spacing, params.previousSplit);
		if (isCompact) rowSizes = sizes;
		customPositions = computed.positions;
		nodeGroups.forEach((nodeEl) => {
			const id = nodeEl.getAttribute('data-id');
			if (!id) return;
			const pos = computed.positions.get(id);
			if (!pos) return;
			nodeEl.setAttribute('transform', `translate(${Math.round(pos.x * 100) / 100},${Math.round(pos.y * 100) / 100})`);
			customSideByNode.set(id, pos.side);
		});
		for (const edge of computed.edges) {
			customEdgeByChild.set(edge.childId, edge.d);
		}
		svgWidth = Math.ceil(computed.maxX - computed.minX + PADDING * 2);
		svgHeight = Math.ceil(computed.maxY - computed.minY + PADDING * 2);
		rootOffset = {
			x: Math.round((PADDING - computed.minX) * 100) / 100,
			y: Math.round((PADDING - computed.minY) * 100) / 100,
		};
		rootGroup?.setAttribute('transform', `translate(${rootOffset.x},${rootOffset.y})`);
		imported.setAttribute('viewBox', `0 0 ${svgWidth} ${svgHeight}`);
		imported.setAttribute('width', String(svgWidth));
		imported.setAttribute('height', String(svgHeight));
	}

	// Collect final node positions for exact box-edge-to-box-edge curve routing.
	const finalPosById = new Map<string, { x: number; y: number }>();
	nodeGroups.forEach((nodeEl) => {
		const id = nodeEl.getAttribute('data-id');
		if (!id) return;
		finalPosById.set(id, parseTranslate(nodeEl.getAttribute('transform')));
	});

	const fmtNum = (n: number) => (Math.round(n * 100) / 100).toString();
	const isHorizontalLayout = layout === 'balanced' || layout === 'right' || layout === 'left';
	// Compact and radial keep their own branch shapes; only curves can taper.
	const elbow = branchShape === 'elbow' && layout !== 'compact' && layout !== 'radial';
	const useTaper = branchStyle === 'tapered' && !isCompact && !elbow;

	// Pass 3: Decorate edges in Pele's exact DFS emission order (entries[1..n-1]).
	const allEdges = imported.querySelectorAll<SVGPathElement>('g.pele-branch > g.pele-edges > path.pele-edge');
	allEdges.forEach((edgeEl, idx) => {
		const entry = update ? entryById.get(update.changed[idx]!) : entries[idx + 1];
		if (!entry) return;
		entry.edge = edgeEl;
		edgeEl.setAttribute('data-child-id', entry.mapNode.id);
		if (entry.parentId) edgeEl.setAttribute('data-parent-id', entry.parentId);
		edgeEl.setAttribute('data-depth', String(entry.depth));
		if (entry.depth === 1) edgeEl.classList.add('sm-edge-primary');
		else if (entry.depth >= 3) edgeEl.classList.add('sm-edge-deep');

		const customD = customEdgeByChild.get(entry.mapNode.id);
		if (customD) edgeEl.setAttribute('d', customD);

		// Snap horizontal edges accurately to outer visual borders so lines never poke inside cards/pills
		// and primary stems fan gently along the central topic's curved stadium border.
		if (isHorizontalLayout && entry.parentId) {
			const pPos = finalPosById.get(entry.parentId);
			const cPos = finalPosById.get(entry.mapNode.id);
			const pBox = measuredBoxes.get(entry.parentId);
			const cBox = measuredBoxes.get(entry.mapNode.id);
			if (pPos && cPos && pBox && cBox) {
				const dir = cPos.x >= pPos.x ? 1 : -1;
				let startY = pPos.y;
				let startInset = 0;
				if (entry.depth === 1 && !elbow) {
					const maxFan = Math.min(pBox.height * 0.28, 11);
					const norm = Math.max(-1, Math.min(1, (cPos.y - pPos.y) / 140));
					const dy = norm * maxFan;
					startY = pPos.y + dy;
					const r = Math.min(pBox.rx, pBox.height / 2);
					if (r > Math.abs(dy)) {
						startInset = r - Math.sqrt(r * r - dy * dy);
					}
				}
				const x0 = pPos.x + dir * (pBox.width / 2 - startInset);
				const x1 = cPos.x - dir * (cBox.width / 2);
				const y1 =
					nodeStyle === 'organic' && !cBox.hasRect && entry.depth > 0
						? cPos.y + cBox.height / 2 - 2
						: cPos.y;
				const span = x1 - x0;
				const cx1 = x0 + span * 0.52;
				const cx2 = x0 + span * 0.48;
				edgeEl.setAttribute(
					'd',
					elbow
						? elbowPath(x0, startY, x1, y1, 'h')
						: `M${fmtNum(x0)},${fmtNum(startY)}C${fmtNum(cx1)},${fmtNum(startY)} ${fmtNum(cx2)},${fmtNum(y1)} ${fmtNum(x1)},${fmtNum(y1)}`,
				);
			}
		} else if (elbow && layout === 'vertical' && entry.parentId) {
			const pPos = finalPosById.get(entry.parentId);
			const cPos = finalPosById.get(entry.mapNode.id);
			const pBox = measuredBoxes.get(entry.parentId);
			const cBox = measuredBoxes.get(entry.mapNode.id);
			if (pPos && cPos && pBox && cBox) {
				edgeEl.setAttribute('d', elbowPath(pPos.x, pPos.y + pBox.height / 2, cPos.x, cPos.y - cBox.height / 2, 'v'));
			}
		}

		if (focusedIds && focusedIds.has(entry.mapNode.id) && (!entry.parentId || focusedIds.has(entry.parentId))) {
			edgeEl.classList.add('sm-focused');
		}

		if (useTaper) {
			const rawD = edgeEl.getAttribute('d') ?? '';
			const { startRadius, endRadius } = taperWidthsForDepth(entry.depth);
			const tapered = buildTaperedBranchPath(rawD, startRadius, endRadius);
			if (tapered) {
				const branchStroke = edgeEl.parentElement?.getAttribute('stroke') ?? 'var(--pele-series-1)';
				edgeEl.setAttribute('d', tapered);
				edgeEl.setAttribute('fill', branchStroke);
				edgeEl.setAttribute('stroke', 'none');
				edgeEl.classList.add('sm-edge-tapered');
			}
		}
	});

	// Pass 4: Decorate nodes (leaf backgrounds, underlines, focus rings, tags, notes, collapse & '+' handles).
	nodeGroups.forEach((nodeEl) => {
		const id = nodeEl.getAttribute('data-id');
		if (!id) return;
		const entry = entryById.get(id);
		const boxInfo = measuredBoxes.get(id);
		if (!entry || !boxInfo) return;

		const pos = parseTranslate(nodeEl.getAttribute('transform'));
		const side: -1 | 0 | 1 =
			customSideByNode.get(id) ?? (entry.depth === 0 ? 0 : isCompact ? 1 : pos.x < -0.5 ? -1 : 1);

		let section = -1;
		const branchParent = nodeEl.closest('g.pele-branch');
		if (branchParent) {
			const match = /pele-section-(\d+)/.exec(branchParent.getAttribute('class') ?? '');
			if (match) section = Number.parseInt(match[1] ?? '0', 10) % 8;
		}
		const branchColor = section >= 0 ? `var(--pele-series-${section + 1})` : 'var(--interactive-accent)';

		const { width, height } = boxInfo;
		if (!reused?.has(id)) decorateTopic(ownerDoc, nodeEl, entry, boxInfo, branchColor, nodeStyle, isHorizontalLayout);

		// Collapse dot at the start of the topic's child branches, in the branch color. Expanded it
		// shows on hover or selection; collapsed it becomes an outlined count of hidden topics.
		const hasChildren = entry.mapNode.children.length > 0;
		const isCollapsed = entry.depth > 0 && collapsedIds.has(id) && hasChildren;
		const axis = branchAxis(layout, entry.depth, pos, width, height, side);
		const { ux, uy, px, py } = axis;
		let tail = 0;
		let tailHit = 0;

		if (entry.depth > 0 && hasChildren) {
			const toggleG = createSvgEl(ownerDoc, 'g', {
				class: isCollapsed ? 'sm-collapse-btn sm-is-collapsed' : 'sm-collapse-btn sm-is-expanded',
				'data-action': 'toggle-collapse',
				'data-id': id,
				color: branchColor,
			});
			const hiddenCount = isCollapsed ? stats.get(id)!.count : null;
			const geo = collapseGeometry(axis, hiddenCount);
			({ tail, tailHit } = geo);
			toggleG.appendChild(createSvgEl(ownerDoc, 'circle', { class: 'sm-hit-area', r: geo.hit }));
			if (geo.badge) {
				const { width: badgeW, height: badgeH } = geo.badge;
				toggleG.appendChild(
					createSvgEl(ownerDoc, 'rect', {
						x: -badgeW / 2,
						y: -badgeH / 2,
						width: badgeW,
						height: badgeH,
						rx: badgeH / 2,
					}),
				);
				const labelEl = createSvgEl(ownerDoc, 'text', { x: 0, y: 3.6, 'text-anchor': 'middle' });
				labelEl.textContent = String(hiddenCount);
				toggleG.appendChild(labelEl);
			} else {
				toggleG.appendChild(createSvgEl(ownerDoc, 'circle', { class: 'sm-collapse-dot', r: DOT_R }));
			}
			toggleG.setAttribute('transform', `translate(${round2(px + ux * geo.at)}, ${round2(py + uy * geo.at)})`);
			nodeEl.appendChild(toggleG);
		}

		// Distance from the branch start to the nearest visible child along the branch direction.
		let reach = Infinity;
		const hasVisibleKids = hasChildren && !isCollapsed;
		if (hasVisibleKids && layout !== 'compact' && layout !== 'radial') {
			for (const child of entry.mapNode.children) {
				const cPos = finalPosById.get(child.id);
				const cBox = measuredBoxes.get(child.id);
				if (!cPos || !cBox) continue;
				const ahead = (cPos.x - pos.x) * ux + (cPos.y - pos.y) * uy;
				if (ahead <= 0) continue;
				const nearEdge = ahead - (Math.abs(ux) * cBox.width) / 2 - (Math.abs(uy) * cBox.height) / 2;
				reach = Math.min(reach, nearEdge - (px * ux + py * uy));
			}
		}
		const addHandle = addHandleSpec(axis, tail, tailHit, reach, hasVisibleKids && layout !== 'compact');

		if (entry.depth === 0) nodeEl.classList.add('sm-is-root');
		if (section >= 0) nodeEl.setAttribute('data-section', String(section));
		nodeEl.setAttribute('data-side', String(side));

		const key = keys.get(id);
		nodes.set(id, {
			id,
			cache: key ? { key, box: boxInfo, row: rowSizes?.get(id) } : undefined,
			x: pos.x,
			y: pos.y,
			svgX: rootOffset.x + pos.x,
			svgY: rootOffset.y + pos.y,
			width,
			height,
			side,
			section,
			el: nodeEl,
			edge: entry.edge,
			addHandle,
		});
	});

	if (update && previous) {
		nodes = update.finish(imported, nodes, customPositions, customEdgeByChild);
		imported = previous.svg;
	}
	if (selectedId) {
		const selected = nodes.get(selectedId);
		if (selected) showSelection(selected, layout);
	}

	return {
		svg: imported,
		width: svgWidth,
		height: svgHeight,
		rootOffsetX: rootOffset.x,
		rootOffsetY: rootOffset.y,
		nodes,
		stats,
	};
}

function decorateTopic(
	ownerDoc: Document, nodeEl: SVGGElement, entry: FlatEntry, boxInfo: MeasuredBox,
	branchColor: string, nodeStyle: NodeStyleId, isHorizontalLayout: boolean,
): void {
	const id = entry.mapNode.id;
	// Color task checkboxes & progress rings harmoniously with their branch.
	const branchIcon = nodeEl.querySelector<SVGSVGElement>(
		'svg.pele-icon[data-icon^="progress:"], svg.pele-icon[data-icon^="task-"]',
	);
	if (branchIcon) {
		branchIcon.setAttribute('color', branchColor);
		if (taskState(entry.mapNode.task) === 'custom') {
			const glyph = createSvgEl(ownerDoc, 'text', {
				x: 12, y: 17, 'text-anchor': 'middle', 'font-size': 15, 'font-weight': 650, fill: 'currentColor', stroke: 'none',
			});
			glyph.textContent = entry.mapNode.task;
			branchIcon.appendChild(glyph);
		}
	}

	const { width, height, rx, hasRect } = boxInfo;

	if (!hasRect) {
		const leafBg = createSvgEl(ownerDoc, 'rect', {
			class: 'sm-leaf-bg',
			x: -width / 2,
			y: -height / 2,
			width,
			height,
			rx,
		});
		nodeEl.insertBefore(leafBg, nodeEl.firstChild);

		if (nodeStyle === 'organic' && entry.depth > 0) {
			const lineY = height / 2 - 2;
			const lineHalf = isHorizontalLayout ? width / 2 : Math.max(12, width / 2 - 6);
			const underline = createSvgEl(ownerDoc, 'line', {
				class: 'sm-underline',
				x1: -lineHalf,
				y1: lineY,
				x2: lineHalf,
				y2: lineY,
				stroke: branchColor,
			});
			nodeEl.appendChild(underline);
		}
	}

	// Selection / drop-target focus ring.
	const ringPad = entry.depth === 0 ? 5 : 4;
	const ring = createSvgEl(ownerDoc, 'rect', {
		class: 'sm-ring',
		x: -(width / 2 + ringPad),
		y: -(height / 2 + ringPad),
		width: width + ringPad * 2,
		height: height + ringPad * 2,
		rx: rx + ringPad * 0.75,
	});
	nodeEl.insertBefore(ring, nodeEl.firstChild);

	// Light note mark just outside the top-right corner, clear of the rounded border.
	if (entry.hasNote) {
		const noteX = width / 2 + 1.5;
		const noteY = -height / 2 - 1.5;
		const noteG = createSvgEl(ownerDoc, 'g', {
			class: 'sm-note-btn',
			'data-action': 'edit-note',
			'data-id': id,
			transform: `translate(${noteX}, ${noteY})`,
		});
		noteG.appendChild(createSvgEl(ownerDoc, 'circle', { class: 'sm-hit-area', r: 11 }));
		noteG.appendChild(
			createSvgEl(ownerDoc, 'path', {
				d: 'M-2.8-2.2h5.6M-2.8 0h5.6M-2.8 2.2h3.6',
			}),
		);
		nodeEl.appendChild(noteG);
	}
}

// Selection changes never affect Pele layout. Keep the same node groups and move the + handle.
function showSelection(node: NodeLayout, layout: LayoutId, handle?: SVGGElement | null): void {
	const { el, width, height, side, id, section } = node;
	el.classList.add('sm-selected');
	const doc = el.ownerDocument;
	const spec =
		node.addHandle ??
		addHandleSpec(branchAxis(layout, side === 0 ? 0 : 1, { x: node.x, y: node.y }, width, height, side), 0, 0, Infinity, false);
	if (!handle) {
		handle = createSvgEl(doc, 'g', { class: 'sm-add-btn', 'data-action': 'add-child' });
		handle.appendChild(createSvgEl(doc, 'circle', { class: 'sm-hit-area', r: 16 }));
		handle.appendChild(createSvgEl(doc, 'line', { class: 'sm-add-stub' }));
		handle.appendChild(createSvgEl(doc, 'circle', { class: 'sm-add-bg', r: ADD_R }));
		handle.appendChild(createSvgEl(doc, 'path', { d: 'M-3.6 0h7.2M0-3.6v7.2' }));
	}
	handle.querySelector('circle.sm-hit-area')?.setAttribute('r', String(spec.hit));
	const stub = handle.querySelector('line.sm-add-stub');
	if (stub) {
		const [x1, y1, x2, y2] = spec.stub;
		stub.setAttribute('x1', String(x1));
		stub.setAttribute('y1', String(y1));
		stub.setAttribute('x2', String(x2));
		stub.setAttribute('y2', String(y2));
		stub.setAttribute('visibility', x1 === x2 && y1 === y2 ? 'hidden' : 'visible');
	}
	handle.setAttribute('color', section >= 0 ? `var(--pele-series-${section + 1})` : 'var(--interactive-accent)');
	handle.setAttribute('data-id', id);
	handle.setAttribute('transform', `translate(${spec.x},${spec.y})`);
	el.appendChild(handle);
}

export function updateSelection(
	map: RenderedMap,
	previousId: string | null,
	id: string,
	layout: LayoutId,
	focusedIds?: ReadonlySet<string> | null,
): void {
	const previous = previousId ? map.nodes.get(previousId) : undefined;
	const next = map.nodes.get(id);
	const handle = previous?.el.querySelector<SVGGElement>('g.sm-add-btn');
	previous?.el.classList.remove('sm-selected');
	if (next) showSelection(next, layout, handle);
	else handle?.remove();

	// An active tag is independent of selection. Only branch focus follows the cursor.
	if (focusedIds !== undefined) updateFocus(map, focusedIds);
}

export function updateFocus(map: RenderedMap, focusedIds: ReadonlySet<string> | null): void {
	map.svg.classList.toggle('sm-focus-mode', focusedIds !== null);
	for (const node of map.nodes.values()) {
		node.el.classList.toggle('sm-focused', focusedIds?.has(node.id) ?? false);
	}
	map.svg.querySelectorAll<SVGPathElement>('path.pele-edge[data-child-id]').forEach((edge) => {
		const { childId, parentId } = edge.dataset;
		edge.classList.toggle('sm-focused', !!(focusedIds && childId && parentId &&
			focusedIds.has(childId) && focusedIds.has(parentId)));
	});
}

/** Only open ↔ done keeps the icon slots and the number of counted tasks unchanged. */
export function updateTask(map: RenderedMap, root: MapNode, id: string, previous: string | null): boolean {
	const chain = pathTo(root, id);
	const task = chain?.pop();
	if (!task || !chain) return false;
	const before = taskState(previous);
	const after = taskState(task.task);
	if (!((before === 'open' && after === 'done') || (before === 'done' && after === 'open'))) return false;
	const parser = new DOMParser();
	for (const node of [task, ...chain]) {
		const layout = map.nodes.get(node.id);
		if (layout) layout.cache = undefined;
		if (node !== task) {
			const stats = map.stats.get(node.id)!;
			stats.done += after === 'done' ? 1 : -1;
			if (node.task !== null) continue;
		}
		const group = layout?.el;
		const icon = group?.querySelector<SVGSVGElement>('svg.pele-icon');
		if (!group || !icon) return false;
		let name: string;
		if (node === task) {
			name = 'task-' + after;
			group.classList.replace('sm-task-' + before, 'sm-task-' + after);
		} else {
			const { done, total } = map.stats.get(node.id)!;
			name = `progress:${done}:${total}`;
			group.classList.toggle('sm-progress-complete', done === total);
		}
		const fragment = parser.parseFromString(`<svg xmlns="${SVG_NS}">${resolveIcon(name)}</svg>`, 'image/svg+xml');
		icon.replaceChildren(...Array.from(fragment.documentElement.children));
		icon.setAttribute('data-icon', name);
	}
	return true;
}
