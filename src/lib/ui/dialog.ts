/**
 * Closes a `<dialog>` once the exit animations its closing styles start have finished, so a sheet
 * or a dialog leaves the screen the way it came rather than in one frame. `stillClosing` is asked
 * at the end, so a dialog reopened during its exit stays open.
 */
export function closeAfterExit(dialog: HTMLDialogElement, stillClosing: () => boolean): void {
	// Keys go to the page during the exit, so a shortcut can already reopen it.
	const focused = document.activeElement;
	if (focused instanceof HTMLElement && dialog.contains(focused)) focused.blur();
	// The closing styles apply on the next frame; their animations exist from then.
	requestAnimationFrame(() => {
		// A loop inside, such as a loading pulse, never finishes, so only finite ones count.
		const exits = dialog
			.getAnimations({ subtree: true })
			.filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
			.map((a) => a.finished);
		void Promise.allSettled(exits).then(() => {
			if (!stillClosing() || !dialog.open) return;
			// Closing hands the focus back to the control that opened the dialog, which scrolls
			// the page to it; the page may have moved on during the exit, so it stays where it is.
			const { scrollX, scrollY } = window;
			dialog.close();
			window.scrollTo(scrollX, scrollY);
		});
	});
}
