// Isometric projection, the camera, and a tiny 3D renderer for box models.
// The simulation is plain top-down (x, y on the ground, z up). Only drawing and
// mouse input go through the projection.

const canvas = document.getElementById('view');
const ctx = canvas.getContext('2d');

const ISO = Math.SQRT1_2;
const toScreen = (x, y, z = 0) => [(x - y) * ISO, (x + y) * ISO / 2 - z];
function screenToGround(sx, sy) {
  const a = sx / ISO, b = 2 * sy / ISO;
  return { x: (a + b) / 2, y: (b - a) / 2 };
}
// Turns a context's coordinate space into the ground plane.
const applyGroundTransform = c => c.transform(ISO, ISO / 2, -ISO, ISO / 2, 0, 0);

// Draw flat things (shadows, feet) on a horizontal plane at height z.
function drawOnGround(x, y, z, draw) {
  const [sx, sy] = toScreen(x, y, z);
  ctx.save();
  ctx.translate(sx, sy);
  applyGroundTransform(ctx);
  draw();
  ctx.restore();
}

// Camera position is the top-left of the view, in screen space (before the camera offset).
// `zoom` scales screen space onto the canvas: at 2 one screen pixel covers two client pixels.
let camera = { x: 0, y: 0, zoom: 1 };
let viewW = 0, viewH = 0, pixelRatio = 1;
// The screen-space point under a client (CSS pixel) position on the canvas.
const fromClient = (cx, cy) => [camera.x + cx / camera.zoom, camera.y + cy / camera.zoom];
// Width and height of the view in screen space.
const viewSpan = () => [viewW / camera.zoom, viewH / camera.zoom];
const compactView = () => viewW <= 700 || viewH <= 520; // the compact @media in style.css
const CAMERA_BOUNDS = { left: -WORLD_H * ISO, right: WORLD_W * ISO, top: -80, bottom: (WORLD_W + WORLD_H) * ISO / 2 + 20 };

// ---- Box renderer ----------------------------------------------------------
// Models are lists of oriented boxes. Each box draws only the faces that point at
// the camera, flat-shaded by one light, and boxes are painted back to front.

const VIEW_DIR = vNormalize([1, 1, ISO]);
const LIGHT_DIR = vNormalize([-0.35, 0.5, 0.85]);

const shadeCache = new Map();
// `light` scales the colour; above 1.2 it also washes toward white (hit flashes).
function shade(hex, light) {
  const step = Math.round(Math.min(2, light) * 40);
  const key = hex + step;
  let color = shadeCache.get(key);
  if (!color) {
    const n = parseInt(hex.slice(1), 16), f = step / 40;
    const channel = v => Math.min(255, v * f + (f > 1.2 ? (f - 1.2) * 90 : 0)) | 0;
    color = `rgb(${channel(n >> 16)},${channel(n >> 8 & 255)},${channel(n & 255)})`;
    shadeCache.set(key, color);
  }
  return color;
}

let pendingBoxes = [];
let boxLog = null;   // when set, addBox also records the world box and `modelPart`
let modelPart = 'torso';

// A box from its centre and three half-axis vectors, all in world space.
function addBox(center, ax, ay, az, color) {
  if (boxLog) boxLog.push({ center: center.slice(), ax: ax.slice(), ay: ay.slice(), az: az.slice(), part: modelPart });
  const faces = [];
  const sides = [[ax, ay, az], [vScale(ax, -1), az, ay], [ay, az, ax], [vScale(ay, -1), ax, az], [az, ax, ay], [vScale(az, -1), ay, ax]];
  for (const [out, u, v] of sides) {
    const normal = vNormalize(out);
    if (vDot(normal, VIEW_DIR) <= 0.002) continue; // facing away
    const c = vAdd(center, out);
    const corners = [vAdd(vAdd(c, u), v), vAdd(vSub(c, u), v), vSub(vSub(c, u), v), vSub(vAdd(c, u), v)];
    const origin = vSub(vSub(c, u), v), uTip = vSub(vAdd(c, u), v), vTip = vAdd(vSub(c, u), v);
    const o = toScreen(origin[0], origin[1], origin[2]);
    const pu = toScreen(uTip[0], uTip[1], uTip[2]), pv = toScreen(vTip[0], vTip[1], vTip[2]);
    faces.push({
      points: corners.map(p => toScreen(p[0], p[1], p[2])), color, light: 0.38 + 0.62 * Math.max(0, vDot(normal, LIGHT_DIR)),
      part: modelPart, uv: { o, u: [pu[0] - o[0], pu[1] - o[1]], v: [pv[0] - o[0], pv[1] - o[1]] },
    });
  }
  pendingBoxes.push({ depth: vDot(center, VIEW_DIR), faces });
}

// Paint everything added since the last call. `brightness` > 1 flashes the model.
function drawBoxes(brightness = 1) {
  pendingBoxes.sort((a, b) => a.depth - b.depth);
  for (const box of pendingBoxes) {
    for (const face of box.faces) {
      ctx.fillStyle = shade(face.color, face.light * brightness);
      ctx.beginPath();
      for (const [x, y] of face.points) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fill();
      if (typeof skinPaintFace === 'function') skinPaintFace(face);
    }
  }
  pendingBoxes = [];
}

// A local coordinate frame: origin in world space, rotated `yaw` around z.
const frame = (origin, yaw) => ({ origin, cos: Math.cos(yaw), sin: Math.sin(yaw) });
const rotateInFrame = (f, v) => [v[0] * f.cos - v[1] * f.sin, v[0] * f.sin + v[1] * f.cos, v[2]];
const frameToWorld = (f, v) => vAdd(f.origin, rotateInFrame(f, v));

// An axis-aligned box in frame f. `center` and `half` (half sizes) are multiplied
// by `scale`; `pitch` tilts the box nose-up around its y axis.
function part(f, scale, center, half, color, pitch = 0) {
  let ax = [half[0] * scale, 0, 0], az = [0, 0, half[2] * scale];
  if (pitch) {
    const c = Math.cos(pitch), s = Math.sin(pitch);
    ax = [half[0] * scale * c, 0, half[0] * scale * s];
    az = [-half[2] * scale * s, 0, half[2] * scale * c];
  }
  addBox(frameToWorld(f, vScale(center, scale)), rotateInFrame(f, ax), rotateInFrame(f, [0, half[1] * scale, 0]), rotateInFrame(f, az), color);
}

// A limb between frame-local points a and b (pixels), slightly overlong to hide the joints.
function limb(f, a, b, halfWidth, halfDepth, color) {
  const A = frameToWorld(f, a), B = frameToWorld(f, b);
  const along = vScale(vSub(B, A), 0.56);
  const side = rotateInFrame(f, [0, halfWidth, 0]);
  addBox(vScale(vAdd(A, B), 0.5), along, side, vScale(vNormalize(vCross(along, side)), halfDepth), color);
}
