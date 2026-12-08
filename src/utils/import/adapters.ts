import { isPlainObject } from './sanitizer';
import type {
  DetectedFormatInfo,
  ImportConversionRecord,
  ImportDiagnostic,
  ImportFormatAdapter,
  RawExtractedDiagram,
} from './types';

export const CURRENT_CANONICAL_SCHEMA = 'logic-builder-project-v1';

const KNOWN_LEGACY_SCHEMAS = new Set([
  'logic-builder-project-v0',
  'logic-builder-v1',
  'logic-builder-v0',
  'flowchart-v1',
  'flowchart-project-v1',
]);

function extractProjectContainer(
  container: Record<string, unknown>,
  labelForMigration?: string
): RawExtractedDiagram {
  if (!Array.isArray(container.nodes)) {
    throw new Error('Invalid project: "nodes" must be an array.');
  }
  if (!Array.isArray(container.edges)) {
    throw new Error('Invalid project: "edges" must be an array.');
  }

  const conversions: ImportConversionRecord[] = [];
  if (labelForMigration) {
    conversions.push({
      target: 'schema',
      from: labelForMigration,
      to: CURRENT_CANONICAL_SCHEMA,
      detail: `Migrated ${labelForMigration} container to ${CURRENT_CANONICAL_SCHEMA}.`,
    });
  }

  return {
    name: container.name ?? container.title,
    description: container.description,
    templateId: container.templateId,
    nodes: container.nodes,
    edges: container.edges,
    conversions,
  };
}

export const canonicalLogicBuilderAdapter: ImportFormatAdapter = {
  id: 'logic-builder-canonical-v1',
  name: 'Logic Builder v1',
  detect(parsed) {
    if (parsed.schema !== CURRENT_CANONICAL_SCHEMA) {
      return null;
    }
    return {
      adapterId: this.id,
      formatName: this.name,
      schemaVersion: CURRENT_CANONICAL_SCHEMA,
      confidence: 'exact',
    };
  },
  extract(parsed) {
    if ('project' in parsed) {
      if (!isPlainObject(parsed.project)) {
        throw new Error(
          'Invalid project JSON format: "project" field must be an object.'
        );
      }
      return extractProjectContainer(parsed.project);
    }
    return extractProjectContainer(parsed);
  },
};

export const legacyLogicBuilderAdapter: ImportFormatAdapter = {
  id: 'logic-builder-legacy',
  name: 'Logic Builder Legacy / Unwrapped',
  detect(parsed) {
    if (parsed.schema === CURRENT_CANONICAL_SCHEMA) {
      return null;
    }

    if (typeof parsed.schema === 'string' && KNOWN_LEGACY_SCHEMAS.has(parsed.schema)) {
      return {
        adapterId: this.id,
        formatName: 'Logic Builder Legacy Schema',
        schemaVersion: parsed.schema,
        confidence: 'exact',
        migratedFrom: parsed.schema,
      };
    }

    if ('project' in parsed && isPlainObject(parsed.project)) {
      const versionStr =
        typeof parsed.version === 'string' || typeof parsed.version === 'number'
          ? `v${String(parsed.version)}`
          : typeof parsed.schemaVersion === 'string' ||
            typeof parsed.schemaVersion === 'number'
          ? `v${String(parsed.schemaVersion)}`
          : 'unversioned-project-wrapper';
      return {
        adapterId: this.id,
        formatName: 'Logic Builder Project Wrapper',
        schemaVersion: versionStr,
        confidence: 'inferred',
        migratedFrom: versionStr,
      };
    }

    for (const altKey of ['diagram', 'flowchart', 'workflow'] as const) {
      if (altKey in parsed && isPlainObject(parsed[altKey])) {
        const inner = parsed[altKey] as Record<string, unknown>;
        if (Array.isArray(inner.nodes)) {
          return {
            adapterId: this.id,
            formatName: `Legacy "${altKey}" Envelope`,
            schemaVersion:
              typeof parsed.version === 'string' || typeof parsed.version === 'number'
                ? String(parsed.version)
                : `${altKey}-envelope`,
            confidence: 'inferred',
            migratedFrom: `${altKey}-envelope`,
          };
        }
      }
    }

    if (
      Array.isArray(parsed.nodes) &&
      Array.isArray(parsed.edges) &&
      !isPlainObject(parsed.viewport)
    ) {
      const versionLabel =
        typeof parsed.schema === 'string'
          ? parsed.schema
          : typeof parsed.version === 'string' || typeof parsed.version === 'number'
          ? String(parsed.version)
          : typeof parsed.schemaVersion === 'string' ||
            typeof parsed.schemaVersion === 'number'
          ? String(parsed.schemaVersion)
          : 'unversioned';
      return {
        adapterId: this.id,
        formatName: 'Logic Builder Unwrapped JSON',
        schemaVersion: versionLabel,
        confidence: 'inferred',
        migratedFrom: versionLabel,
      };
    }

    // Also allow unwrapped project missing edges array if nodes array exists
    if (Array.isArray(parsed.nodes) && !('edges' in parsed) && !isPlainObject(parsed.viewport)) {
      return {
        adapterId: this.id,
        formatName: 'Minimal Flowchart JSON',
        schemaVersion: 'unversioned',
        confidence: 'inferred',
        migratedFrom: 'minimal-nodes-only',
      };
    }

    return null;
  },
  extract(parsed) {
    if ('project' in parsed) {
      if (!isPlainObject(parsed.project)) {
        throw new Error(
          'Invalid project JSON format: "project" field must be an object.'
        );
      }
      const label =
        typeof parsed.schema === 'string'
          ? parsed.schema
          : typeof parsed.version === 'string' || typeof parsed.version === 'number'
          ? `version:${String(parsed.version)}`
          : 'legacy-project-wrapper';
      return extractProjectContainer(parsed.project, label);
    }

    for (const altKey of ['diagram', 'flowchart', 'workflow'] as const) {
      if (altKey in parsed && isPlainObject(parsed[altKey])) {
        const inner = parsed[altKey] as Record<string, unknown>;
        return extractProjectContainer(
          {
            name: inner.name ?? parsed.name,
            description: inner.description ?? parsed.description,
            ...inner,
          },
          `${altKey}-envelope`
        );
      }
    }

    const container =
      !('edges' in parsed) && Array.isArray(parsed.nodes)
        ? { ...parsed, edges: [] }
        : parsed;

    const label =
      typeof parsed.schema === 'string'
        ? parsed.schema
        : typeof parsed.version === 'string' || typeof parsed.version === 'number'
        ? `version:${String(parsed.version)}`
        : 'unversioned-root';

    return extractProjectContainer(container, label);
  },
};

export const reactFlowJsonAdapter: ImportFormatAdapter = {
  id: 'react-flow-json',
  name: 'React Flow JSON',
  detect(parsed) {
    if (
      Array.isArray(parsed.nodes) &&
      Array.isArray(parsed.edges) &&
      isPlainObject(parsed.viewport)
    ) {
      return {
        adapterId: this.id,
        formatName: 'React Flow toObject() Export',
        schemaVersion: 'reactflow-v11+',
        confidence: 'exact',
        migratedFrom: 'reactflow-toObject',
      };
    }

    if (Array.isArray(parsed.elements)) {
      return {
        adapterId: this.id,
        formatName: 'React Flow Legacy Elements Export',
        schemaVersion: 'reactflow-v9',
        confidence: 'inferred',
        migratedFrom: 'reactflow-elements',
      };
    }

    return null;
  },
  extract(parsed) {
    if (Array.isArray(parsed.elements)) {
      const nodes: unknown[] = [];
      const edges: unknown[] = [];
      for (const el of parsed.elements) {
        if (isPlainObject(el) && ('source' in el || 'target' in el)) {
          edges.push(el);
        } else {
          nodes.push(el);
        }
      }
      return {
        name: parsed.name ?? 'Imported React Flow Diagram',
        description: parsed.description ?? 'Migrated from React Flow elements export',
        nodes,
        edges,
        conversions: [
          {
            target: 'schema',
            from: 'reactflow-v9-elements',
            to: CURRENT_CANONICAL_SCHEMA,
            detail: `Split ${parsed.elements.length} React Flow elements into ${nodes.length} nodes and ${edges.length} edges.`,
          },
        ],
      };
    }

    return extractProjectContainer(
      {
        name: parsed.name ?? 'Imported React Flow Diagram',
        description:
          parsed.description ?? 'Migrated from React Flow viewport/nodes/edges export',
        nodes: parsed.nodes,
        edges: parsed.edges,
      },
      'reactflow-toObject'
    );
  },
};

export const IMPORT_ADAPTER_REGISTRY: ImportFormatAdapter[] = [
  canonicalLogicBuilderAdapter,
  reactFlowJsonAdapter,
  legacyLogicBuilderAdapter,
];

export function detectUnsupportedExternalFormat(
  parsed: Record<string, unknown>
): { format: DetectedFormatInfo; diagnostic: ImportDiagnostic } | null {
  if (
    'mxGraphModel' in parsed ||
    'mxfile' in parsed ||
    Array.isArray(parsed.cells) ||
    (typeof parsed.xml === 'string' &&
      (parsed.xml.includes('<mxfile') || parsed.xml.includes('<mxGraphModel')))
  ) {
    return {
      format: {
        adapterId: 'unsupported-drawio',
        formatName: 'Draw.io / diagrams.net Export',
        schemaVersion: 'mxgraph',
        confidence: 'unsupported',
      },
      diagnostic: {
        code: 'UNSUPPORTED_EXTERNAL_FORMAT',
        severity: 'error',
        category: 'unsupported_format',
        path: '$',
        message:
          'Detected a Draw.io / diagrams.net (mxGraph) export. Visual shape cells lack executable Logic Builder block types, branch handles, and expressions.',
        recoveryAction:
          'Export a Logic Builder JSON file or convert each shape into a Logic Builder node with blockType, position, data, and edges.',
      },
    };
  }

  if (
    isPlainObject(parsed.elements) &&
    (Array.isArray(parsed.elements.nodes) || Array.isArray(parsed.elements.edges))
  ) {
    return {
      format: {
        adapterId: 'unsupported-cytoscape',
        formatName: 'Cytoscape.js Graph JSON',
        schemaVersion: 'cytoscape',
        confidence: 'unsupported',
      },
      diagnostic: {
        code: 'UNSUPPORTED_EXTERNAL_FORMAT',
        severity: 'error',
        category: 'unsupported_format',
        path: '$.elements',
        message:
          'Detected a Cytoscape.js graph JSON (elements.nodes / elements.edges). Cytoscape graph elements do not define Logic Builder programming block semantics.',
        recoveryAction:
          'Provide a Logic Builder JSON or React Flow JSON containing Logic Builder block definitions.',
      },
    };
  }

  if (Array.isArray(parsed.nodeDataArray) || Array.isArray(parsed.linkDataArray)) {
    return {
      format: {
        adapterId: 'unsupported-gojs',
        formatName: 'GoJS GraphLinksModel JSON',
        schemaVersion: 'gojs',
        confidence: 'unsupported',
      },
      diagnostic: {
        code: 'UNSUPPORTED_EXTERNAL_FORMAT',
        severity: 'error',
        category: 'unsupported_format',
        path: '$',
        message:
          'Detected a GoJS model (nodeDataArray / linkDataArray). GoJS templates and bindings are not compatible with executable Logic Builder flowcharts.',
        recoveryAction:
          'Convert nodes and links into Logic Builder JSON format with nodes[] and edges[].',
      },
    };
  }

  if (isPlainObject(parsed.drawflow)) {
    return {
      format: {
        adapterId: 'unsupported-drawflow',
        formatName: 'Drawflow Export JSON',
        schemaVersion: 'drawflow',
        confidence: 'unsupported',
      },
      diagnostic: {
        code: 'UNSUPPORTED_EXTERNAL_FORMAT',
        severity: 'error',
        category: 'unsupported_format',
        path: '$.drawflow',
        message:
          'Detected a Drawflow export. Drawflow HTML node modules cannot be safely executed as Logic Builder blocks.',
        recoveryAction:
          'Export from Logic Builder or map nodes to supported Logic Builder block types.',
      },
    };
  }

  if (isPlainObject(parsed.nodes) && !Array.isArray(parsed.nodes)) {
    return {
      format: {
        adapterId: 'unsupported-object-map',
        formatName: 'Keyed Node-Map JSON',
        schemaVersion: 'unknown',
        confidence: 'unsupported',
      },
      diagnostic: {
        code: 'INVALID_NODE_STRUCTURE',
        severity: 'error',
        category: 'blocking',
        path: '$.nodes',
        originalValue: 'object',
        message: 'Invalid project: "nodes" must be an array.',
        recoveryAction:
          'Convert "nodes" from an object dictionary into an array of node objects.',
      },
    };
  }

  return null;
}

export function resolveAdapterAndExtract(
  parsed: Record<string, unknown>,
  extraAdapters: ImportFormatAdapter[] = []
): {
  format: DetectedFormatInfo;
  extracted: RawExtractedDiagram | null;
  diagnostic: ImportDiagnostic | null;
} {
  // Check explicit invalid "project" field on canonical or legacy envelopes first
  if ('project' in parsed && !isPlainObject(parsed.project)) {
    return {
      format: {
        adapterId: 'unknown',
        formatName: 'Invalid Project Envelope',
        schemaVersion: typeof parsed.schema === 'string' ? parsed.schema : 'unknown',
        confidence: 'unsupported',
      },
      extracted: null,
      diagnostic: {
        code: 'UNKNOWN_SCHEMA',
        severity: 'error',
        category: 'blocking',
        path: '$.project',
        originalValue: typeof parsed.project,
        message: 'Invalid project JSON format: "project" field must be an object.',
        recoveryAction: 'Ensure "project" is a valid JSON object containing "nodes" and "edges".',
      },
    };
  }

  const registry = [...extraAdapters, ...IMPORT_ADAPTER_REGISTRY];
  for (const adapter of registry) {
    const detected = adapter.detect(parsed);
    if (detected) {
      try {
        const extracted = adapter.extract(parsed);
        return { format: detected, extracted, diagnostic: null };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to extract diagram.';
        return {
          format: detected,
          extracted: null,
          diagnostic: {
            code: 'UNKNOWN_SCHEMA',
            severity: 'error',
            category: 'blocking',
            path: '$',
            message: msg,
            recoveryAction: 'Ensure the file contains valid "nodes" and "edges" arrays.',
          },
        };
      }
    }
  }

  const unsupported = detectUnsupportedExternalFormat(parsed);
  if (unsupported) {
    return {
      format: unsupported.format,
      extracted: null,
      diagnostic: unsupported.diagnostic,
    };
  }

  if (typeof parsed.schema === 'string' && parsed.schema.trim().length > 0) {
    return {
      format: {
        adapterId: 'unknown',
        formatName: `Unknown Schema (${parsed.schema})`,
        schemaVersion: parsed.schema,
        confidence: 'unsupported',
      },
      extracted: null,
      diagnostic: {
        code: 'UNKNOWN_SCHEMA',
        severity: 'error',
        category: 'unsupported_format',
        path: '$.schema',
        originalValue: parsed.schema,
        message: `Unsupported schema "${parsed.schema}" without recognizable "nodes" and "edges" arrays.`,
        recoveryAction:
          `Provide a "${CURRENT_CANONICAL_SCHEMA}" export or a flowchart JSON containing "nodes" and "edges" arrays.`,
      },
    };
  }

  // Fallback for missing nodes/edges arrays on unwrapped object
  if (!('nodes' in parsed) || !Array.isArray(parsed.nodes)) {
    return {
      format: {
        adapterId: 'unknown',
        formatName: 'Unrecognized JSON Structure',
        schemaVersion: 'unknown',
        confidence: 'unsupported',
      },
      extracted: null,
      diagnostic: {
        code: 'UNKNOWN_SCHEMA',
        severity: 'error',
        category: 'unsupported_format',
        path: '$.nodes',
        message: 'Invalid project: "nodes" must be an array.',
        recoveryAction:
          'Export your flowchart from Logic Builder or supply a JSON object with "nodes" and "edges" arrays.',
      },
    };
  }

  return {
    format: {
      adapterId: 'unknown',
      formatName: 'Unrecognized JSON Structure',
      schemaVersion: 'unknown',
      confidence: 'unsupported',
    },
    extracted: null,
    diagnostic: {
      code: 'UNKNOWN_SCHEMA',
      severity: 'error',
      category: 'unsupported_format',
      path: '$.edges',
      message: 'Invalid project: "edges" must be an array.',
      recoveryAction:
        'Include an "edges" array in the JSON object.',
    },
  };
}
