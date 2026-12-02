/**
 * The street view's picture viewer, as one HTML page drawn with WebGL — the
 * same page in Android's WebView (`PanoramaView.tsx`) and in the web version's
 * iframe (`PanoramaView.web.tsx`).
 *
 * Why (author, 2 December 2026: "street view is a bit janky, can it be
 * smarter?"): a 360° picture used to be the unrolled image slid sideways —
 * bent straight lines, no looking up or down, no zoom. Here it is the true
 * sphere: each pixel on screen is a ray from the camera, turned into the
 * picture's longitude and latitude in a fragment shader, so straight lines are
 * straight, one can look up and down, pinch to zoom, and a flick keeps turning
 * and slows down. A plain picture is fitted to the screen and can be pinched
 * and moved too; unzoomed, a swipe sideways walks (posted as `swipe`).
 *
 * Panoramax's servers send `Access-Control-Allow-Origin: *` on the pictures
 * (`sondar: streetview_cors`, 2 December 2026), which WebGL needs to use an
 * image from another site. No library: three.js would be 600 KB for one quad.
 *
 * Messages in (`window.pano.show(...)`): the picture, its small version, 360°
 * or not, and where to face (degrees from the picture's middle). Out
 * (`post`): `ready`, `thumb`, `loaded`, `error`, `look` (where one faces),
 * `turned` (first drag) and `swipe` (`next` / `prev`).
 */
export const PANORAMA_HTML = `<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
html,body{margin:0;height:100%;background:#000;overflow:hidden;touch-action:none;-webkit-user-select:none;user-select:none}
canvas{display:block;width:100%;height:100%}
</style></head><body><canvas id="c"></canvas><script>
(function(){
var post=function(m){var t=JSON.stringify(m);
  if(window.ReactNativeWebView){window.ReactNativeWebView.postMessage(t)}
  else if(window.parent&&window.parent!==window){window.parent.postMessage({palmmapPano:t},'*')}};
var c=document.getElementById('c');
var gl=c.getContext('webgl',{antialias:false,alpha:false,preserveDrawingBuffer:false});
if(!gl){post({type:'error',reason:'webgl'});return}
var vs='attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
var fs='precision highp float;uniform sampler2D a;uniform sampler2D b;uniform float mixv;'+
 'uniform vec2 res;uniform float yaw;uniform float pitch;uniform float fov;'+
 'uniform float sphereA;uniform float sphereB;uniform vec4 flatA;uniform vec4 flatB;'+
 'const float PI=3.14159265358979;'+
 'vec4 sph(sampler2D t){vec2 q=(gl_FragCoord.xy/res)*2.-1.;float k=tan(fov*.5);'+
 ' vec3 d=normalize(vec3(q.x*k*res.x/res.y,q.y*k,1.));'+
 ' float cp=cos(pitch),sp=sin(pitch);d=vec3(d.x,d.y*cp+d.z*sp,-d.y*sp+d.z*cp);'+
 ' float cy=cos(yaw),sy=sin(yaw);d=vec3(d.x*cy+d.z*sy,d.y,-d.x*sy+d.z*cy);'+
 ' vec2 uv=vec2(.5+atan(d.x,d.z)/(2.*PI),.5-asin(clamp(d.y,-1.,1.))/PI);return texture2D(t,uv);}'+
 'vec4 flt(sampler2D t,vec4 r){vec2 px=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y);vec2 uv=(px-r.xy)/r.zw;'+
 ' if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.)return vec4(0.,0.,0.,1.);return texture2D(t,uv);}'+
 'void main(){vec4 ca=sphereA>.5?sph(a):flt(a,flatA);vec4 cb=sphereB>.5?sph(b):flt(b,flatB);'+
 ' gl_FragColor=mix(ca,cb,mixv);}';
function sh(t,s){var o=gl.createShader(t);gl.shaderSource(o,s);gl.compileShader(o);return o}
var pr=gl.createProgram();gl.attachShader(pr,sh(gl.VERTEX_SHADER,vs));gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,fs));
gl.linkProgram(pr);
if(!gl.getProgramParameter(pr,gl.LINK_STATUS)){post({type:'error',reason:'shader'});return}
gl.useProgram(pr);
var buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);
gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
var lp=gl.getAttribLocation(pr,'p');gl.enableVertexAttribArray(lp);gl.vertexAttribPointer(lp,2,gl.FLOAT,false,0,0);
var U={};['a','b','mixv','res','yaw','pitch','fov','sphereA','sphereB','flatA','flatB'].forEach(function(n){U[n]=gl.getUniformLocation(pr,n)});
gl.uniform1i(U.a,0);gl.uniform1i(U.b,1);
var maxTex=gl.getParameter(gl.MAX_TEXTURE_SIZE)||4096;
function newTex(){var t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);return t}
/* Layer A is what was shown, B what arrives; when B has faded in it becomes A. */
var L={a:{tex:newTex(),sphere:false,w:1,h:1},b:{tex:newTex(),sphere:false,w:1,h:1}};
var mixv=0,fadeFrom=0,FADE=220;
var view={yaw:0,pitch:0,fov:90*Math.PI/180,zoom:1,cx:0,cy:0};
var W=1,H=1,dpr=1;
function size(){dpr=Math.min(window.devicePixelRatio||1,2);W=Math.max(1,Math.round(c.clientWidth*dpr));H=Math.max(1,Math.round(c.clientHeight*dpr));
  if(c.width!==W||c.height!==H){c.width=W;c.height=H;gl.viewport(0,0,W,H)}need()}
window.addEventListener('resize',size);
/* A plain picture: fitted whole, then zoomed and moved around its centre. */
function fitted(l){var s=Math.min(W/l.w,H/l.h)*view.zoom;var w=l.w*s,h=l.h*s;
  return [W/2-w/2+view.cx*dpr,H/2-h/2+view.cy*dpr,w,h]}
function draw(){
  gl.uniform2f(U.res,W,H);gl.uniform1f(U.yaw,view.yaw);gl.uniform1f(U.pitch,view.pitch);gl.uniform1f(U.fov,view.fov);
  gl.uniform1f(U.mixv,mixv);gl.uniform1f(U.sphereA,L.a.sphere?1:0);gl.uniform1f(U.sphereB,L.b.sphere?1:0);
  gl.uniform4fv(U.flatA,fitted(L.a));gl.uniform4fv(U.flatB,fitted(L.b));
  gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,L.a.tex);
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,L.b.tex);
  gl.drawArrays(gl.TRIANGLE_STRIP,0,4)}
/* Frames only while something moves: a still picture costs nothing. */
var queued=false,vel={x:0,y:0},lastLook=0;
function need(){if(!queued){queued=true;requestAnimationFrame(frame)}}
function frame(now){queued=false;var more=false;
  if(fadeFrom){mixv=Math.min(1,(now-fadeFrom)/FADE);if(mixv>=1){var t=L.a;L.a=L.b;L.b=t;mixv=0;fadeFrom=0}else more=true}
  if(!dragging&&(Math.abs(vel.x)>0.0002||Math.abs(vel.y)>0.0002)){
    if(L.a.sphere||L.b.sphere){view.yaw+=vel.x;view.pitch=clampPitch(view.pitch+vel.y)}
    vel.x*=0.92;vel.y*=0.92;more=true;look()}
  draw();if(more)need()}
function clampPitch(p){var m=Math.PI/2-view.fov/2*0.5;return Math.max(-m,Math.min(m,p))}
function look(){var n=Date.now();if(n-lastLook<120)return;lastLook=n;
  var d=view.yaw*180/Math.PI;d=((d%360)+540)%360-180;post({type:'look',deg:d})}
/* Gestures: one finger turns (or moves a zoomed plain picture), two pinch. */
var pts={},dragging=false,last=null,pinch=null,turned=false,moved=0,start=null;
function list(){return Object.keys(pts).map(function(k){return pts[k]})}
function spherical(){return L.b.sphere&&mixv>0?true:L.a.sphere}
c.addEventListener('pointerdown',function(e){c.setPointerCapture(e.pointerId);pts[e.pointerId]={x:e.clientX,y:e.clientY};
  var p=list();dragging=true;vel.x=vel.y=0;
  if(p.length===1){last={x:e.clientX,y:e.clientY,t:e.timeStamp};start={x:e.clientX,y:e.clientY};moved=0}
  if(p.length===2){pinch={d:dist(p),fov:view.fov,zoom:view.zoom}}});
function dist(p){return Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y)||1}
c.addEventListener('pointermove',function(e){if(!pts[e.pointerId])return;pts[e.pointerId]={x:e.clientX,y:e.clientY};
  var p=list();
  if(p.length>=2&&pinch){var r=dist(p)/pinch.d;
    if(spherical()){view.fov=Math.max(30*Math.PI/180,Math.min(110*Math.PI/180,pinch.fov/r));view.pitch=clampPitch(view.pitch)}
    else{view.zoom=Math.max(1,Math.min(6,pinch.zoom*r));if(view.zoom===1){view.cx=view.cy=0}}
    need();return}
  if(!last)return;var dx=e.clientX-last.x,dy=e.clientY-last.y,dt=Math.max(1,e.timeStamp-last.t);
  moved+=Math.abs(dx)+Math.abs(dy);
  if(spherical()){var k=view.fov/c.clientHeight;view.yaw-=dx*k;view.pitch=clampPitch(view.pitch+dy*k);
    vel.x=-dx*k*16/dt;vel.y=dy*k*16/dt;
    if(!turned&&moved>8){turned=true;post({type:'turned'})}look()}
  else if(view.zoom>1){view.cx+=dx;view.cy+=dy}
  last={x:e.clientX,y:e.clientY,t:e.timeStamp};need()});
function up(e){var was=pts[e.pointerId];delete pts[e.pointerId];var p=list();
  if(p.length===0){dragging=false;
    /* Unzoomed plain picture: a clear sideways swipe walks. */
    if(!spherical()&&view.zoom===1&&start&&was&&!pinch){var dx=was.x-start.x,dy=was.y-start.y;
      if(Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)*1.5)post({type:'swipe',dir:dx<0?'next':'prev'})}
    pinch=null;last=null;start=null;need()}
  else if(p.length===1){pinch=null;last={x:p[0].x,y:p[0].y,t:e.timeStamp}}}
c.addEventListener('pointerup',up);c.addEventListener('pointercancel',up);
/* Double tap: zoom in, again to come back. */
var lastTap=0;c.addEventListener('pointerup',function(e){if(moved>10)return;var n=e.timeStamp;
  if(n-lastTap<300){if(spherical()){view.fov=view.fov>60*Math.PI/180?45*Math.PI/180:90*Math.PI/180}
    else{view.zoom=view.zoom>1?1:2.5;view.cx=view.cy=0}need();lastTap=0}else lastTap=n});
/* Loading: the small version first, then the big one over it, each into B. */
var showing=0;
function load(url,cb,fail){var im=new Image();im.crossOrigin='anonymous';
  im.onload=function(){cb(im)};im.onerror=function(){fail&&fail()};im.src=url}
function upload(l,im,sphere){var src=im;
  /* A picture bigger than this phone's textures is drawn smaller first. */
  if(im.width>maxTex||im.height>maxTex){var s=maxTex/Math.max(im.width,im.height);var cv=document.createElement('canvas');
    cv.width=Math.floor(im.width*s);cv.height=Math.floor(im.height*s);cv.getContext('2d').drawImage(im,0,0,cv.width,cv.height);src=cv}
  gl.bindTexture(gl.TEXTURE_2D,l.tex);
  try{gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,src)}catch(err){return false}
  l.sphere=sphere;l.w=im.width;l.h=im.height;return true}
window.pano={show:function(o){var token=++showing;var arrived=false;
  /* A fade already under way ends now: what it brought is the picture shown. */
  if(fadeFrom){var t=L.a;L.a=L.b;L.b=t;mixv=0;fadeFrom=0}
  view.zoom=1;view.cx=view.cy=0;vel.x=vel.y=0;
  if(o.sphere){view.yaw=(o.yaw||0)*Math.PI/180;view.pitch=0}
  var put=function(im,full){if(token!==showing)return;
    if(!arrived){arrived=true;if(!upload(L.b,im,!!o.sphere)){post({type:'error',reason:'cors'});return}
      fadeFrom=performance.now();post({type:full?'loaded':'thumb'});need();return}
    /* The big one over the small one: same picture, no fade. */
    var target=fadeFrom?L.b:L.a;if(!upload(target,im,!!o.sphere)){post({type:'error',reason:'cors'});return}
    post({type:'loaded'});need()};
  if(o.thumb){load(o.thumb,function(im){if(!arrived)put(im,false)})}
  /* Refused with CORS asked (a server without it, as Mapillary's on the web):
     loaded plainly it is shown as a plain picture outside WebGL. */
  load(o.uri,function(im){put(im,true)},function(){if(token!==showing)return;
    var plainIm=new Image();plainIm.onload=function(){if(token===showing)post({type:'error',reason:'cors'})};
    plainIm.onerror=function(){if(token===showing)post({type:'error',reason:'load'})};plainIm.src=o.uri})},
  warm:function(urls){(urls||[]).forEach(function(u){var im=new Image();im.crossOrigin='anonymous';im.src=u})}};
size();post({type:'ready'});
})();
</script></body></html>`;
