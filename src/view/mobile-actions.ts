import { setIcon } from 'obsidian';
import { t, tCount, type I18nKey } from '../i18n';
import { taskState } from '../model/tree';
import { ICONS } from '../ui/icons';

export interface MobileContext {
	id: string;
	root: boolean;
	virtual: boolean;
	task: string | null;
	fold: 'expand' | 'collapse' | null;
	branch: boolean;
}

const icons = {
	edit: ICONS.edit, child: ICONS.child, sibling: ICONS.plus, task: ICONS.task, note: ICONS.note,
	remove: ICONS.trash, more: ICONS.more, expand: ICONS.expand, collapse: ICONS.collapse,
};
export type MobileAction = keyof typeof icons;
type Item = [MobileAction, I18nKey];

export function mobileItems(context: MobileContext): Item[] {
	const { root, virtual, task, fold, branch } = context;
	const items: Item[] = [['edit', virtual ? 'mobileRename' : 'mobileEdit'], ['child', root ? 'mobileBranch' : 'mobileChild']];
	if (!root) items.push(['sibling', 'mobileSibling']);
	if (virtual) {
		if (fold) items.push([fold, fold === 'expand' ? 'mobileExpand' : 'mobileFold']);
	} else {
		items.push(['task', task === null ? 'mobileTask' : taskState(task) === 'done' ? 'mobileReopen' : 'mobileComplete']);
		items.push(['note', 'mobileNote']);
		// Subtrees are deleted from the topic menu, which shows how many topics will go.
		if (!root && !branch) items.push(['remove', 'mobileDelete']);
	}
	items.push(['more', 'mobileMore']);
	return items;
}

export class MobileActions {
	private signature = '';
	private dismiss?: () => void;

	constructor(private bar: HTMLElement, private viewport: HTMLElement,
		private run: (action: MobileAction, event: MouseEvent, id: string) => void) {
		bar.setAttribute('role', 'group');
		bar.setAttribute('aria-label', t('mobileActions'));
	}

	update(context: MobileContext): void {
		const items = mobileItems(context);
		// Replace pressed buttons when selection changes, even between two similar topics.
		const key = context.id + ':' + items.map(([, label]) => label).join(' ');
		if (this.signature === key) return;
		this.signature = key;
		this.bar.empty();
		for (const [action, label] of items) {
			const btn = this.bar.createEl('button', { cls: 'sprout-map-mobile-btn', attr: {
				type: 'button', 'data-command': action, 'aria-label': t(action === 'more' ? 'mobileActions' : label),
			} });
			if (action === 'more') btn.setAttribute('aria-haspopup', 'menu');
			setIcon(btn.createSpan({ cls: 'sprout-map-mobile-btn-icon' }), icons[action]);
			btn.createSpan({ cls: 'sprout-map-mobile-btn-label', text: t(label) });
			btn.addEventListener('pointerdown', evt => evt.preventDefault());
			btn.addEventListener('click', evt => {
				evt.stopPropagation();
				if (btn.isConnected && this.signature === key) this.run(action, evt, context.id);
			});
		}
	}

	clearUndo(): void {
		this.dismiss?.();
	}

	showUndo(count: number, undo: () => void): void {
		this.clearUndo();
		const row = this.viewport.createDiv({ cls: 'sm-delete-notice' });
		row.createSpan({ text: `${t('mobileDeleted')} ${tCount(count, 'mobileTopic', 'mobileTopics')}`, attr: { role: 'status' } });
		const btn = row.createEl('button', { text: t('toolUndo'), attr: { type: 'button' } });
		row.addEventListener('pointerdown', evt => evt.stopPropagation());
		row.addEventListener('dblclick', evt => evt.stopPropagation());
		const timer = row.win.setTimeout(() => this.clearUndo(), 6000);
		this.dismiss = () => {
			row.win.clearTimeout(timer);
			row.remove();
			this.dismiss = undefined;
		};
		btn.addEventListener('click', () => {
			if (!row.isConnected) return;
			this.clearUndo();
			undo();
		});
	}
}
