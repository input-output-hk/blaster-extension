import * as vscode from 'vscode';
import { createHash } from 'node:crypto';
import { isAbsolute, relative, resolve as resolvePath, sep } from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

import { detectLanguages } from './generators/project';
import sampleResult from '../utils/sampleResult';
import { getTestRunLocation } from '../utils/testRun';
import { advancePosition } from '../utils/position';
import { BlasterContext } from '../extension';

type CommandLocation = { file: string; line: number; column: number };
type CommandRange = { start: CommandLocation; stop: CommandLocation };
type DiscoveredTest = Test & { bodyRange: TestRange };

type CommandResult = {
  property: string;
  location: CommandLocation;
  status: 'valid' | 'falsified' | 'undetermined' | 'error' | 'skipped';
  expectedStatus: 'falsified' | 'undetermined' | null;
  elapsedMs: number;
  reason: string | null;
};

type CommandEvent =
  | { event: 'discovery'; item: { kind: 'command' | 'tactic'; name: string | null; invocationRange: CommandRange; bodyRange: CommandRange; body?: string } }
  | { event: 'result'; result: CommandResult }
  | { event: 'diagnostic'; diagnostic: { severity: string; message: string; location: CommandLocation | null } }
  | { event: 'complete'; exitCode: number; interrupted?: boolean };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isLocation = (value: unknown): value is CommandLocation =>
  isRecord(value) && typeof value.file === 'string'
  && typeof value.line === 'number' && Number.isInteger(value.line) && value.line > 0
  && typeof value.column === 'number' && Number.isInteger(value.column) && value.column > 0;

const parseEvent = (line: string): CommandEvent | undefined => {
  const value: unknown = JSON.parse(line);
  if (!isRecord(value) || value.schemaVersion !== 1 || typeof value.event !== 'string') {
    throw new Error('Unsupported lean-blaster JSON event (expected schemaVersion 1).');
  }
  switch (value.event) {
    case 'discovery': {
      const item = value.item;
      if (isRecord(item) && (item.kind === 'command' || item.kind === 'tactic')
        && (item.name === null || typeof item.name === 'string') && isRecord(item.invocationRange)
        && isLocation(item.invocationRange.start) && isLocation(item.invocationRange.stop)
        && isRecord(item.bodyRange) && isLocation(item.bodyRange.start) && isLocation(item.bodyRange.stop)) {
        return { event: 'discovery', item: {
          kind: item.kind, name: item.name,
          invocationRange: { start: item.invocationRange.start, stop: item.invocationRange.stop },
          bodyRange: { start: item.bodyRange.start, stop: item.bodyRange.stop },
          body: typeof item.body === 'string' ? item.body : undefined
        } };
      }
      break;
    }
    case 'result': {
      const result = value.result;
      if (isRecord(result) && typeof result.property === 'string' && isLocation(result.location)
        && (result.status === 'valid' || result.status === 'falsified' || result.status === 'undetermined'
          || result.status === 'error' || result.status === 'skipped')
        && (result.expectedStatus == null || result.expectedStatus === 'falsified' || result.expectedStatus === 'undetermined')
        && typeof result.elapsedMs === 'number' && Number.isFinite(result.elapsedMs) && result.elapsedMs >= 0
        && (result.reason == null || typeof result.reason === 'string')) {
        return { event: 'result', result: {
          property: result.property, location: result.location, status: result.status,
          expectedStatus: result.expectedStatus ?? null, elapsedMs: result.elapsedMs, reason: result.reason ?? null
        } };
      }
      break;
    }
    case 'diagnostic': {
      const diagnostic = value.diagnostic;
      if (isRecord(diagnostic) && typeof diagnostic.severity === 'string' && typeof diagnostic.message === 'string'
        && (diagnostic.location === null || isLocation(diagnostic.location))) {
        return { event: 'diagnostic', diagnostic: {
          severity: diagnostic.severity, message: diagnostic.message, location: diagnostic.location
        } };
      }
      break;
    }
    case 'complete':
      if (typeof value.exitCode === 'number' && Number.isInteger(value.exitCode)
        && (value.interrupted === undefined || typeof value.interrupted === 'boolean')) {
        return { event: 'complete', exitCode: value.exitCode, interrupted: value.interrupted };
      }
      break;
    default:
      return;
  }
  throw new Error(`Invalid lean-blaster ${value.event} event.`);
};

const severity: Record<RunStatus, number> = { empty: 0, valid: 1, undetermined: 2, error: 3, invalid: 4 };

const toRunStatus = ({ status, expectedStatus }: CommandResult): RunStatus =>
  status === 'valid' || status === expectedStatus ? 'valid'
    : status === 'undetermined' ? 'undetermined'
    : status === 'error' || status === 'skipped' ? 'error' : 'invalid';

const toPosition = ({ line, column }: CommandLocation): TestRangePosition => ({ line: line - 1, character: column - 1 });

/**
 * Returns where a property's declaration begins, after its doc comment.
 */
const getDefinition = (start: TestRangePosition, body = ''): TestRangePosition => {
  if (!body.startsWith('/--')) return start;
  const delimiters = /\/-|-\//g;
  let depth = 0;
  for (const match of body.matchAll(delimiters)) {
    depth += match[0] === '/-' ? 1 : -1;
    if (depth === 0) {
      const end = match.index + 2;
      const declaration = body.slice(end).trimStart();
      return advancePosition(start, body.slice(0, body.length - declaration.length));
    }
  }
  return start;
};

/**
 * Tells whether a workspace folder needs Lean discovery (and therefore lean-blaster).
 */
function isLeanFolder(folder: vscode.WorkspaceFolder): boolean {
  return detectLanguages(folder.uri.fsPath).lean;
}

const compare = (a: TestRangePosition, b: TestRangePosition): number => a.line - b.line || a.character - b.character;

export default class Command {
  private context: BlasterContext = {} as BlasterContext;
  private workspaces: Map<string, Workspace> = new Map();
  private tests: Map<string, Array<DiscoveredTest>> = new Map();
  private emit: (event: TestEvent) => void = () => {};

  private makeWorkspaceId(workspacePath: string): string {
    return createHash('sha256').update(workspacePath).digest('hex').slice(0, 8);
  }

  private makeTestRunId(testRun: TestRun): string {
    return createHash('sha256')
      .update(JSON.stringify(testRun))
      .digest('hex')
      .slice(0, 8);
  }

  public initialize(context: BlasterContext) {
    this.context = context;
  }

  // Runs once a folder is open. Without a cwd, ENOENT means lean-blaster (or its interpreter) is not found.
  public checkDependencies(signal: AbortSignal): Promise<boolean> {
    if (!vscode.workspace.workspaceFolders?.some(isLeanFolder)) return Promise.resolve(true);
    signal.throwIfAborted();
    this.context.outputChannel.appendLine('> lean-blaster --version');

    return new Promise((resolve, reject) => {
      const child = execFile('lean-blaster', ['--version'], { timeout: 10_000, killSignal: 'SIGKILL' }, error => {
        signal.removeEventListener('abort', stop);
        if (signal.aborted) reject(signal.reason);
        else if (!error) resolve(true);
        else if (error.code === 'ENOENT') resolve(false);
        else reject(new Error(`lean-blaster --version failed: ${error.message}`));
      });
      const stop = () => child.kill('SIGKILL');
      signal.addEventListener('abort', stop, { once: true });
    });
  }

  public async discover(signal: AbortSignal): Promise<{ testTree: TestTree; fileErrors: Array<DiscoveryFileError> }> {
    const workspaces = new Map(
      vscode.workspace.workspaceFolders?.map(folder => [
        this.makeWorkspaceId(folder.uri.fsPath),
        {
          id: this.makeWorkspaceId(folder.uri.fsPath),
          path: folder.uri.fsPath
        }
      ]) || []
    );

    const discoveredTests = new Map<string, Array<DiscoveredTest>>();
    const testTree: TestTree = { workspaces: {} };
    const fileErrors: Array<DiscoveryFileError> = [];

    for (const workspace of workspaces.values()) {
      const tests: Array<DiscoveredTest> = [];
      const errors: Array<{ file?: string; message: string }> = [];
      const exitCode = !detectLanguages(workspace.path).lean ? 0 : await this.exec(['discover', workspace.path, '--json'], workspace.path, event => {
        if (event.event === 'diagnostic') {
          this.logDiagnostic(event.diagnostic);
          const { severity, message, location } = event.diagnostic;
          if (severity === 'error') {
            errors.push({ file: location?.file ?? /^I couldn't inspect '(.+?)':/.exec(message)?.[1], message });
          }
        }
        if (event.event !== 'discovery') return;

        const { kind, name, invocationRange: { start, stop }, bodyRange, body } = event.item;
        const file = resolvePath(workspace.path, start.file);
        const relativePath = relative(workspace.path, file);
        tests.push({
          id: `${relativePath}:${start.line}:${start.column}`,
          name: name?.split('.').pop() ?? `${kind === 'command' ? '#blaster' : 'example'} (line ${start.line})`,
          group: relativePath.split(sep),
          location: { path: file, range: { start: toPosition(start), end: toPosition(stop) } },
          definition: getDefinition(toPosition(bodyRange.start), body),
          bodyRange: { start: toPosition(bodyRange.start), end: toPosition(bodyRange.stop) },
          status: 'empty',
          isWaiting: false,
          isRunning: false,
          workspaceId: workspace.id
        });
      }, signal);

      const workspaceFileErrors = errors.flatMap(({ file, message }) => {
        const relativePath = file === undefined ? '' : relative(workspace.path, resolvePath(workspace.path, file));
        if (!relativePath || isAbsolute(relativePath) || relativePath === '..' || relativePath.startsWith(`..${sep}`)) {
          return [];
        }
        return [{ workspaceId: workspace.id, group: relativePath.split(sep), message }];
      });

      if (exitCode !== 0 && tests.length === 0 && workspaceFileErrors.length === 0) {
        throw new Error(errors.map(error => error.message).join('\n') || `lean-blaster discovery failed (exit ${exitCode}).`);
      }

      fileErrors.push(...workspaceFileErrors);
      discoveredTests.set(workspace.id, tests);

      const nodes: GenericMap<TestTreeFileNode> = {};
      for (const test of tests) {
        const file = test.group.join('/');
        (nodes[file] ??= { type: 'file', name: file, isOpen: false, tests: {} }).tests[test.id] = test;
      }

      testTree.workspaces[workspace.id] = {
        ...workspace,
        status: 'empty',
        isWaiting: false,
        isRunning: false,
        isOpen: false,
        nodes
      };
    }

    this.workspaces = workspaces;
    this.tests = discoveredTests;
    return { testTree, fileErrors };
  }

  public prepareTestRuns(testRuns: Array<TestRun> = Array.from(this.workspaces.keys(), workspaceId => ({ workspaceId }))): Array<TestRun> {
    const runs = new Map<string, TestRun & { tests: [{ uri: string; ids?: Array<string> }] }>();
    for (const { workspaceId, tests: selections } of testRuns) {
      const workspaceTests = this.tests.get(workspaceId);
      if (!workspaceTests) throw new Error(`Unknown workspace: ${workspaceId}. Refresh the test tree.`);
      const selectedFiles: NonNullable<TestRun['tests']> = selections ?? Array.from(
        new Set(workspaceTests.map(test => getTestRunLocation(test).uri)),
        uri => ({ uri })
      );

      for (const { uri, ids } of selectedFiles) {
        if (ids?.length === 0) continue;
        const fileTests = workspaceTests.filter(test => getTestRunLocation(test).uri === uri);
        if (fileTests.length === 0 || ids?.some(id => !fileTests.some(test => getTestRunLocation(test).id === id))) {
          throw new Error(`Some selected tests in ${uri} no longer exist. Refresh the test tree.`);
        }
        const id = this.makeTestRunId({ workspaceId, tests: [{ uri }] });
        const selection = runs.get(id)?.tests[0];
        if (selection === undefined) {
          runs.set(id, { workspaceId, tests: [{ uri, ids: ids && [...ids] }] });
        } else if (selection.ids !== undefined) {
          selection.ids = ids && Array.from(new Set([...selection.ids, ...ids]));
        }
      }
    }
    return Array.from(runs.values());
  }

  public async runTests(testRuns: Array<TestRun>, signal: AbortSignal): Promise<void> {
    this.context.statusBarItem.hide();
    for (const testRun of testRuns) {
      signal.throwIfAborted();
      await this.handleTestJob(testRun, signal);
    }
  }

  private async handleTestJob(testRun: TestRun, signal: AbortSignal): Promise<void> {
    const { workspaceId, tests: selections } = testRun;
    const workspace = this.workspaces.get(workspaceId);
    const workspaceTests = this.tests.get(workspaceId) ?? [];
    const uri = selections?.[0]?.uri;
    const ids = selections?.[0]?.ids;
    const fileTests = workspaceTests.filter(test => getTestRunLocation(test).uri === uri);
    const tests = ids === undefined ? fileTests : fileTests.filter(test => ids.includes(getTestRunLocation(test).id));
    const file = tests[0]?.location.path;
    if (workspace === undefined || file === undefined) {
      const message = 'Queued tests no longer exist. Refresh the test tree.';
      this.reportRunError(message);
      this.emit({ type: 'test-run-failed', payload: { testRun, error: { message } } });
      return;
    }

    for (const test of tests) {
      this.emit({ type: 'test-update', payload: { workspaceId, testId: test.id, isRunning: true } });
    }

    const results: Map<string, { status: RunStatus; time: number }> = new Map();
    const updateResult = (testId: string, status: RunStatus, time: number): void => {
      // A site can report several results (e.g. `<;> blaster`): the worst status wins.
      const previous = results.get(testId) ?? { status: 'empty', time: 0 };
      const current = {
        status: severity[status] > severity[previous.status] ? status : previous.status,
        time: previous.time + time
      };
      results.set(testId, current);
      this.emit({ type: 'test-update', payload: { workspaceId, testId, ...current, isRunning: true } });
    };
    let reason: string | undefined;
    let diagnostic: string | undefined;
    let exitCode: number | undefined;
    let failure: string | undefined;

    try {
      exitCode = await this.exec(['check', file, '--solver-timeout', '1s', '--json'], workspace.path, event => {
        if (event.event === 'diagnostic') {
          this.logDiagnostic(event.diagnostic);
          const { severity, message, location } = event.diagnostic;
          if (severity === 'error') {
            diagnostic ??= message;
            if (/^unsolved goals\b/.test(message) && location && resolvePath(workspace.path, location.file) === file) {
              const position = toPosition(location);
              // Lean reports incomplete proofs at `by`, outside the Blaster invocation.
              for (const test of tests) {
                if (compare(test.bodyRange.start, position) <= 0 && compare(position, test.bodyRange.end) < 0) {
                  updateResult(test.id, 'invalid', 0);
                }
              }
            }
          }
        }
        if (event.event !== 'result') return;

        const { result } = event;
        const position = toPosition(result.location);
        const test = resolvePath(workspace.path, result.location.file) === file
          ? fileTests.find(({ location: { range } }) => compare(range.start, position) <= 0 && compare(position, range.end) < 0)
          : undefined;

        if (test === undefined) {
          this.context.outputChannel.appendLine(`> Unmatched result for ${result.property}`);
          return;
        }
        if (!tests.includes(test)) return;

        const status = toRunStatus(result);
        if (status === 'error') reason ??= result.reason ?? undefined;
        updateResult(test.id, status, result.elapsedMs);
        this.emit({ type: 'test-result', payload: { workspaceId, testId: test.id, result: sampleResult } });
      }, signal);
    } catch (error) {
      if (error instanceof vscode.CancellationError) throw error;
      failure = error instanceof Error ? error.message : String(error);
    }

    for (const [testId, result] of results) {
      this.emit({ type: 'test-update', payload: { workspaceId, testId, ...result, isRunning: false } });
    }

    // Exit 2 or 4 means the run itself failed, so tests without a result return to empty
    const isComplete = failure === undefined && exitCode !== 2 && exitCode !== 4;
    const missingTests = tests.filter(test => !results.has(test.id));
    if (isComplete) {
      for (const test of missingTests) {
        this.emit({ type: 'test-update', payload: { workspaceId, testId: test.id, status: 'error', isRunning: false } });
      }
    } else if (missingTests.length > 0) {
      this.emit({
        type: 'test-run-failed',
        payload: {
          testRun: { workspaceId, tests: [{ uri: getTestRunLocation(tests[0]).uri, ids: missingTests.map(test => getTestRunLocation(test).id) }] },
          error: { message: failure ?? `lean-blaster exited with code ${exitCode}` }
        }
      });
    }

    const hasError = missingTests.length > 0 || Array.from(results.values()).some(result => result.status === 'error');
    if (!isComplete || hasError) {
      const message = reason ?? diagnostic ?? failure
        ?? (isComplete ? 'No result reported by lean-blaster' : `lean-blaster exited with code ${exitCode}`);
      this.reportRunError(`${relative(workspace.path, file)}: ${message}`);
    }
  }

  private reportRunError(message: string): void {
    const { outputChannel, statusBarItem } = this.context;
    outputChannel.appendLine(`> ERROR ${message}`);

    statusBarItem.text = '$(error) Proof Execution Failed';
    statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
    statusBarItem.show();

    // The notification shows the first line; the output keeps the full message
    const brief = message.split('\n')[0];
    void vscode.window.showErrorMessage(`Proof Execution Failed: ${brief}`, 'Show output').then(selection => {
      if (selection === 'Show output') outputChannel.show(true);
    });
  }

  public onTestEvent(callback: (event: TestEvent) => void): void {
    this.emit = callback;
  }

  private exec(args: Array<string>, cwd: string, onEvent: (event: CommandEvent) => void, signal: AbortSignal): Promise<number> {
    signal.throwIfAborted();
    this.context.outputChannel.appendLine(`> lean-blaster ${args.join(' ')}`);

    return new Promise((resolve, reject) => {
      const child = spawn('lean-blaster', args, { cwd, detached: process.platform !== 'win32' });
      let failure: Error | undefined;
      let complete: Extract<CommandEvent, { event: 'complete' }> | undefined;

      const reportKillError = (error: Error) => {
        failure = error;
        this.context.outputChannel.appendLine(`> ERROR stopping lean-blaster: ${error.message}`);
        child.kill('SIGKILL');
      };
      const stop = () => {
        if (child.pid === undefined) return;
        // Kill the process tree, including Lean/Lake and solver children.
        if (process.platform === 'win32') {
          execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], error => {
            if (error && child.exitCode === null && child.signalCode === null) reportKillError(error);
          });
        } else {
          try {
            process.kill(-child.pid, 'SIGKILL');
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ESRCH') reportKillError(error as Error);
          }
        }
      };
      signal.addEventListener('abort', stop, { once: true });

      child.stderr.setEncoding('utf8').on('data', data => this.context.outputChannel.append(data));

      createInterface({ input: child.stdout }).on('line', line => {
        if (failure || signal.aborted) return;
        try {
          const event = parseEvent(line);
          if (event?.event === 'complete') complete = event;
          if (event) onEvent(event);
        } catch (error) {
          failure = new Error(`Unable to read lean-blaster output: ${String(error)}`);
          stop();
        }
      });

      child.on('error', (error: NodeJS.ErrnoException) => {
        failure = error.code === 'ENOENT' ? new Error('lean-blaster not found on PATH') : error;
      });

      child.on('close', (code, exitSignal) => {
        signal.removeEventListener('abort', stop);
        if (failure) reject(failure);
        else if (signal.aborted) reject(signal.reason);
        else if (!complete || complete.interrupted || code === null || code !== complete.exitCode) {
          reject(new Error(`lean-blaster run incomplete (exit ${code}, signal ${exitSignal}).`));
        } else if (args[0] === 'discover' && code !== 0 && code !== 4) {
          reject(new Error(`lean-blaster discovery failed (exit ${code}). See Blaster output.`));
        } else resolve(code);
      });
    });
  }

  private logDiagnostic({ severity: level, message, location }: { severity: string; message: string; location: CommandLocation | null }): void {
    const where = location ? `${location.file}:${location.line}:${location.column}: ` : '';
    this.context.outputChannel.appendLine(`> ${level.toUpperCase()} ${where}${message}`);
  }
}
