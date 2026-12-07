// One shared renderer feeds visible panels; nearest-neighbor scaling preserves the pixel lattice.
export function createPixels() {
  const source = document.createElement('canvas');
  const gl = source.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const program = gl.createProgram();
  const shaders = [
    [gl.VERTEX_SHADER, 'attribute vec2 p; void main(){gl_Position=vec4(p,0.,1.);}'],
    [gl.FRAGMENT_SHADER, `precision mediump float;
uniform vec2 resolution;
uniform float time;
uniform vec2 pointer;
float bayer(vec2 p) {
  vec2 a=mod(p,2.); vec2 b=mod(floor(p/2.),2.); vec2 c=mod(floor(p/4.),2.);
  return (16.*(2.*a.x+3.*a.y-4.*a.x*a.y)+4.*(2.*b.x+3.*b.y-4.*b.x*b.y)+(2.*c.x+3.*c.y-4.*c.x*c.y))/64.;
}
void main(){
  vec2 uv=gl_FragCoord.xy/resolution;
  float x=uv.x+pointer.x*.055;
  float y=uv.y+pointer.y*.055;
  float wave=sin(x*8.+y*5.+time*.9)+.55*sin(y*11.-x*4.-time*.65);
  float distance=(y-.5-.24*sin(x*6.+time*.7))*4.3;
  float ribbon=exp(-distance*distance);
  vec3 cyan=vec3(.06,.86,.94), cobalt=vec3(.025,.03,.36), magenta=vec3(.63,.12,.82), gold=vec3(.94,.78,.23);
  vec3 hue=mix(cobalt,cyan,smoothstep(-.6,1.4,wave));
  hue=mix(hue,magenta,smoothstep(.1,1.3,sin(x*7.-time*.5+y*3.)));
  hue=mix(hue,gold,smoothstep(.88,1.,sin(x*9.+y*6.+time*.45))*.65);
  vec3 color=mix(vec3(.035,.055,.071),hue,ribbon*.8);
  color=floor(color*5.+bayer(floor(gl_FragCoord.xy)))/5.;
  gl_FragColor=vec4(max(color,vec3(.025,.035,.045)),1.);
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
  const contexts = new WeakMap();
  return (canvas, elapsed, x, y) => {
    if (gl.isContextLost()) {
      canvas.classList.remove('ready');
      return;
    }
    const width = Math.max(1, Math.ceil(canvas.clientWidth / 4));
    const height = Math.max(1, Math.ceil(canvas.clientHeight / 4));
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
