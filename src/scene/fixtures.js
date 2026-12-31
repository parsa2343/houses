/** The toilet in use, seen from where you stand: lid up, a stream, a flush, lid down. */

import * as THREE from 'three';

const POUR = 3.6;
const FLUSH = 2.4;
const LIFT = 0.45;
const ease = (k) => { const c = Math.max(0, Math.min(1, k)); return c * c * (3 - 2 * c); };

export class ToiletVisit {
  /** `find` returns the toilet's object, which may be rebuilt meanwhile; `eye` is the camera. */
  constructor(scene, id, find, eye) {
    Object.assign(this, { scene, id, find, t: 0, sounds: [] });
    const obj = find();
    obj.updateMatrixWorld(true);
    const bowl = new THREE.Box3().setFromBufferAttribute(obj.getObjectByName('water').geometry.attributes.position);
    this.end = obj.localToWorld(bowl.getCenter(new THREE.Vector3()));
    const away = new THREE.Vector3(eye.x - this.end.x, 0, eye.z - this.end.z);
    const gap = away.length();
    this.stand = new THREE.Vector2(eye.x, eye.z);
    this.start = this.end.clone().addScaledVector(away.normalize(), Math.max(0.3, gap - 0.16)).setY(0.86);
    this.path = new THREE.QuadraticBezierCurve3(this.start, this.start.clone().lerp(this.end, 0.55).setY(0.98), this.end);
    const liquid = new THREE.MeshStandardMaterial({ color: 0xf0d469, roughness: 0.1, transparent: true, opacity: 0.72 });
    this.stream = new THREE.Mesh(new THREE.TubeGeometry(this.path, 28, 0.0035, 6), liquid);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 1, 28).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, transparent: true, opacity: 0.5, depthWrite: false }));
    this.ring.position.copy(this.end).y += 0.003;
    this.stream.visible = this.ring.visible = false;
    scene.add(this.stream, this.ring);
  }

  /** Moves everything on by dt. Returns false once the lid is down again. */
  step(dt, eye) {
    const before = this.t;
    this.t += dt;
    const obj = this.find();
    // Walking off cuts it short, and still flushes
    const pourEnd = LIFT + POUR;
    if (this.t < pourEnd && (!obj || Math.hypot(eye.x - this.stand.x, eye.z - this.stand.y) > 0.45)) { this.hush(); this.t = pourEnd; }
    const { t } = this;
    const pour = t - LIFT;
    const passed = (at) => before < at && t >= at;

    const lid = obj?.getObjectByName('lid');
    if (lid) {
      if (!lid.geometry.boundingBox) lid.geometry.computeBoundingBox();
      const { min } = lid.geometry.boundingBox;
      const up = ease(t / LIFT) * ease((pourEnd + FLUSH - t) / LIFT);
      const turn = new THREE.Matrix4().makeRotationX(-1.62 * up);
      lid.position.set(0, min.y, min.z).sub(new THREE.Vector3(0, min.y, min.z).applyMatrix4(turn));
      lid.rotation.x = -1.62 * up;
    }

    this.stream.visible = pour > 0 && pour < POUR;
    this.ring.visible = pour > 0.2 && t < pourEnd + FLUSH - 0.7;
    if (this.stream.visible) {
      const all = this.stream.geometry.index.count;
      const from = Math.floor((ease((pour - POUR + 0.3) / 0.3) * all) / 36) * 36;
      const to = Math.floor((Math.min(1, pour / 0.25) * all) / 36) * 36;
      this.stream.geometry.setDrawRange(from, Math.max(0, to - from));
      this.stream.position.set(Math.sin(t * 31) * 0.0012, 0, Math.cos(t * 27) * 0.0012);
    }
    const flushing = t >= pourEnd;
    const beat = flushing ? 1 - ((t - pourEnd) * 1.4) % 1 : (t * 2.6) % 1;
    this.ring.scale.setScalar((flushing ? 0.09 : 0.045) * beat + 0.008);
    this.ring.material.opacity = 0.5 * (flushing ? beat : 1 - beat);

    if (passed(LIFT)) this.noise(POUR, (f, g, ctx, now) => {
      f.type = 'bandpass'; f.Q.value = 1.6;
      for (let i = 0; i <= POUR * 12; i++) f.frequency.linearRampToValueAtTime(900 + Math.random() * 700, now + i / 12);
      g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(0.09, now + 0.3);
      g.gain.setValueAtTime(0.09, now + POUR - 0.5); g.gain.linearRampToValueAtTime(0.0001, now + POUR);
    });
    if (passed(pourEnd)) this.noise(FLUSH, (f, g, ctx, now) => {
      f.type = 'lowpass'; f.frequency.setValueAtTime(700, now); f.frequency.linearRampToValueAtTime(2400, now + 0.5); f.frequency.exponentialRampToValueAtTime(220, now + FLUSH);
      g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(0.2, now + 0.25); g.gain.exponentialRampToValueAtTime(0.0005, now + FLUSH);
    });
    return t < pourEnd + FLUSH;
  }

  noise(seconds, shape) {
    const ctx = this.audio;
    if (!ctx) return;
    try {
      const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
      const d = buffer.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const [src, filter, gain] = [ctx.createBufferSource(), ctx.createBiquadFilter(), ctx.createGain()];
      src.buffer = buffer;
      shape(filter, gain, ctx, ctx.currentTime);
      src.connect(filter).connect(gain).connect(ctx.destination);
      src.start();
      this.sounds.push(src);
    } catch { /* silent where sound is blocked */ }
  }

  hush() { for (const s of this.sounds.splice(0)) try { s.stop(); } catch { /* already over */ } }

  close() {
    this.hush();
    const lid = this.find()?.getObjectByName('lid');
    if (lid) { lid.position.set(0, 0, 0); lid.rotation.x = 0; }
    for (const m of [this.stream, this.ring]) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
  }
}
