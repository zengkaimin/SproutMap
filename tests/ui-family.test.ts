import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as obsidian from 'obsidian';
import type { App } from 'obsidian';
import { ALL_LAYOUTS } from '../src/settings';
import { ICONS, LAYOUT_ICONS, registerSproutIcons } from '../src/ui/icons';
import { openShortcutsModal } from '../src/ui/shortcuts-modal';

interface StubNode {
	tag: string;
	cls: string;
	text: string;
	children: StubNode[];
}

test('registerSproutIcons registers the brand and interface icons', () => {
	registerSproutIcons();
	const reg = (obsidian as unknown as { __registeredIcons: Map<string, string> }).__registeredIcons;

	const ids = Object.values(ICONS);
	assert.equal(ids.length, 39);
	assert.notEqual(reg.get(ICONS.lock), reg.get(ICONS.unlock));
	assert.equal(new Set(ids).size, ids.length, 'every icon ID must be unique');

	let duotoneCount = 0;
	for (const id of ids) {
		assert.ok(id.startsWith('sprout-map-i-'), `icon ${id} must use sprout-map-i- namespace`);
		const svg = reg.get(id);
		assert.ok(svg && svg.length > 20, `icon ${id} must have registered SVG body`);
		if (id === ICONS.logo) {
			assert.ok(svg.includes('fill="currentColor" stroke="none"'), 'logo must be a theme-aware filled mark');
		} else if (id !== ICONS.more) {
			assert.ok(svg.includes('stroke-width="7.6"'), `icon ${id} must use unified 7.6 stroke weight`);
		}
		if (svg.includes('class="sm-duo"')) {
			duotoneCount += 1;
		}
	}
	assert.ok(duotoneCount >= 28, 'majority of icon family must carry .sm-duo duotone accent layer');

	for (const layout of ALL_LAYOUTS) {
		const iconId = LAYOUT_ICONS[layout];
		assert.ok(reg.has(iconId), `layout ${layout} must map to a registered duotone schematic icon`);
	}
});

test('openShortcutsModal builds 4 grouped sections with mechanical <kbd> keycaps', () => {
	const captured: StubNode[] = [];
	const origOpen = obsidian.Modal.prototype.open;
	obsidian.Modal.prototype.open = function (this: obsidian.Modal) {
		origOpen.call(this);
		captured.push(this.contentEl as unknown as StubNode);
	};

	try {
		openShortcutsModal({} as App);
		assert.equal(captured.length, 1);
		const root = captured[0]!;
		assert.ok(root.cls.includes('sprout-map-shortcuts-modal'));
		const grid = root.children[0]!;
		assert.equal(grid.cls, 'sprout-map-shortcuts-grid');
		assert.equal(grid.children.length, 4);

		let kbdCount = 0;
		const walkStub = (n: StubNode): void => {
			if (n.tag === 'kbd' && n.cls === 'sprout-map-kbd') kbdCount += 1;
			for (const c of n.children) walkStub(c);
		};
		walkStub(grid);
		assert.ok(kbdCount >= 20, 'shortcuts modal must render mechanical kbd keycaps for all bindings');
	} finally {
		obsidian.Modal.prototype.open = origOpen;
	}
});
