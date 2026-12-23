# Blaster VS Code Extension

Discover Lean properties in workspace folders, run verification, and inspect
statuses, timings, counterexample steps, and transaction graphs in VS Code.

## Prerequisites

- VS Code matching the version in `package.json`.
- Node.js 22 or newer and npm for development.
- Elan/Lake available on the PATH inherited by VS Code, plus each Lean project's
    pinned toolchain, dependencies, and required solver.
- The `lean-blaster` CLI on the same PATH (see the Lean-blaster repository).

Once a folder is open, the extension first runs `lean-blaster --version`. If the
command is not found, a setup screen replaces the tree until a retry finds it.

Discovery runs `lean-blaster discover <workspace> --json` for each workspace folder.
Runs use `lean-blaster check <file.lean> --solver-timeout 1s --json`; Lean checks
whole files, so running one test runs every test in its file.

Run selections use workspace-relative file paths (forward slashes) and one-based
`line:column` IDs, for example:

```json
{
  "workspaceId": "workspace-id",
  "tests": [{ "uri": "Tests/Recursor.lean", "ids": ["17:40"] }]
}
```

Omitting `tests` selects the whole workspace. Omitting `ids` selects the whole
file. Explicit empty arrays (`tests: []` or `ids: []`) select nothing. Selected
positions are validated before the run is expanded to all discovered tests in
each selected file; unrelated files and workspaces are not changed.

## Haskell property checks

In a Plutus workspace, the Blaster view discovers properties through
`scripts/blueprints/list-generators.js`. Use the play button beside a property
to check its assurance ID, or beside a generator to check its entire bundle.
Set **Blaster: Cardano Blaster Path** to your checker executable if
`cardano-blaster` is outside VS Code’s PATH.

The checker reads the generated files from a temporary directory and refreshes
the checking environment. Hover over the status icon for the verdict. A green
check means verified or witnessed, a red cross means a failed property, and a
question mark means inconclusive or unchecked. The results button opens the
exported Haskell counterexample or witness when available, otherwise the check
report. Run artifacts remain in the system temporary directory.

## Local Development

```sh
npm install
npm test
npm run compile
```

Compilation builds the extension host into `out/` and React webviews into `build/`.
Open this extension project in VS Code and launch its Extension Development Host
with F5. In that window, open a prepared Lean project and select the Blaster view.

`npm test` runs the extension tests in `tests/` with Node's test runner, then the
webview tests in `webview-ui` with Vitest. They check action ordering, cancellation,
result persistence, toolbar state, helper text, tree expansion (including error-only
folders), the tree view's messages, and the tree's screens and row actions, without
requiring Lean or VS Code.

Use **Blaster: Refresh Tree** to discover properties. Run individual tests,
files, folders, workspaces, or **Blaster: Run All Proofs**. Opening a test result
shows its latest state; **Blaster: Clear All Results** clears completed runs.
Expansion state is retained during discovery in the current extension session,
including folders containing only discovery errors.

After a proof runs, its status icon also shows in the editor gutter, next to where
the property is defined, and stays in sync with the tree. Right-click the icon, or the
line number, for **Run Proof** and **View Results** (falsified) or **View Details**
(any other result). VS Code has no click or hover events for gutter icons, so hover
the first word of the definition for a link that runs the proof. Proofs in the same
definition share one icon, which shows the worst result. Running a Lean proof from the
editor saves the file first. If you move or replace its `blaster` call, refresh the tree
before running it again.

Discovery, validation runs, and clearing results share a single action queue.
While work is pending, **Blaster: Cancel** replaces the toolbar's run and
refresh buttons. It kills the active CLI process and its children, discards queued
actions, and returns unfinished properties to idle without deleting received results.
Tree expansion and result viewing remain available while jobs run.

The helper text shows the current action, the number of valid properties out of
all discovered properties, and elapsed wall-clock time for the latest validation
run. Completed runs show a success or error icon; clearing results resets the
helper to **No results yet.**

The CLI prepares missing or stale project imports with Lake. The project's Lean
toolchain and Blaster dependency must be compatible with the installed CLI.

## Result Limitations

Status and elapsed time come from `lean-blaster`. A result matching the source's
expected status (e.g. `(solve-result: 1)`) counts as valid. Errors, skipped checks,
and sites with no result after a completed run show a red run error, not a
falsified result. A Lean `unsolved goals` error marks the Blaster sites in that
declaration as `invalid`, even if the solver returned `undetermined`: the proof
failed, but this does not mean a counterexample was found. Undetermined results
without an associated incomplete-proof error keep their status.
If the run fails (exit 2 or 4, a crash, or an interruption),
received results are kept and the remaining tests return to `empty`. Each file
with a run error is reported in the Blaster output, the status bar, and a notification.
Unrun tests have the `empty` status (grey circle). Undetermined results use a
purple (`#B180D7`) question icon and expose the details view. Multiple results
from one invocation are combined using the worst status and summed elapsed time.
The fixed 1s timeout applies per solver query, not to the total file runtime.
For falsified results, `steps` and `graph` contain sample data, not extracted
counterexample evidence. Rerunning a test clears its previous result first.

The counterexample table displays transaction hashes and data fields. It shows every
variable by default, and a filter hides the discarded or the non-discarded ones. You can sort the
variables by trace order, discarded first, variable name, or variable type. The graph uses transaction and UTxO nodes and plain values.
Real counterexample extraction is deferred.

## Output

CLI commands, Lean/Lake stderr, and diagnostics are written to the **Blaster**
output channel. Shared TypeScript types live in `shared/types.d.ts`.

## Project Layout

- `src/`: activation, `lean-blaster` process handling, data store, and webview controllers.
- `shared/`: public test/tree/result/message types.
- `webview-ui/`: React tree and result views.

See `CONTRIBUTING.md` for contribution guidelines.