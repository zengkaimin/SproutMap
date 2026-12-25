import { Modal, type App } from 'obsidian';
import { t } from '../i18n';
import type { CrossLinks } from '../model/cross-links';
import { referenceLine, type LineIndex } from '../model/line-index';
import type { MapNode } from '../model/types';
import { CROSS_LINK_LABELS, type CrossLinkMode } from '../settings';
import { topicPaths } from './topic-paths';
import { spanLocation } from './link-review';

interface Status {
	graph: CrossLinks;
	mode: CrossLinkMode;
	selected: string | null;
	overview: boolean;
	expanded: number;
	locked: boolean;
}

export function linkStatus({ graph, mode, selected, overview, expanded, locked }: Status) {
	const count = graph.pairCount;
	const title = count ? t('linkPage') + ' (' + count + ')' : t('linkNoRefs');
	const info: string[] = [];
	if (count) {
		info.push(t('crossLinks') + ' · ' + t(CROSS_LINK_LABELS[mode]));
		if (mode !== 'hidden' && overview) info.push(t('linkOverview'));
		if (count > expanded) info.push(t('linkCollapsed') + ' (' + (count - expanded) + ')');
		if (mode === 'smart') {
			if (!selected || !graph.neighbours.has(selected)) info.push(t('linkNoSelected'));
			info.push(t('crossLinkDesc'));
		}
	} else info.push(t('linkRules'));
	if (locked) info.push(t('linkUnlock'));
	return { title, info };
}

interface Options extends Status {
	title: (node: MapNode) => string;
	visible: (id: string) => boolean;
	index: () => LineIndex;
	open: (from: string, to: string) => void;
	repair: (line?: number) => void;
	add?: () => void;
}

/** Reachable from More even in hidden mode, at overview scale, or with every endpoint folded. */
export function openLinkOverview(app: App, options: Options, missingFrom?: string) {
	const { graph } = options;
	const labels = topicPaths(graph.doc.root, options.title);
	const { title, info } = linkStatus(options);
	const modal = new Modal(app);
	modal.titleEl.setText(missingFrom ? t('linkUnresolved') : title);
	const body = modal.contentEl;
	const row = (name: string, detail: string, action: () => void) => {
		const button = body.createEl('button', { cls: 'sm-reference-row', attr: { type: 'button' } });
		button.createSpan({ text: name });
		button.createSpan({ text: detail });
		button.addEventListener('click', () => {
			if (!button.isConnected) return;
			modal.close();
			action();
		});
	};
	if (!missingFrom) {
		body.createEl('p', { cls: 'sm-link-summary', text: info.join('\n') });
		if (options.add) row(t('crossLinkAdd'), labels.get(options.selected!)!.full, options.add);
	}
	if (graph.unresolved.size) {
		if (!missingFrom) body.createEl('h4', { text: t('linkUnresolved') });
		body.createEl('p', { text: t('linkRepair') });
		for (const [id, spans] of graph.unresolved) {
			if (missingFrom && missingFrom !== id) continue;
			for (const span of spans) {
				const line = referenceLine(options.index(), graph.nodes.get(id)!, span);
				const number = line === undefined ? '' : ' · ' + t('linkLine').replace('{n}', String(line + 1));
				row(labels.get(id)!.full, spanLocation(span) + number + ' · ' + span.raw, () => options.repair(line));
			}
		}
	}
	if (!missingFrom && graph.pairCount) {
		if (graph.unresolved.size) body.createEl('h4', { text: title });
		for (const { from, to } of graph.links) {
			const both = graph.neighbours.get(from)?.get(to)?.incoming;
			if (both && from > to) continue;
			const folded = !options.visible(from) || !options.visible(to);
			const pair = labels.get(from)!.name + (both ? ' ↔ ' : ' → ') + labels.get(to)!.name;
			const parents = new Set([labels.get(from)!.parent, labels.get(to)!.parent]);
			const detail = [...parents, folded ? t('linkFolded') : ''].filter(Boolean).join(' · ');
			row(pair, detail, () => options.open(from, to));
		}
	}
	modal.open();
}
