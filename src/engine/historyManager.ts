import type {
  FlowchartEdge,
  FlowchartNode,
  FlowchartNodeData,
} from '../types/flowchart';

export interface GraphSnapshot {
  nodes: FlowchartNode[];
  edges: FlowchartEdge[];
}

export interface HistoryState {
  past: GraphSnapshot[];
  future: GraphSnapshot[];
  activeTxKey: string | null;
  activeTxTimestamp: number;
}

export interface PropertyEditOptions {
  transactionKey?: string;
  discrete?: boolean;
  now?: number;
  coalesceMs?: number;
}

const MAX_HISTORY_ENTRIES = 30;
export const DEFAULT_COALESCE_MS = 800;

function cloneGraph(
  nodes: FlowchartNode[],
  edges: FlowchartEdge[]
): GraphSnapshot {
  return {
    nodes: JSON.parse(JSON.stringify(nodes)) as FlowchartNode[],
    edges: JSON.parse(JSON.stringify(edges)) as FlowchartEdge[],
  };
}

export function createInitialHistoryState(): HistoryState {
  return {
    past: [],
    future: [],
    activeTxKey: null,
    activeTxTimestamp: 0,
  };
}

export function clearActiveEditTransaction(history: HistoryState): HistoryState {
  if (history.activeTxKey === null) return history;
  return {
    ...history,
    activeTxKey: null,
    activeTxTimestamp: 0,
  };
}

export function recordGraphSnapshot(
  history: HistoryState,
  prevNodes: FlowchartNode[],
  prevEdges: FlowchartEdge[]
): HistoryState {
  return {
    past: [
      ...history.past.slice(-(MAX_HISTORY_ENTRIES - 1)),
      cloneGraph(prevNodes, prevEdges),
    ],
    future: [],
    activeTxKey: null,
    activeTxTimestamp: 0,
  };
}

export function applyPropertyEditWithHistory(
  history: HistoryState,
  currentNodes: FlowchartNode[],
  currentEdges: FlowchartEdge[],
  options?: PropertyEditOptions
): HistoryState {
  if (options?.discrete) {
    return recordGraphSnapshot(history, currentNodes, currentEdges);
  }

  const txKey = options?.transactionKey ?? 'property';
  const now = options?.now ?? Date.now();
  const coalesceMs = options?.coalesceMs ?? DEFAULT_COALESCE_MS;

  if (
    history.activeTxKey === txKey &&
    now - history.activeTxTimestamp <= coalesceMs
  ) {
    return {
      ...history,
      future: [],
      activeTxTimestamp: now,
    };
  }

  return {
    past: [
      ...history.past.slice(-(MAX_HISTORY_ENTRIES - 1)),
      cloneGraph(currentNodes, currentEdges),
    ],
    future: [],
    activeTxKey: txKey,
    activeTxTimestamp: now,
  };
}

export function undoHistory(
  history: HistoryState,
  currentNodes: FlowchartNode[],
  currentEdges: FlowchartEdge[]
): { history: HistoryState; snapshot: GraphSnapshot | null } {
  if (history.past.length === 0) {
    return { history, snapshot: null };
  }

  const previous = history.past[history.past.length - 1];
  const nextHistory: HistoryState = {
    past: history.past.slice(0, -1),
    future: [cloneGraph(currentNodes, currentEdges), ...history.future],
    activeTxKey: null,
    activeTxTimestamp: 0,
  };

  return {
    history: nextHistory,
    snapshot: cloneGraph(previous.nodes, previous.edges),
  };
}

export function redoHistory(
  history: HistoryState,
  currentNodes: FlowchartNode[],
  currentEdges: FlowchartEdge[]
): { history: HistoryState; snapshot: GraphSnapshot | null } {
  if (history.future.length === 0) {
    return { history, snapshot: null };
  }

  const next = history.future[0];
  const nextHistory: HistoryState = {
    past: [
      ...history.past.slice(-(MAX_HISTORY_ENTRIES - 1)),
      cloneGraph(currentNodes, currentEdges),
    ],
    future: history.future.slice(1),
    activeTxKey: null,
    activeTxTimestamp: 0,
  };

  return {
    history: nextHistory,
    snapshot: cloneGraph(next.nodes, next.edges),
  };
}

export function pruneOrphanSwitchEdges(
  nodeId: string,
  nextData: FlowchartNodeData,
  edges: FlowchartEdge[]
): FlowchartEdge[] {
  if (nextData.blockType !== 'switch') {
    return edges;
  }

  const validCaseIds = new Set((nextData.switchCases ?? []).map((c) => c.id));
  let changed = false;

  const filtered = edges.filter((edge) => {
    if (edge.source !== nodeId) return true;
    const handle = edge.sourceHandle ?? 'out';
    if (handle === 'default' || validCaseIds.has(handle)) {
      return true;
    }
    changed = true;
    return false;
  });

  return changed ? filtered : edges;
}

export function applyNodeDataPatch(
  nodes: FlowchartNode[],
  edges: FlowchartEdge[],
  nodeId: string,
  patch: Partial<FlowchartNodeData>
): { nodes: FlowchartNode[]; edges: FlowchartEdge[]; changed: boolean } {
  const target = nodes.find((n) => n.id === nodeId);
  if (!target) {
    return { nodes, edges, changed: false };
  }

  const nextData: FlowchartNodeData = {
    ...target.data,
    ...patch,
  };
  const nextNodes = nodes.map((n) =>
    n.id === nodeId ? { ...n, data: nextData } : n
  );
  const nextEdges = pruneOrphanSwitchEdges(nodeId, nextData, edges);

  return { nodes: nextNodes, edges: nextEdges, changed: true };
}

export function applyEdgeLabelPatch(
  edges: FlowchartEdge[],
  edgeId: string,
  label: string
): { edges: FlowchartEdge[]; changed: boolean } {
  const exists = edges.some((e) => e.id === edgeId);
  if (!exists) {
    return { edges, changed: false };
  }

  const nextEdges = edges.map((e) =>
    e.id === edgeId
      ? { ...e, label: label || undefined, data: { ...e.data, label } }
      : e
  );

  return { edges: nextEdges, changed: true };
}
