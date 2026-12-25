import { CrossLinks } from '../../src/model/cross-links';
import { parseDoc } from '../../src/model/parse';
import { CrossLinkPanel } from '../../src/view/cross-link-panel';

export function checkLinks(): void {
	const host = document.body.createDiv({ cls: 'sprout-map-container sm-is-mobile' });
	host.style.cssText = 'position:fixed;inset:0;width:667px;height:295px;font:14px sans-serif';
	const graph = new CrossLinks(parseDoc('# Map\n- From\n  [[#^a]]\n  [[#^b]]\n- A ^a\n- B ^b'));
	const [from, , b] = graph.doc.root.children;
	const links = new CrossLinkPanel(host);
	function inspect(id: string, target?: string) {
		links.open({
			id, target, graph, title: node => node.text, folded: () => false, preview() {}, onClose() {},
			add() {}, remove() {}, jump() {},
		});
	}
	function resize(height: number) {
		host.style.height = height + 'px';
		links.position(new DOMRect(200, 59, 212, 112), 0, true, 59, true);
	}
	function visible(control: HTMLElement) {
		const panel = host.querySelector<HTMLElement>('.sm-links-panel')!;
		const list = host.querySelector<HTMLElement>('.sm-links-body')!;
		const box = panel.classList.contains('sm-links-scroll') || !list.contains(control) ? panel : list;
		const bounds = box.getBoundingClientRect();
		const rect = control.getBoundingClientRect();
		if (!rect.height || rect.top < bounds.top - 1 || rect.bottom > bounds.bottom + 1) {
			throw new Error('Link control clipped at ' + host.style.height + ' / ' + control.className);
		}
	}

	inspect(from!.id);
	resize(295);
	visible(host.querySelector('.sm-links-target')!);
	for (const button of Array.from(host.querySelectorAll('button'))) {
		button.focus({ preventScroll: true });
		visible(button);
	}
	links.close();
	inspect(from!.id, b!.id);
	for (const h of [295, 625, 295]) {
		resize(h);
		visible(host.querySelector('.sm-links-target.is-active')!);
	}
	links.close();
	inspect(b!.id);
	resize(295);
	resize(625);
	if (host.querySelector('.sm-links-scroll')) throw new Error('Short sheet did not reset after rotation');
	links.close();
	host.remove();
}
