import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  addEdge,
  reconnectEdge,
  useReactFlow,
  type Connection,
  type OnEdgesChange,
  type OnNodesChange,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  AlertCircle,
  Check,
  Download,
  FileJson,
  Image as ImageIcon,
  Layers,
  PanelLeft,
  PanelRight,
  Play,
  Printer,
  Redo2,
  Save,
  Sliders,
  Terminal,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { createFlowchartNode } from '../../data/blockCatalog';
import {
  autoStepSession,
  createInitialExecutionSession,
  pauseSession,
  resetSession,
  resumeSession,
  startRunSession,
  stepSession,
  submitSessionInput,
  type ExecutionSession,
} from '../../engine/executionController';
import {
  applyEdgeLabelPatch,
  applyNodeDataPatch,
  applyPropertyEditWithHistory,
  clearActiveEditTransaction,
  createInitialHistoryState,
  recordGraphSnapshot,
  redoHistory,
  undoHistory,
  type GraphSnapshot,
  type HistoryState,
  type PropertyEditOptions,
} from '../../engine/historyManager';
import {
  validateConnectionCompatibility,
  validateFlowchart,
} from '../../engine/validator';
import type {
  AppSettings,
  BlockType,
  FlowchartEdge,
  FlowchartNode,
  FlowchartNodeData,
  FlowchartProject,
} from '../../types/flowchart';
import {
  MAX_IMPORT_FILE_BYTES,
  analyzeImportedProjectJson,
  createOversizedImportReport,
  exportDiagramAsPng,
  exportProjectAsJson,
  printDiagram,
  type ImportAnalysisReport,
} from '../../utils/exportUtils';
import {
  buildSavedProjectSnapshot,
  flushDirtyDraft,
  type EditorDraftSnapshot,
} from '../../utils/storage';
import { ImportPreviewModal } from '../ImportPreviewModal';
import { BlockLibrarySidebar } from './BlockLibrarySidebar';
import {
  getActiveInputPromptTarget,
  getNextExportMenuIndex,
  shouldCloseExportMenuOnOutsideTarget,
  shouldRunBeforePrintFitView,
} from './editorUiHelpers';
import { EditorRuntimeProvider } from './EditorRuntimeContext';
import { ExecutionPanel } from './ExecutionPanel';
import { FlowchartNodeCard } from './FlowchartNodeCard';
import { PropertiesPanel } from './PropertiesPanel';

const NODE_TYPES = {
  flowchartNode: FlowchartNodeCard,
};

interface FlowchartEditorProps {
  project: FlowchartProject;
  settings: AppSettings;
  onSaveProject: (updated: FlowchartProject) => void;
  onRecordExecution: (projectId: string) => void;
  onImportProject: (imported: FlowchartProject) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onDirtyChange?: (dirty: boolean) => void;
  registerSaveHandler?: (handler: (() => void) | null) => void;
}

function FlowchartEditorInner({
  project,
  settings,
  onSaveProject,
  onRecordExecution,
  onImportProject,
  onUpdateSettings,
  onDirtyChange,
  registerSaveHandler,
}: FlowchartEditorProps) {
  const reactFlow = useReactFlow<FlowchartNode, FlowchartEdge>();
  const canvasWrapperRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const exportButtonRef = useRef<HTMLButtonElement>(null);
  const isProgrammaticPrintRef = useRef(false);

  const [nodes, setNodes] = useState<FlowchartNode[]>(project.nodes);
  const [edges, setEdges] = useState<FlowchartEdge[]>(project.edges);
  const [projectName, setProjectName] = useState(project.name);
  const [isDirty, setIsDirty] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  // Undo / Redo history
  const [history, setHistory] = useState<HistoryState>(createInitialHistoryState);
  const historyRef = useRef<HistoryState>(history);
  const dragSnapshotRef = useRef<GraphSnapshot | null>(null);
  const nodesRef = useRef<FlowchartNode[]>(nodes);
  const edgesRef = useRef<FlowchartEdge[]>(edges);

  // Selection & Panels
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<'properties' | 'execution'>('properties');
  const [showLeftPanel, setShowLeftPanel] = useState(true);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [mobileView, setMobileView] = useState<'canvas' | 'blocks' | 'properties' | 'execution'>('canvas');
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 768px)').matches
      : true
  );
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [pendingImport, setPendingImport] = useState<{
    report: ImportAnalysisReport;
    fileName: string;
  } | null>(null);
  const [toastMessage, setToastMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(
    null
  );

  // Execution session (state + mode + counting)
  const [session, setSession] = useState<ExecutionSession>(
    createInitialExecutionSession
  );
  const sessionRef = useRef<ExecutionSession>(session);
  const execution = session.state;

  // Single unified runtime input draft across canvas overlay & execution panel
  const [inputDraft, setInputDraft] = useState('');

  // Latest-state refs to prevent stale closures and flush safely on unmount/switch
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSaveRef = useRef(settings.autoSave);
  autoSaveRef.current = settings.autoSave;
  const onSaveProjectRef = useRef(onSaveProject);
  onSaveProjectRef.current = onSaveProject;
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;

  const latestDraftRef = useRef<EditorDraftSnapshot>({
    project,
    projectName: project.name,
    nodes: project.nodes,
    edges: project.edges,
    isDirty: false,
  });

  if (latestDraftRef.current.project.id === project.id) {
    nodesRef.current = nodes;
    edgesRef.current = edges;
    latestDraftRef.current = {
      project,
      projectName,
      nodes,
      edges,
      isDirty,
    };
  }

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  // Flush outgoing project edits before switching project ID, then load incoming project
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    if (latestDraftRef.current.project.id !== project.id) {
      flushDirtyDraft(
        latestDraftRef.current,
        autoSaveRef.current,
        onSaveProjectRef.current
      );
    }

    latestDraftRef.current = {
      project,
      projectName: project.name,
      nodes: project.nodes,
      edges: project.edges,
      isDirty: false,
    };
    nodesRef.current = project.nodes;
    edgesRef.current = project.edges;

    const cleanHistory = createInitialHistoryState();
    historyRef.current = cleanHistory;
    setHistory(cleanHistory);

    const cleanSession = createInitialExecutionSession();
    sessionRef.current = cleanSession;
    setSession(cleanSession);

    setNodes(project.nodes);
    setEdges(project.edges);
    setProjectName(project.name);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setInputDraft('');
    setShowExportMenu(false);
    setIsDirty(false);
    setTimeout(() => {
      reactFlow.fitView({ padding: 0.2, duration: 250 });
    }, 60);
  }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Flush pending autosave on editor unmount or page unload
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (autoSaveRef.current) {
        flushDirtyDraft(
          latestDraftRef.current,
          true,
          onSaveProjectRef.current
        );
      } else if (latestDraftRef.current.isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      flushDirtyDraft(
        latestDraftRef.current,
        autoSaveRef.current,
        onSaveProjectRef.current
      );
      onDirtyChangeRef.current?.(false);
    };
  }, []);

  const showToast = useCallback((kind: 'error' | 'info', text: string) => {
    setToastMessage({ kind, text });
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 4000);
    return () => clearTimeout(t);
  }, [toastMessage]);

  const pushHistorySnapshot = useCallback(
    (snapNodes: FlowchartNode[], snapEdges: FlowchartEdge[]) => {
      const nextHistory = recordGraphSnapshot(
        historyRef.current,
        snapNodes,
        snapEdges
      );
      historyRef.current = nextHistory;
      setHistory(nextHistory);
    },
    []
  );

  const commitPropertyTransaction = useCallback(() => {
    const cleared = clearActiveEditTransaction(historyRef.current);
    if (cleared !== historyRef.current) {
      historyRef.current = cleared;
      setHistory(cleared);
    }
  }, []);

  // Save logic + Auto-save
  const persistCurrentProject = useCallback(
    (showFeedback = false) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const draft = latestDraftRef.current;
      if (!showFeedback && !draft.isDirty) {
        return;
      }
      const updated = buildSavedProjectSnapshot(
        draft.project,
        draft.projectName,
        draft.nodes,
        draft.edges
      );
      latestDraftRef.current.isDirty = false;
      setIsDirty(false);
      onSaveProjectRef.current(updated);
      if (showFeedback) {
        setSaveNotice('Saved');
        setTimeout(() => setSaveNotice(null), 2000);
      }
    },
    []
  );

  useEffect(() => {
    if (!registerSaveHandler) return;
    registerSaveHandler(() => persistCurrentProject(false));
    return () => registerSaveHandler(null);
  }, [persistCurrentProject, registerSaveHandler]);

  useEffect(() => {
    if (!settings.autoSave || !isDirty) return;
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      persistCurrentProject(false);
    }, 900);
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [isDirty, persistCurrentProject, settings.autoSave]);

  // Validation
  const validation = useMemo(() => validateFlowchart(nodes, edges), [nodes, edges]);

  // Undo / Redo handlers
  const handleUndo = useCallback(() => {
    const { history: nextHistory, snapshot } = undoHistory(
      historyRef.current,
      nodesRef.current,
      edgesRef.current
    );
    if (!snapshot) return;
    historyRef.current = nextHistory;
    setHistory(nextHistory);
    nodesRef.current = snapshot.nodes;
    edgesRef.current = snapshot.edges;
    setNodes(snapshot.nodes);
    setEdges(snapshot.edges);
    setIsDirty(true);
  }, []);

  const handleRedo = useCallback(() => {
    const { history: nextHistory, snapshot } = redoHistory(
      historyRef.current,
      nodesRef.current,
      edgesRef.current
    );
    if (!snapshot) return;
    historyRef.current = nextHistory;
    setHistory(nextHistory);
    nodesRef.current = snapshot.nodes;
    edgesRef.current = snapshot.edges;
    setNodes(snapshot.nodes);
    setEdges(snapshot.edges);
    setIsDirty(true);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        persistCurrentProject(true);
        return;
      }

      if (isTyping) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRedo, handleUndo, persistCurrentProject]);

  // Node & Edge changes
  const onNodesChange: OnNodesChange<FlowchartNode> = useCallback(
    (changes) => {
      const list = changes.toArray();
      const hasRemove = list.some((c) => c.type === 'remove');
      if (hasRemove) {
        pushHistorySnapshot(nodesRef.current, edgesRef.current);
      }
      const nextNodes = changes.applyTo(nodesRef.current);
      nodesRef.current = nextNodes;
      setNodes(nextNodes);
      if (list.some((c) => c.type !== 'select')) {
        setIsDirty(true);
      }
    },
    [pushHistorySnapshot]
  );

  const onEdgesChange: OnEdgesChange<FlowchartEdge> = useCallback(
    (changes) => {
      const list = changes.toArray();
      const hasRemove = list.some((c) => c.type === 'remove');
      if (hasRemove) {
        pushHistorySnapshot(nodesRef.current, edgesRef.current);
      }
      const nextEdges = changes.applyTo(edgesRef.current);
      edgesRef.current = nextEdges;
      setEdges(nextEdges);
      if (list.some((c) => c.type !== 'select')) {
        setIsDirty(true);
      }
    },
    [pushHistorySnapshot]
  );

  const buildBranchLabel = useCallback(
    (sourceId: string, sourceHandle?: string | null): string | undefined => {
      if (!sourceHandle || sourceHandle === 'out') return undefined;
      if (sourceHandle === 'true') return 'TRUE';
      if (sourceHandle === 'false') return 'FALSE';
      if (sourceHandle === 'body') return 'LOOP';
      if (sourceHandle === 'exit') return 'EXIT';
      if (sourceHandle === 'default') return 'Default';
      const srcNode = nodes.find((n) => n.id === sourceId);
      const matchedCase = srcNode?.data.switchCases?.find((c) => c.id === sourceHandle);
      return matchedCase?.label || matchedCase?.matchValue || sourceHandle;
    },
    [nodes]
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      const curNodes = nodesRef.current;
      const curEdges = edgesRef.current;
      const check = validateConnectionCompatibility(connection, curNodes, curEdges);
      if (!check.valid) {
        showToast('error', check.reason ?? 'Invalid connection.');
        return;
      }

      pushHistorySnapshot(curNodes, curEdges);
      const label = buildBranchLabel(connection.source, connection.sourceHandle);
      const newEdge: FlowchartEdge = {
        ...connection,
        id: `edge_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        type: settings.edgeType,
        label,
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
        data: label ? { label, branch: connection.sourceHandle ?? undefined } : undefined,
      };
      const nextEdges = addEdge(newEdge, curEdges);
      edgesRef.current = nextEdges;
      setEdges(nextEdges);
      setIsDirty(true);
    },
    [buildBranchLabel, pushHistorySnapshot, settings.edgeType, showToast]
  );

  const onReconnect = useCallback(
    (oldEdge: FlowchartEdge, newConnection: Connection) => {
      const curNodes = nodesRef.current;
      const curEdges = edgesRef.current;
      const check = validateConnectionCompatibility(
        newConnection,
        curNodes,
        curEdges,
        oldEdge.id
      );
      if (!check.valid) {
        showToast('error', check.reason ?? 'Cannot reconnect to that block.');
        return;
      }

      pushHistorySnapshot(curNodes, curEdges);
      const label = buildBranchLabel(newConnection.source, newConnection.sourceHandle);
      const nextEdges = reconnectEdge(
        oldEdge,
        newConnection,
        curEdges.map((e) =>
          e.id === oldEdge.id
            ? { ...e, label, data: label ? { label } : undefined }
            : e
        )
      );
      edgesRef.current = nextEdges;
      setEdges(nextEdges);
      setIsDirty(true);
    },
    [buildBranchLabel, pushHistorySnapshot, showToast]
  );

  // Add / Drop Block
  const addNodeAtPosition = useCallback(
    (blockType: BlockType, position: { x: number; y: number }) => {
      const curNodes = nodesRef.current;
      const curEdges = edgesRef.current;
      if (
        blockType === 'start' &&
        curNodes.some((n) => n.data.blockType === 'start')
      ) {
        showToast('error', 'Only one Start block is allowed per flowchart.');
        return;
      }
      pushHistorySnapshot(curNodes, curEdges);
      const created = createFlowchartNode(
        blockType,
        position,
        settings.defaultMaxIterations
      );
      const nextNodes = [...curNodes, created];
      nodesRef.current = nextNodes;
      setNodes(nextNodes);
      setSelectedNodeId(created.id);
      setSelectedEdgeId(null);
      setRightTab('properties');
      setIsDirty(true);
    },
    [pushHistorySnapshot, settings.defaultMaxIterations, showToast]
  );

  const handleClickAddBlock = useCallback(
    (blockType: BlockType) => {
      const wrapper = canvasWrapperRef.current;
      let centerPos = { x: 260 + (nodes.length % 4) * 35, y: 120 + (nodes.length % 6) * 45 };
      if (wrapper) {
        const rect = wrapper.getBoundingClientRect();
        centerPos = reactFlow.screenToFlowPosition({
          x: rect.left + rect.width / 2 + ((nodes.length % 3) - 1) * 30,
          y: rect.top + rect.height / 2 + ((nodes.length % 3) - 1) * 25,
        });
      }
      addNodeAtPosition(blockType, centerPos);
      if (mobileView === 'blocks') {
        setMobileView('canvas');
      }
    },
    [addNodeAtPosition, mobileView, nodes.length, reactFlow]
  );

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      const blockType = event.dataTransfer.getData(
        'application/logicbuilder-block'
      ) as BlockType;
      if (!blockType) return;

      const position = reactFlow.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      addNodeAtPosition(blockType, position);
    },
    [addNodeAtPosition, reactFlow]
  );

  // Node CRUD helpers
  const handleDuplicateNode = useCallback(
    (nodeId: string) => {
      const curNodes = nodesRef.current;
      const curEdges = edgesRef.current;
      const target = curNodes.find((n) => n.id === nodeId);
      if (!target) return;
      if (target.data.blockType === 'start') {
        showToast('error', 'Start block cannot be duplicated.');
        return;
      }
      pushHistorySnapshot(curNodes, curEdges);
      const clone: FlowchartNode = {
        ...JSON.parse(JSON.stringify(target)),
        id: `node_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        position: {
          x: target.position.x + 40,
          y: target.position.y + 40,
        },
        selected: false,
      };
      clone.data.label = `${target.data.label} (Copy)`;
      const nextNodes = [...curNodes, clone];
      nodesRef.current = nextNodes;
      setNodes(nextNodes);
      setSelectedNodeId(clone.id);
      setIsDirty(true);
    },
    [pushHistorySnapshot, showToast]
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      const curNodes = nodesRef.current;
      const curEdges = edgesRef.current;
      pushHistorySnapshot(curNodes, curEdges);
      const nextNodes = curNodes.filter((n) => n.id !== nodeId);
      const nextEdges = curEdges.filter((e) => e.source !== nodeId && e.target !== nodeId);
      nodesRef.current = nextNodes;
      edgesRef.current = nextEdges;
      setNodes(nextNodes);
      setEdges(nextEdges);
      if (selectedNodeId === nodeId) setSelectedNodeId(null);
      setIsDirty(true);
    },
    [pushHistorySnapshot, selectedNodeId]
  );

  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      const curNodes = nodesRef.current;
      const curEdges = edgesRef.current;
      pushHistorySnapshot(curNodes, curEdges);
      const nextEdges = curEdges.filter((e) => e.id !== edgeId);
      edgesRef.current = nextEdges;
      setEdges(nextEdges);
      if (selectedEdgeId === edgeId) setSelectedEdgeId(null);
      setIsDirty(true);
    },
    [pushHistorySnapshot, selectedEdgeId]
  );

  const handleUpdateNodeData = useCallback(
    (
      nodeId: string,
      patch: Partial<FlowchartNodeData>,
      options?: PropertyEditOptions
    ) => {
      const { nodes: nextNodes, edges: nextEdges, changed } = applyNodeDataPatch(
        nodesRef.current,
        edgesRef.current,
        nodeId,
        patch
      );
      if (!changed) return;

      const nextHistory = applyPropertyEditWithHistory(
        historyRef.current,
        nodesRef.current,
        edgesRef.current,
        options
      );
      historyRef.current = nextHistory;
      setHistory(nextHistory);

      nodesRef.current = nextNodes;
      setNodes(nextNodes);

      if (nextEdges !== edgesRef.current) {
        edgesRef.current = nextEdges;
        setEdges(nextEdges);
        if (
          selectedEdgeId &&
          !nextEdges.some((edge) => edge.id === selectedEdgeId)
        ) {
          setSelectedEdgeId(null);
        }
      }
      setIsDirty(true);
    },
    [selectedEdgeId]
  );

  const handleUpdateEdgeLabel = useCallback(
    (edgeId: string, label: string, options?: PropertyEditOptions) => {
      const { edges: nextEdges, changed } = applyEdgeLabelPatch(
        edgesRef.current,
        edgeId,
        label
      );
      if (!changed) return;

      const nextHistory = applyPropertyEditWithHistory(
        historyRef.current,
        nodesRef.current,
        edgesRef.current,
        options ?? { transactionKey: `edge:${edgeId}:label` }
      );
      historyRef.current = nextHistory;
      setHistory(nextHistory);

      edgesRef.current = nextEdges;
      setEdges(nextEdges);
      setIsDirty(true);
    },
    []
  );

  // Execution Engine Actions
  const handleRun = useCallback(() => {
    const { session: nextSession, shouldRecordExecution } = startRunSession(
      nodesRef.current,
      edgesRef.current
    );
    sessionRef.current = nextSession;
    setSession(nextSession);
    setRightTab('execution');
    setShowRightPanel(true);
    if (nextSession.state.status === 'error') {
      showToast('error', nextSession.state.error ?? 'Cannot start execution.');
      return;
    }
    if (shouldRecordExecution) {
      onRecordExecution(project.id);
    }
  }, [onRecordExecution, project.id, showToast]);

  const handleStep = useCallback(() => {
    setRightTab('execution');
    setShowRightPanel(true);
    const { session: nextSession, shouldRecordExecution } = stepSession(
      sessionRef.current,
      nodesRef.current,
      edgesRef.current,
      settings.defaultMaxIterations
    );
    sessionRef.current = nextSession;
    setSession(nextSession);
    if (shouldRecordExecution) {
      onRecordExecution(project.id);
    }
  }, [onRecordExecution, project.id, settings.defaultMaxIterations]);

  const handlePause = useCallback(() => {
    const nextSession = pauseSession(sessionRef.current);
    sessionRef.current = nextSession;
    setSession(nextSession);
  }, []);

  const handleResume = useCallback(() => {
    const nextSession = resumeSession(sessionRef.current);
    sessionRef.current = nextSession;
    setSession(nextSession);
  }, []);

  const handleReset = useCallback(() => {
    const nextSession = resetSession();
    sessionRef.current = nextSession;
    setSession(nextSession);
    setInputDraft('');
  }, []);

  const handleSubmitInput = useCallback((value: string) => {
    const nextSession = submitSessionInput(
      sessionRef.current,
      value,
      nodesRef.current,
      edgesRef.current
    );
    sessionRef.current = nextSession;
    setSession(nextSession);
    if (nextSession.state.status !== 'waiting_input') {
      setInputDraft('');
    }
  }, []);

  // Track responsive breakpoint for single-input-prompt placement
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(min-width: 768px)');
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // Ensure mobile user sees input prompt immediately if paused on Blocks/Props tab
  useEffect(() => {
    if (
      !isDesktop &&
      execution.status === 'waiting_input' &&
      mobileView !== 'canvas' &&
      mobileView !== 'execution'
    ) {
      setMobileView('canvas');
    }
  }, [execution.status, isDesktop, mobileView]);

  // Sync unified input draft when pendingInput changes or clears
  useEffect(() => {
    if (execution.pendingInput) {
      setInputDraft(execution.pendingInput.defaultValue ?? '');
    } else {
      setInputDraft('');
    }
  }, [execution.pendingInput]);

  // Accessible Export Menu outside click / focus / Escape dismissal
  useEffect(() => {
    if (!showExportMenu) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (shouldCloseExportMenuOnOutsideTarget(exportMenuRef.current, event.target)) {
        setShowExportMenu(false);
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      if (shouldCloseExportMenuOnOutsideTarget(exportMenuRef.current, event.target)) {
        setShowExportMenu(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setShowExportMenu(false);
        exportButtonRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [showExportMenu]);

  const activeInputTarget = getActiveInputPromptTarget({
    isWaitingInput: execution.status === 'waiting_input' && Boolean(execution.pendingInput),
    isDesktop,
    showRightPanel,
    rightTab,
    mobileView,
  });

  // Auto-step timer when running
  useEffect(() => {
    if (execution.status !== 'running') return;
    const timer = setTimeout(() => {
      const nextSession = autoStepSession(
        sessionRef.current,
        nodesRef.current,
        edgesRef.current,
        settings.defaultMaxIterations
      );
      sessionRef.current = nextSession;
      setSession(nextSession);
    }, settings.executionSpeedMs);
    return () => clearTimeout(timer);
  }, [
    execution.status,
    execution.totalSteps,
    settings.defaultMaxIterations,
    settings.executionSpeedMs,
  ]);

  const handleFocusNode = useCallback(
    (nodeId: string) => {
      const target = nodes.find((n) => n.id === nodeId);
      if (!target) return;
      setSelectedNodeId(nodeId);
      setSelectedEdgeId(null);
      reactFlow.setCenter(target.position.x + 110, target.position.y + 45, {
        zoom: 1.05,
        duration: 300,
      });
    },
    [nodes, reactFlow]
  );

  // Export & Import handlers
  const handleExportPng = async () => {
    setShowExportMenu(false);
    try {
      await exportDiagramAsPng(
        nodes,
        projectName,
        settings.theme === 'dark' ? '#0B111C' : '#F8FAFC'
      );
      showToast('info', 'Exported diagram as PNG.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'PNG export failed.');
    }
  };

  const handleExportJson = () => {
    setShowExportMenu(false);
    exportProjectAsJson({
      ...project,
      name: projectName.trim() || 'Untitled Flowchart',
      nodes,
      edges,
    });
    showToast('info', 'Exported project as JSON.');
  };

  useEffect(() => {
    const handleBeforePrint = () => {
      if (
        shouldRunBeforePrintFitView(
          isProgrammaticPrintRef.current,
          nodesRef.current.length
        )
      ) {
        reactFlow.fitView({ padding: 0.15, duration: 0 });
      }
    };

    const handleAfterPrint = () => {
      isProgrammaticPrintRef.current = false;
    };

    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
    };
  }, [reactFlow]);

  const handlePrint = () => {
    setShowExportMenu(false);
    const needsCanvasSwitch = mobileView !== 'canvas';
    if (needsCanvasSwitch) {
      setMobileView('canvas');
    }
    setTimeout(() => {
      reactFlow.fitView({ padding: 0.15, duration: 0 });
      requestAnimationFrame(() => {
        isProgrammaticPrintRef.current = true;
        try {
          printDiagram();
        } finally {
          isProgrammaticPrintRef.current = false;
        }
      });
    }, needsCanvasSwitch ? 60 : 10);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > MAX_IMPORT_FILE_BYTES) {
        setPendingImport({
          report: createOversizedImportReport(file.size),
          fileName: file.name,
        });
        return;
      }
      const text = await file.text();
      const report = analyzeImportedProjectJson(text);
      setPendingImport({ report, fileName: file.name });
    } catch {
      showToast('error', 'Unable to read the selected JSON file.');
    }
  };

  // Runtime Context & Visual Edge Decoration
  const runtimeCtxValue = useMemo(
    () => ({
      activeNodeId: execution.currentNodeId,
      visitedNodeIds: new Set(execution.visitedNodeIds),
      errorNodeIds: new Set(
        validation.errors.map((e) => e.nodeId).filter((id): id is string => Boolean(id))
      ),
      onDuplicateNode: handleDuplicateNode,
      onDeleteNode: handleDeleteNode,
    }),
    [
      execution.currentNodeId,
      execution.visitedNodeIds,
      handleDeleteNode,
      handleDuplicateNode,
      validation.errors,
    ]
  );

  const styledEdges = useMemo<FlowchartEdge[]>(() => {
    const visitedSet = new Set(execution.visitedEdgeIds);
    return edges.map((edge) => {
      const isCurrent = execution.activeEdgeId === edge.id;
      const isVisited = visitedSet.has(edge.id);
      return {
        ...edge,
        type: settings.edgeType,
        animated: isCurrent,
        style: {
          stroke: isCurrent
            ? '#22C55E'
            : isVisited
            ? '#F59E0B'
            : settings.theme === 'dark'
            ? '#475569'
            : '#94A3B8',
          strokeWidth: isCurrent ? 2.5 : isVisited ? 2 : 1.6,
        },
        labelStyle: {
          fill: settings.theme === 'dark' ? '#E2E8F0' : '#0F172A',
          fontSize: 11,
          fontWeight: 600,
        },
        labelBgStyle: {
          fill: settings.theme === 'dark' ? '#131B29' : '#FFFFFF',
          fillOpacity: 0.92,
        },
        labelBgPadding: [6, 3] as [number, number],
        labelBgBorderRadius: 4,
      };
    });
  }, [edges, execution.activeEdgeId, execution.visitedEdgeIds, settings.edgeType, settings.theme]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId]
  );
  const selectedEdge = useMemo(
    () => edges.find((e) => e.id === selectedEdgeId) ?? null,
    [edges, selectedEdgeId]
  );

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Editor Top Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white dark:bg-[#131B29] border-b border-slate-200 dark:border-[#26344B]">
        {/* Left: Side panel toggle & Project Name */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setShowLeftPanel((v) => !v)}
            title="Toggle Block Library"
            aria-label="Toggle Block Library"
            aria-pressed={showLeftPanel}
            className="hidden md:inline-flex p-1.5 rounded-lg border border-slate-200 dark:border-[#26344B] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <PanelLeft className="h-4 w-4" />
          </button>

          <input
            type="text"
            value={projectName}
            onChange={(e) => {
              setProjectName(e.target.value);
              setIsDirty(true);
            }}
            onBlur={() => {
              if (settings.autoSave && latestDraftRef.current.isDirty) {
                persistCurrentProject(false);
              }
            }}
            aria-label="Project name"
            className="px-2.5 py-1 text-sm font-semibold rounded-lg bg-transparent hover:bg-slate-100 dark:hover:bg-[#0B111C] focus:bg-slate-50 dark:focus:bg-[#0B111C] border border-transparent focus:border-[#F97316] text-slate-900 dark:text-[#F8FAFC] focus:outline-none max-w-[200px] sm:max-w-[260px] truncate"
          />

          <span
            role="status"
            aria-live="polite"
            className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap"
          >
            {saveNotice ? (
              <span className="inline-flex items-center gap-1 text-[#22C55E]">
                <Check className="h-3 w-3" /> Saved
              </span>
            ) : isDirty ? (
              'Unsaved changes'
            ) : (
              'All changes saved'
            )}
          </span>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => persistCurrentProject(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#26344B] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Save className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Save</span>
          </button>

          <button
            type="button"
            onClick={handleUndo}
            disabled={history.past.length === 0}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-[#26344B] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleRedo}
            disabled={history.future.length === 0}
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-[#26344B] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleRun}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#FBBF24] hover:to-[#FB923C] text-[#0B111C] shadow-sm transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="h-3.5 w-3.5" />
            Run
          </button>

          {/* Import JSON */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Import JSON Project"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#26344B] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Import</span>
          </button>

          {/* Export Dropdown */}
          <div ref={exportMenuRef} className="relative">
            <button
              ref={exportButtonRef}
              id="editor-export-button"
              type="button"
              aria-haspopup="menu"
              aria-expanded={showExportMenu}
              aria-controls="editor-export-menu"
              aria-label="Export diagram"
              onClick={() => setShowExportMenu((v) => !v)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' && !showExportMenu) {
                  e.preventDefault();
                  setShowExportMenu(true);
                  requestAnimationFrame(() => {
                    const first = exportMenuRef.current?.querySelector<HTMLElement>(
                      '[role="menuitem"]'
                    );
                    first?.focus();
                  });
                }
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#26344B] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Export</span>
            </button>

            {showExportMenu && (
              <div
                id="editor-export-menu"
                role="menu"
                aria-labelledby="editor-export-button"
                onKeyDown={(e) => {
                  const items = Array.from(
                    exportMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []
                  );
                  const currentIdx = items.indexOf(document.activeElement as HTMLElement);
                  const nextIdx = getNextExportMenuIndex(currentIdx, e.key, items.length);
                  if (nextIdx !== null) {
                    e.preventDefault();
                    items[nextIdx]?.focus();
                  } else if (e.key === 'Tab') {
                    setShowExportMenu(false);
                  }
                }}
                className="absolute right-0 mt-1.5 w-48 rounded-xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] shadow-xl py-1 z-50"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleExportPng}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-[#EA580C] dark:text-[#F59E0B]" />
                  Export as PNG
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleExportJson}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                >
                  <FileJson className="h-3.5 w-3.5 text-[#22C55E]" />
                  Export as JSON
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={handlePrint}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                >
                  <Printer className="h-3.5 w-3.5 text-[#F59E0B]" />
                  Print Diagram
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowRightPanel((v) => !v)}
            title="Toggle Inspector & Console"
            aria-label="Toggle Inspector and Console"
            aria-pressed={showRightPanel}
            className="hidden md:inline-flex p-1.5 rounded-lg border border-slate-200 dark:border-[#26344B] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <PanelRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Mobile Sub-Switcher */}
      <div className="no-print md:hidden grid grid-cols-4 border-b border-slate-200 dark:border-[#26344B] bg-slate-50 dark:bg-[#0F1624]">
        {(
          [
            { id: 'canvas', label: 'Canvas', icon: Layers },
            { id: 'blocks', label: 'Blocks', icon: PanelLeft },
            { id: 'properties', label: 'Props', icon: Sliders },
            { id: 'execution', label: 'Console', icon: Terminal },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMobileView(tab.id)}
              className={`flex items-center justify-center gap-1.5 py-2 text-xs font-medium border-b-2 transition-colors ${
                mobileView === tab.id
                  ? 'border-[#F97316] text-[#C2410C] dark:text-white bg-white dark:bg-[#131B29]'
                  : 'border-transparent text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Main 3-Panel Editor Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left: Block Library */}
        <div
          className={`no-print ${
            mobileView === 'blocks' ? 'block w-full' : 'hidden'
          } ${showLeftPanel ? 'md:block md:w-64 lg:w-68 shrink-0' : 'md:hidden'} h-full overflow-hidden`}
        >
          <BlockLibrarySidebar onAddBlock={handleClickAddBlock} />
        </div>

        {/* Center: Infinite Canvas */}
        <div
          ref={canvasWrapperRef}
          className={`print-canvas-only relative flex-1 h-full bg-[#F8FAFC] dark:bg-[#0B111C] ${
            mobileView === 'canvas' ? 'block' : 'hidden md:block'
          }`}
        >
          <EditorRuntimeProvider value={runtimeCtxValue}>
            <ReactFlow
              nodes={nodes}
              edges={styledEdges}
              nodeTypes={NODE_TYPES}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onReconnect={onReconnect}
              onNodeDragStart={() => {
                dragSnapshotRef.current = {
                  nodes: JSON.parse(JSON.stringify(nodes)),
                  edges: JSON.parse(JSON.stringify(edges)),
                };
              }}
              onNodeDragStop={(_, __) => {
                if (dragSnapshotRef.current) {
                  pushHistorySnapshot(
                    dragSnapshotRef.current.nodes,
                    dragSnapshotRef.current.edges
                  );
                  dragSnapshotRef.current = null;
                }
              }}
              onNodeClick={(_, node) => {
                commitPropertyTransaction();
                setSelectedNodeId(node.id);
                setSelectedEdgeId(null);
                if (execution.status === 'idle') {
                  setRightTab('properties');
                }
              }}
              onEdgeClick={(_, edge) => {
                commitPropertyTransaction();
                setSelectedEdgeId(edge.id);
                setSelectedNodeId(null);
                setRightTab('properties');
              }}
              onPaneClick={() => {
                commitPropertyTransaction();
                setSelectedNodeId(null);
                setSelectedEdgeId(null);
              }}
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              snapToGrid={settings.snapToGrid}
              snapGrid={[settings.gridSize, settings.gridSize]}
              deleteKeyCode={['Backspace', 'Delete']}
              selectionOnDrag
              multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
              fitView
              proOptions={{ hideAttribution: true }}
            >
              {settings.showGrid && (
                <Background
                  variant={BackgroundVariant.Dots}
                  gap={settings.gridSize}
                  size={1.2}
                  color={settings.theme === 'dark' ? '#26344B' : '#CBD5E1'}
                />
              )}
              <Controls className="no-print" />
              {settings.showMinimap && (
                <MiniMap
                  className="no-print hidden sm:block"
                  nodeColor={(n) => {
                    const bType = (n.data as FlowchartNodeData)?.blockType;
                    if (bType === 'start') return '#22C55E';
                    if (bType === 'end') return '#EF4444';
                    if (bType === 'if' || bType === 'ifElse' || bType === 'switch')
                      return '#F59E0B';
                    if (
                      bType === 'forLoop' ||
                      bType === 'whileLoop' ||
                      bType === 'doWhileLoop'
                    )
                      return '#14B8A6';
                    return '#F97316';
                  }}
                  maskColor={
                    settings.theme === 'dark'
                      ? 'rgba(11, 17, 28, 0.72)'
                      : 'rgba(248, 250, 252, 0.72)'
                  }
                />
              )}
            </ReactFlow>
          </EditorRuntimeProvider>

          {/* Validation / Connection Toast Banner */}
          {toastMessage && (
            <div
              role={toastMessage.kind === 'error' ? 'alert' : 'status'}
              aria-live={toastMessage.kind === 'error' ? 'assertive' : 'polite'}
              className={`no-print absolute top-3 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 px-3.5 py-2 rounded-xl border shadow-lg text-xs font-medium max-w-md ${
                toastMessage.kind === 'error'
                  ? 'bg-red-950/95 border-red-500/50 text-red-100'
                  : 'bg-[#131B29]/95 border-[#F97316]/50 text-white'
              }`}
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span className="flex-1">{toastMessage.text}</span>
              <button
                type="button"
                onClick={() => setToastMessage(null)}
                aria-label="Dismiss notification"
                className="p-0.5 hover:opacity-75"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Floating Interactive Input Prompt on Canvas (rendered only when canvas is active target) */}
          {activeInputTarget === 'canvas' &&
            execution.status === 'waiting_input' &&
            execution.pendingInput && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="canvas-input-prompt-title"
              data-input-prompt="canvas"
              className="no-print absolute inset-0 z-40 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSubmitInput(inputDraft);
                }}
                className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] shadow-2xl p-5 space-y-3"
              >
                <div>
                  <div className="text-[11px] font-medium text-[#C2410C] dark:text-[#FBBF24]">
                    Runtime Input Required
                  </div>
                  <h4
                    id="canvas-input-prompt-title"
                    className="text-base font-semibold text-slate-900 dark:text-white mt-0.5"
                  >
                    {execution.pendingInput.promptMessage}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Assigning to{' '}
                    <span className="font-mono text-slate-700 dark:text-slate-200">
                      {execution.pendingInput.variableName}
                    </span>{' '}
                    ({execution.pendingInput.inputType})
                  </p>
                </div>

                {execution.error && (
                  <p role="alert" aria-live="assertive" className="text-xs text-red-500 font-medium">
                    {execution.error}
                  </p>
                )}

                <input
                  type="text"
                  autoFocus
                  aria-label={`Value for ${execution.pendingInput.variableName}`}
                  value={inputDraft}
                  onChange={(e) => setInputDraft(e.target.value)}
                  placeholder="Enter value..."
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-slate-50 dark:bg-[#0B111C] border border-slate-200 dark:border-[#26344B] text-slate-900 dark:text-white focus:outline-none focus:border-[#F97316]"
                />

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleReset}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#26344B] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Stop
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#FBBF24] hover:to-[#FB923C] text-[#0B111C]"
                  >
                    Continue
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>

        {/* Right: Properties & Execution Panel */}
        <aside
          className={`no-print flex flex-col h-full bg-white dark:bg-[#131B29] border-l border-slate-200 dark:border-[#26344B] ${
            mobileView === 'properties' || mobileView === 'execution'
              ? 'w-full'
              : 'hidden'
          } ${showRightPanel ? 'md:flex md:w-80 lg:w-96 shrink-0' : 'md:hidden'}`}
        >
          {/* Desktop Panel Mode Tabs */}
          <div className="hidden md:grid grid-cols-2 border-b border-slate-200 dark:border-[#26344B] bg-slate-50 dark:bg-[#0F1624]">
            <button
              type="button"
              onClick={() => setRightTab('properties')}
              className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                rightTab === 'properties'
                  ? 'border-[#F97316] text-slate-900 dark:text-white bg-white dark:bg-[#131B29]'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Sliders className="h-3.5 w-3.5" />
              Properties
            </button>
            <button
              type="button"
              onClick={() => setRightTab('execution')}
              className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                rightTab === 'execution'
                  ? 'border-[#F97316] text-slate-900 dark:text-white bg-white dark:bg-[#131B29]'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Terminal className="h-3.5 w-3.5" />
              Execution
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto">
            {(mobileView === 'properties' ||
              (mobileView !== 'execution' && rightTab === 'properties')) && (
              <PropertiesPanel
                selectedNode={selectedNode}
                selectedEdge={selectedEdge}
                onUpdateNodeData={handleUpdateNodeData}
                onDuplicateNode={handleDuplicateNode}
                onDeleteNode={handleDeleteNode}
                onDeleteEdge={handleDeleteEdge}
                onUpdateEdgeLabel={handleUpdateEdgeLabel}
                onCommitPropertyTransaction={commitPropertyTransaction}
              />
            )}

            {(mobileView === 'execution' ||
              (mobileView !== 'properties' && rightTab === 'execution')) && (
              <ExecutionPanel
                execution={execution}
                nodes={nodes}
                validation={validation}
                speedMs={settings.executionSpeedMs}
                showInputPrompt={activeInputTarget === 'panel'}
                inputDraft={inputDraft}
                onInputDraftChange={setInputDraft}
                onSpeedChange={(ms) => onUpdateSettings({ executionSpeedMs: ms })}
                onRun={handleRun}
                onPause={handlePause}
                onResume={handleResume}
                onStep={handleStep}
                onReset={handleReset}
                onSubmitInput={handleSubmitInput}
                onFocusNode={handleFocusNode}
              />
            )}
          </div>
        </aside>
      </div>

      <ImportPreviewModal
        report={pendingImport?.report ?? null}
        fileName={pendingImport?.fileName ?? ''}
        onConfirm={(imported) => {
          setPendingImport(null);
          onImportProject(imported);
          showToast('info', `Imported "${imported.name}".`);
        }}
        onCancel={() => setPendingImport(null)}
      />
    </div>
  );
}

export function FlowchartEditor(props: FlowchartEditorProps) {
  return (
    <ReactFlowProvider>
      <FlowchartEditorInner {...props} />
    </ReactFlowProvider>
  );
}
