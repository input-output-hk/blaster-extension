import { VscodeTreeItem } from '@vscode-elements/react-elements';

import TestStatusIcon from '../../../../components/TestStatusIcon';
import { formatRunTime } from '../../../../utils/format';
import { getTestRunLocation } from '../../../../../../src/utils/testRun';
import { getPropertyTooltip } from '../../utils/treeUtils';

interface TreeViewTestProps {
  test: Test;
  onRunTest: (testRuns: Array<TestRun>) => void;
  onOpenTestResult: (workspaceId: string, testId: string) => void;
  onOpenTestLocation: (location: TestLocation) => void;
  onContextMenu: (event: React.MouseEvent, item: TestTreeItem) => void;
}

const TreeViewTest: React.FC<TreeViewTestProps> = ({
  test,
  onRunTest,
  onOpenTestResult,
  onOpenTestLocation,
  onContextMenu
}) => {
  const isHaskell = test.haskell !== undefined;
  const isRunnable = !test.isRunning && !test.isWaiting;
  const hasResult = test.status !== 'empty';
  const isError = test.status === 'error';
  const showsDetails = test.status === 'valid' || test.status === 'undetermined' || isError;
  const resultIcon = isHaskell ? (test.cardanoResult?.counterexample ? 'codicon-file-code' : 'codicon-output') : showsDetails ? 'codicon-output' : 'codicon-graph-line';
  const resultTooltip = test.cardanoResult?.counterexample ? (test.cardanoResult.verdict === 'Witnessed' ? 'Open Haskell Witness' : 'Open Haskell Counterexample')
    : test.cardanoResult?.report ? 'Open Check Report' : showsDetails ? 'View Details' : 'View Results';
  const verdict = isHaskell && (test.isWaiting ? 'Queued' : test.isRunning ? 'Checking' : test.cardanoResult?.verdict ?? 'Not run');

  const handleOpenTestResult = (event: React.MouseEvent<HTMLButtonElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
    onOpenTestResult(test.workspaceId, test.id);
  };

  const handleRunTest = (event: React.MouseEvent<HTMLButtonElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
    const { uri, id } = getTestRunLocation(test);
    onRunTest([{ workspaceId: test.workspaceId, tests: [{ uri, ids: [id] }] }]);
  };

  /**
   * Opens the test's source location (its Lean site or UAL annotation) when the row is clicked. Listens in
   * the capture phase, because the tree item stops the click before it bubbles. Clicks on the row's
   * buttons are left to them.
   */
  const handleOpenLocation = (event: React.MouseEvent): void => {
    if ((event.target as HTMLElement).closest('button')) return;
    onOpenTestLocation(test.location);
  };

  const handleContextMenu = (event: React.MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    onContextMenu(event, { type: 'test', test });
  };

  return (
    <VscodeTreeItem onClickCapture={handleOpenLocation} onContextMenu={handleContextMenu}>
      <span className="flex h-lh shrink-0 self-start items-center"
        role={isHaskell ? 'img' : undefined} aria-label={verdict || undefined}
        data-tooltip-id={isHaskell ? 'tree-node-action' : undefined} data-tooltip-content={verdict || undefined}>
        <TestStatusIcon
          isWaiting={test.isWaiting}
          isRunning={test.isRunning}
          status={test.status}
        />
      </span>
      <span className="flex flex-row w-full min-w-0 items-center justify-between gap-0.5">
        <span
          className="min-w-0 flex-1"
          data-tooltip-id={isHaskell ? 'tree-property' : undefined}
          data-tooltip-content={getPropertyTooltip(test)}
        >
          <span className="block truncate" data-node-name={test.name}>
            {test.name}
            {isError ?
              <span className="ml-1 text-[var(--vscode-testing-iconErrored)]">Error</span> :
              test.time !== undefined && test.time > 0 &&
                <span className="ml-1 opacity-60">
                  {formatRunTime(test.time)}
                </span>
            }
          </span>
          {test.haskell?.title &&
            <span className="block truncate pb-0.5 text-xs leading-4 opacity-75">
              {test.haskell.title}
            </span>
          }
        </span>

        {hasResult &&
          <button
            type="button"
            className="flex h-5 w-5 shrink-0 items-center justify-center border-0 bg-transparent p-0 opacity-60 hover:opacity-100 cursor-pointer"
            onClickCapture={handleOpenTestResult}
            data-tooltip-id="tree-node-action"
            aria-label={resultTooltip}
            data-tooltip-content={resultTooltip}
          >
            <i className={`codicon ${resultIcon}`} />
          </button>
        }

        <button
          type="button"
          className={`flex h-5 w-5 shrink-0 items-center justify-center border-0 bg-transparent p-0 ${
            isRunnable ? 'opacity-60 hover:opacity-100 cursor-pointer' : 'opacity-30 cursor-not-allowed'
          }`}
          disabled={!isRunnable}
          onClickCapture={handleRunTest}
          data-tooltip-id="tree-node-action"
          aria-label="Run Proof"
          data-tooltip-content="Run Proof"
        >
          <i className="codicon codicon-play" />
        </button>
      </span>
    </VscodeTreeItem>
  );
};

export default TreeViewTest;
