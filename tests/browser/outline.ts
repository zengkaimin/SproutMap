import { checkLinks } from './links';
import { parseDoc } from '../../src/model/parse';
import { CrossLinks } from '../../src/model/cross-links';
import { LabelWidths } from '../../src/render/label-widths';
import { CrossLinkLayer } from '../../src/render/cross-link-layer';
import { buildStandaloneSvg } from '../../src/render/export';
import { renderMindmapInto, updateTask, type RenderedMap } from '../../src/render/pele-renderer';
import type { SpacingId } from '../../src/settings';

function check(spacing: SpacingId): number {
	const host = document.body.appendChild(document.createElement('div'));
	host.className = 'sprout-map-container sm-style-card';
	const stage = host.appendChild(document.createElement('div'));
	stage.className = 'sprout-map-stage';
	const doc = parseDoc(['# Map', ...Array.from({ length: 35 }, (_, i) => [
		'## Group ' + i, '- [ ] Task', '- A ' + i + ' ^a' + i, '  [[#^b' + i + '|alias]]',
		'- B ' + i + ' ^b' + i, '- Notes', '  > Old quote ' + i, '- **Bold** #tag', '- Nested',
		'  - Child', '    - Detail', '- Ordinary', '  Plain note', '- Wrapping text '.repeat(6),
	].join('\n'))].join('\n'));
	const branch = doc.root.children[2]!;
	const [task, source, , notes] = doc.root.children[5]!.children;
	const selectedId = source!.id;
	const stableId = doc.root.children[30]!.children[0]!.id;
	const collapsedIds = new Set<string>();
	const widths = new LabelWidths();
	function draw(previous?: RenderedMap) {
		const related = new CrossLinks(doc);
		if (related.links.length !== 35) throw new Error('Missing reference in test data');
		const map = renderMindmapInto(stage, {
			doc, related, fileTitle: 'test', selectedId, collapsedIds, focusedIds: null,
			layout: 'compact', nodeStyle: 'card', branchStyle: 'minimal', branchShape: 'curved',
			spacing, fontFamily: 'sans-serif', fontSize: 15, maxNodeWidth: 240, idPrefix: 'test',
			widths, previous,
		});
		const links = new CrossLinkLayer(map, related, 'compact', 'smart', 'test');
		links.show(selectedId);
		return { map, links };
	}

	function snapshot({ map, links }: ReturnType<typeof draw>): string {
		const positions = Array.from(map.nodes.values(), n =>
			[n.id, n.svgX, n.svgY, n.width, n.height, n.edge?.getAttribute('d')]);
		return JSON.stringify([map.width, map.height, positions, buildStandaloneSvg(map.svg, host, 'card', undefined, links).svg]);
	}

	let current = draw(), steps = 0;
	function compare(action: string) {
		const label = spacing + ' / ' + action;
		const edge = current.map.nodes.get(stableId)?.edge;
		const next = draw(current.map);
		if (!edge || next.map.nodes.get(stableId)?.edge !== edge) throw new Error(label + ' skipped row reuse');
		if (stage.querySelector('.sm-measure-rows')) throw new Error(label + ' left a measurement layer');
		const actual = snapshot(next);
		current = draw();
		const expected = snapshot(current);
		if (actual !== expected) {
			let i = 0;
			while (actual[i] === expected[i]) i++;
			throw new Error(label + ' differs from full rendering at ' + i + ' (' + actual.slice(i, i + 60) +
				' vs ' + expected.slice(i, i + 60) + ')');
		}
		steps++;
	}

	task!.task = 'x';
	if (!updateTask(current.map, doc.root, task!.id, ' ')) throw new Error('Task update failed');
	collapsedIds.add(branch.id);
	compare('collapse');
	collapsedIds.clear();
	compare('expand');
	const title = source!.text;
	source!.text = 'A longer linked topic that wraps across several lines ^a5';
	compare('wrap');
	source!.text = title;
	compare('restore title');
	notes!.notes = ['> New quote'];
	compare('edit quote');
	notes!.notes = ['Plain note'];
	compare('remove quote');
	branch.children.reverse();
	compare('reorder siblings');
	host.remove();
	return steps;
}

try {
	checkLinks();
	const total = check('normal') + check('compact') + check('loose');
	document.body.textContent = 'Passed ' + total + ' outline comparisons with full SVG rendering and link panel checks';
} catch (error) {
	document.body.textContent = String(error);
}
