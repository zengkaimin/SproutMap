import { Platform } from 'obsidian';

const MAC_KEYS: Record<string, string> = { Mod: '⌘', Shift: '⇧', Alt: '⌥', Enter: '↵' };
const PC_KEYS: Record<string, string> = { Mod: 'Ctrl' };

/** Apple keyboards (macOS, iPadOS with a keyboard) use symbol keycaps; Windows and Linux spell keys out. */
export function isAppleKeyboard(): boolean {
	return !!(Platform.isMacOS || Platform.isIosApp);
}

/** `['Mod', 'Shift', 'F']` → `⌘⇧F` on Apple keyboards, `Ctrl+Shift+F` elsewhere. */
export function formatKeys(keys: string[], apple = isAppleKeyboard()): string {
	return apple ? keys.map((k) => MAC_KEYS[k] ?? k).join('') : keys.map((k) => PC_KEYS[k] ?? k).join('+');
}

export function withKeys(label: string, keys: string[], apple?: boolean): string {
	return `${label} (${formatKeys(keys, apple)})`;
}
