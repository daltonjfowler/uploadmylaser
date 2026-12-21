// Draws the winter holiday and faith shapes (web/src/holidays.ts) ahead of time into
// web/src/holiday-shapes.gen.ts, so the page shows them without running clipper. Run after changing
// holidays.ts: npm run shapes. web/test/holidays.test.mjs fails if the file is out of date.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const { holidayShapes } = await import('../web/src/holidays.ts');
const out = fileURLToPath(new URL('../web/src/holiday-shapes.gen.ts', import.meta.url));
const body = holidayShapes().map((s) => `  ${JSON.stringify(s)},`).join('\n');
writeFileSync(out, `// Made by scripts/make-holiday-shapes.mjs from holidays.ts. Do not edit: change holidays.ts and run npm run shapes.
import type { PathShape } from './library';

export const HOLIDAY_SHAPES: PathShape[] = [
${body}
];
`);
console.log('wrote', out);
