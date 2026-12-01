/**
 * Runs Stockfish on positions and prints the coach's note for a move in each, as a case in the
 * shape of `src/lib/coach/fixtures/cases.ts`, so a new case starts from real engine output.
 *
 *   bun scripts/coach-probe.ts [--depth 18] '<fen>|<move>[|white|black]' ... [specs.txt]
 *
 * The move is in SAN or UCI. The student defaults to the side that plays the move. A `.txt`
 * argument holds one such spec per line.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { parseSan } from 'chessops/san';
import { explainMove } from '#lib/coach/index.ts';
import { parseFenText, play, positionOf, sanOf, uciOf } from '#lib/chess/position.ts';
import type { Color, EngineLine, Fen, Score, Uci } from '#lib/chess/types.ts';
import { createNodeEngine } from '#lib/engine/node.ts';
import { judgeMove } from '#lib/review/index.ts';

const { values, positionals } = parseArgs({
	options: { depth: { type: 'string', default: '18' } },
	allowPositionals: true
});
const depth = Number(values.depth);

const scoreText = (s: Score) =>
	s.kind === 'cp' ? `cp(${s.cp})` : `mate('${s.winner}', ${s.moves})`;
const linesText = (lines: readonly EngineLine[]) =>
	lines.map((l) => `line(${scoreText(l.score)}, '${l.pv.slice(0, 10).join(' ')}')`).join(', ');

const engine = await createNodeEngine({ hashMb: 64 });
const specs = positionals.flatMap((arg) =>
	arg.endsWith('.txt')
		? readFileSync(arg, 'utf8')
				.split('\n')
				.filter((l) => l.includes('|'))
		: [arg]
);
for (const spec of specs) {
	const [fenText, moveText, studentText] = spec.split('|');
	const fen = parseFenText(fenText!);
	if (!fen) throw new Error(`bad fen ${fenText}`);
	const pos = positionOf(fen);
	const san = parseSan(pos, moveText!);
	const uci = (san ? uciOf(pos, san as never) : moveText) as Uci;
	const after = play(fen, uci) as Fen;
	const before = await engine.search({ fen, limit: { kind: 'depth', depth }, multiPv: 2 });
	const afterEval = await engine.search({
		fen: after,
		limit: { kind: 'depth', depth },
		multiPv: 2
	});
	const judgement = judgeMove({ fenBefore: fen, uci, before, after: afterEval, book: false });
	const student = (studentText as Color | undefined) ?? pos.turn;
	const note = explainMove({ fenBefore: fen, uci, before, after: afterEval, judgement, student });
	console.log(`\n// ${sanOf(fen, uci)}, ${judgement.class}, loss ${judgement.loss.toFixed(3)}`);
	console.log(`// ${note.headline} ${note.body}`);
	console.log('{');
	console.log(`\tname: '',\n\tfen: '${fen}',\n\tmove: '${uci}',\n\tstudent: '${student}',`);
	console.log(`\tbefore: [${linesText(before.lines)}],`);
	console.log(`\tafter: [${linesText(afterEval.lines)}],`);
	console.log(`\tclass: '${judgement.class}',\n\tsays: []\n},`);
}
engine.dispose();
