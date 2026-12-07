<!--
	@component
	A board screen's controls: a row of tools, or in their place a choice to make, such as
	trying a move again or the next puzzle. One set fades into the next in the same box.
-->
<script lang="ts" module>
	import type { IconName } from './icons.ts';

	export interface Tool {
		readonly icon: IconName;
		/** The tool's name, shown under it unless `caption` is given. */
		readonly label: string;
		/** A shorter word shown in place of the label, which stays the tool's name. */
		readonly caption?: string;
		readonly onclick?: () => void;
		/** Renders a link. */
		readonly href?: string;
		readonly disabled?: boolean;
		/** Shows the tool as switched on. */
		readonly on?: boolean;
		/** Shows the tool at work, such as a hint being worked out. */
		readonly busy?: boolean;
		/** Repeats the tool while it is held, as a step through the moves does. */
		readonly repeat?: boolean;
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import Swap from './Swap.svelte';
	import ToolButton from './ToolButton.svelte';

	interface Props {
		/** Names the tools for assistive technology, such as "Game controls". */
		label: string;
		tools: readonly Tool[];
		/** `bar` fills a phone's toolbar; `tile` sits on a card. */
		variant?: 'bar' | 'tile';
		/** A choice shown in place of the tools. */
		decision?: Snippet;
		/** Names the choice, so a different one fades in over the last. */
		decisionKey?: string;
		/** Under the tools, such as a game's draw and resign buttons. */
		after?: Snippet;
	}

	let {
		label,
		tools,
		variant = 'bar',
		decision,
		decisionKey = 'decision',
		after
	}: Props = $props();

	const shown = $derived(decision ? decisionKey : 'tools');
</script>

<div class="toolbar {variant}">
	<Swap key={shown}>
		<div class="set">
			{#if decision}
				<div class="decision">{@render decision()}</div>
			{:else}
				<nav class="tools" aria-label={label} style:--count={tools.length}>
					{#each tools as tool (tool.icon)}
						<ToolButton
							{variant}
							icon={tool.icon}
							label={tool.caption ?? tool.label}
							aria-label={tool.caption ? tool.label : undefined}
							on={tool.on}
							busy={tool.busy}
							href={tool.disabled ? undefined : tool.href}
							disabled={tool.disabled}
							onclick={tool.onclick}
							data-repeat={tool.repeat || undefined}
						/>
					{/each}
				</nav>
				{@render after?.()}
			{/if}
		</div>
	</Swap>
</div>

<style>
	.toolbar {
		display: grid;
		height: 100%;
		min-width: 0;
	}

	.set {
		height: 100%;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: var(--space-2);
		min-width: 0;
	}

	.tools {
		display: grid;
		grid-template-columns: repeat(var(--count), minmax(0, 1fr));
		gap: var(--space-1);
	}

	.decision {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: minmax(0, 1fr);
		align-items: center;
		gap: var(--space-2);
	}

	.bar .decision {
		padding-inline: var(--space-1);
	}
</style>
