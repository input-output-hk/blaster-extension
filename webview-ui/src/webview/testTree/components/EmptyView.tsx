import { VscodeButton } from '@vscode-elements/react-elements';

interface Props {
  message: 'empty-workspaces' | 'empty-tree';
  onOpenFolder: () => void;
}

const MESSAGE_EMPTY_WORKSPACES = 'No folders detected in the workspace. Open a folder containing your smart contract project to discover properties.';
const MESSAGE_EMPTY_TREE = (
  <>
    <p>No properties found.</p>
    <p className="mt-3">To get started, define properties using either:</p>
    <ul className="list-disc pl-4">
      <li>Plinth: Define properties using the Universal Annotation Language in Haskell files.</li>
      <li>Lean: Define properties directly in Lean files.</li>
    </ul>
  </>
);

const EmptyView: React.FC<Props> = ({ onOpenFolder, message }) => (
  <div className="h-full p-4">
    <div className="text-[12px]">
      {message === 'empty-workspaces' ? MESSAGE_EMPTY_WORKSPACES : MESSAGE_EMPTY_TREE}
    </div>
    <VscodeButton
      className="mt-4 w-full max-w-[300px]"
      onClick={onOpenFolder}
    >
      Open Folder
    </VscodeButton>
  </div>
);

export default EmptyView;