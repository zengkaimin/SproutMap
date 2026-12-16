import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasStaleLabelBoxes, measureTextWidth } from '../src/render/text-check';
import { LabelWidths } from '../src/render/label-widths';

test('Pele checks font availability per style, caches ready widths and retries unloaded fonts', () => {
	const checks: string[] = [];
	let ready = false;
	let measurements = 0;
	const ctx = {
		font: '',
		measureText: (text: string) => {
			measurements++;
			return { width: text.length * (ready ? 10 : 7) };
		},
	};
	const doc = {
		createElement: () => ({ getContext: () => ctx }),
		fonts: { size: 2, check: (font: string, text: string) => { checks.push(font + ':' + text); return ready; } },
	} as unknown as Document;
	const widths = new LabelWidths();
	const first = widths.begin(doc, 'Arial')!;
	assert.equal(first.width('文A', 15, 0), 14);
	assert.equal(first.width('文B', 15, 0), 14);
	first.width('文A', 15, 3);
	widths.finish();
	assert.deepEqual(checks, ['15px Arial:文AB', 'italic bold 15px Arial:文A']);
	ready = true;
	assert.equal(widths.begin(doc, 'Arial')!.width('文A', 15, 0), 20);
	widths.finish();
	assert.equal(widths.begin(doc, 'Arial')!.width('文A', 15, 0), 20);
	widths.finish();
	assert.equal(measurements, 4);
	widths.clear();
	widths.begin(doc, 'Arial')!.width('文A', 15, 0);
	widths.finish();
	assert.equal(measurements, 5);
});

// A node stub: `labelWidth` is what the label really measures now; null means no label element.
function node(width: number, labelWidth: number | null, throws = false) {
	return {
		width,
		el: {
			querySelector: () => {
				if (labelWidth === null) return null;
				return {
					getBBox: () => {
						if (throws) throw new Error('detached');
						return { width: labelWidth };
					},
				};
			},
		} as unknown as SVGGElement,
	};
}

test('a frozen minimum box around a wide label is stale', () => {
	// Rendered hidden: box froze at the 44-unit minimum while the label really is 179.8 wide.
	assert.equal(hasStaleLabelBoxes([node(44, 179.8)]), true);
});

test('healthy boxes keep at least ~12 units of slack around their labels', () => {
	assert.equal(hasStaleLabelBoxes([node(211, 128.4)]), false, 'boxed topic');
	assert.equal(hasStaleLabelBoxes([node(195.8, 179.8)]), false, 'leaf at exactly 16 units of slack');
	assert.equal(hasStaleLabelBoxes([node(44, 0)]), false, 'empty label is not stale');
	assert.equal(hasStaleLabelBoxes([node(80, null)]), false, 'no label element');
	assert.equal(hasStaleLabelBoxes([node(44, 179.8, true)]), false, 'unmeasurable label is skipped');
});

test('one stale node is enough to flag the render', () => {
	assert.equal(hasStaleLabelBoxes([node(211, 128.4), node(44, 179.8)]), true);
});

test('canvas measurement works for the hidden-pane box fallback', () => {
	const doc = {
		createElement: () => ({
			getContext: () => ({
				font: '',
				measureText: (text: string) => ({ width: text.length * 7 }),
			}),
		}),
	} as unknown as Document;
	assert.equal(measureTextWidth(doc, '400 15px sans-serif', 'MindNode minimal curves'), 161);
});
