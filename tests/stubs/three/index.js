class V3 { constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;} set(x,y,z){this.x=x;this.y=y;this.z=z;return this;} copy(o){return this.set(o.x,o.y,o.z);} clone(){return new V3(this.x,this.y,this.z);} setScalar(s){return this.set(s,s,s);} applyQuaternion(){return this;} addScaledVector(){return this;} lerpVectors(){return this;} distanceTo(){return 1;} }
class Obj { constructor(){this.position=new V3();this.rotation=new V3();this.scale=new V3(1,1,1);this.children=[];this.visible=true;this.quaternion={};this.material=null;this.castShadow=false;}
  add(...c){this.children.push(...c);return this;} remove(){} getWorldPosition(o){return o;} getWorldQuaternion(o){return o;} updateWorldMatrix(){} clone(){return new Obj();} traverse(f){f(this);this.children.forEach(c=>c.traverse&&c.traverse(f));} lookAt(){} }
class Mat { constructor(o={}){Object.assign(this,o);this.color={set(){},};this.emissive={set(){}};} }
const geo = class { constructor(...a){this.parameters={};} };
export const Group=Obj, Mesh=class extends Obj{constructor(g,m){super();this.geometry=g;this.material=m;}}, Sprite=class extends Obj{constructor(m){super();this.material=m;}}, Points=Obj, PointLight=class extends Obj{constructor(){super();this.color={set(){}};this.intensity=0;}};
export const BoxGeometry=geo,CylinderGeometry=geo,SphereGeometry=geo,CircleGeometry=geo,BufferGeometry=class{setAttribute(){} attributes={position:{}}},BufferAttribute=class{};
export const MeshLambertMaterial=Mat,Color=class{constructor(c){this.c=c;} multiplyScalar(){return this;}},MeshStandardMaterial=Mat,MeshBasicMaterial=Mat,SpriteMaterial=Mat,PointsMaterial=Mat,CanvasTexture=class{};
export const Vector3=V3,Quaternion=class{},AdditiveBlending=2;
