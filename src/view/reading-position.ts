import type { App } from 'obsidian';
import type { LineIndex } from '../model/line-index';
import type { RenderedMap } from '../render/pele-renderer';
import type { ViewportController } from './viewport';

// Per vault and device. No title, note text or ephemeral render IDs are stored.
const KEY = 'sprout-map:outline-positions';
const LIMIT = 40;
type Storage = Pick<App, 'loadLocalStorage' | 'saveLocalStorage'>;

interface Position {
	path: string;
	line: number;
	lines: number;
	scale: number;
	dx: number;
	dy: number;
}

function positions(app: Storage): Position[] {
	try {
		const saved: unknown = app.loadLocalStorage(KEY);
		if (Array.isArray(saved)) return (saved as Position[]).filter(item =>
			typeof item?.path === 'string' && Number.isInteger(item.line) && item.line >= 0 &&
			Number.isInteger(item.lines) && item.lines > item.line &&
			Number.isFinite(item.scale) && item.scale > 0 && item.scale <= 3 &&
			Number.isFinite(item.dx) && Number.isFinite(item.dy)).slice(0, LIMIT);
	} catch { /* Storage can be unavailable. Opening the map must still work. */ }
	return [];
}

function write(app: Storage, items: Position[]) {
	try {
		app.saveLocalStorage(KEY, items.length ? items.slice(0, LIMIT) : null);
	} catch { /* Reading position is optional, including when storage is full. */ }
}

export function moveReadingPositions(app: Storage, oldPath: string, newPath?: string) {
	const saved = positions(app);
	const matches = (p: Position) => p.path === oldPath || p.path.startsWith(oldPath + '/');
	if (!saved.some(matches)) return;
	write(app, saved.flatMap(p => {
		if (!matches(p)) return [p];
		return newPath ? [{ ...p, path: newPath + p.path.slice(oldPath.length) }] : [];
	}));
}

/** Prefer the selection. A pan may have left it offscreen, so fall back to the nearest visible row. */
export function rememberOutline(app: Storage, path: string, map: RenderedMap, view: ViewportController,
	selected: string | null, index: () => LineIndex) {
	const { width, height } = view.viewportSize;
	if (width <= 0 || height <= 0) return;
	const saved = positions(app);
	const rest = saved.filter(p => p.path !== path);
	const { scale } = view;
	const center = view.viewportToSvg(width / 2, height / 2);
	let anchor: { id: string; dx: number; dy: number } | undefined;
	if (!view.isOverview) {
		for (const node of map.nodes.values()) {
			const dx = center.x - node.svgX, dy = center.y - node.svgY;
			if (Math.abs(dx * scale) > width / 2 || Math.abs(dy * scale) > height / 2) continue;
			if (node.id === selected || !anchor || Math.abs(dy) < Math.abs(anchor.dy)) {
				anchor = { id: node.id, dx, dy };
			}
			if (node.id === selected) break;
		}
	}
	if (anchor) {
		const rows = index();
		const line = rows.byId.get(anchor.id);
		if (line !== undefined && line >= 0) {
			rest.unshift({ path, line, lines: rows.lines.length, scale, dx: anchor.dx, dy: anchor.dy });
			write(app, rest);
			return;
		}
	}
	if (rest.length !== saved.length) write(app, rest);
}

export function resumeOutline(app: Storage, path: string, map: RenderedMap, view: ViewportController,
	minScale: number, index: () => LineIndex): string | undefined {
	const position = positions(app).find(p => p.path === path);
	if (!position) return;
	const rows = index();
	if (position.lines !== rows.lines.length) return;
	const id = rows.owners.get(position.line);
	const node = id && map.nodes.get(id);
	if (!node || rows.byId.get(node.id) !== position.line) return;
	view.scale = Math.max(minScale, position.scale);
	view.centerOn(node.svgX + position.dx, node.svgY + position.dy, false);
	view.ensureVisible(node.svgX, node.svgY, node.width, node.height, false);
	return node.id;
}
