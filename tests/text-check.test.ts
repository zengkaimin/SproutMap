import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasStaleLabelBoxes, measureTextWidth } from '../src/render/text-check';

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
