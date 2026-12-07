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
float bayer(vec2 p) {
  vec2 a=mod(p,2.); vec2 b=mod(floor(p/2.),2.); vec2 c=mod(floor(p/4.),2.);
  return (16.*(2.*a.x+3.*a.y-4.*a.x*a.y)+4.*(2.*b.x+3.*b.y-4.*b.x*b.y)+(2.*c.x+3.*c.y-4.*c.x*c.y))/64.;
}
// Direct GPU port of the PUCON brand kit's sampleAuroraRGB.
float plume(float x, float y) {
  return exp(-x*x-y*y);
}
void main(){
  vec2 pixel=vec2(floor(gl_FragCoord.x),resolution.y-1.-floor(gl_FragCoord.y));
  vec2 uv=pixel/max(resolution-1.,vec2(1.));
  float u=uv.x, v=uv.y, t=time*.9+.6;
  float mx=clamp(.52+pointer.x*.48,0.,1.);
  float my=clamp(.38+pointer.y*.5,0.,1.);
  float driftA=sin(t*.38)*.035, driftB=cos(t*.31)*.03;
  float px=(mx-.52)*.09, py=(my-.38)*.06;

  float troughLeft=plume((u-(.17+driftA*.6))*7.8,(v-.25)*1.15);
  float troughRight=plume((u-(.74+driftB*.6))*9.5,0.);
  float wave=.5+.5*sin(u*5.6+t*.35+cos(v*2.4-t*.2)*.6);
  vec3 color=mix(vec3(.02,.03,.46),vec3(.24,.22,.84),wave);
  float darkness=clamp(troughLeft*.92+troughRight*.94,0.,1.);
  color=mix(color,vec3(.024,.031,.055),darkness);

  float mag1=plume((u-(.35+driftA+px*.5))*6.2,(v-(.28+py))*2.4);
  float mag2=plume((u-(.61+driftB+px*.5))*6.4,(v-(.28+py))*2.4);
  float mag3=plume((u-(.22+driftB*.5))*7.2,(v-.90)*3.2);
  float mag4=plume((u-(.85+driftA*.5))*7.,(v-.78)*2.5);
  float magW=clamp(max(max(mag1,mag2),max(mag3,mag4))*.92,0.,1.);
  color=mix(color,vec3(.72,.16,.88),magW);

  float cyanTop=plume((u-(.48+driftA+px))*6.,(v-(.24+py))*3.1);
  float cyanBL=plume((u-(.09+driftB*.6))*6.2,(v-.88)*3.);
  float cyanBR=plume((u-(.96+driftA*.4))*8.,(v-.82)*3.2);
  float cursorCyan=plume((u-mx)*5.2,(v-my)*4.2)*.35;
  float cyanW=clamp(max(max(cyanTop*.92,cyanBL*.94),max(cyanBR*.75,cursorCyan)),0.,1.);
  color=mix(color,vec3(.08,.84,.92),cyanW);

  float goldTop=plume((u-(.48+driftA+px*.7))*5.6,v*7.8);
  float goldBL=plume((u-.04)*6.5,(1.-v)*8.5);
  float goldBR=plume((u-.93)*5.8,(1.-v)*7.2);
  float goldW=clamp(max(goldTop,max(goldBL*.82,goldBR*.92)),0.,1.);
  color=mix(color,vec3(.95,.82,.20),goldW);

  float amberTop=plume((u-(.37+driftA))*8.5,v*6.8)*.65;
  float amberTopR=plume((u-(.59+driftA))*8.5,v*6.8)*.65;
  float amberBR=plume((u-.82)*8.,(1.-v)*7.)*.75;
  float amberW=clamp(max(amberTop,max(amberTopR,amberBR)),0.,1.);
  color=mix(color,vec3(.88,.36,.22),amberW);

  // Same Bayer 8x8 matrix and four RGB quantization levels as the kit.
  color=clamp(floor(clamp(color,0.,1.)*3.+bayer(pixel)),0.,3.)/3.;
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
  const contexts = new WeakMap();
  return (canvas, elapsed, x, y) => {
    if (gl.isContextLost()) {
      canvas.classList.remove('ready');
      return;
    }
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
