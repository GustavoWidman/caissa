/** The parts of a DOM element the guard reads. */
interface Node {
	readonly tagName?: string;
	readonly type?: string;
	readonly isContentEditable?: boolean;
	readonly open?: boolean;
	readonly parentElement?: Node | null;
	getAttribute?(name: string): string | null;
}

export interface GuardedPress {
	readonly key: string;
	readonly isComposing: boolean;
	readonly keyCode?: number;
	readonly target: unknown;
}

const PRESSABLE_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range']);
const PRESSABLE_ROLES = new Set(['button', 'link', 'radio', 'switch', 'checkbox', 'tab', 'slider']);

function writable(node: Node): boolean {
	if (node.isContentEditable) return true;
	if (node.tagName === 'TEXTAREA' || node.tagName === 'SELECT') return true;
	return node.tagName === 'INPUT' && !PRESSABLE_INPUTS.has(node.type ?? 'text');
}

function pressable(node: Node): boolean {
	if (node.tagName === 'BUTTON' || node.tagName === 'A' || node.tagName === 'INPUT') return true;
	return PRESSABLE_ROLES.has(node.getAttribute?.('role') ?? '');
}

function inOpenDialog(node: Node | null | undefined): boolean {
	for (let at = node; at; at = at.parentElement)
		if (at.tagName === 'DIALOG' && at.open) return true;
	return false;
}

/**
 * Whether a shortcut should leave this key press alone: text being typed into a field or
 * composed by an input method, anything inside an open dialog, and Enter or Space on a
 * focused control, which presses that control.
 */
export function ignored(press: GuardedPress): boolean {
	// Safari reports the key that ends a composition with keyCode 229 and isComposing false.
	if (press.isComposing || press.keyCode === 229) return true;
	const target = press.target as Node | null;
	if (!target || typeof target !== 'object') return false;
	if (writable(target) || inOpenDialog(target)) return true;
	return (press.key === 'Enter' || press.key === ' ') && pressable(target);
}
