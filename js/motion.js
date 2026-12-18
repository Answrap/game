// Phone motion -> screen-space angular velocity (rad/s) + walking bob, used for weapon sway.
const D2R = Math.PI / 180;

export class Motion {
  constructor() {
    this.yawRate = 0; this.pitchRate = 0; this.rollRate = 0; this.bob = 0;
    this.lastEvent = 0; this.accLP = 0;
    this._raw = { yaw: 0, pitch: 0, roll: 0 };
    this._mouse = { yaw: 0, pitch: 0 };
    this.onMotion = this.onMotion.bind(this);
    addEventListener('devicemotion', this.onMotion);
    // desktop fallback: mouse movement acts like turning the phone
    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || performance.now() - this.lastEvent < 1000) return;
      this._mouse.yaw += -e.movementX * 0.02; this._mouse.pitch += -e.movementY * 0.02;
    });
  }

  // iOS asks for permission; must run inside a tap handler
  async request() {
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') await DeviceMotionEvent.requestPermission();
    } catch (_) {}
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') await DeviceOrientationEvent.requestPermission();
    } catch (_) {}
  }

  screenAngle() {
    const a = (screen.orientation && typeof screen.orientation.angle === 'number') ? screen.orientation.angle : (window.orientation || 0);
    return a * D2R;
  }

  onMotion(e) {
    const r = e.rotationRate;
    if (r && (r.alpha !== null || r.beta !== null)) {
      this.lastEvent = performance.now();
      const b = (r.beta || 0) * D2R, gm = (r.gamma || 0) * D2R, al = (r.alpha || 0) * D2R;
      const th = this.screenAngle(), c = Math.cos(th), s = Math.sin(th);
      // rotate device-frame rates into screen frame
      const wx = c * b - s * gm; // around screen x (pitch)
      const wy = s * b + c * gm; // around screen y (yaw)
      this._raw.pitch = wx; this._raw.yaw = wy; this._raw.roll = al;
    }
    const a = e.acceleration;
    if (a && a.x !== null) {
      const mag = Math.hypot(a.x || 0, a.y || 0, a.z || 0);
      this.accLP += (mag - this.accLP) * 0.1;
    }
  }

  update(dt) {
    const k = Math.min(1, dt * 18);
    let yaw = this._raw.yaw, pitch = this._raw.pitch, roll = this._raw.roll;
    if (performance.now() - this.lastEvent > 1000) {
      yaw = this._mouse.yaw; pitch = this._mouse.pitch; roll = 0;
      this._mouse.yaw *= Math.exp(-dt * 12); this._mouse.pitch *= Math.exp(-dt * 12);
    }
    this.yawRate += (yaw - this.yawRate) * k;
    this.pitchRate += (pitch - this.pitchRate) * k;
    this.rollRate += (roll - this.rollRate) * k;
    this.bob += (Math.min(1, Math.max(0, (this.accLP - 0.25) / 1.5)) - this.bob) * Math.min(1, dt * 3);
  }
}
