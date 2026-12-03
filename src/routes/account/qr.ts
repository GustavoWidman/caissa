import encodeQR from 'qr';

/**
 * The QR code of `text` as one SVG path over its dark modules, a unit each, with the code's
 * width in modules. Each run of dark modules along a row is one rectangle.
 */
export function qrCode(text: string): { readonly size: number; readonly path: string } {
	// The smallest border the encoder draws is one module, which the card's padding replaces.
	const grid = encodeQR(text, 'raw', { ecc: 'medium', border: 1 })
		.slice(1, -1)
		.map((row) => row.slice(1, -1));
	let path = '';
	grid.forEach((row, y) => {
		for (let x = 0; x < row.length; x++) {
			if (!row[x]) continue;
			const start = x;
			while (row[x + 1]) x++;
			path += `M${start} ${y}h${x + 1 - start}v1h${start - x - 1}z`;
		}
	});
	return { size: grid.length, path };
}
