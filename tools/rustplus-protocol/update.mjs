// Apply additive Rust+ schema changes from the official web app to the workspace library.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { extract, officialBundle } from './bundle.mjs';
import { planSchema } from './schema.mjs';

const { values: args } = parseArgs({ options: { bundle: { type: 'string' }, proto: { type: 'string' } } });
const target = args.proto || fileURLToPath(
    new URL('../../packages/rustplus-ts/src/protos/rustplus.proto', import.meta.url));
const list = rows => rows.map(row => '- ' + row).join('\n');

const bundle = await officialBundle(args.bundle);
const work = mkdtempSync(join(tmpdir(), 'rustplus-proto-'));
try {
    const current = readFileSync(target, 'utf8');
    const { candidate, changes, manual } = planSchema(current, extract(bundle.code), work);
    console.log('공식 번들: ' + bundle.source);
    if (manual.length) {
        console.log('\n자동으로 반영할 수 없는 변경이 있어 파일을 수정하지 않았습니다.\n\n' + list(manual));
        process.exitCode = 1;
    } else if (candidate === current) {
        console.log('\n스키마가 공식 앱과 같습니다.');
    } else {
        writeFileSync(target, candidate);
        console.log('\n반영한 변경\n\n' + list(changes));
    }
} finally {
    rmSync(work, { recursive: true, force: true });
}
