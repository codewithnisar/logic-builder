import { createContext, useContext } from 'react';

export interface EditorRuntimeContextValue {
  activeNodeId: string | null;
  visitedNodeIds: Set<string>;
  errorNodeIds: Set<string>;
  onDuplicateNode: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
}

const EditorRuntimeContext = createContext<EditorRuntimeContextValue>({
  activeNodeId: null,
  visitedNodeIds: new Set(),
  errorNodeIds: new Set(),
  onDuplicateNode: () => {},
  onDeleteNode: () => {},
});

export const EditorRuntimeProvider = EditorRuntimeContext.Provider;

export function useEditorRuntime(): EditorRuntimeContextValue {
  return useContext(EditorRuntimeContext);
}
