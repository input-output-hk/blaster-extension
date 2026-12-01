import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { detectLanguages } from './generators/project';
import { LIST_GENERATORS_SCRIPT, makeHaskellTestId, parseGenerators, toHaskellTest } from './generators/discover';
import { generateBundle, getAssuranceProperties } from './generators/bundle';
import { BlasterContext } from '../extension';

import type { ListedGenerator } from './generators/discover';
import type { AssuranceProperty, Bundle } from './generators/bundle';

type GeneratorEntry = { workspaceId: string; generator: ListedGenerator & { properties: NonNullable<ListedGenerator['properties']> } };

export type GeneratorRun = { workspaceId: string; target: string; propertyIds: string[]; all: boolean };

export type HaskellDetailsUpdate = (workspaceId: string, testId: string, details: { title?: string; content?: string; scope?: string }) => Promise<void>;

/**
 * Builds the map key of one generator in one workspace root.
 */
function getGeneratorKey(workspaceId: string, target: string): string {
  return `${workspaceId}\0${target}`;
}

/**
 * Returns the executable name of a generator target (`package:exe:name` → `name`).
 */
export function getGeneratorLabel(target: string): string {
  return target.split(':').at(-1) ?? target;
}

/**
 * Tells whether a changed file affects every generator of its root: a Cabal file, the Cabal project or
 * the generator listing script.
 */
function isProjectFile(path: string): boolean {
  const name = basename(path);
  return name === 'cabal.project' || name.endsWith('.cabal') || path.replaceAll('\\', '/').endsWith(LIST_GENERATORS_SCRIPT);
}

/**
 * Returns the absolute paths of a generator's source files.
 */
function getSourcePaths(generator: ListedGenerator): Set<string> {
  const paths = new Set<string>();
  for (const source of generator.sources ?? []) paths.add(resolve(generator.cwd, source));
  return paths;
}

/**
 * Returns what a property takes from the generated assurance.json: its scope, plus the title and content
 * of a template (explicit properties already have theirs from the source).
 */
function getGeneratedDetails(kind: HaskellProperty['kind'], details: AssuranceProperty): { title?: string; content?: string; scope?: string } {
  return kind === 'template'
    ? { title: details.title, content: details.content, scope: details.scope }
    : { scope: details.scope };
}

/**
 * Returns the id of an assurance property.
 */
function getAssuranceId(property: AssuranceProperty): string {
  return property.id;
}

/**
 * Returns the id of a discovered property.
 */
function getPropertyId(property: { id: string }): string {
  return property.id;
}

/**
 * Keys an assurance property by its id.
 */
function toAssuranceEntry(property: AssuranceProperty): [string, AssuranceProperty] {
  return [property.id, property];
}

/**
 * Lists the ids that are in `ids` but not in `other`.
 */
function getMissingIds(ids: Array<string>, other: Set<string>): Array<string> {
  const missing: Array<string> = [];
  for (const id of ids) {
    if (!other.has(id)) missing.push(id);
  }
  return missing;
}

/**
 * Haskell (Plinth) support. Discovery runs the project's own list-generators.js and turns its generators
 * into tree nodes (workspace → generator → property); it builds nothing. Generation then runs each
 * generator's `cabal run … --ndjson` in the background and keeps its bundle in memory for checking.
 */
export default class Generators {
  private context: BlasterContext = {} as BlasterContext;
  private targets: Map<string, Set<string>> = new Map();
  private entries: Array<GeneratorEntry> = [];
  private states: Map<string, GeneratorState> = new Map();
  private bundles: Map<string, Bundle> = new Map();
  private jobs = new Map<string, Promise<void>>();
  private dirty: Set<string> = new Set();
  private sources: Map<string, Set<string>> = new Map();
  private hasRootError = false;
  private controller?: AbortController;
  private pass: Promise<void> = Promise.resolve();
  private listeners: Set<() => void> = new Set();
  private generatedListeners: Set<(failedTargets: Array<string>) => void> = new Set();

  /**
   * Keeps the extension context for the output channel.
   */
  public initialize(context: BlasterContext): void {
    this.context = context;
  }

  /**
   * Adds the generators of every Haskell root to the given tree. A root whose script is missing or fails
   * gets an error row instead, without affecting other roots. Returns those errors.
   */
  public async discover(testTree: TestTree, signal: AbortSignal): Promise<Array<DiscoveryFileError>> {
    const fileErrors: Array<DiscoveryFileError> = [];
    const targets = new Map<string, Set<string>>();
    const entries: Array<GeneratorEntry> = [];
    const states = new Map<string, GeneratorState>();
    const sources = new Map<string, Set<string>>();
    let hasRootError = false;

    for (const workspace of Object.values(testTree.workspaces)) {
      if (!detectLanguages(workspace.path).haskell) continue;
      const workspaceTargets = new Set<string>();
      targets.set(workspace.id, workspaceTargets);

      let generators;
      try {
        generators = parseGenerators(await this.listGenerators(workspace.path, signal));
      } catch (error) {
        signal.throwIfAborted();
        const message = error instanceof Error ? error.message : String(error);
        this.context.outputChannel.appendLine(`> ERROR ${message}`);
        fileErrors.push({ workspaceId: workspace.id, group: [LIST_GENERATORS_SCRIPT], message });
        hasRootError = true;
        continue;
      }

      for (const generator of generators) {
        workspaceTargets.add(generator.target);
        sources.set(getGeneratorKey(workspace.id, generator.target), getSourcePaths(generator));
        if (generator.properties === null) {
          const message = generator.propertyDiscoveryError ?? 'Unable to list properties.';
          fileErrors.push({ workspaceId: workspace.id, group: [generator.target], message, type: 'generator' });
          continue;
        }
        entries.push({ workspaceId: workspace.id, generator: { ...generator, properties: generator.properties } });
        states.set(getGeneratorKey(workspace.id, generator.target), { kind: 'pending' });
        const generated = this.getKeptProperties(workspace.id, generator.target);
        const tests: GenericMap<Test> = {};
        for (const [index, property] of generator.properties.entries()) {
          const test = toHaskellTest(workspace.id, generator, property, index);
          const details = generated?.get(property.id);
          if (details !== undefined && test.haskell !== undefined) {
            test.haskell = { ...test.haskell, ...getGeneratedDetails(property.kind, details) };
          }
          tests[test.id] = test;
        }
        workspace.nodes[generator.target] = {
          type: 'generator', name: generator.target, isOpen: false, tests
        } as TestTreeGeneratorNode;
      }
    }

    this.targets = targets;
    this.entries = entries;
    this.states = states;
    this.sources = sources;
    this.hasRootError = hasRootError;
    return fileErrors;
  }

  /**
   * Returns the generated properties of a generator that keeps its last bundle (not marked changed), by
   * id, so discovery can show their details right away. Undefined when it will be regenerated.
   */
  private getKeptProperties(workspaceId: string, target: string): Map<string, AssuranceProperty> | undefined {
    const key = getGeneratorKey(workspaceId, target);
    const bundle = this.bundles.get(key);
    if (bundle === undefined || this.dirty.has(key)) return undefined;
    try {
      return new Map(getAssuranceProperties(bundle.records).map(toAssuranceEntry));
    } catch {
      return undefined;
    }
  }

  /**
   * Marks the generators that changed files affect, so the next pass regenerates them: those listing a
   * file in their sources, or all of them for a Cabal file or the listing script. Tells whether the
   * change matters at all (it always does while a root's listing failed).
   */
  public markChanged(paths: Array<string>): boolean {
    let isRelevant = this.hasRootError;
    for (const path of paths) {
      const isProject = isProjectFile(path);
      for (const [key, files] of this.sources) {
        if (isProject || files.has(path)) {
          this.dirty.add(key);
          isRelevant = true;
        }
      }
      if (isProject) isRelevant = true;
    }
    return isRelevant;
  }

  /**
   * Starts generating the bundles of the last discovered generators, one at a time, in the background.
   * Cancels a pass already running. With `regenerateAll` false, a generator whose sources didn't change
   * keeps its last bundle. Template properties get their title and content through `onDetails`.
   */
  public generate(onDetails: HaskellDetailsUpdate, regenerateAll = true): void {
    if (regenerateAll) {
      for (const { workspaceId, generator } of this.entries) this.dirty.add(getGeneratorKey(workspaceId, generator.target));
    }
    this.stop();
    const controller = new AbortController();
    this.controller = controller;
    const failures: string[] = [];
    this.jobs.clear();
    let pass: Promise<void> | undefined;
    for (const entry of this.entries) {
      const key = getGeneratorKey(entry.workspaceId, entry.generator.target);
      /** Generate this entry after the preceding generator releases Cabal. */
      const generate = async () => {
        if (controller.signal.aborted) return;
        try {
          await this.prepareBundle(entry, onDetails, controller.signal);
        } catch {
          if (controller.signal.aborted) return;
          failures.push(entry.generator.target);
        }
      };
      pass = pass ? pass.then(generate) : generate();
      this.jobs.set(key, pass);
    }
    this.pass = (pass ?? Promise.resolve()).then(() => {
      if (!controller.signal.aborted) for (const listener of this.generatedListeners) listener(failures);
    });
  }

  /**
   * Cancels the running generation pass and kills its generator. Unfinished generators go back to pending.
   */
  public stop(): void {
    this.controller?.abort();
    this.controller = undefined;
  }

  /**
   * Resolves once the current generation pass has finished or been cancelled.
   */
  public whenGenerated(): Promise<void> {
    return this.pass;
  }

  /**
   * Returns the generation state of a generator, if it was discovered with properties.
   */
  public getState(workspaceId: string, target: string): GeneratorState | undefined {
    return this.states.get(getGeneratorKey(workspaceId, target));
  }

  /**
   * Returns the last generated bundle of a generator.
   */
  public getBundle(workspaceId: string, target: string): Bundle | undefined {
    return this.bundles.get(getGeneratorKey(workspaceId, target));
  }

  /**
   * Calls `callback` whenever a generator's state changes.
   */
  public onStateChange(callback: () => void): void {
    this.listeners.add(callback);
  }

  /**
   * Calls `callback` with the failed generator targets each time a generation pass finishes. Not called
   * for a cancelled pass.
   */
  public onGenerated(callback: (failedTargets: Array<string>) => void): void {
    this.generatedListeners.add(callback);
  }

  /**
   * Sets a generator's state and notifies the listeners.
   */
  private setState(workspaceId: string, target: string, state: GeneratorState): void {
    this.states.set(getGeneratorKey(workspaceId, target), state);
    for (const listener of this.listeners) listener();
  }

  /** Generates a fresh bundle or restores the details of an unchanged generator. */
  private async prepareBundle({ workspaceId, generator }: GeneratorEntry, onDetails: HaskellDetailsUpdate, signal: AbortSignal): Promise<Bundle> {
    const target = generator.target;
    const key = getGeneratorKey(workspaceId, target);
    const previous = this.bundles.get(key);
    if (!this.dirty.has(key) && previous && await this.reuseBundle(workspaceId, generator, previous, onDetails)) return previous;
    this.setState(workspaceId, target, { kind: 'generating' });
    this.dirty.delete(key);
    try {
      const bundle = await generateBundle(generator.argv, generator.cwd, this.context.outputChannel, signal);
      const properties = getAssuranceProperties(bundle.records);
      this.checkPropertyIds(generator, properties);
      await this.updateDetails(workspaceId, generator, properties, onDetails);
      signal.throwIfAborted();
      this.bundles.set(key, bundle);
      this.setState(workspaceId, target, { kind: 'ready' });
      return bundle;
    } catch (error) {
      this.dirty.add(key);
      if (signal.aborted) this.setState(workspaceId, target, { kind: 'pending' });
      else {
        const message = error instanceof Error ? error.message : String(error);
        this.context.outputChannel.appendLine(`> ERROR ${target}: ${message}`);
        this.setState(workspaceId, target, { kind: 'error', message });
      }
      throw error;
    }
  }

  /** Waits for this generator's scheduled job and regenerates a changed or interrupted bundle. */
  public async bundleForRun(run: GeneratorRun, onDetails: HaskellDetailsUpdate, signal: AbortSignal): Promise<Bundle> {
    const key = getGeneratorKey(run.workspaceId, run.target);
    await this.jobs.get(key);
    signal.throwIfAborted();
    const bundle = this.bundles.get(key);
    if (bundle && this.isCurrent(run, bundle)) return bundle;
    const entry = this.entries.find(item => item.workspaceId === run.workspaceId && item.generator.target === run.target);
    if (!entry) throw new Error(`Generator disappeared: ${run.target}`);
    return this.prepareBundle(entry, onDetails, signal);
  }

  /** Checks whether the sources still match the bundle used for a run. */
  public isCurrent(run: GeneratorRun, bundle: Bundle): boolean {
    const key = getGeneratorKey(run.workspaceId, run.target);
    return this.bundles.get(key) === bundle && !this.dirty.has(key) && this.states.get(key)?.kind === 'ready';
  }

  /**
   * Marks an unchanged generator ready again with its last bundle, and fills its property details from it
   * (discovery replaced them). Returns false when the bundle no longer matches the discovered properties,
   * so the caller regenerates it.
   */
  private async reuseBundle(workspaceId: string, generator: GeneratorEntry['generator'], bundle: Bundle, onDetails: HaskellDetailsUpdate): Promise<boolean> {
    let properties: Array<AssuranceProperty>;
    try {
      properties = getAssuranceProperties(bundle.records);
      this.checkPropertyIds(generator, properties);
    } catch {
      return false;
    }
    await this.updateDetails(workspaceId, generator, properties, onDetails);
    this.setState(workspaceId, generator.target, { kind: 'ready' });
    return true;
  }

  /**
   * Throws when the generated assurance.json doesn't list the same properties as discovery found in the source.
   */
  private checkPropertyIds(generator: GeneratorEntry['generator'], properties: Array<AssuranceProperty>): void {
    const discovered = generator.properties.map(getPropertyId);
    const generated = properties.map(getAssuranceId);
    const missing = getMissingIds(discovered, new Set(generated));
    const extra = getMissingIds(generated, new Set(discovered));
    if (missing.length === 0 && extra.length === 0) return;
    const parts: Array<string> = [];
    if (missing.length > 0) parts.push(`not generated: ${missing.join(', ')}`);
    if (extra.length > 0) parts.push(`not found in the source: ${extra.join(', ')}`);
    throw new Error(`The generated assurance.json doesn't match the source annotations (${parts.join('; ')}).`);
  }

  /**
   * Fills in every property's scope from the generated assurance.json, and the title and content of
   * template properties (explicit ones already have theirs from the source).
   */
  private async updateDetails(
    workspaceId: string,
    generator: GeneratorEntry['generator'],
    properties: Array<AssuranceProperty>,
    onDetails: HaskellDetailsUpdate
  ): Promise<void> {
    const generated = new Map(properties.map(toAssuranceEntry));
    for (const property of generator.properties) {
      const details = generated.get(property.id);
      if (details === undefined) continue;
      await onDetails(workspaceId, makeHaskellTestId(generator.target, property.id), getGeneratedDetails(property.kind, details));
    }
  }

  /** Groups assurance IDs by generator, leaving Lean file selections for the Lean runner. */
  public splitRuns(requests?: TestRun[]): { lean: TestRun[] | undefined; cardano: GeneratorRun[] } {
    const lean = requests?.flatMap(run => {
      if (!run.tests) return [run];
      const tests = run.tests.filter(selection => !this.targets.get(run.workspaceId)?.has(selection.uri));
      return tests.length ? [{ ...run, tests }] : [];
    });
    const cardano: GeneratorRun[] = [];
    for (const { workspaceId, generator } of this.entries) {
      const roots = requests?.filter(run => run.workspaceId === workspaceId);
      const selections = roots?.flatMap(run => run.tests ?? []).filter(s => s.uri === generator.target) ?? [];
      const all = !requests || !!roots?.some(run => !run.tests) || selections.some(s => !s.ids);
      const requested = new Set(selections.flatMap(s => s.ids ?? []));
      const known = generator.properties.map(getPropertyId);
      if ([...requested].some(id => !known.includes(id))) throw new Error(`Property selection changed in ${generator.target}. Refresh the test tree.`);
      const propertyIds = all ? known : known.filter(id => requested.has(id));
      if (propertyIds.length) cardano.push({ workspaceId, target: generator.target, propertyIds, all });
    }
    return { lean, cardano };
  }

  /**
   * Runs `node scripts/blueprints/list-generators.js <root>` from the root and resolves its stdout.
   * Uses VS Code's own Node (ELECTRON_RUN_AS_NODE), so no Node install is needed.
   */
  private listGenerators(root: string, signal: AbortSignal): Promise<string> {
    signal.throwIfAborted();
    const script = join(root, LIST_GENERATORS_SCRIPT);
    if (!existsSync(script)) {
      return Promise.reject(new Error(`${LIST_GENERATORS_SCRIPT} not found in ${root}. Haskell properties are listed by the project's generator script.`));
    }
    this.context.outputChannel.appendLine(`> node ${LIST_GENERATORS_SCRIPT} ${root}`);

    return new Promise((resolve, reject) => {
      /** Settles with stdout, or with the script's error message (stderr also goes to the output channel). */
      const handleExit = (error: Error | null, stdout: string, stderr: string): void => {
        if (stderr) this.context.outputChannel.append(stderr);
        if (signal.aborted) reject(signal.reason);
        else if (error) reject(new Error(`${LIST_GENERATORS_SCRIPT} failed: ${stderr.trim() || error.message}`));
        else resolve(stdout);
      };
      execFile(process.execPath, [script, root], {
        cwd: root,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        maxBuffer: 64 * 1024 * 1024,
        signal,
      }, handleExit);
    });
  }
}
