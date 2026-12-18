const assert = require('node:assert/strict');
const { test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');

const { vscode, requireOut, until } = require('./helpers/extension.cjs');
const manifest = require('../package.json');

const GutterIcons = requireOut('modules/gutterIcons').default;
const { shiftPosition } = requireOut('utils/position');

const RUN = 'blaster-extension.runProof';
const VIEW_RESULTS = 'blaster-extension.viewProofResults';
const VIEW_DETAILS = 'blaster-extension.viewProofDetails';

const fileUri = path => ({ path, toString: () => `file://${path}` });
const at = (line, character = 0) => ({ line, character });
const change = (start, end, text) => ({ range: { start, end }, text });

/** A Lean property whose Blaster call is on `line` and whose declaration begins on `definition`. */
const lean = (path, line, status = 'empty', definition = line) => ({
  id: `${path}:${line}`, name: `p${line}`, group: [path.slice(1)], workspaceId: 'ws', status, isWaiting: false, isRunning: false,
  location: { path, range: { start: at(line, 2), end: at(line, 9) } }, definition: at(definition),
});

const haskell = (path, line, status) => ({
  ...lean(path, line, status), id: 'ual:gen:prop', definition: undefined,
  haskell: { generator: 'gen', propertyId: 'prop', index: 0, kind: 'explicit' },
});

const makeEditor = (path, isDirty = false) => {
  const icons = new Map();
  const editor = {
    icons,
    document: {
      uri: fileUri(path), isDirty, saves: 0,
      lineCount: 32,
      lineAt: () => ({ text: '  blaster' }),
      getWordRangeAtPosition: position => new vscode.Range(position, position),
      save: async () => { editor.document.saves++; editor.document.isDirty = false; return true; },
    },
    setDecorations: (type, decorations) => { icons.set(type.icon, decorations); },
  };
  return editor;
};

const setup = (t, tests, editors) => {
  vscode.Uri.file = fileUri;
  vscode.Uri.joinPath = (base, ...parts) => parts.join('/');
  const commands = new Map();
  const contexts = new Map();
  const edits = new vscode.EventEmitter();
  const visible = new vscode.EventEmitter();
  const discovery = new vscode.EventEmitter();
  const updates = new vscode.EventEmitter();
  const replace = (target, name, value) => {
    const previous = target[name];
    target[name] = value;
    t.after(() => { target[name] = previous; });
  };
  replace(vscode.window, 'createTextEditorDecorationType', options => ({
    icon: options.gutterIconPath ?? options.dark.gutterIconPath, options, dispose() {},
  }));
  replace(vscode.window, 'onDidChangeVisibleTextEditors', visible.event);
  replace(vscode.window, 'visibleTextEditors', editors);
  replace(vscode.window, 'showWarningMessage', t.mock.fn(async () => undefined));
  replace(vscode.window, 'showQuickPick', t.mock.fn(async items => items[1]));
  replace(vscode.workspace, 'onDidChangeTextDocument', edits.event);
  replace(vscode.workspace, 'textDocuments', editors.map(editor => editor.document));
  t.mock.method(vscode.commands, 'registerCommand', (name, handler) => { commands.set(name, handler); return { dispose() {} }; });
  t.mock.method(vscode.commands, 'executeCommand', async (name, key, value) => { if (name === 'setContext') contexts.set(key, value); });

  const testTreeView = { runTests: t.mock.fn(), openTestResult: t.mock.fn(), refreshTestTree: t.mock.fn() };
  const extension = { subscriptions: [], extensionUri: {} };
  t.after(() => { for (const subscription of extension.subscriptions) subscription.dispose(); });
  new GutterIcons().activate({ extension, testTreeView, testStore: { onDiscovery: discovery.event, onTestTreeUpdate: updates.event } });

  const discover = list => discovery.fire({ workspaces: { ws: {
    nodes: { folder: { type: 'folder', nodes: { file: { type: 'file', tests: Object.fromEntries(list.map(item => [item.id, item])) } } } },
  } } });
  discover(tests);
  return {
    commands, contexts, testTreeView, discover, visible,
    update: item => updates.fire({ type: 'test', test: item }),
    edit: (editor, ...contentChanges) => edits.fire({ document: editor.document, contentChanges }),
    run: (path, lineNumber) => commands.get(RUN)({ uri: fileUri(path), lineNumber }),
    rendered: () => delay(80),
  };
};

/** The icon names an editor shows, by zero-based line. */
const shown = editor => Object.fromEntries([...editor.icons].flatMap(([icon, decorations]) =>
  decorations.map(({ range }) => [range.start.line, icon.replace(/^images\/gutter\/|\.svg$/g, '')])));

test('each result shows its icon where the definition begins, and properties that have not run show none', async t => {
  const editor = makeEditor('/A.lean');
  const other = makeEditor('/B.lean');
  const { rendered, visible } = setup(t, [
    lean('/A.lean', 4, 'valid', 2), lean('/A.lean', 8, 'invalid'), lean('/A.lean', 12, 'undetermined'),
    lean('/A.lean', 16, 'error'), lean('/A.lean', 20), haskell('/S.hs', 3, 'valid'),
  ], [editor, other]);
  await rendered();
  assert.deepEqual(shown(editor), { 2: 'valid', 8: 'invalid-dark', 12: 'undetermined', 16: 'error-dark' });
  assert.deepEqual(shown(other), {});

  const opened = makeEditor('/S.hs');
  vscode.window.visibleTextEditors = [opened];
  visible.fire();
  await rendered();
  assert.deepEqual(shown(opened), { 3: 'valid' }, 'a file opened later shows its icons');
});

test('the icon follows a run from queued to running to the new result', async t => {
  const editor = makeEditor('/A.lean');
  const item = lean('/A.lean', 4, 'invalid');
  const { update, rendered, contexts } = setup(t, [item], [editor]);
  for (const [change, icon, runLines] of [
    [{ status: 'empty', isWaiting: true }, 'waiting-dark', []],
    [{ status: 'empty', isRunning: true }, 'running-dark', []],
    [{ status: 'valid' }, 'valid', [5]],
  ]) {
    update({ ...item, ...change });
    await rendered();
    assert.deepEqual(shown(editor), { 4: icon });
    assert.deepEqual(contexts.get('blaster.runLines'), runLines);
  }
  update({ ...item, status: 'empty' });
  await rendered();
  assert.deepEqual(shown(editor), {}, 'clearing the results removes the icon');
});

test('rediscovery removes the icon of a proof that is gone and keeps the others', async t => {
  const editor = makeEditor('/A.lean');
  const split = makeEditor('/B.lean');
  const other = lean('/B.lean', 7, 'valid');
  const { discover, rendered } = setup(t, [lean('/A.lean', 4, 'valid'), other], [editor, split]);
  await rendered();
  assert.deepEqual([shown(editor), shown(split)], [{ 4: 'valid' }, { 7: 'valid' }]);
  discover([other]);
  await rendered();
  assert.deepEqual([shown(editor), shown(split)], [{}, { 7: 'valid' }]);
});

test('the context menu offers View Results for falsified properties and View Details for other results', async t => {
  const { contexts, rendered } = setup(t, [
    lean('/A.lean', 1, 'valid'), lean('/A.lean', 2, 'invalid'), lean('/A.lean', 3, 'undetermined'), lean('/A.lean', 4, 'error'),
    lean('/A.lean', 5), lean('/B.lean', 9, 'invalid'), lean('/Hidden.lean', 30, 'invalid'),
  ], [makeEditor('/A.lean'), makeEditor('/B.lean')]);
  await rendered();
  assert.deepEqual(contexts.get('blaster.runLines'), [2, 3, 4, 5, 6, 10]);
  assert.deepEqual(contexts.get('blaster.resultLines'), [3, 10]);
  assert.deepEqual(contexts.get('blaster.detailLines'), [2, 4, 5]);

  const titles = Object.fromEntries(manifest.contributes.commands.map(({ command, title }) => [command, title]));
  assert.deepEqual(manifest.contributes.menus['editor/lineNumber/context'].map(({ command, when }) => [titles[command], when]), [
    ['Run Proof', '(resourceExtname == .lean || resourceExtname == .hs) && editorLineNumber in blaster.runLines'],
    ['View Results', '(resourceExtname == .lean || resourceExtname == .hs) && editorLineNumber in blaster.resultLines'],
    ['View Details', '(resourceExtname == .lean || resourceExtname == .hs) && editorLineNumber in blaster.detailLines'],
  ]);
});

test('Run Proof runs the property of the clicked file and line only', async t => {
  const editors = [makeEditor('/A.lean', true), makeEditor('/B.lean', true)];
  const { run, testTreeView } = setup(t, [lean('/A.lean', 4), lean('/A.lean', 8), lean('/B.lean', 4)], editors);
  await run('/B.lean', 5);
  assert.deepEqual(testTreeView.runTests.mock.calls.map(call => call.arguments[0]), [
    { testRuns: [{ workspaceId: 'ws', tests: [{ uri: 'B.lean', ids: ['5:3'] }] }] },
  ]);
  assert.deepEqual(editors.map(editor => editor.document.saves), [0, 1], 'only the clicked file is saved');
  await run('/B.lean', 9);
  assert.equal(testTreeView.runTests.mock.callCount(), 1, 'a line without a property runs nothing');
});

test('the tooltip link runs the same property as the menu', async t => {
  const editor = makeEditor('/A.lean');
  const { commands, testTreeView, rendered } = setup(t, [lean('/A.lean', 4, 'valid')], [editor]);
  await rendered();
  const [{ hoverMessage }] = editor.icons.get('images/gutter/valid.svg');
  assert.match(hoverMessage.value.replace(/\(command:.*?\)/, ''), /^\[Click to run proof\], right click the icon for more options$/);
  assert.deepEqual(hoverMessage.isTrusted, { enabledCommands: [RUN] });
  const [, args] = /\(command:[^?]+\?(.*?)\)/.exec(hoverMessage.value);
  await commands.get(RUN)(...JSON.parse(decodeURIComponent(args)));
  assert.equal(testTreeView.runTests.mock.callCount(), 1);
});

test('proofs of one definition share an icon with the worst result, run together and ask which result to open', async t => {
  const editor = makeEditor('/A.lean');
  const tests = [lean('/A.lean', 4, 'valid', 2), lean('/A.lean', 5, 'error', 2), lean('/A.lean', 6, 'invalid', 2)];
  const { commands, run, testTreeView, rendered } = setup(t, tests, [editor]);
  await rendered();
  assert.deepEqual(shown(editor), { 2: 'invalid-dark' });

  await run('/A.lean', 3);
  assert.deepEqual(testTreeView.runTests.mock.calls[0].arguments[0].testRuns.map(({ tests: [{ ids }] }) => ids[0]), ['5:3', '6:3', '7:3']);

  const location = { uri: fileUri('/A.lean'), lineNumber: 3 };
  await commands.get(VIEW_RESULTS)(location);
  assert.equal(vscode.window.showQuickPick.mock.callCount(), 0);
  await commands.get(VIEW_DETAILS)(location);
  assert.deepEqual(testTreeView.openTestResult.mock.calls.map(call => call.arguments[0].testId), ['/A.lean:6', '/A.lean:5']);
});

test('icons follow edits, and a proof that moved asks for a refresh instead of running', async t => {
  const editor = makeEditor('/A.lean');
  const { edit, run, discover, rendered, testTreeView } = setup(t, [lean('/A.lean', 4, 'valid', 2)], [editor]);
  edit(editor, change(at(9), at(9), 'below\n'));
  await run('/A.lean', 3);
  assert.equal(testTreeView.runTests.mock.callCount(), 1, 'an edit below does not block the run');

  edit(editor, change(at(0), at(0), '\n\n'));
  await rendered();
  assert.deepEqual(shown(editor), { 4: 'valid' });
  vscode.window.showWarningMessage.mock.mockImplementation(async () => 'Refresh Tree');
  await run('/A.lean', 5);
  assert.equal(testTreeView.runTests.mock.callCount(), 1);
  assert.equal(testTreeView.refreshTestTree.mock.callCount(), 1);

  discover([lean('/A.lean', 6, 'empty', 4)]);
  await run('/A.lean', 5);
  assert.equal(testTreeView.runTests.mock.callCount(), 2, 'it runs again after the refresh');
});

test('Run Proof checks the invocation token after saving before running the group', async t => {
  const editor = makeEditor('/A.lean', true);
  const { run, testTreeView } = setup(t, [lean('/A.lean', 4, 'valid', 2), lean('/A.lean', 5, 'valid', 2)], [editor]);
  let token = 'blaster';
  editor.document.lineAt = line => ({ text: line === 5 ? '  ' + token : '  blaster' });
  editor.document.save = async () => {
    editor.document.isDirty = false;
    token = 'trivial';
    return true;
  };

  vscode.window.showWarningMessage.mock.mockImplementation(async () => 'Refresh Tree');
  await run('/A.lean', 3);
  assert.equal(testTreeView.runTests.mock.callCount(), 0);
  assert.equal(testTreeView.refreshTestTree.mock.callCount(), 1);

  token = 'blasterAux';
  await run('/A.lean', 3);
  assert.equal(testTreeView.runTests.mock.callCount(), 0);

  token = '#blaster (only-optimize: 1)';
  await run('/A.lean', 3);
  assert.equal(testTreeView.runTests.mock.callCount(), 1);
});

test('symbols before the Blaster call on its line do not block the run', async t => {
  const editor = makeEditor('/A.lean');
  const text = 'theorem symbols (𝓤 𝕜 : Nat) : 𝓤 + 𝕜 = 𝕜 + 𝓤 := by blaster';
  const column = Array.from(text.slice(0, text.indexOf('blaster'))).length;
  const item = lean('/A.lean', 4, 'valid');
  item.location.range.start.character = column;
  const { run, testTreeView } = setup(t, [item], [editor]);

  editor.document.lineAt = () => ({ text });
  await run('/A.lean', 5);
  assert.deepEqual(testTreeView.runTests.mock.calls[0].arguments[0].testRuns[0].tests, [{ uri: 'A.lean', ids: [`5:${column + 1}`] }]);

  editor.document.lineAt = () => ({ text: text.replace('blaster', 'trivial') });
  await run('/A.lean', 5);
  assert.equal(testTreeView.runTests.mock.callCount(), 1);
  assert.equal(vscode.window.showWarningMessage.mock.callCount(), 1);
});

test('a Haskell property runs by its ID after it moved, without saving the file', async t => {
  const editor = makeEditor('/S.hs', true);
  const { edit, run, testTreeView } = setup(t, [haskell('/S.hs', 4, 'valid')], [editor]);
  edit(editor, change(at(0), at(0), '\n'));
  await run('/S.hs', 6);
  assert.deepEqual(testTreeView.runTests.mock.calls[0].arguments[0].testRuns[0].tests, [{ uri: 'gen', ids: ['prop'] }]);
  assert.equal(editor.document.saves, 0);
});

test('shiftPosition moves a position with the text around it', () => {
  const position = at(5, 4);
  for (const [edit, expected] of [
    [change(at(6), at(7), ''), position],
    [change(at(5, 4), at(5, 9), 'x'), position],
    [change(at(1), at(1), 'a\nb\n'), at(7, 4)],
    [change(at(1), at(3), ''), at(3, 4)],
    [change(at(5), at(5), 'ab'), at(5, 6)],
    [change(at(5, 1), at(5, 4), ''), at(5, 1)],
    [change(at(5, 2), at(5, 2), 'a\nbcd'), at(6, 5)],
    [change(at(4, 3), at(5, 1), ''), at(4, 6)],
    [change(at(5, 2), at(5, 8), 'x'), undefined],
  ]) assert.deepEqual(shiftPosition(position, edit), expected, JSON.stringify(edit));
});
