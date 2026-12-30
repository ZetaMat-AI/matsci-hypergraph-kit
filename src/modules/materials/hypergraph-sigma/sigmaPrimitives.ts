import {
  extremityArrow,
  layerFill,
  layerPlain,
  pathLine,
  sdfCircle,
  sdfDiamond,
  sdfRectangle,
  sdfSquare,
  sdfTriangle,
  type EdgePath,
  type FragmentLayer,
  type SDFShape,
} from 'sigma/rendering';

import type { MaterialsHypergraphVisNodeRecord } from '../hypergraph-vis/types';

const GL_UNSIGNED_BYTE = 0x1401;
const GL_FLOAT = 0x1406;

/**
 * Exact 2D regular hexagon SDF (circumradius = `size`, inradius = `size * sqrt(3)/2`),
 * negative inside and positive outside, matching Sigma v4's `sdf_<name>(uv, size)` contract.
 */
export function sdfHexagon(): SDFShape {
  const glsl = /* glsl */ `
float sdf_hexagon(vec2 uv, float size) {
  const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);
  float r = size * 0.866025404;
  vec2 p = abs(uv);
  p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
  p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
  return length(p) * sign(p.y);
}
`;

  return {
    name: 'hexagon',
    glsl,
    uniforms: [],
    inradiusFactor: 0.866025404,
  };
}

/**
 * Exact 2D 5-pointed star SDF (outer tip radius = `size`, inner valley ratio = 0.45),
 * oriented upright (+Y) and negative inside.
 */
export function sdfStar(): SDFShape {
  const glsl = /* glsl */ `
float sdf_star(vec2 uv, float size) {
  const vec2 k1 = vec2(0.809016994375, -0.587785252292);
  const vec2 k2 = vec2(-k1.x, k1.y);
  vec2 p = vec2(abs(uv.x), uv.y);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= size;
  vec2 ba = 0.45 * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, size);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
`;

  return {
    name: 'star',
    glsl,
    uniforms: [],
    inradiusFactor: 0.45,
  };
}

/**
 * Screen-pixel-accurate inner ring border rendered on top of `layerFill()` for any SDF shape.
 * Reads `borderColor` (CSS color) and `borderWidth` (screen pixels) from node display data.
 */
export function layerRingBorder(): FragmentLayer {
  const glsl = /* glsl */ `
vec4 layer_ring(vec4 v_borderColor, float v_borderWidth) {
  if (v_borderWidth <= 0.0) return vec4(0.0);
  float innerBoundary = -v_borderWidth * context.pixelToUV;
  float ringMask = smoothstep(
    innerBoundary - context.aaWidth,
    innerBoundary + context.aaWidth,
    context.sdf
  );
  return vec4(v_borderColor.rgb, v_borderColor.a * ringMask);
}
`;

  return {
    name: 'ring',
    uniforms: [],
    attributes: [
      {
        name: 'borderColor',
        size: 4,
        type: GL_UNSIGNED_BYTE,
        normalized: true,
        source: 'borderColor',
        defaultValue: '#334155',
      },
      {
        name: 'borderWidth',
        size: 1,
        type: GL_FLOAT,
        source: 'borderWidth',
        defaultValue: 1.6,
      },
    ],
    glsl,
  };
}

/**
 * Exact WebGL2 GLSL port of vis-network's `BezierEdgeStatic._getViaCoordinates`
 * for `smooth: { type: "continuous", roundness: 0.32 }` (`vis-network.mjs:22740-22778`).
 *
 * Unlike `pathCurved` (which pushes the control point perpendicular to the
 * chord midpoint and creates pinwheel arcs even on aligned edges), `continuous`
 * clamps a 45-degree chamfer control point strictly inside `[source, target]`:
 *
 * - Horizontal, vertical, and 45-degree edges stay perfectly straight.
 * - Off-axis edges depart along a 45-degree rounded shoulder (`0.32 * max(|dx|, |dy|)`)
 *   and straighten cleanly into the target.
 * - Parallel multi-edges still fan apart using optional `v_curvature`.
 */
export function pathVisContinuous(roundness = 0.32, segments = 18): EdgePath {
  const rLiteral = roundness.toFixed(4);
  const glsl = /* glsl */ `
vec2 computeVisContinuousControlPoint(vec2 source, vec2 target, float parallelOffset) {
  vec2 delta = target - source;
  vec2 ad = abs(delta);
  float stepSize = ${rLiteral} * max(ad.x, ad.y);
  vec2 via = source + sign(delta) * min(vec2(stepSize), ad);
  if (abs(parallelOffset) > 0.0001) {
    float len = length(delta);
    if (len > 0.0001) {
      vec2 perp = vec2(-delta.y, delta.x) / len;
      via += perp * (parallelOffset * len);
    }
  }
  return via;
}

vec2 path_visContinuous_position(float t, vec2 source, vec2 target) {
  vec2 control = computeVisContinuousControlPoint(source, target, v_curvature);
  float u = 1.0 - t;
  return u * u * source + 2.0 * u * t * control + t * t * target;
}

vec2 path_visContinuous_derivative(float t, vec2 source, vec2 target) {
  vec2 control = computeVisContinuousControlPoint(source, target, v_curvature);
  return 2.0 * (1.0 - t) * (control - source) + 2.0 * t * (target - control);
}

float path_visContinuous_length(vec2 source, vec2 target) {
  const float x1 = 0.9061798459, x2 = 0.5384693101;
  const float w1 = 0.2369268850, w2 = 0.4786286705, w3 = 0.5688888889;
  float t1a = 0.5 * (-x1 + 1.0), t1b = 0.5 * (x1 + 1.0);
  float t2a = 0.5 * (-x2 + 1.0), t2b = 0.5 * (x2 + 1.0);
  float d1a = length(path_visContinuous_derivative(t1a, source, target));
  float d1b = length(path_visContinuous_derivative(t1b, source, target));
  float d2a = length(path_visContinuous_derivative(t2a, source, target));
  float d2b = length(path_visContinuous_derivative(t2b, source, target));
  float d3 = length(path_visContinuous_derivative(0.5, source, target));
  return 0.5 * (w1 * (d1a + d1b) + w2 * (d2a + d2b) + w3 * d3);
}
`;

  return {
    name: 'visContinuous',
    segments,
    glsl,
    uniforms: [],
    attributes: [
      {
        name: 'curvature',
        size: 1,
        type: GL_FLOAT,
      },
    ],
    variables: {
      curvature: {
        type: 'number',
        default: 0,
      },
    },
  };
}

export function createHypergraphSigmaPrimitives() {
  return {
    depthLayers: ['edges', 'topEdges', 'nodes', 'topNodes'] as const,
    nodes: {
      shapes: [
        sdfCircle(),
        sdfSquare({ cornerRadius: 0.14 }),
        sdfRectangle({ aspectRatio: 1.48, cornerRadius: 0.2 }),
        sdfDiamond({ cornerRadius: 0.06 }),
        sdfTriangle({ cornerRadius: 0.06 }),
        sdfHexagon(),
        sdfStar(),
      ],
      variables: {
        borderColor: { type: 'color' as const, default: '#334155' },
        borderWidth: { type: 'number' as const, default: 1.8 },
      },
      layers: [layerFill(), layerRingBorder()],
      label: {
        margin: 4,
      },
    },
    edges: {
      paths: [pathVisContinuous(0.32, 16), pathLine()],
      extremities: [extremityArrow({ lengthRatio: 2.55, widthRatio: 1.9, margin: 0.4 })],
      layers: [layerPlain()],
    },
  };
}

export type SigmaShapeName =
  | 'circle'
  | 'square'
  | 'rectangle'
  | 'diamond'
  | 'triangle'
  | 'hexagon'
  | 'star';

export function resolveSigmaNodeShape(node: MaterialsHypergraphVisNodeRecord): SigmaShapeName {
  switch (node.shape) {
    case 'box':
      return 'rectangle';
    case 'square':
      return 'square';
    case 'diamond':
      return 'diamond';
    case 'triangle':
      return 'triangle';
    case 'hexagon':
      return 'hexagon';
    case 'star':
      return 'star';
    case 'dot':
      return 'circle';
    default:
      break;
  }

  if (node.graphRole === 'relation') {
    return node.kind === 'layer' ? 'rectangle' : 'square';
  }

  switch (node.kind) {
    case 'architecture':
      return 'diamond';
    case 'layer':
      return 'rectangle';
    case 'method':
      return 'triangle';
    case 'performance':
      return 'star';
    default:
      return 'circle';
  }
}
