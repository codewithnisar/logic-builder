import { getNodesBounds, getViewportForBounds } from '@xyflow/react';
import { toPng } from 'html-to-image';
import type { FlowchartNode, FlowchartProject } from '../types/flowchart';
import { isPlainObject, validateAndSanitizeProject } from './storage';

export function downloadTextFile(filename: string, content: string, mime = 'application/json'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportProjectAsJson(project: FlowchartProject): void {
  const payload = {
    schema: 'logic-builder-project-v1',
    exportedAt: new Date().toISOString(),
    project,
  };
  const safeName = project.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'flowchart';
  downloadTextFile(`${safeName}.logicbuilder.json`, JSON.stringify(payload, null, 2));
}

export function parseImportedProjectJson(rawText: string): FlowchartProject {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('The selected file does not contain valid JSON.');
  }

  if (!isPlainObject(parsed)) {
    throw new Error('Invalid project JSON format: expected a top-level object.');
  }

  let candidate: unknown = parsed;
  if ('project' in parsed) {
    if (!isPlainObject(parsed.project)) {
      throw new Error('Invalid project JSON format: "project" field must be an object.');
    }
    candidate = parsed.project;
  }

  return validateAndSanitizeProject(candidate, 'import');
}

export type PngRenderer = (
  element: HTMLElement,
  options?: Parameters<typeof toPng>[1]
) => Promise<string>;

export const EXPORT_FALLBACK_FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

export async function captureDiagramPngDataUrl(
  viewportEl: HTMLElement,
  nodes: FlowchartNode[],
  backgroundColor: string,
  renderer: PngRenderer = toPng
): Promise<string> {
  if (nodes.length === 0) {
    throw new Error('Cannot export an empty flowchart. Add at least one block first.');
  }

  const nodesBounds = getNodesBounds(nodes);
  const width = Math.min(3200, Math.max(1400, Math.ceil(nodesBounds.width + 240)));
  const height = Math.min(2400, Math.max(900, Math.ceil(nodesBounds.height + 240)));
  const viewport = getViewportForBounds(nodesBounds, width, height, 0.15, 1.5, 0.12);
  const transformStyle = `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`;
  const pixelRatio = nodes.length > 40 ? 1 : 1.5;

  const baseStyle: Partial<CSSStyleDeclaration> = {
    width: `${width}px`,
    height: `${height}px`,
    transform: transformStyle,
  };

  const baseOptions: Parameters<typeof toPng>[1] = {
    backgroundColor,
    width,
    height,
    pixelRatio,
    cacheBust: true,
    filter: (node) =>
      !(node instanceof HTMLElement && node.classList.contains('no-print')),
    style: baseStyle,
  };

  try {
    return await renderer(viewportEl, baseOptions);
  } catch (primaryErr) {
    try {
      return await renderer(viewportEl, {
        ...baseOptions,
        skipFonts: true,
        fontEmbedCSS: '',
        style: {
          ...baseStyle,
          fontFamily: EXPORT_FALLBACK_FONT_FAMILY,
        },
      });
    } catch (fallbackErr) {
      const reason =
        fallbackErr instanceof Error
          ? fallbackErr.message
          : primaryErr instanceof Error
          ? primaryErr.message
          : 'Unknown rendering error';
      throw new Error(`PNG export failed: ${reason}`);
    }
  }
}

export async function exportDiagramAsPng(
  nodes: FlowchartNode[],
  projectName: string,
  backgroundColor: string,
  renderer: PngRenderer = toPng
): Promise<void> {
  const viewportEl = document.querySelector('.react-flow__viewport') as HTMLElement | null;
  if (!viewportEl) {
    throw new Error('Diagram canvas is not mounted.');
  }

  const dataUrl = await captureDiagramPngDataUrl(
    viewportEl,
    nodes,
    backgroundColor,
    renderer
  );

  const safeName = projectName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'flowchart';

  const a = document.createElement('a');
  a.download = `${safeName}.png`;
  a.href = dataUrl;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function printDiagram(): void {
  window.print();
}
