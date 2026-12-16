import { parseLinktext, resolveSubpath } from 'obsidian';
import type { App, TFile } from 'obsidian';
import { contentLines } from '../model/blocks';
import { displayText } from '../model/inline';
import { frontmatterEnd } from '../model/parse';
import type { QueueExcerpt } from '../render/block-preview';

type Draw = Parameters<QueueExcerpt>[1];

export function excerptLines(text: string): string[] {
	const result: string[] = [];
	const lines = text.split(/\r?\n/);
	const code: string[] = [];
	for (const [, raw] of contentLines(lines, 0, (start, end) => {
		for (let i = start + 1; i < end && code.length < 2; i++) {
			if (lines[i]?.trim()) code.push(lines[i]!);
		}
	})) {
		const line = displayText(raw.replace(/^\s*(?:#{1,6}|[-*+]|>)\s+/, ''))
			.replace(/(^|[\s(])(\*{1,3}|_{1,3})(\S.*?\S|\S)\2(?=$|[\s).,，。])/g, '$1$3');
		if (!line || /^[-=]+$/.test(line)) continue;
		result.push(line);
		if (result.length === 2) break;
	}
	return result.length ? result : code;
}

function section(app: App, file: TFile, subpath: string, text: string): string | null {
	if (!subpath) {
		const lines = text.split(/\r?\n/);
		return lines.slice(frontmatterEnd(lines)).join('\n').trimEnd();
	}
	const cache = app.metadataCache.getFileCache(file);
	const range = cache && resolveSubpath(cache, subpath);
	if (!range) return null;
	return text.slice(range.start.offset, range.end?.offset ?? text.length).trimEnd();
}

type Excerpt = string[] | null;
type Targets = Map<string, Draw[]>;

/** Index mounted cards by resolved file, retaining only their two-line excerpts between renders. */
export class NoteExcerpts {
	private requests: Targets = new Map();
	private files = new Map<TFile, Targets>();
	private missing = new Set<string>();
	private cache = new Map<TFile, Map<string, Excerpt>>();
	private pending = new Set<TFile>();
	private loading = new Map<TFile, Promise<string | null>>();
	private active = 0;

	constructor(private app: App, private source: () => TFile | null) {}

	beginRender(): void {
		this.requests.clear();
		this.missing.clear();
		this.files.clear();
		this.pending.clear();
	}

	reset(): void {
		this.beginRender();
		this.loading.clear();
		this.cache.clear();
	}

	queue: QueueExcerpt = (target, draw) => {
		const list = this.requests.get(target) ?? [];
		list.push(draw);
		this.requests.set(target, list);
	};

	private resolve(target: string) {
		const { path, subpath } = parseLinktext(target);
		const source = this.source();
		const file = path ? this.app.metadataCache.getFirstLinkpathDest(path, source?.path ?? '') : source;
		return file?.extension.toLowerCase() === 'md' ? { file, subpath } : null;
	}

	async read(target: string): Promise<string | null> {
		try {
			const dest = this.resolve(target);
			if (!dest) return null;
			const { file, subpath } = dest;
			return section(this.app, file, subpath, await this.app.vault.cachedRead(file));
		} catch {
			return null;
		}
	}

	private bind(): void {
		this.files.clear();
		this.missing.clear();
		this.pending.clear();
		for (const [key, draws] of this.requests) {
			const dest = this.resolve(key);
			if (!dest) {
				const name = parseLinktext(key).path.split('/').pop();
				if (name) this.missing.add(name.replace(/\.md$/i, '').toLowerCase());
				for (const draw of draws) draw(null);
				continue;
			}
			const { file, subpath } = dest;
			const targets = this.files.get(file) ?? new Map<string, Draw[]>();
			targets.set(subpath, [...(targets.get(subpath) ?? []), ...draws]);
			this.files.set(file, targets);
		}
		for (const file of this.cache.keys()) if (!this.files.has(file)) this.cache.delete(file);
		for (const [file, targets] of this.files) {
			const cached = this.cache.get(file);
			for (const [path, draws] of targets) {
				const lines = cached?.get(path);
				if (lines !== undefined) {
					for (const draw of draws) draw(lines);
				} else if (!this.loading.has(file)) this.pending.add(file);
			}
		}
	}

	async refresh(changed?: TFile): Promise<void> {
		if (changed) {
			this.cache.delete(changed);
			this.loading.delete(changed);
			if (this.missing.size && this.missing.has(changed.basename.toLowerCase())) this.bind();
			else if (this.files.has(changed)) this.pending.add(changed);
			else return;
		} else this.bind();
		const workers = Array.from({ length: Math.min(4 - this.active, this.pending.size) }, () => this.worker());
		await Promise.all([...workers, ...this.loading.values()]);
	}

	private async worker(): Promise<void> {
		this.active++;
		try {
			while (this.pending.size) {
				const file = this.pending.values().next().value!;
				this.pending.delete(file);
				const read = this.app.vault.cachedRead(file).catch(() => null);
				this.loading.set(file, read);
				const text = await read;
				// Remounts reuse the same read with new draw callbacks. Edits replace the read itself.
				if (this.loading.get(file) !== read) continue;
				this.loading.delete(file);
				const targets = this.files.get(file);
				if (!targets) continue;
				const excerpts = new Map<string, Excerpt>();
				for (const [path, draws] of targets) {
					const body = text === null ? null : section(this.app, file, path, text);
					const lines = body === null ? null : excerptLines(body);
					if (lines !== null) excerpts.set(path, lines);
					for (const draw of draws) draw(lines);
				}
				this.cache.set(file, excerpts);
			}
		} finally {
			this.active--;
		}
	}
}
