import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasOwnStyle, loadSettingsData, setNoteStyle, styleFor } from '../src/map-style';
import { DEFAULT_SETTINGS } from '../src/settings';

test('older data.json per-note layouts become note styles', () => {
	const settings = loadSettingsData({ defaultLayout: 'right', palette: 'nordic', noteLayouts: { 'a.md': 'radial' } });
	assert.equal(settings.defaultLayout, 'right');
	assert.equal(settings.palette, 'nordic');
	assert.deepEqual(settings.noteStyles, { 'a.md': { layout: 'radial' } });
	assert.ok(!('noteLayouts' in settings));
	assert.ok(!('layout' in settings));
	assert.equal(styleFor(settings, 'a.md').layout, 'radial');
	assert.equal(styleFor(settings, 'b.md').layout, 'right');
});

test('invalid values from data.json fall back to defaults', () => {
	const settings = loadSettingsData({
		spacing: 'huge', fontSize: 99, maxNodeWidth: '300', showShortcutHints: 'yes',
		noteStyles: { 'a.md': { spacing: 'loose', fontSize: 2, bogus: 1 }, 'b.md': { layout: 'nope' } },
	});
	assert.equal(settings.spacing, DEFAULT_SETTINGS.spacing);
	assert.equal(settings.fontSize, DEFAULT_SETTINGS.fontSize);
	assert.equal(settings.maxNodeWidth, DEFAULT_SETTINGS.maxNodeWidth);
	assert.equal(settings.showShortcutHints, true);
	assert.deepEqual(settings.noteStyles, { 'a.md': { spacing: 'loose' } });
});

test('a note stores only what differs from the defaults', () => {
	const settings = loadSettingsData({});
	setNoteStyle(settings, 'a.md', { spacing: 'loose', branchShape: 'elbow' });
	assert.deepEqual(settings.noteStyles['a.md'], { spacing: 'loose', branchShape: 'elbow' });
	assert.ok(hasOwnStyle(settings, 'a.md'));

	setNoteStyle(settings, 'a.md', { spacing: 'normal' });
	assert.deepEqual(settings.noteStyles['a.md'], { branchShape: 'elbow' });

	// A note left on the default follows later default changes.
	settings.spacing = 'compact';
	assert.equal(styleFor(settings, 'a.md').spacing, 'compact');

	setNoteStyle(settings, 'a.md', { branchShape: 'curved' });
	assert.ok(!('a.md' in settings.noteStyles));
	assert.ok(!hasOwnStyle(settings, 'a.md'));
});
