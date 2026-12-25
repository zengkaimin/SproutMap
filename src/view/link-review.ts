import type { App } from 'obsidian';
import { t, tCount } from '../i18n';
import type { CrossLink, CrossLinks, LinkSpan } from '../model/cross-links';
import type { MapNode } from '../model/types';
import { reviewChange } from './change-dialog';
import { topicPaths } from './topic-paths';

export function references(count: number): string {
	return tCount(count, 'linkReference', 'linkReferences');
}

export function spanLocation(span: LinkSpan) {
	return t(span.where === 'title' ? 'linkInTitle' : span.where === 'notes' ? 'linkInNotes' : 'linkInTail');
}

/** Single standalone references keep the quick action. Preview anything that also edits
 * a title or more than one occurrence before touching the document or the undo stack. */
export function reviewUnlink(app: App, graph: CrossLinks, link: CrossLink, title: (n: MapNode) => string, run: () => void) {
	const count = link.spans.length;
	if (count === 1 && link.spans[0]!.where !== 'title') return run();
	const labels = topicPaths(graph.doc.root, title);
	const lines = [labels.get(link.from)!.full + ' → ' + labels.get(link.to)!.full,
		...link.spans.map(span => spanLocation(span) + ' · ' + span.raw)];
	reviewChange(app, t('linkReviewRemove') + ' · ' + references(count), t('linkRemoveDetail'), lines, [{
		label: count > 1 ? t('crossLinkRemoveMany') + ' (' + count + ')' : t('crossLinkRemove'),
		warning: true, run,
	}]);
}

/** Prompt before a cut starts so Cancel leaves both the note and clipboard untouched. */
export function reviewBranchRemoval(app: App, graph: CrossLinks, branch: MapNode, cut: boolean,
	title: (n: MapNode) => string, run: () => void): boolean {
	const incoming = graph.referencesInto(branch);
	if (!incoming.length) return false;
	const labels = topicPaths(graph.doc.root, title);
	const lines = incoming.map(({ from, to, spans }) =>
		labels.get(from)!.full + ' → ' + labels.get(to)!.full + ' · ' + references(spans.length));
	const count = incoming.reduce((n, link) => n + link.spans.length, 0);
	reviewChange(app, t('linkReviewDelete') + ' · ' + references(count), t('linkDeleteDetail'), lines, [{
		label: t(cut ? 'linkCutBranch' : 'linkDeleteBranch'), warning: true, run,
	}]);
	return true;
}
