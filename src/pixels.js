// One shared renderer feeds visible panels; nearest-neighbor scaling preserves the pixel lattice.
export function createPixels() {
  const source = document.createElement('canvas');
  const gl = source.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const program = gl.createProgram();
  const shaders = [
    [gl.VERTEX_SHADER, 'attribute vec2 p; void main(){gl_Position=vec4(p,0.,1.);}'],
    [gl.FRAGMENT_SHADER, `precision highp float;
uniform vec2 resolution;
uniform float time;
uniform vec2 pointer;
uniform float reveal;
float bayer(vec2 p) {
  vec2 a=mod(p,2.); vec2 b=mod(floor(p/2.),2.); vec2 c=mod(floor(p/4.),2.);
  return (16.*(2.*a.x+3.*a.y-4.*a.x*a.y)+4.*(2.*b.x+3.*b.y-4.*b.x*b.y)+(2.*c.x+3.*c.y-4.*c.x*c.y))/64.;
}
uniform sampler2D mesh;
void main(){
  vec2 pixel=vec2(floor(gl_FragCoord.x),resolution.y-1.-floor(gl_FragCoord.y));
  vec2 uv=pixel/max(resolution-1.,vec2(1.));

  // Move the actual brand mesh gently, preserving its original colors and dark gaps.
  vec2 drift=vec2(sin(time*.65+uv.y*5.)*.035,cos(time*.52+uv.x*4.)*.025);
  vec2 sampleUV=clamp(uv+drift+pointer*.025,0.,1.);
  vec3 color=texture2D(mesh,sampleUV).rgb;
  color=clamp(floor(color*3.+bayer(pixel)),0.,3.)/3.;
  // Each fixed cell powers on independently as the radial front reaches it.
  float radius=length((uv-.5)*2.)*.70710678;
  float ignition=radius*.94+bayer(pixel)*.06;
  color*=step(ignition,reveal);
  gl_FragColor=vec4(color,1.);
}`]
  ];
  for (const [type, code] of shaders) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const resolution = gl.getUniformLocation(program, 'resolution');
  const time = gl.getUniformLocation(program, 'time');
  const pointer = gl.getUniformLocation(program, 'pointer');
  const reveal = gl.getUniformLocation(program, 'reveal');
  const contexts = new WeakMap();
  const textures = new Map();
  // Source meshes are sampled only by the shader; the dithered exports are the static fallback.
  function textureFor(variant) {
    if (!textures.has(variant)) {
      textures.set(variant, null);
      const image = new Image();
      image.onload = () => {
        if (gl.isContextLost()) return;
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
        textures.set(variant, texture);
      };
      image.src = '/assets/raw-gradients/aurora-gradient-' + variant + '-raw.png';
    }
    return textures.get(variant);
  }
  gl.uniform1i(gl.getUniformLocation(program, 'mesh'), 0);
  return (canvas, elapsed, x, y, progress = 1) => {
    if (gl.isContextLost()) {
      canvas.classList.remove('ready');
      return;
    }
    const texture = textureFor(canvas.parentElement.dataset.gradient || 'wide');
    if (!texture) return;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const width = Math.max(64, Math.floor(canvas.clientWidth / 3));
    const height = Math.max(48, Math.floor(canvas.clientHeight / 3));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    if (source.width !== width || source.height !== height) {
      source.width = width;
      source.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.uniform2f(resolution, width, height);
    gl.uniform1f(time, elapsed);
    gl.uniform2f(pointer, x, y);
    gl.uniform1f(reveal, progress);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (!contexts.has(canvas)) contexts.set(canvas, canvas.getContext('2d'));
    const ctx = contexts.get(canvas);
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(source, 0, 0);
      canvas.classList.add('ready');
    }
  };
}
