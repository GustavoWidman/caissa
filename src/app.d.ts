declare global {
	const __CAISSA_VERSION__: string;
	namespace App {
		interface PageState {
			/** The app's entries in the history up to this one (src/lib/shell/trail.ts). */
			trail?: readonly string[];
		}
	}
}

export {};
