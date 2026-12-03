/** Reads the text of a QR code in a video frame, or undefined when it finds none. */
export type Reader = (video: HTMLVideoElement) => Promise<string | undefined>;

interface Detector {
	detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}

interface DetectorClass {
	new (options: { formats: string[] }): Detector;
	getSupportedFormats(): Promise<string[]>;
}

/** Frames go to the decoder at this many pixels along their longer side at most. */
const DECODE_PX = 720;

/**
 * The browser's own `BarcodeDetector` where it reads QR codes, and otherwise a decoder this
 * loads now, so that no screen carries it until the player scans.
 */
export async function qrReader(): Promise<Reader> {
	const native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
	const formats: string[] = native ? await native.getSupportedFormats().catch(() => []) : [];
	if (native && formats.includes('qr_code')) {
		const detector = new native({ formats: ['qr_code'] });
		return async (video) => (await detector.detect(video))[0]?.rawValue;
	}
	const { default: decodeQR } = await import('qr/decode.js');
	const canvas = document.createElement('canvas');
	const context = canvas.getContext('2d', { willReadFrequently: true })!;
	return async (video) => {
		const scale = Math.min(1, DECODE_PX / Math.max(video.videoWidth, video.videoHeight));
		canvas.width = Math.round(video.videoWidth * scale);
		canvas.height = Math.round(video.videoHeight * scale);
		if (!canvas.width || !canvas.height) return undefined;
		context.drawImage(video, 0, 0, canvas.width, canvas.height);
		const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
		try {
			return decodeQR({ width, height, data });
		} catch {
			return undefined;
		}
	};
}
