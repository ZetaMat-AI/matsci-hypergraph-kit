import { HypergraphWorkbenchShell } from '../hypergraph-vis/HypergraphWorkbenchShell';
import type {
  MaterialsHypergraphVisCanvasAction,
  MaterialsHypergraphVisCanvasHandle,
  MaterialsHypergraphVisCanvasProps,
  MaterialsHypergraphVisContextEntity,
  MaterialsHypergraphVisData,
  MaterialsHypergraphVisGraph,
  MaterialsHypergraphVisLayout,
  MaterialsHypergraphVisSelection,
  MaterialsHypergraphVisTheme,
  MaterialsHypergraphVisViewerProps,
} from '../hypergraph-vis/types';
import { MaterialsHypergraphSigmaCanvas } from './MaterialsHypergraphSigmaCanvas';

export type MaterialsHypergraphSigmaData = MaterialsHypergraphVisData;
export type MaterialsHypergraphSigmaTheme = MaterialsHypergraphVisTheme;
export type MaterialsHypergraphSigmaLayout = MaterialsHypergraphVisLayout;
export type MaterialsHypergraphSigmaGraph = MaterialsHypergraphVisGraph;
export type MaterialsHypergraphSigmaSelection = MaterialsHypergraphVisSelection;
export type MaterialsHypergraphSigmaContextEntity = MaterialsHypergraphVisContextEntity;
export type MaterialsHypergraphSigmaCanvasAction = MaterialsHypergraphVisCanvasAction;
export type MaterialsHypergraphSigmaCanvasHandle = MaterialsHypergraphVisCanvasHandle;
export type MaterialsHypergraphSigmaCanvasProps = Omit<
  MaterialsHypergraphVisCanvasProps,
  'layoutEngine'
>;
export type MaterialsHypergraphSigmaViewerProps = Omit<
  MaterialsHypergraphVisViewerProps,
  'layoutEngine'
>;

export function MaterialsHypergraphSigmaViewer({
  title = 'Materials Hypergraph / Sigma WebGL',
  subtitle = 'WebGL2 SDF primitives + Barnes-Hut worker physics',
  ...rest
}: MaterialsHypergraphSigmaViewerProps) {
  return (
    <HypergraphWorkbenchShell
      {...rest}
      title={title}
      subtitle={subtitle}
      CanvasComponent={MaterialsHypergraphSigmaCanvas}
    />
  );
}
