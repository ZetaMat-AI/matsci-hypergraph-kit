import { HypergraphWorkbenchShell } from './HypergraphWorkbenchShell';
import { MaterialsHypergraphVisCanvas } from './MaterialsHypergraphVisCanvas';
import type { MaterialsHypergraphVisViewerProps } from './types';

export function MaterialsHypergraphVisViewer({
  title = 'Materials Hypergraph / VIS',
  subtitle = 'ArangoDB graphV2 rules: local first, stabilize once, then freeze',
  ...rest
}: MaterialsHypergraphVisViewerProps) {
  return (
    <HypergraphWorkbenchShell
      {...rest}
      title={title}
      subtitle={subtitle}
      CanvasComponent={MaterialsHypergraphVisCanvas}
    />
  );
}
