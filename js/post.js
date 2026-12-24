// Post-processing of the battlefield picture, before marks and lines are drawn on it: two
// unsharp masks and the mission's colour grade, in one WebGL 1 pass (every browser has it).
//   edge   large radius: lit rims glow and the far side of an edge darkens, like a fresnel light
//   sharp  one or two pixels: crisp surface detail
// Without WebGL, or after a lost context, the grade alone is approximated with 2D blend modes.

tunables('post', 'Post-processing', {
  enabled: ['Post-processing', true],
  grade: ['Colour grade strength', 1, 0, 1, 0.05],
});
tunables('post.edge', 'Edge highlight (large radius)', {
  amount: ['Highlight', 0.9, 0, 3, 0.05],
  shade: ['Outer shade', 0.6, 0, 2, 0.05],
  radius: ['Radius (px)', 9, 2, 32, 1],
  threshold: ['Threshold', 0.03, 0, 0.2, 0.005],
  tint: ['Light colour', '#cdd9ff'],
});
tunables('post.sharp', 'Detail sharpening (small radius)', {
  amount: ['Amount', 0.55, 0, 3, 0.05],
  radius: ['Radius (px)', 1, 0.5, 4, 0.1],
  threshold: ['Noise gate', 0.008, 0, 0.1, 0.002],
});

const POST_VERTEX = `attribute vec2 at; varying vec2 uv; void main() { uv = at * 0.5 + 0.5; gl_Position = vec4(at, 0.0, 1.0); }`;

// 16-bit mediump is coarser than a pixel on a wide phone screen.
const PRECISION = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

// Shrinks and blurs: a 5-fetch gaussian along `step`, or a 4-tap box when `box` is 1.
const BLUR_SHADER = PRECISION + `uniform sampler2D src; uniform vec2 step; uniform float box; varying vec2 uv;
void main() {
  if (box > 0.5) {
    gl_FragColor = 0.25 * (texture2D(src, uv + step) + texture2D(src, uv - step)
      + texture2D(src, uv + vec2(step.x, -step.y)) + texture2D(src, uv - vec2(step.x, -step.y)));
    return;
  }
  vec4 c = texture2D(src, uv) * 0.2270270;
  c += (texture2D(src, uv + step * 1.3846154) + texture2D(src, uv - step * 1.3846154)) * 0.3162162;
  c += (texture2D(src, uv + step * 3.2307692) + texture2D(src, uv - step * 3.2307692)) * 0.0702703;
  gl_FragColor = c;
}`;

const GRADE_SHADER = PRECISION + `uniform sampler2D src, soft; uniform vec2 texel;
uniform float sharpAmount, sharpRadius, sharpThreshold, edgeAmount, edgeShade, edgeThreshold, strength;
uniform float exposure, contrast, saturation, temperature, tint, shadowAmount, highlightAmount, haze, vignette;
uniform vec3 edgeTint, shadows, highlights, hazeColor;
varying vec2 uv;
const vec3 LUMA = vec3(0.299, 0.587, 0.114);
void main() {
  vec3 c = texture2D(src, uv).rgb;
  vec2 d = texel * sharpRadius;
  vec3 detail = c - 0.25 * (texture2D(src, uv + vec2(d.x, 0.0)).rgb + texture2D(src, uv - vec2(d.x, 0.0)).rgb
    + texture2D(src, uv + vec2(0.0, d.y)).rgb + texture2D(src, uv - vec2(0.0, d.y)).rgb);
  detail *= smoothstep(sharpThreshold, sharpThreshold * 2.0 + 0.001, abs(dot(detail, LUMA)));
  float rim = dot(c - texture2D(soft, uv).rgb, LUMA);
  c += detail * sharpAmount;
  c += edgeTint * clamp(rim - edgeThreshold, 0.0, 0.25) * edgeAmount;
  c *= 1.0 - clamp(-rim - edgeThreshold, 0.0, 0.25) * edgeShade;

  vec3 g = c * exp2(exposure);
  g = (g - 0.35) * contrast + 0.35;
  g = mix(vec3(dot(g, LUMA)), g, saturation);
  g *= vec3(1.0 + 0.12 * temperature, 1.0 + 0.08 * tint, 1.0 - 0.12 * temperature);
  float l = clamp(dot(g, LUMA), 0.0, 1.0);
  g += (shadows - dot(shadows, LUMA)) * shadowAmount * (1.0 - l) * (1.0 - l) * smoothstep(0.02, 0.22, l); // black stays black
  g += (highlights - dot(highlights, LUMA)) * highlightAmount * l;
  // Haze thickens toward the top of the screen (farther off), and leaves unexplored black alone.
  g = mix(g, hazeColor, haze * smoothstep(0.3, 1.0, uv.y) * smoothstep(0.02, 0.25, l));
  g *= 1.0 - vignette * smoothstep(0.35, 0.8, distance(uv, vec2(0.5)));
  gl_FragColor = vec4(mix(c, g, strength), 1.0);
}`;

const post = { canvas: document.createElement('canvas'), ready: false, width: 0, height: 0 };

function initPost() {
  post.ready = false;
  post.width = post.height = 0;
  const gl = post.canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false });
  if (!gl) return;
  const compile = (type, source) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : (console.warn('post: ' + gl.getShaderInfoLog(shader)), null);
  };
  const link = fragment => {
    const vs = compile(gl.VERTEX_SHADER, POST_VERTEX), fs = vs && compile(gl.FRAGMENT_SHADER, fragment);
    if (!fs) return null;
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.bindAttribLocation(program, 0, 'at');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    const cache = {};
    return { program, at: name => (cache[name] ??= gl.getUniformLocation(program, name)) };
  };
  const blur = link(BLUR_SHADER), grade = blur && link(GRADE_SHADER);
  if (!grade) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); // one triangle over everything
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const texture = () => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    return t;
  };
  Object.assign(post, { gl, blur, grade, source: texture(), small: [0, 1].map(() => ({ texture: texture(), buffer: gl.createFramebuffer() })), ready: true });
}
post.canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); post.ready = false; });
post.canvas.addEventListener('webglcontextrestored', initPost);
initPost();

const rgbUnit = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);

// Sizes the output and the two quarter-size blur buffers to the picture.
function sizePost(width, height) {
  if (post.width === width && post.height === height) return;
  const { gl } = post;
  Object.assign(post, { width, height });
  post.canvas.width = width;
  post.canvas.height = height;
  post.smallWidth = Math.max(1, width >> 2);
  post.smallHeight = Math.max(1, height >> 2);
  for (const { texture, buffer } of post.small) {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, post.smallWidth, post.smallHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  }
}

// Draws one full-screen pass of `program` reading `textures` into `target` (null: the screen).
function postPass(program, target, width, height, textures, floats = {}, vectors = {}) {
  const { gl } = post;
  gl.useProgram(program.program);
  textures.forEach(([name, texture], unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(program.at(name), unit);
  });
  gl.activeTexture(gl.TEXTURE0);
  for (const [name, value] of Object.entries(floats)) gl.uniform1f(program.at(name), value);
  for (const [name, value] of Object.entries(vectors)) gl[`uniform${value.length}fv`](program.at(name), value);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.viewport(0, 0, width, height);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// Replaces the picture on the game canvas with its processed self. `grade` is the mission's.
function applyPost(grade = gradeFor(currentMission())) {
  if (!tune('post.enabled')) return;
  if (!post.ready || !graphics().shader) { flatGrade(grade); return; }
  const { gl, source, small } = post, { width, height } = canvas;
  if (!width || !height) return;
  sizePost(width, height);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.bindTexture(gl.TEXTURE_2D, source);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);

  // Large radius: shrink to a quarter, then blur across and down, again for wide radii.
  const w = post.smallWidth, h = post.smallHeight;
  postPass(post.blur, small[0].buffer, w, h, [['src', source]], { box: 1 }, { step: [1 / width, 1 / height] });
  // The radius is the blur's sigma. One pass spreads 1.63 quarter-size pixels per unit stride,
  // passes add as squares, and a stride past 1.5 would show gaps between the samples.
  const reach = tune('post.edge.radius') * pixelRatio / 4 / 1.63;
  const passes = clamp(Math.ceil((reach / 1.5) ** 2), 1, 8), stride = reach / Math.sqrt(passes);
  for (let i = 0; i < passes; i++) {
    postPass(post.blur, small[1].buffer, w, h, [['src', small[0].texture]], { box: 0 }, { step: [stride / w, 0] });
    postPass(post.blur, small[0].buffer, w, h, [['src', small[1].texture]], { box: 0 }, { step: [0, stride / h] });
  }

  postPass(post.grade, null, width, height, [['src', source], ['soft', small[0].texture]], {
    sharpAmount: tune('post.sharp.amount'), sharpRadius: tune('post.sharp.radius') * pixelRatio, sharpThreshold: tune('post.sharp.threshold'),
    edgeAmount: tune('post.edge.amount'), edgeShade: tune('post.edge.shade'), edgeThreshold: tune('post.edge.threshold'),
    strength: tune('post.grade'),
    ...Object.fromEntries(Object.entries(grade).filter(([, v]) => typeof v === 'number')),
  }, {
    texel: [1 / width, 1 / height], edgeTint: rgbUnit(tune('post.edge.tint')),
    shadows: rgbUnit(grade.shadows), highlights: rgbUnit(grade.highlights), hazeColor: rgbUnit(grade.hazeColor),
  });

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(post.canvas, 0, 0);
  ctx.restore();
}

// The grade without a shader: tone, warmth, haze and vignette with 2D blend modes.
function flatGrade(grade) {
  const strength = tune('post.grade'), { width, height } = canvas;
  if (!strength) return;
  const fill = (mode, style, alpha) => {
    if (alpha <= 0) return;
    ctx.globalCompositeOperation = mode;
    ctx.globalAlpha = Math.min(1, alpha * strength);
    ctx.fillStyle = style;
    ctx.fillRect(0, 0, width, height);
  };
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  fill(grade.exposure < 0 ? 'multiply' : 'screen', grade.exposure < 0 ? '#808080' : '#404040', Math.abs(grade.exposure));
  fill('saturation', '#808080', 1 - grade.saturation);
  fill('soft-light', grade.temperature > 0 ? '#ff9a3c' : '#3c6cff', Math.abs(grade.temperature) * 0.6);
  fill('soft-light', grade.shadows, grade.shadowAmount);
  fill('soft-light', grade.highlights, grade.highlightAmount * 0.5);
  const haze = ctx.createLinearGradient(0, 0, 0, height * 0.7);
  haze.addColorStop(0, grade.hazeColor + 'ff');
  haze.addColorStop(1, grade.hazeColor + '00');
  fill('screen', haze, grade.haze * 0.7);
  const vignette = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.4, width / 2, height / 2, Math.hypot(width, height) * 0.55);
  vignette.addColorStop(0, '#00000000');
  vignette.addColorStop(1, '#000000ff');
  fill('source-over', vignette, grade.vignette);
  ctx.restore();
}
