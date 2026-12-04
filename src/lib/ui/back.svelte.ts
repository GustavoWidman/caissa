/**
 * The way back from the screen on show, as its nav bar goes. A wider screen hides the nav bar,
 * and a screen that offers Back elsewhere there, as the card beside a board does, offers this one,
 * so Back leads to the same place at every width.
 */
export const screenBack = $state<{ go: (() => void) | null }>({ go: null });
