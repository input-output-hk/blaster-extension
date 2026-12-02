const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtempSync, writeFileSync, rmSync, existsSync } = require('node:fs');
const { dirname, join } = require('node:path');
const { tmpdir } = require('node:os');
const { checkBundle } = require('../out/services/generators/check');

const log = { appendLine() {}, append() {} };
const records = [
  { path: 'plutus.json', encoding: 'utf8', content: '{}\n' },
  { path: 'assurance.json', encoding: 'utf8', content: '{}\n' },
  { path: 'compiled/x.cbor', encoding: 'base16', content: '00ff' },
];

/** Checks the materialized bundle and selected IDs, then emits the requested native report. */
function checker(t, ids, results, exitCode) {
  const dir = mkdtempSync(join(tmpdir(), 'fixture-checker-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'cardano-blaster');
  writeFileSync(file, `#!/usr/bin/env node
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const [action, blueprint, assurance, ...args] = process.argv.slice(2);
assert.equal(action,'check');
assert.equal(fs.readFileSync(assurance,'utf8'),'{}\\n');
assert.equal(fs.readFileSync(path.join(path.dirname(blueprint),'compiled/x.cbor')).toString('hex'),'00ff');
const output = args.at(-1), artifacts = path.join(output, 'run-abc');
assert.deepEqual(args, [...${JSON.stringify(ids)}.flatMap(id => ['--property', id]), '--refresh-environment','--json','--output',output]);
fs.mkdirSync(artifacts,{recursive:true});
fs.writeFileSync(path.join(artifacts,'Cex.hs'),'module Cex where');
const report = JSON.stringify({format:'cardano-blaster-check-v1', artifacts, exitCode:${exitCode}, results:${JSON.stringify(results)},error:'worker failed'});
fs.writeFileSync(path.join(artifacts,'report.json'),report);
console.log(report);
process.exitCode=${exitCode};
`, { mode: 0o755 });
  return file;
}

for (const exitCode of [0, 1, 2, 3]) {
  test(`reads the report for checker exit ${exitCode}`, { skip: process.platform === 'win32' }, async t => {
    const outcomes = ['verified', 'falsified', 'inconclusive', 'not-checked'];
    const rows = outcomes.map(property => ({ property, outcome: property }));
    rows.push({ property: 'witness', outcome: 'falsified', expectedOutcome: 'falsified', expectationMet: true,
      counterexample: { replay: { status: 'confirmed' }, source: { status: 'exported', file: { uri: 'Cex.hs' } } } });
    const results = exitCode === 0 ? [rows[0], rows[4]] : exitCode === 1 ? [rows[1]] : exitCode === 2 ? rows.slice(2, 4) : [];
    const propertyIds = results.length ? results.map(row => row.property) : ['failed'];
    const all = exitCode === 0;
    const executable = checker(t, all ? [] : propertyIds, results, exitCode);
    const verdicts = await checkBundle(executable, { records }, { propertyIds, all }, log, new AbortController().signal);
    const expected = { verified: 'valid', falsified: 'invalid', inconclusive: 'undetermined', 'not-checked': 'undetermined', witness: 'valid', failed: 'error' };
    for (const id of propertyIds) {
      const { status, result } = verdicts.get(id);
      assert.equal(status, expected[id]);
      assert.ok(existsSync(result.report));
      if (id === 'witness') { assert.equal(result.verdict, 'Witnessed'); assert.ok(existsSync(result.counterexample)); }
      if (id === 'failed') assert.match(result.diagnostic,/worker failed/);
    }
    t.after(() => rmSync(dirname(dirname(dirname(verdicts.values().next().value.result.report))), { recursive: true, force: true }));
  });
}
