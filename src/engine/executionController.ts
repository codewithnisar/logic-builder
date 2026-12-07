import {
  createInitialExecutionState,
  initializeExecution,
  stepExecution,
  submitPendingInput,
} from './executionEngine';
import type {
  ExecutionState,
  FlowchartEdge,
  FlowchartNode,
} from '../types/flowchart';

export type ExecutionMode = 'run' | 'step';

export interface ExecutionSession {
  state: ExecutionState;
  mode: ExecutionMode;
  recorded: boolean;
}

export interface ExecutionTransitionResult {
  session: ExecutionSession;
  shouldRecordExecution: boolean;
}

export function createInitialExecutionSession(): ExecutionSession {
  return {
    state: createInitialExecutionState(),
    mode: 'run',
    recorded: false,
  };
}

export function startRunSession(
  nodes: FlowchartNode[],
  edges: FlowchartEdge[]
): ExecutionTransitionResult {
  const init = initializeExecution(nodes, edges);
  if (init.status === 'error') {
    return {
      session: {
        state: init,
        mode: 'run',
        recorded: false,
      },
      shouldRecordExecution: false,
    };
  }

  return {
    session: {
      state: { ...init, status: 'running' },
      mode: 'run',
      recorded: true,
    },
    shouldRecordExecution: true,
  };
}

export function stepSession(
  session: ExecutionSession,
  nodes: FlowchartNode[],
  edges: FlowchartEdge[],
  defaultMaxIterations = 100
): ExecutionTransitionResult {
  const status = session.state.status;

  if (status === 'idle') {
    const init = initializeExecution(nodes, edges);
    if (init.status === 'error') {
      return {
        session: {
          state: init,
          mode: 'step',
          recorded: false,
        },
        shouldRecordExecution: false,
      };
    }

    const nextState = stepExecution(init, nodes, edges, defaultMaxIterations);
    return {
      session: {
        state: nextState,
        mode: 'step',
        recorded: true,
      },
      shouldRecordExecution: true,
    };
  }

  if (status === 'paused') {
    const nextState = stepExecution(
      session.state,
      nodes,
      edges,
      defaultMaxIterations
    );
    return {
      session: {
        ...session,
        mode: 'step',
        state: nextState,
      },
      shouldRecordExecution: false,
    };
  }

  return {
    session,
    shouldRecordExecution: false,
  };
}

export function pauseSession(session: ExecutionSession): ExecutionSession {
  if (session.state.status !== 'running') {
    return session;
  }
  return {
    ...session,
    state: {
      ...session.state,
      status: 'paused',
    },
  };
}

export function resumeSession(session: ExecutionSession): ExecutionSession {
  if (session.state.status !== 'paused') {
    return session;
  }
  return {
    ...session,
    mode: 'run',
    state: {
      ...session.state,
      status: 'running',
    },
  };
}

export function submitSessionInput(
  session: ExecutionSession,
  rawValue: string,
  nodes: FlowchartNode[],
  edges: FlowchartEdge[]
): ExecutionSession {
  const resumeStatus = session.mode === 'step' ? 'paused' : 'running';
  const nextState = submitPendingInput(
    session.state,
    rawValue,
    nodes,
    edges,
    resumeStatus
  );
  return {
    ...session,
    state: nextState,
  };
}

export function autoStepSession(
  session: ExecutionSession,
  nodes: FlowchartNode[],
  edges: FlowchartEdge[],
  defaultMaxIterations = 100
): ExecutionSession {
  if (session.state.status !== 'running') {
    return session;
  }
  return {
    ...session,
    state: stepExecution(session.state, nodes, edges, defaultMaxIterations),
  };
}

export function resetSession(): ExecutionSession {
  return createInitialExecutionSession();
}
