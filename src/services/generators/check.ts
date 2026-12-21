import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep, win32 } from 'node:path';

import { getRecordBytes, killTree, type Bundle } from './bundle';
import type { GeneratorRun } from '../generators';

type Log = { appendLine(line: string): void; append(text: string): void };
type Verdict = { status: RunStatus; result: CardanoPropertyResult };

/** Recognizes JSON objects before reading checker output. */
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Resolves an artifact path strictly inside its owning directory. */
function childPath(root: string, name: string): string {
  const path = resolve(root, name);
  const rel = relative(root, path);
  if (!rel || isAbsolute(rel) || win32.isAbsolute(name) || rel === '..' || rel.startsWith('..' + sep)) {
    throw new Error(`Invalid artifact path: ${name}`);
  }
  return path;
}

/** Runs the native checker and keeps its machine-readable stdout separate from diagnostics. */
async function invoke(executable: string, args: string[], log: Log, signal: AbortSignal): Promise<{ stdout: string; code: number | null }> {
  signal.throwIfAborted();
  const cwd = isAbsolute(executable) ? dirname(await realpath(executable)) : undefined;
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    const abort = () => { if (child.pid !== undefined) killTree(child.pid); };
    signal.addEventListener('abort', abort, { once: true });
    child.stdout.setEncoding('utf8').on('data', (text: string) => { stdout += text; });
    child.stderr.setEncoding('utf8').on('data', (text: string) => log.append(text));
    child.on('error', reject);
    child.on('close', code => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) reject(signal.reason);
      else resolve({ stdout, code });
    });
  });
}

/** Maps one native outcome (including replay-confirmed expected witnesses) to the tree. */
function classify(raw: Record<string, unknown>): Verdict {
  const expected = raw.expectedOutcome === 'falsified';
  if (expected && raw.expectationMet === true && raw.outcome === 'falsified') {
    return { status: 'valid', result: { verdict: 'Witnessed' } };
  }
  switch (raw.outcome) {
    case 'verified': return expected
      ? { status: 'invalid', result: { verdict: 'Verified (expected falsification)' } }
      : { status: 'valid', result: { verdict: 'Verified' } };
    case 'falsified': return expected
      ? { status: 'undetermined', result: { verdict: 'Falsified (witness unconfirmed)' } }
      : { status: 'invalid', result: { verdict: 'Falsified' } };
    case 'inconclusive': return { status: 'undetermined', result: { verdict: 'Inconclusive' } };
    case 'not-checked': return { status: 'undetermined', result: { verdict: 'Not checked' } };
    default: throw new Error(`Unknown checker outcome: ${raw.outcome}`);
  }
}

/** Checks a generator selection and retains the report and any exported sources for the results action. */
export async function checkBundle(executable: string, bundle: Bundle, run: GeneratorRun, log: Log, signal: AbortSignal): Promise<Map<string, Verdict>> {
  const dir = await mkdtemp(join(tmpdir(), 'blaster-check-'));
  const input = join(dir, 'bundle');
  const output = join(dir, 'results');
  try {
    for (const record of bundle.records) {
      signal.throwIfAborted();
      const file = childPath(input, record.path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, getRecordBytes(record), { flag: 'wx' });
    }
    const args = ['check', join(input, 'plutus.json'), join(input, 'assurance.json')];
    if (!run.all) for (const id of run.propertyIds) args.push('--property', id);
    args.push('--refresh-environment', '--json', '--output', output);
    log.appendLine(`> ${executable} ${args.join(' ')}`);
    const { stdout, code } = await invoke(executable, args, log, signal);
    if (!stdout.trim()) throw new Error(`cardano-blaster exited with ${code} without a report. See Blaster output.`);
    const report: unknown = JSON.parse(stdout);
    if (!object(report) || report.format !== 'cardano-blaster-check-v1' || !Array.isArray(report.results) ||
        report.exitCode !== code || typeof report.artifacts !== 'string') throw new Error('Invalid cardano-blaster report.');
    const runDir = await realpath(report.artifacts);
    if (dirname(runDir) !== await realpath(output)) throw new Error('Unexpected checker report directory.');
    const reportFile = join(runDir, 'report.json');
    log.appendLine(`> ${report.status}: ${reportFile}`);
    const verdicts = new Map<string, Verdict>();
    if (code === 3) {
      const diagnostic = [report.error, report.diagnostics].filter(Boolean).join('\n') || 'Checker execution failed.';
      log.appendLine(diagnostic);
      for (const id of run.propertyIds) verdicts.set(id, { status: 'error', result: { verdict: 'Check error', report: reportFile, diagnostic } });
      return verdicts;
    }
    if (code !== 0 && code !== 1 && code !== 2) throw new Error(`Unexpected checker exit code: ${code}`);
    for (const raw of report.results) {
      if (!object(raw) || typeof raw.property !== 'string' || !run.propertyIds.includes(raw.property) || verdicts.has(raw.property)) {
        throw new Error('Unexpected or duplicate property in checker report.');
      }
      const verdict = classify(raw);
      verdict.result.report = reportFile;
      const cex = raw.counterexample;
      if (object(cex) && object(cex.replay) && cex.replay.status === 'confirmed' && object(cex.source) &&
          cex.source.status === 'exported' && object(cex.source.file) && typeof cex.source.file.uri === 'string') {
        const file = await realpath(childPath(runDir, cex.source.file.uri));
        verdict.result.counterexample = childPath(runDir, relative(runDir, file));
      }
      verdicts.set(raw.property, verdict);
    }
    if (verdicts.size !== run.propertyIds.length) throw new Error('Checker report is missing selected properties.');
    return verdicts;
  } catch (error) {
    if (signal.aborted || (error as NodeJS.ErrnoException).code === 'ENOENT') {
      await rm(dir, { recursive: true, force: true });
    }
    signal.throwIfAborted();
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' && (error as NodeJS.ErrnoException).path === executable) {
      throw new Error(`Could not find ${executable}. Set blaster.cardanoBlasterPath to the checker executable.`);
    }
    throw error;
  }
}
