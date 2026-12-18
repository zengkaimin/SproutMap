import type { SproutMapSettings } from './settings';

export type NoteAccess = { mobile?: boolean; desktop?: boolean };

/** File preferences are independent across platforms, even when data.json is synced. */
export function readOnlyFor(settings: SproutMapSettings, path: string | undefined, mobile: boolean): boolean {
	const own = path ? settings.noteAccess?.[path] : undefined;
	return mobile ? own?.mobile ?? settings.readOnlyMobile : own?.desktop ?? settings.readOnlyDesktop;
}

export function setNoteAccess(settings: SproutMapSettings, path: string, mobile: boolean, locked: boolean | null): void {
	const key = mobile ? 'mobile' : 'desktop';
	const next = { ...settings.noteAccess[path] };
	if (locked === null) delete next[key];
	else next[key] = locked;
	if (next.mobile === undefined && next.desktop === undefined) delete settings.noteAccess[path];
	else settings.noteAccess[path] = next;
}

export function loadNoteAccess(raw: unknown): Record<string, NoteAccess> {
	const result: Record<string, NoteAccess> = {};
	if (!raw || typeof raw !== 'object') return result;
	for (const [path, value] of Object.entries(raw)) {
		if (!path.toLowerCase().endsWith('.md') || !value || typeof value !== 'object') continue;
		const { mobile, desktop } = value as NoteAccess;
		const entry: NoteAccess = {};
		if (typeof mobile === 'boolean') entry.mobile = mobile;
		if (typeof desktop === 'boolean') entry.desktop = desktop;
		if (Object.keys(entry).length) result[path] = entry;
	}
	return result;
}

/** Obsidian may report just the folder when moving or deleting a whole subtree. */
export function moveNotePreferences(settings: SproutMapSettings, oldPath: string, newPath?: string): boolean {
	let changed = false;
	function move<T>(entries: Record<string, T>) {
		for (const path of Object.keys(entries)) {
			if (path !== oldPath && !path.startsWith(oldPath + '/')) continue;
			if (newPath) entries[newPath + path.slice(oldPath.length)] = entries[path]!;
			delete entries[path];
			changed = true;
		}
	}
	move(settings.noteAccess);
	move(settings.noteStyles);
	return changed;
}
