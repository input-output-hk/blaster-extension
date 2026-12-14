import * as vscode from 'vscode';

import { getTreeTests } from '../services/database/methods';
import { shiftPosition } from '../utils/position';
import { getResultLabel, getTestRunLocation } from '../utils/testRun';

import type { BlasterContext } from '../extension';

const RENDER_DELAY_MS = 50;
const RUN_COMMAND = 'blaster-extension.runProof';
const REFRESH_ACTION = 'Refresh Tree';

// When several proofs share a line, the first of these states shows
const STATES = ['running', 'waiting', 'invalid', 'error', 'undetermined', 'valid'] as const;

type GutterState = typeof STATES[number];

// The positions follow edits of the open document. They are undefined once an edit replaced their text
type Property = { test: Test; definition?: TestRangePosition; invocation?: TestRangePosition };

// What VS Code passes to `editor/lineNumber/context` commands. The line number starts at 1
type GutterLocation = { uri: vscode.Uri | string; lineNumber: number };

type PropertyItem = vscode.QuickPickItem & { test: Test };

/**
 * Returns the key of a test, unique across workspaces.
 */
const getKey = (test: Test): string => `${test.workspaceId}:${test.id}`;

/**
 * Tells whether a property is neither running nor queued.
 */
const isRunnable = ({ test }: Property): boolean => !test.isRunning && !test.isWaiting;

/**
 * Tells whether any property's Blaster call is no longer where discovery found it in the saved Lean file.
 * Lean columns count characters, so a symbol like `𝓤` is one column but two string units.
 */
const hasStaleInvocation = (properties: Array<Property>, document: vscode.TextDocument): boolean => {
  for (const { test, invocation } of properties) {
    const { line, character } = test.location.range.start;
    if (invocation?.line !== line || line >= document.lineCount) return true;
    const source = Array.from(document.lineAt(line).text).slice(character).join('');
    if (!/^#?blaster(?![\p{ID_Continue}'!?])/u.test(source)) return true;
  }
  return false;
};

/**
 * Returns the run that selects one property.
 */
const toTestRun = ({ test }: Property): TestRun => {
  const { uri, id } = getTestRunLocation(test);
  return { workspaceId: test.workspaceId, tests: [{ uri, ids: [id] }] };
};

/**
 * Returns the QuickPick item of a property that shares its line with others.
 */
const toPropertyItem = ({ test }: Property): PropertyItem => ({
  label: test.name,
  description: `Line ${test.location.range.start.line + 1}`,
  test,
});

/**
 * Returns the state to show for the properties of a line, or undefined when none has run.
 */
const getLineState = (properties: Array<Property>): GutterState | undefined => {
  const states = new Set<string>();
  for (const { test } of properties) {
    states.add(test.isRunning ? 'running' : test.isWaiting ? 'waiting' : test.status);
  }
  for (const state of STATES) {
    if (states.has(state)) return state;
  }
  return undefined;
};

/**
 * Shows the status of each property next to its definition in the editor, in sync with the property tree,
 * and adds the property's actions to the gutter's context menu.
 */
export default class GutterIcons {
  private context: BlasterContext = {} as BlasterContext;
  private decorationTypes = new Map<GutterState, vscode.TextEditorDecorationType>();
  private properties = new Map<string, Property>();
  private timer?: NodeJS.Timeout;

  /**
   * Creates the icons and follows the property tree and the open editors.
   */
  public activate(context: BlasterContext): void {
    this.context = context;
    for (const state of STATES) this.decorationTypes.set(state, this.createDecorationType(state));

    context.extension.subscriptions.push(
      ...this.decorationTypes.values(),
      vscode.commands.registerCommand(RUN_COMMAND, this.runProof.bind(this)),
      vscode.commands.registerCommand('blaster-extension.viewProofResults', this.viewResults.bind(this)),
      vscode.commands.registerCommand('blaster-extension.viewProofDetails', this.viewDetails.bind(this)),
      vscode.window.onDidChangeVisibleTextEditors(this.scheduleRender.bind(this)),
      vscode.workspace.onDidChangeTextDocument(this.handleTextChange.bind(this)),
      context.testStore.onDiscovery(this.handleDiscovery.bind(this)),
      { dispose: this.cancelRender.bind(this) }
    );
    context.testStore.onTestTreeUpdate(this.handleTestUpdate.bind(this));
  }

  /**
   * Creates decorations using Microsoft’s Codicons (https://github.com/microsoft/vscode-codicons),
   * adapted with status colors and spinner animation under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).
   */
  private createDecorationType(state: GutterState): vscode.TextEditorDecorationType {
    if (state === 'valid' || state === 'undetermined') {
      return vscode.window.createTextEditorDecorationType({ gutterIconPath: this.getIconPath(state) });
    }
    return vscode.window.createTextEditorDecorationType({
      light: { gutterIconPath: this.getIconPath(`${state}-light`) },
      dark: { gutterIconPath: this.getIconPath(`${state}-dark`) },
    });
  }

  /**
   * Returns the path of a gutter icon.
   */
  private getIconPath(name: string): vscode.Uri {
    return vscode.Uri.joinPath(this.context.extension.extensionUri, 'images', 'gutter', `${name}.svg`);
  }

  /**
   * Replaces the properties with the ones just discovered.
   */
  private handleDiscovery(testTree: TestTree): void {
    this.properties.clear();
    for (const workspace of Object.values(testTree.workspaces)) {
      for (const test of getTreeTests(workspace.nodes)) {
        const invocation = test.location.range.start;
        this.properties.set(getKey(test), { test, definition: test.definition ?? invocation, invocation });
      }
    }
    this.scheduleRender();
  }

  /**
   * Applies a status change of one property.
   */
  private handleTestUpdate(update: TestTreeUpdate): void {
    if (update.type !== 'test') return;
    const property = this.properties.get(getKey(update.test));
    if (property === undefined) return;
    const previous = property.test;
    property.test = update.test;
    if (previous.status !== update.test.status || previous.isRunning !== update.test.isRunning || previous.isWaiting !== update.test.isWaiting) {
      this.scheduleRender();
    }
  }

  /**
   * Moves the properties of a document along with its edits.
   */
  private handleTextChange({ document, contentChanges }: vscode.TextDocumentChangeEvent): void {
    if (contentChanges.length === 0) return;
    const properties = this.getDocumentProperties(document.uri);
    if (properties.length === 0) return;
    for (const property of properties) {
      for (const change of contentChanges) {
        property.definition = property.definition && shiftPosition(property.definition, change);
        property.invocation = property.invocation && shiftPosition(property.invocation, change);
      }
    }
    this.scheduleRender();
  }

  /**
   * Returns the properties defined in a document.
   */
  private getDocumentProperties(uri: vscode.Uri | string): Array<Property> {
    const documentUri = uri.toString();
    const properties: Array<Property> = [];
    for (const property of this.properties.values()) {
      if (vscode.Uri.file(property.test.location.path).toString() === documentUri) properties.push(property);
    }
    return properties;
  }

  /**
   * Returns the properties defined on the line a command was called for.
   */
  private getLineProperties({ uri, lineNumber }: GutterLocation): Array<Property> {
    const properties: Array<Property> = [];
    for (const property of this.getDocumentProperties(uri)) {
      if (property.definition?.line === lineNumber - 1) properties.push(property);
    }
    return properties;
  }

  /**
   * Renders shortly after a change, so a burst of changes renders once.
   */
  private scheduleRender(): void {
    this.timer ??= setTimeout(this.render.bind(this), RENDER_DELAY_MS);
  }

  /**
   * Cancels a scheduled render.
   */
  private cancelRender(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  /**
   * Shows the icons in every visible editor and tells the context menu which lines have which actions.
   * The menu can't be filtered by file, so the commands check the clicked file and line again.
   */
  private render(): void {
    this.timer = undefined;
    const runLines = new Set<number>();
    const resultLines = new Set<number>();
    const detailLines = new Set<number>();

    for (const editor of vscode.window.visibleTextEditors) {
      const lines = new Map<number, Array<Property>>();
      for (const property of this.getDocumentProperties(editor.document.uri)) {
        if (property.definition === undefined) continue;
        const { line } = property.definition;
        lines.set(line, [...lines.get(line) ?? [], property]);
        if (isRunnable(property)) runLines.add(line + 1);
        if (property.test.status === 'empty') continue;
        (getResultLabel(property.test.status) === 'View Results' ? resultLines : detailLines).add(line + 1);
      }

      const decorations = new Map<GutterState, Array<vscode.DecorationOptions>>();
      for (const properties of lines.values()) {
        const state = getLineState(properties);
        if (state === undefined) continue;
        decorations.set(state, [...decorations.get(state) ?? [], this.createDecoration(editor.document, properties)]);
      }
      for (const [state, type] of this.decorationTypes) editor.setDecorations(type, decorations.get(state) ?? []);
    }

    void vscode.commands.executeCommand('setContext', 'blaster.runLines', [...runLines]);
    void vscode.commands.executeCommand('setContext', 'blaster.resultLines', [...resultLines]);
    void vscode.commands.executeCommand('setContext', 'blaster.detailLines', [...detailLines]);
  }

  /**
   * Places an icon on the first word of a definition. VS Code has no click or hover events for gutter icons,
   * so hovering that word shows the tooltip, with a link that runs the proof.
   */
  private createDecoration(document: vscode.TextDocument, properties: Array<Property>): vscode.DecorationOptions {
    const { line, character } = properties[0].definition!;
    const start = new vscode.Position(line, character);
    const range = document.getWordRangeAtPosition(start, /\S+/) ?? new vscode.Range(start, start);
    if (!properties.some(isRunnable)) return { range };

    const location: GutterLocation = { uri: document.uri.toString(), lineNumber: line + 1 };
    const hoverMessage = new vscode.MarkdownString(
      `[Click to run proof](command:${RUN_COMMAND}?${encodeURIComponent(JSON.stringify([location]))}), right click the icon for more options`
    );
    hoverMessage.isTrusted = { enabledCommands: [RUN_COMMAND] };
    return { range, hoverMessage };
  }

  /**
   * Runs the proofs defined on a line. A Lean file is saved first, because lean-blaster reads it from disk.
   */
  private async runProof(location: GutterLocation): Promise<void> {
    const properties = this.getLineProperties(location).filter(isRunnable);
    if (properties.length === 0) return;

    if (properties[0].test.haskell === undefined) {
      const clickedUri = location.uri.toString();
      const matchesUri = (document: vscode.TextDocument): boolean => document.uri.toString() === clickedUri;
      const document = vscode.workspace.textDocuments.find(matchesUri);
      if (!document || (document.isDirty && !await document.save())) return;
      if (hasStaleInvocation(properties, document)) {
        const action = await vscode.window.showWarningMessage(
          'This proof moved or changed since the last refresh. Refresh the property tree to run it. Refreshing clears all results.',
          REFRESH_ACTION
        );
        if (action === REFRESH_ACTION) this.context.testTreeView.refreshTestTree();
        return;
      }
    }
    this.context.testTreeView.runTests({ testRuns: properties.map(toTestRun) });
  }

  /**
   * Opens the results of a falsified property on a line.
   */
  private viewResults(location: GutterLocation): Promise<void> {
    return this.openResult(location, 'View Results');
  }

  /**
   * Opens the details of a property on a line with any other result.
   */
  private viewDetails(location: GutterLocation): Promise<void> {
    return this.openResult(location, 'View Details');
  }

  /**
   * Opens the result of a line's property that has the given action, asking which one when several do.
   */
  private async openResult(location: GutterLocation, label: ReturnType<typeof getResultLabel>): Promise<void> {
    const items: Array<PropertyItem> = [];
    for (const property of this.getLineProperties(location)) {
      const { status } = property.test;
      if (status !== 'empty' && getResultLabel(status) === label) items.push(toPropertyItem(property));
    }
    const item = items.length > 1 ? await vscode.window.showQuickPick(items, { placeHolder: label }) : items[0];
    if (item === undefined) return;
    this.context.testTreeView.openTestResult({ workspaceId: item.test.workspaceId, testId: item.test.id });
  }
}
