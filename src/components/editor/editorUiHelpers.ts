export type InputPromptTarget = 'none' | 'canvas' | 'panel';

export interface ActiveInputPromptContext {
  isWaitingInput: boolean;
  isDesktop: boolean;
  showRightPanel: boolean;
  rightTab: 'properties' | 'execution';
  mobileView: 'canvas' | 'blocks' | 'properties' | 'execution';
}

export function getActiveInputPromptTarget(
  ctx: ActiveInputPromptContext
): InputPromptTarget {
  if (!ctx.isWaitingInput) {
    return 'none';
  }
  if (ctx.isDesktop) {
    return ctx.showRightPanel && ctx.rightTab === 'execution' ? 'panel' : 'canvas';
  }
  return ctx.mobileView === 'execution' ? 'panel' : 'canvas';
}

export function shouldCloseExportMenuOnOutsideTarget(
  menuContainer: { contains: (target: Node | null) => boolean } | null,
  eventTarget: EventTarget | object | null
): boolean {
  if (!menuContainer || !eventTarget) {
    return true;
  }
  if (typeof Node !== 'undefined' && !(eventTarget instanceof Node)) {
    return true;
  }
  return !menuContainer.contains(eventTarget as Node);
}

export function getNextExportMenuIndex(
  currentIndex: number,
  key: string,
  itemCount: number
): number | null {
  if (itemCount <= 0) return null;
  if (key === 'ArrowDown') {
    return currentIndex < 0 ? 0 : (currentIndex + 1) % itemCount;
  }
  if (key === 'ArrowUp') {
    return currentIndex <= 0 ? itemCount - 1 : currentIndex - 1;
  }
  if (key === 'Home') return 0;
  if (key === 'End') return itemCount - 1;
  return null;
}

export function shouldRunBeforePrintFitView(
  isProgrammaticPrint: boolean,
  nodeCount: number
): boolean {
  return !isProgrammaticPrint && nodeCount > 0;
}
