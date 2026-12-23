/* Front page of the Enter case: the wave as a cloth of points that turns slowly in space, orange on one side and grey on the other.
   One line in the cover loads it: <script src="assets/js/cover.js"></script>
   It takes the place of the wave that app.js draws. Where WebGL is missing or slow it does nothing, and that wave stays. */
(function () {
  'use strict';
  var front = document.querySelector('.front'), flat = front && front.querySelector('canvas');
  if (!flat) return;
  flat.style.visibility = 'hidden';                           // until it is known which wave runs, so the old one never flashes under the new

  // the Enter key opens the report too
  addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.repeat && !front.hidden && !e.target.closest('a, button')) front.querySelector('.btn').click();
  });

  var canvas = flat.cloneNode(), gl;
  var FROM = 9;                                               // the second the motion starts at, where the wave reads best
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches, W = 0, H = 0, raf = 0, since = 0, last = 0, draw;
  var aim = [0, 0], over = 0;                                 // the pointer, from -1 to 1, and whether it is on the page
  var lean = [0, 0], hand = [.5, 0], go = 0;                  // what follows it slowly: the camera, the spot of the wave that gives way, and the way in after the click

  var program = function (vertex, fragment) {                 // returns the function that sets its uniforms
    var p = gl.createProgram(), at = {};
    [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].forEach(function (part) {
      var s = gl.createShader(part[0]);
      gl.shaderSource(s, 'precision highp float;\n' + part[1]); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    });
    gl.bindAttribLocation(p, 0, 'g'); gl.bindAttribLocation(p, 1, 'h'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    gl.useProgram(p);
    return function (values) {
      for (var name in values) {
        var v = values[name], l = name in at ? at[name] : (at[name] = gl.getUniformLocation(p, name));
        if (v.length) gl['uniform' + v.length + 'fv'](l, v); else gl.uniform1f(l, v);
      }
    };
  };

  // The wave in space: s runs along it and v across it. It turns on itself, so both of its sides are seen
  var SHEET = `
    uniform float t, A, H, go, low;                           // seconds, width over height, height in pixels, way in, short screen
    uniform vec2 lean, hand;
    const float TAU = 6.2831853;
    vec3 mid(float s) {
      float rise = mix(.60, 1.02, smoothstep(.6, 1.3, A)) * pow(clamp(s * 1.11 - .055, 0., 1.3), 2.5);
      float sway = .12 * sin(TAU * (s * .95 + .34 + .05 * sin(t * .11)) + 3.1416) * (.4 + s);
      return vec3(mix(-1.22, 1.22, s) * A, -.88 - .22 * low + rise + sway, .30 * sin(TAU * (s * .9 - t * .012) + .8));
    }
    float turn(float s) {
      float d = (s - hand.x) * 5.5;
      return .35 + 1.55 * sin(TAU * (s * .82 - t * .016) + 4.6) + lean.x * .12 + .42 * hand.y * exp(-d * d);
    }
    float thin() { return mix(.58, 1., smoothstep(.5, 1.4, A)) * (1. - .28 * low); }
    void frame(float s, out vec3 c, out vec3 T, out vec3 W, out vec3 N) {
      c = mid(s); T = normalize(mid(s + .002) - mid(s - .002));
      vec3 up = normalize(cross(vec3(0., 0., 1.), T)), back = cross(T, up);
      float a = turn(s);
      W = up * cos(a) + back * sin(a); N = cross(T, W);
    }
    vec4 look(vec3 p) {
      float a = lean.x * .10, b = -lean.y * .07;
      p.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz; p.yz = mat2(cos(b), -sin(b), sin(b), cos(b)) * p.yz;
      float d = max(.05, 3.4 - p.z - go * 1.8);
      return vec4(p.x * 3.4 / A, p.y * 3.4, (d - 3.4) * .5 * d / 3.4, d);
    }`;

  var scene = function () {
    var ROWS = 34, columns = 0, count = 0;
    var set = program(SHEET + `
      attribute vec2 g; varying vec4 colour; varying float soft;
      void main() {
        vec3 c, T, W, N; float s = g.x, v = g.y;
        frame(s, c, T, W, N);
        float w = mix(.09, .37, smoothstep(0., 1., s)) * thin();
        vec3 n = normalize(N - W * .32 * v); if (n.z < 0.) n = -n;
        gl_Position = look(c + W * v * w + N * (.16 * w * (v * v - .4) + .02 * sin(v * 4. + s * 26. - t * .5)));
        float light = clamp(dot(n, normalize(vec3(-.45, .75, .55))), 0., 1.);   // less light, larger points
        float edge = 1. - smoothstep(.72, 1., abs(v)), ends = smoothstep(.10, .42, s);
        float far = gl_Position.w, blur = abs(far - 3.25) * 2.2;                // out of focus away from the middle
        float r = mix(1.75, .75, light) * (.55 + .45 * edge) * (3.4 / far) * H / 870.;
        gl_PointSize = 2. * (r + blur * H / 870.) + 1.;
        soft = clamp((blur * H / 870. + .7) / (r + blur * H / 870. + .5), 0., 1.);
        float side = smoothstep(-.12, .22, N.z);                                // orange on the front, grey on the back
        colour = vec4(mix(vec3(.56), vec3(1., .682, .208), side), mix(.62, .95, side) * ends * (.35 + .65 * edge) * mix(1., .35, clamp(blur * .8, 0., 1.)));
      }`, `
      varying vec4 colour; varying float soft;
      void main() {
        float d = length(gl_PointCoord - .5) * 2., a = colour.a * (1. - smoothstep(1. - soft, 1., d));
        gl_FragColor = vec4(colour.rgb * a, a);
      }`);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    return function (view) {
      var n = Math.round(Math.min(340, Math.max(92, W / 6))), points = [];      // as many columns as the width asks for
      if (n !== columns) {
        columns = n; count = n * ROWS;
        for (var i = 0; i < n; i++) for (var j = 0; j < ROWS; j++) points.push((i + (j % 2) * .5) / n, j / (ROWS - 1) * 2 - 1);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
      }
      set(view); gl.drawArrays(gl.POINTS, 0, count);
    };
  };

  var paint = function (now) {
    var frames = Math.min(4, Math.max(0, (now - last) / 16.7));   // the same pace on a 60 and on a 120 Hz screen
    var toward = function (from, to, rate) { return from + (to - from) * (1 - Math.pow(1 - rate, frames)); };
    last = now;
    lean = [toward(lean[0], aim[0], .045), toward(lean[1], aim[1], .045)];
    hand = [toward(hand[0], (aim[0] / 1.22 + 1) / 2, .07), toward(hand[1], over, .03)];
    go = front.classList.contains('leaving') ? toward(go, 1, .09) : 0;
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // on a short screen, a phone on its side, the wave sits lower and thinner, clear of the button
    draw({ t: FROM + (still ? 0 : (now - since) / 1000), A: W / H, H: canvas.height, lean: lean, hand: hand, go: go, low: Math.min(1, Math.max(0, (560 - H) / 200)) });
  };
  var tick = function (now) { raf = requestAnimationFrame(tick); paint(now); };
  var fit = function () {                                     // also tells when the front page is hidden or comes back
    var r = Math.min(2, window.devicePixelRatio || 1);
    cancelAnimationFrame(raf); W = canvas.clientWidth; H = canvas.clientHeight;
    if (!W) { since = 0; return; }
    canvas.width = Math.round(W * r); canvas.height = Math.round(H * r);
    since = since || performance.now(); paint(performance.now());
    if (!still) raf = requestAnimationFrame(tick);
  };

  var begin = function () {                                   // false: this browser keeps the wave of app.js
    gl = canvas.getContext('webgl', { failIfMajorPerformanceCaveat: true });
    if (!gl) return false;
    try { draw = scene(); } catch (e) { return false; }
    canvas.style.visibility = ''; flat.replaceWith(canvas);
    new ResizeObserver(fit).observe(canvas);
    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); cancelAnimationFrame(raf); });
    canvas.addEventListener('webglcontextrestored', function () { draw = scene(); fit(); });
    if (!still && matchMedia('(hover: hover)').matches) {
      front.addEventListener('pointermove', function (e) { aim = [e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2]; over = 1; });
      front.addEventListener('pointerleave', function () { aim = [0, 0]; over = 0; });
    }
    return true;
  };
  var choose = function () { if (!begin()) flat.style.visibility = ''; };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', choose); else choose();   // after app.js, which starts a wave in every canvas it finds here
})();
