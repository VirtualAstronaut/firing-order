'use strict';

(() => {
  const SEG_LEN = 10;          // metres per road segment
  const NUM_SEGS = 280;        // 2,800 m closed mountain-to-coast loop
  const TRACK_LEN = NUM_SEGS * SEG_LEN;
  const ROAD_HALF = 7.2;       // 14.4 m wide asphalt (plenty of room to weave / hug walls)
  const DRAW_SEGS = 135;       // ~1.35 km draw distance
  const CAM_HEIGHT_CHASE = 2.05;
  const CAM_HEIGHT_CABIN = 1.18;

  const smoothstep = (t) => {
    const x = Math.max(0, Math.min(1, t));
    return x * x * (3 - 2 * x);
  };

  function buildTrack() {
    const segs = [];
    for (let i = 0; i < NUM_SEGS; i++) {
      const s = i * SEG_LEN;
      let curve = 0;     // rad per 10m segment
      let grade = 0;     // rise / run
      let tunnel = 0;
      let underpass = 0;
      let wallL = 0;     // 0..1 proximity/height of wall on left
      let wallR = 0;     // 0..1 proximity/height of wall on right
      let zone = 'Valley Straight';
      let coastal = 0;

      if (s < 400) {
        zone = 'Valley Straight';
        curve = 0;
        grade = 0;
      } else if (s < 960) {
        zone = 'Switchback Climb';
        const u = (s - 400) / 560;
        grade = 0.088 * Math.sin(u * Math.PI);
        curve = 0.048 * Math.sin(u * Math.PI * 3.0);
        wallL = 0.45 * smoothstep(u * 2.5);
      } else if (s < 1360) {
        zone = 'Granite Tunnel';
        const u = (s - 960) / 400;
        grade = 0.015 * Math.cos(u * Math.PI);
        curve = 0.018 * Math.sin(u * Math.PI * 1.5);
        tunnel = smoothstep(u / 0.08) * smoothstep((1 - u) / 0.08);
        wallL = 0.8;
        wallR = 0.8;
      } else if (s < 1900) {
        zone = 'Canyon Descent';
        const u = (s - 1360) / 540;
        grade = -0.095 * Math.sin(u * Math.PI);
        curve = -0.044 * Math.sin(u * Math.PI * 2.4);
        wallL = 0.92 * smoothstep(u * 3.0) * smoothstep((1 - u) * 3.0);
        wallR = 0.15;
      } else if (s < 2340) {
        const u = (s - 1900) / 440;
        coastal = smoothstep(u * 3.0) * smoothstep((1 - u) * 2.5);
        curve = 0.036 * Math.sin(u * Math.PI * 2.0);
        grade = -0.012 * Math.sin(u * Math.PI * 2.0);
        if (s >= 2080 && s <= 2170) {
          zone = 'Coastal Underpass';
          const tu = (s - 2080) / 90;
          underpass = smoothstep(tu / 0.18) * smoothstep((1 - tu) / 0.18);
          tunnel = Math.max(tunnel, underpass * 0.88);
          wallL = 0.75;
          wallR = 0.75;
        } else {
          zone = 'Coastal Sweepers';
          wallR = 0.22;
        }
      } else {
        zone = 'Final Straight';
        const u = (s - 2340) / 460;
        curve = -0.008 * Math.sin(u * Math.PI);
        grade = 0;
      }

      // Deterministic props per segment
      const trees = [];
      const h1 = Math.sin(i * 12.9898) * 43758.5453;
      const r1 = h1 - Math.floor(h1);
      const h2 = Math.sin(i * 78.233) * 43758.5453;
      const r2 = h2 - Math.floor(h2);

      if (tunnel < 0.25) {
        if (wallL < 0.55 && r1 > 0.36) {
          trees.push({ side: -1, offset: ROAD_HALF + 3.8 + r2 * 9.5, scale: 0.75 + r1 * 0.85, kind: coastal > 0.4 ? 'palm' : 'pine' });
        }
        if (coastal < 0.5 && wallR < 0.55 && r2 > 0.34) {
          trees.push({ side: 1, offset: ROAD_HALF + 3.8 + r1 * 9.5, scale: 0.72 + r2 * 0.9, kind: 'pine' });
        }
      }

      const chevron = Math.abs(curve) > 0.032 && i % 4 === 0 ? (curve > 0 ? -1 : 1) : 0;
      const lamp = (tunnel > 0.25 && i % 3 === 0) || (tunnel <= 0.25 && i % 8 === 0);
      const gantry = i === 0;
      const portalStart = i === 96 || i === 208;
      const portalEnd = i === 135 || i === 216;

      segs.push({
        i, s, curve, grade, tunnel, underpass, wallL, wallR, zone, coastal,
        trees, chevron, lamp, gantry, portalStart, portalEnd,
        x: 0, y: 0, z: 0, heading: 0,
      });
    }

    // Integrate elevation so loop closes cleanly at y = 0
    let y = 0;
    for (let i = 0; i < NUM_SEGS; i++) {
      segs[i].y = y;
      y += segs[i].grade * SEG_LEN;
    }
    const yErr = y / NUM_SEGS;
    y = 0;
    for (let i = 0; i < NUM_SEGS; i++) {
      segs[i].y = y;
      segs[i].grade -= yErr / SEG_LEN;
      y += segs[i].grade * SEG_LEN;
    }

    // Build closed 2D minimap shape from curvature (normalized softly so the loop closes)
    let mx = 0, mz = 0, ang = 0;
    const pts = [];
    for (let i = 0; i < NUM_SEGS; i++) {
      pts.push([mx, mz]);
      ang += segs[i].curve * 1.45;
      mx += Math.sin(ang) * SEG_LEN;
      mz += Math.cos(ang) * SEG_LEN;
    }
    // Smoothly blend endpoints so radar loop visually closes seamlessly
    const ex = pts[NUM_SEGS - 1][0] - pts[0][0];
    const ez = pts[NUM_SEGS - 1][1] - pts[0][1];
    for (let i = 0; i < NUM_SEGS; i++) {
      const t = i / (NUM_SEGS - 1);
      segs[i].mx = pts[i][0] - ex * t;
      segs[i].mz = pts[i][1] - ez * t;
    }

    return segs;
  }

  class CruiseWorld {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.segs = buildTrack();

      // Vehicle world position
      this.trackPos = 60;         // metres along track (start straight)
      this.laneX = 0;             // -1 (left shoulder) .. +1 (right shoulder)
      this.steer = 0;             // smoothed steering input -1..1
      this.speed = 0;             // m/s (forward from engine, negative in reverse)
      this.reverse = false;
      this.reverseSpeed = 0;
      this.roll = 0;
      this.pitch = 0;
      this.lastCamMode = 0;       // 0 = Chase, 1 = Cabin, 2 = Flyby
      this.camMode = 0;

      // Roadside flyby camera anchor
      this.flybyPos = 185;
      this.flybySide = 1;         // +1 right shoulder, -1 left shoulder
      this.flybyDist = 12;
      this.flybyPan = 0;

      // Particle pool for tire smoke / exhaust pop sparks
      this.smoke = [];
      this.flame = 0;
      this.lastTime = performance.now();
      this.lastZone = 'Valley Straight';
      this.wallMix = 0;
      this.tunnelMix = 0;
      this.grade = 0;
      this.offTrack = false;
    }

    getSeg(pos) {
      let idx = Math.floor(pos / SEG_LEN) % NUM_SEGS;
      if (idx < 0) idx += NUM_SEGS;
      return this.segs[idx];
    }

    getInterp(pos) {
      const norm = ((pos % TRACK_LEN) + TRACK_LEN) % TRACK_LEN;
      const fIdx = norm / SEG_LEN;
      const i0 = Math.floor(fIdx) % NUM_SEGS;
      const i1 = (i0 + 1) % NUM_SEGS;
      const t = fIdx - Math.floor(fIdx);
      const a = this.segs[i0];
      const b = this.segs[i1];
      return {
        seg: a,
        curve: a.curve + (b.curve - a.curve) * t,
        grade: a.grade + (b.grade - a.grade) * t,
        y: a.y + (b.y - a.y) * t,
        tunnel: a.tunnel + (b.tunnel - a.tunnel) * t,
        underpass: a.underpass + (b.underpass - a.underpass) * t,
        wallL: a.wallL + (b.wallL - a.wallL) * t,
        wallR: a.wallR + (b.wallR - a.wallR) * t,
        coastal: a.coastal + (b.coastal - a.coastal) * t,
        zone: a.zone,
        t,
      };
    }

    setCameraMode(mode) {
      this.camMode = ((mode % 3) + 3) % 3;
      if (this.camMode === 2 && this.lastCamMode !== 2) {
        this.flybyPos = this.trackPos + Math.max(48, Math.abs(this.speed) * 2.4);
        this.flybySide = this.laneX > 0.15 ? -1 : 1;
      }
      this.lastCamMode = this.camMode;
    }

    reset() {
      this.trackPos = 60;
      this.laneX = 0;
      this.steer = 0;
      this.reverse = false;
      this.reverseSpeed = 0;
      this.smoke.length = 0;
    }

    step(dt, input, telem) {
      const clampedDt = Math.min(0.05, Math.max(0.001, dt));
      const kmh = telem ? telem[7] : 0;
      const g = telem ? telem[11] : 0;
      const slip = telem ? telem[10] : 0;
      const limiter = telem ? telem[14] > 0.5 : false;
      const throttle = telem ? telem[1] : 0;
      const brake = telem ? telem[3] : 0;
      const rpm = telem ? telem[0] : 0;
      const running = telem ? telem[13] > 0.5 : false;

      // Reverse handling when stopped and holding brake/reverse in Cruise mode
      if (running && input.brakeHeld && kmh < 1.2 && !input.gasHeld) {
        this.reverse = true;
      } else if (input.gasHeld || kmh > 2.0 || !running) {
        this.reverse = false;
      }
      if (this.reverse) {
        this.reverseSpeed = Math.min(6.8, this.reverseSpeed + clampedDt * 5.2);
        this.speed = -this.reverseSpeed;
      } else {
        this.reverseSpeed = Math.max(0, this.reverseSpeed - clampedDt * 12.0);
        this.speed = kmh / 3.6;
      }

      // Smooth steering input
      const steerRate = input.steer !== 0 ? 7.5 : 8.5;
      this.steer += (input.steer - this.steer) * Math.min(1, clampedDt * steerRate);

      const cur = this.getInterp(this.trackPos);
      // Natural lateral drift from cornering + player steering authority
      const speedFactor = Math.min(1, Math.abs(this.speed) / 9.0);
      const steerSign = this.speed >= -0.2 ? 1 : -1;
      const cornerPush = cur.curve * Math.abs(this.speed) * this.speed * 0.011;
      this.laneX += (this.steer * steerSign * (1.28 + speedFactor * 0.72) * speedFactor - cornerPush) * clampedDt;

      // Soft guardrail / rumble shoulder bounce at edges
      this.offTrack = Math.abs(this.laneX) > 0.86;
      if (this.laneX > 1.04) { this.laneX = 1.04; this.steer = Math.min(0, this.steer); }
      if (this.laneX < -1.04) { this.laneX = -1.04; this.steer = Math.max(0, this.steer); }

      // Advance along track loop
      this.trackPos = ((this.trackPos + this.speed * clampedDt) % TRACK_LEN + TRACK_LEN) % TRACK_LEN;

      // Re-sample world acoustics after moving
      const info = this.getInterp(this.trackPos);
      this.grade = info.grade;
      this.tunnelMix = info.tunnel;
      this.lastZone = info.zone;

      // Wall reflections increase as you hug the rock cliff or tunnel side walls
      const leftHug = Math.max(0, (-this.laneX + 0.1) * 0.9);
      const rightHug = Math.max(0, (this.laneX + 0.1) * 0.9);
      const baseWall = Math.max(info.wallL * leftHug, info.wallR * rightHug, info.tunnel * 0.65);
      this.wallMix = Math.max(0, Math.min(1, baseWall));

      // Car body dynamics
      const wantRoll = this.steer * speedFactor * 0.09 - cornerPush * 0.04;
      const wantPitch = Math.max(-0.08, Math.min(0.08, -g * 0.032));
      this.roll += (wantRoll - this.roll) * Math.min(1, clampedDt * 9);
      this.pitch += (wantPitch - this.pitch) * Math.min(1, clampedDt * 8);

      // Overrun / limiter exhaust flame cue
      if (limiter || (running && rpm > 4200 && throttle < 0.08 && Math.random() < 0.14)) {
        this.flame = Math.min(1, this.flame + 0.55);
      } else {
        this.flame = Math.max(0, this.flame - clampedDt * 6.5);
      }

      // Tire smoke puffs on wheelspin / hard braking / rumble strip
      if ((Math.abs(slip) > 0.28 || (brake > 0.5 && kmh > 35) || this.offTrack) && Math.abs(this.speed) > 4) {
        if (this.smoke.length < 36) {
          this.smoke.push({
            x: (Math.random() - 0.5) * 1.4,
            y: 0,
            life: 1,
            size: 10 + Math.random() * 14,
            vx: (Math.random() - 0.5) * 18,
            vy: -16 - Math.random() * 20,
          });
        }
      }
      for (let i = this.smoke.length - 1; i >= 0; i--) {
        const p = this.smoke[i];
        p.life -= clampedDt * 2.2;
        p.x += p.vx * clampedDt;
        p.y += p.vy * clampedDt;
        p.size += clampedDt * 28;
        if (p.life <= 0) this.smoke.splice(i, 1);
      }

      // Roadside Flyby camera tracking & Doppler parameters
      if (this.camMode === 2) {
        let rel = this.flybyPos - this.trackPos;
        if (rel < -TRACK_LEN / 2) rel += TRACK_LEN;
        if (rel > TRACK_LEN / 2) rel -= TRACK_LEN;
        // Once the car is well past the camera, jump camera ahead down the road
        if (rel < -58 || rel > 190) {
          this.flybyPos = (this.trackPos + Math.max(70, Math.min(150, Math.abs(this.speed) * 2.8 + 45))) % TRACK_LEN;
          this.flybySide = -this.flybySide;
          rel = this.flybyPos - this.trackPos;
          if (rel < -TRACK_LEN / 2) rel += TRACK_LEN;
        }
        const latOffset = this.flybySide * (ROAD_HALF + 3.2) - this.laneX * (ROAD_HALF * 0.82);
        this.flybyDist = Math.max(3.2, Math.hypot(rel, latOffset));
        // Smooth stereo pan sweeping from one side to the other as the car crosses z = 0
        this.flybyPan = Math.max(-0.85, Math.min(0.85, -rel / (this.flybyDist + 4.0) * (this.flybySide > 0 ? 1 : -1)));
        this.flybyRel = rel;
        this.flybyLat = latOffset;
      }

      return {
        grade: this.grade,
        tunnel: this.tunnelMix,
        wall: this.wallMix,
        zone: this.lastZone,
        flybyActive: this.camMode === 2,
        flybyDist: this.flybyDist,
        flybyPan: this.flybyPan,
        reverse: this.reverse,
        reverseKmh: this.reverse ? Math.abs(this.speed * 3.6) : 0,
      };
    }

    draw(telem) {
      const canvas = this.canvas;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(320, Math.floor(rect.width * dpr));
      const h = Math.max(200, Math.floor(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = this.ctx;
      ctx.save();
      ctx.clearRect(0, 0, w, h);

      const info = this.getInterp(this.trackPos);
      const kmh = telem ? telem[7] : 0;
      const brake = telem ? telem[3] : 0;
      const rpm = telem ? telem[0] : 0;
      const slip = telem ? telem[10] : 0;
      const running = telem ? telem[13] > 0.5 : false;

      if (this.camMode === 2) {
        this.drawFlybyScene(ctx, w, h, dpr, info, kmh, brake, slip, running);
      } else {
        this.drawRoadScene(ctx, w, h, dpr, info, kmh, brake, rpm, slip, running);
      }

      this.drawMinimap(ctx, w, h, dpr);
      ctx.restore();
    }

    drawSky(ctx, w, h, horizonY, tunnelDark, coastal) {
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY + 12);
      const d = tunnelDark * 0.72;
      const mix = (a, b) => Math.round(a * (1 - d) + b * d);
      skyGrad.addColorStop(0, `rgb(${mix(12, 8)}, ${mix(20, 10)}, ${mix(34, 14)})`);
      skyGrad.addColorStop(0.55, `rgb(${mix(28, 14)}, ${mix(46, 17)}, ${mix(66, 22)})`);
      skyGrad.addColorStop(0.86, `rgb(${mix(72 + Math.round(coastal * 12), 18)}, ${mix(86 + Math.round(coastal * 16), 21)}, ${mix(96 + Math.round(coastal * 18), 26)})`);
      skyGrad.addColorStop(1, `rgb(${mix(154, 24)}, ${mix(126, 24)}, ${mix(98, 28)})`);
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, Math.max(0, horizonY + 4));

      // Subtle low warm sun glow on horizon
      if (tunnelDark < 0.75) {
        const sunX = w * 0.72 - this.trackPos * 0.04 % (w * 0.4);
        const sunGrad = ctx.createRadialGradient(sunX, horizonY - h * 0.05, 2, sunX, horizonY - h * 0.05, h * 0.34);
        sunGrad.addColorStop(0, `rgba(255, 214, 152, ${(1 - tunnelDark) * 0.38})`);
        sunGrad.addColorStop(0.35, `rgba(245, 166, 82, ${(1 - tunnelDark) * 0.14})`);
        sunGrad.addColorStop(1, 'rgba(245, 166, 82, 0)');
        ctx.fillStyle = sunGrad;
        ctx.fillRect(0, 0, w, horizonY + 40);
      }

      // Layered mountain silhouettes
      const drawRidge = (color, amp, freq, phase, baseDrop) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, horizonY + 8);
        const steps = 42;
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const x = u * w;
          const n = Math.sin(u * freq + phase) * 0.55 + Math.sin(u * freq * 2.13 + phase * 1.7) * 0.3 + Math.cos(u * freq * 0.57 + phase * 0.6) * 0.25;
          const y = horizonY + baseDrop - (n * 0.5 + 0.5) * amp;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, horizonY + 12);
        ctx.closePath();
        ctx.fill();
      };
      const shift = this.trackPos * 0.0022;
      drawRidge(tunnelDark > 0.6 ? '#121519' : '#24303e', h * 0.13, 5.2, shift * 0.6, 2);
      drawRidge(tunnelDark > 0.6 ? '#0d1014' : '#18212b', h * 0.085, 7.6, shift * 1.3 + 1.9, 6);

      // Ground / valley / coastal ocean fill beneath horizon
      const gGrad = ctx.createLinearGradient(0, horizonY, 0, h);
      if (coastal > 0.35 && tunnelDark < 0.5) {
        gGrad.addColorStop(0, '#1e394e');
        gGrad.addColorStop(0.3, '#17272e');
        gGrad.addColorStop(1, '#12171b');
      } else {
        gGrad.addColorStop(0, tunnelDark > 0.5 ? '#101316' : '#1d2922');
        gGrad.addColorStop(0.35, tunnelDark > 0.5 ? '#0d1013' : '#152019');
        gGrad.addColorStop(1, '#0e1215');
      }
      ctx.fillStyle = gGrad;
      ctx.fillRect(0, horizonY, w, h - horizonY);
    }

    drawRoadScene(ctx, w, h, dpr, info, kmh, brake, rpm, slip, running) {
      const fovBoost = Math.min(0.14, Math.max(0, (kmh - 60) / 1400));
      const focal = (this.camMode === 1 ? 0.86 : 0.78 - fovBoost) * w;
      const camH = this.camMode === 1 ? CAM_HEIGHT_CABIN : CAM_HEIGHT_CHASE;
      const horizonY = h * (0.43 + info.grade * 0.52 + this.pitch * 0.45);
      const baseSeg = Math.floor(this.trackPos / SEG_LEN) % NUM_SEGS;
      const baseOffset = (this.trackPos % SEG_LEN);
      const camX = this.laneX * (ROAD_HALF * 0.86);
      const camY = info.y + camH;

      this.drawSky(ctx, w, h, horizonY, info.tunnel, info.coastal);

      // Project visible road segments forward
      const projected = [];
      let cx = 0;
      let dx = 0;
      let maxY = h;
      const camTilt = this.roll * w * 0.14;

      for (let n = 0; n < DRAW_SEGS; n++) {
        const seg = this.segs[(baseSeg + n) % NUM_SEGS];
        const z = (n * SEG_LEN - baseOffset) + (this.camMode === 1 ? 2.2 : 5.8);
        if (z <= 1.2) continue;

        const xRel = cx - camX;
        const yRel = seg.y - camY;
        const scale = focal / z;
        const sx = w * 0.5 + xRel * scale + camTilt * (1 - Math.min(1, z / 300));
        const sy = horizonY - yRel * scale;
        const rw = ROAD_HALF * scale;

        projected.push({ seg, z, sx, sy, rw, scale, n });
        cx += dx;
        dx += seg.curve * SEG_LEN * 0.19;
      }

      // Draw far-to-near for proper occlusion
      for (let k = projected.length - 1; k >= 1; k--) {
        const p1 = projected[k];
        const p0 = projected[k - 1];
        if (p0.sy <= p1.sy && p1.seg.tunnel < 0.1) continue;

        const s = p0.seg;
        const fog = Math.min(1, p0.z / (DRAW_SEGS * SEG_LEN));
        const stripe = Math.floor(s.i / 2) % 2 === 0;

        // Road shoulder / terrain band
        if (p0.sy > p1.sy) {
          const grassCol = s.tunnel > 0.35
            ? '#131619'
            : (s.coastal > 0.45 ? (stripe ? '#1d313d' : '#182934') : (stripe ? '#1a271f' : '#16221b'));
          ctx.fillStyle = grassCol;
          ctx.fillRect(0, p1.sy, w, p0.sy - p1.sy + 1);
        }

        // Left cliff wall / canyon rock
        if (s.wallL > 0.2 && s.tunnel < 0.4) {
          const wh0 = p0.rw * (0.45 + s.wallL * 1.4);
          const wh1 = p1.rw * (0.45 + s.wallL * 1.4);
          ctx.fillStyle = stripe ? '#403833' : '#352f2b';
          ctx.beginPath();
          ctx.moveTo(p0.sx - p0.rw * 1.15, p0.sy);
          ctx.lineTo(p0.sx - p0.rw * 1.15, p0.sy - wh0);
          ctx.lineTo(p1.sx - p1.rw * 1.15, p1.sy - wh1);
          ctx.lineTo(p1.sx - p1.rw * 1.15, p1.sy);
          ctx.closePath();
          ctx.fill();
        }

        // Asphalt surface
        const asphalt = s.tunnel > 0.25
          ? (stripe ? '#22262b' : '#1d2126')
          : (stripe ? '#282d33' : '#23282e');
        this.quad(ctx, p0.sx - p0.rw, p0.sy, p0.sx + p0.rw, p0.sy, p1.sx + p1.rw, p1.sy, p1.sx - p1.rw, p1.sy, asphalt);

        // Rumble curbs
        const curbCol = stripe ? '#c63b3b' : '#d5dce2';
        this.quad(ctx, p0.sx - p0.rw * 1.07, p0.sy, p0.sx - p0.rw * 0.99, p0.sy, p1.sx - p1.rw * 0.99, p1.sy, p1.sx - p1.rw * 1.07, p1.sy, curbCol);
        this.quad(ctx, p0.sx + p0.rw * 0.99, p0.sy, p0.sx + p0.rw * 1.07, p0.sy, p1.sx + p1.rw * 1.07, p1.sy, p1.sx + p1.rw * 0.99, p1.sy, curbCol);

        // Lane dashes
        if (stripe) {
          this.quad(ctx, p0.sx - p0.rw * 0.028, p0.sy, p0.sx + p0.rw * 0.028, p0.sy, p1.sx + p1.rw * 0.028, p1.sy, p1.sx - p1.rw * 0.028, p1.sy, '#d9e0e6');
        }

        // Tunnel warm sodium floor reflection
        if (s.tunnel > 0.3 && s.i % 3 === 0) {
          const glow = Math.max(0.08, (1 - fog) * 0.22);
          ctx.fillStyle = `rgba(255, 188, 92, ${glow})`;
          this.quad(ctx, p0.sx - p0.rw * 0.85, p0.sy, p0.sx + p0.rw * 0.85, p0.sy, p1.sx + p1.rw * 0.85, p1.sy, p1.sx - p1.rw * 0.85, p1.sy, `rgba(255, 188, 92, ${glow})`);
        }

        // Tunnel walls & concrete roof arch
        if (s.tunnel > 0.18) {
          const th0 = p0.rw * (s.underpass > 0.2 ? 0.92 : 1.08);
          const th1 = p1.rw * (s.underpass > 0.2 ? 0.92 : 1.08);
          const wallCol = s.i % 2 === 0 ? '#2b2f35' : '#23272d';
          const ceilCol = s.i % 3 === 0 ? '#1b1f24' : '#14171b';
          // Left wall
          this.quad(ctx, p0.sx - p0.rw * 1.16, p0.sy, p0.sx - p0.rw * 1.06, p0.sy, p1.sx - p1.rw * 1.06, p1.sy, p1.sx - p1.rw * 1.16, p1.sy, wallCol);
          this.quad(ctx, p0.sx - p0.rw * 1.16, p0.sy - th0, p0.sx - p0.rw * 1.16, p0.sy, p1.sx - p1.rw * 1.16, p1.sy, p1.sx - p1.rw * 1.16, p1.sy - th1, wallCol);
          // Right wall
          this.quad(ctx, p0.sx + p0.rw * 1.06, p0.sy, p0.sx + p0.rw * 1.16, p0.sy, p1.sx + p1.rw * 1.16, p1.sy, p1.sx + p1.rw * 1.06, p1.sy, wallCol);
          this.quad(ctx, p0.sx + p0.rw * 1.16, p0.sy, p0.sx + p0.rw * 1.16, p0.sy - th0, p1.sx + p1.rw * 1.16, p1.sy - th1, p1.sx + p1.rw * 1.16, p1.sy, wallCol);
          // Ceiling deck
          this.quad(ctx, p0.sx - p0.rw * 1.18, p0.sy - th0, p0.sx + p0.rw * 1.18, p0.sy - th0, p1.sx + p1.rw * 1.18, p1.sy - th1, p1.sx - p1.rw * 1.18, p1.sy - th1, ceilCol);

          // Glowing overhead tunnel light strip
          if (s.lamp) {
            ctx.fillStyle = '#ffd182';
            this.quad(
              ctx,
              p0.sx - p0.rw * 0.22, p0.sy - th0 * 0.96,
              p0.sx + p0.rw * 0.22, p0.sy - th0 * 0.96,
              p1.sx + p1.rw * 0.22, p1.sy - th1 * 0.96,
              p1.sx - p1.rw * 0.22, p1.sy - th1 * 0.96,
              '#ffd280'
            );
          }
        }

        // Tunnel entry / exit rock portal frame
        if (s.portalStart || s.portalEnd) {
          const ph = p0.rw * 1.15;
          ctx.fillStyle = s.underpass > 0.2 ? '#343a42' : '#2d2a28';
          ctx.fillRect(p0.sx - p0.rw * 1.55, p0.sy - ph * 1.32, p0.rw * 3.1, ph * 0.34);
          ctx.fillRect(p0.sx - p0.rw * 1.55, p0.sy - ph, p0.rw * 0.48, ph);
          ctx.fillRect(p0.sx + p0.rw * 1.07, p0.sy - ph, p0.rw * 0.48, ph);
        }

        // Start/finish gantry banner
        if (s.gantry) {
          const gh = p0.rw * 1.18;
          ctx.fillStyle = '#2e353f';
          ctx.fillRect(p0.sx - p0.rw * 1.14, p0.sy - gh, Math.max(2, p0.rw * 0.08), gh);
          ctx.fillRect(p0.sx + p0.rw * 1.06, p0.sy - gh, Math.max(2, p0.rw * 0.08), gh);
          ctx.fillStyle = '#1d6fd6';
          ctx.fillRect(p0.sx - p0.rw * 1.18, p0.sy - gh * 1.06, p0.rw * 2.36, Math.max(4, p0.rw * 0.22));
          if (p0.rw > 48) {
            ctx.fillStyle = '#eaf0f4';
            ctx.font = `700 ${Math.max(8, Math.round(p0.rw * 0.12))}px "JetBrains Mono", monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('FIRING ORDER', p0.sx, p0.sy - gh * 0.95);
          }
        }

        // Roadside curve chevrons
        if (s.chevron !== 0) {
          const chX = p0.sx + s.chevron * p0.rw * 1.24;
          const cw = Math.max(2, p0.rw * 0.11);
          const ch = Math.max(3, p0.rw * 0.15);
          ctx.fillStyle = '#f5a623';
          ctx.fillRect(chX - cw / 2, p0.sy - ch * 1.4, cw, ch);
          ctx.fillStyle = '#101418';
          ctx.fillRect(chX - cw * 0.25, p0.sy - ch * 1.1, cw * 0.5, ch * 0.45);
        }

        // Trees
        for (const tr of s.trees) {
          const tx = p0.sx + tr.side * tr.offset * p0.scale;
          const th = 7.4 * tr.scale * p0.scale;
          const tw = 2.6 * tr.scale * p0.scale;
          if (tw < 1.2) continue;
          ctx.fillStyle = '#2d231a';
          ctx.fillRect(tx - tw * 0.1, p0.sy - th * 0.3, tw * 0.2, th * 0.3);
          ctx.fillStyle = tr.kind === 'palm' ? '#2c5439' : (stripe ? '#1d4431' : '#183a2a');
          ctx.beginPath();
          ctx.moveTo(tx, p0.sy - th);
          ctx.lineTo(tx - tw, p0.sy - th * 0.26);
          ctx.lineTo(tx + tw, p0.sy - th * 0.26);
          ctx.closePath();
          ctx.fill();
        }

        // Subtle atmospheric distance fade
        if (fog > 0.35 && s.tunnel < 0.2) {
          ctx.fillStyle = `rgba(28, 38, 48, ${(fog - 0.35) * 0.32})`;
          ctx.fillRect(0, p1.sy, w, Math.max(0, p0.sy - p1.sy));
        }

        if (p0.sy < maxY) maxY = p0.sy;
      }

      // Draw smoke particles behind car
      this.drawSmoke(ctx, w, h, dpr);

      if (this.camMode === 0) {
        this.drawChaseCar(ctx, w, h, dpr, brake, rpm, slip, running);
      } else {
        this.drawCockpit(ctx, w, h, dpr, info.tunnel, kmh);
      }

      // High-speed subtle wind vignette
      if (kmh > 140) {
        const a = Math.min(0.32, (kmh - 140) / 550);
        const vg = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.28, w * 0.5, h * 0.5, w * 0.65);
        vg.addColorStop(0, 'rgba(0,0,0,0)');
        vg.addColorStop(1, `rgba(0,0,0,${a})`);
        ctx.fillStyle = vg;
        ctx.fillRect(0, 0, w, h);
      }
    }

    drawSmoke(ctx, w, h, dpr) {
      const cx = w * 0.5 + this.steer * 10 * dpr;
      const cy = h * 0.85;
      for (const p of this.smoke) {
        ctx.fillStyle = `rgba(215, 224, 232, ${p.life * 0.26})`;
        ctx.beginPath();
        ctx.arc(cx + p.x * 26 * dpr, cy + p.y * dpr, p.size * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawChaseCar(ctx, w, h, dpr, brake, _rpm, _slip, running) {
      ctx.save();
      const vib = running ? (Math.random() - 0.5) * 1.1 * dpr : 0;
      ctx.translate(w * 0.5 + this.steer * 12 * dpr, h * 0.815 + this.pitch * 90 * dpr + vib);
      ctx.rotate(this.roll * 0.45);
      const s = Math.min(w / 960, 1.15) * (dpr * 0.96);
      ctx.scale(s, s);

      // Ground contact shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.beginPath();
      ctx.ellipse(0, 44, 118, 18, 0, 0, Math.PI * 2);
      ctx.fill();

      // Rear tyres
      ctx.fillStyle = '#0e1013';
      ctx.fillRect(-98, 6, 32, 38);
      ctx.fillRect(66, 6, 32, 38);

      // Rear diffuser
      ctx.fillStyle = '#161a1f';
      ctx.beginPath();
      ctx.moveTo(-78, 32);
      ctx.lineTo(78, 32);
      ctx.lineTo(72, 12);
      ctx.lineTo(-72, 12);
      ctx.closePath();
      ctx.fill();

      // Exhaust tips
      ctx.fillStyle = '#707b87';
      ctx.beginPath();
      ctx.arc(-36, 26, 7.5, 0, Math.PI * 2);
      ctx.arc(36, 26, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0a0c0e';
      ctx.beginPath();
      ctx.arc(-36, 26, 5, 0, Math.PI * 2);
      ctx.arc(36, 26, 5, 0, Math.PI * 2);
      ctx.fill();

      // Overrun / limiter exhaust backfire flames
      if (this.flame > 0.08) {
        for (const tx of [-36, 36]) {
          const r = (9 + Math.random() * 14) * this.flame;
          const fg = ctx.createRadialGradient(tx, 26, 1, tx, 26, r);
          fg.addColorStop(0, 'rgba(255, 245, 200, 0.95)');
          fg.addColorStop(0.4, 'rgba(255, 136, 32, 0.85)');
          fg.addColorStop(1, 'rgba(255, 64, 16, 0)');
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.arc(tx, 26, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Lower chassis body
      const bodyGrad = ctx.createLinearGradient(0, -34, 0, 26);
      bodyGrad.addColorStop(0, '#cfd8e0');
      bodyGrad.addColorStop(0.4, '#8d99a6');
      bodyGrad.addColorStop(1, '#3b434d');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.moveTo(-98, 16);
      ctx.lineTo(-92, -16);
      ctx.lineTo(-56, -24);
      ctx.lineTo(56, -24);
      ctx.lineTo(92, -16);
      ctx.lineTo(98, 16);
      ctx.closePath();
      ctx.fill();

      // Rear glasshouse / cabin
      ctx.fillStyle = '#18222c';
      ctx.beginPath();
      ctx.moveTo(-58, -24);
      ctx.lineTo(-42, -52);
      ctx.lineTo(42, -52);
      ctx.lineTo(58, -24);
      ctx.closePath();
      ctx.fill();

      // Subtle sky reflection across rear glass
      ctx.fillStyle = 'rgba(180, 210, 240, 0.16)';
      ctx.beginPath();
      ctx.moveTo(-38, -48);
      ctx.lineTo(14, -48);
      ctx.lineTo(2, -26);
      ctx.lineTo(-50, -26);
      ctx.closePath();
      ctx.fill();

      // Rear wing
      ctx.fillStyle = '#14181d';
      ctx.fillRect(-52, -32, 6, 12);
      ctx.fillRect(46, -32, 6, 12);
      ctx.fillRect(-84, -37, 168, 7);

      // Taillights / brake lights
      const bright = brake > 0.08 ? 1.0 : 0.42;
      ctx.fillStyle = brake > 0.08 ? '#ff2c2c' : '#a82222';
      ctx.fillRect(-84, -13, 38, 9);
      ctx.fillRect(46, -13, 38, 9);
      if (brake > 0.08) {
        const bg = ctx.createRadialGradient(0, -8, 10, 0, -8, 110);
        bg.addColorStop(0, `rgba(255, 38, 38, ${bright * 0.34})`);
        bg.addColorStop(1, 'rgba(255, 38, 38, 0)');
        ctx.fillStyle = bg;
        ctx.fillRect(-130, -50, 260, 90);
      }

      ctx.restore();
    }

    drawCockpit(ctx, w, h, dpr, tunnel, kmh) {
      // Hood visible over dashboard
      const hoodGrad = ctx.createLinearGradient(0, h * 0.64, 0, h * 0.80);
      hoodGrad.addColorStop(0, tunnel > 0.3 ? '#3b4048' : '#737f8c');
      hoodGrad.addColorStop(1, '#262d36');
      ctx.fillStyle = hoodGrad;
      ctx.beginPath();
      ctx.moveTo(w * 0.14, h * 0.81);
      ctx.lineTo(w * 0.30, h * 0.66 + this.pitch * 40 * dpr);
      ctx.lineTo(w * 0.70, h * 0.66 + this.pitch * 40 * dpr);
      ctx.lineTo(w * 0.86, h * 0.81);
      ctx.closePath();
      ctx.fill();

      // A-pillars & roof header
      ctx.fillStyle = '#0c0f13';
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(w * 0.12, 0); ctx.lineTo(w * 0.04, h); ctx.lineTo(0, h);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(w, 0); ctx.lineTo(w * 0.88, 0); ctx.lineTo(w * 0.96, h); ctx.lineTo(w, h);
      ctx.closePath(); ctx.fill();
      ctx.fillRect(0, 0, w, h * 0.05);

      // Dashboard cowl
      ctx.fillStyle = '#11151a';
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(0, h * 0.77);
      ctx.quadraticCurveTo(w * 0.5, h * 0.70, w, h * 0.77);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Steering wheel that turns live with steering input
      ctx.save();
      ctx.translate(w * 0.5, h * 0.92);
      ctx.rotate(this.steer * 0.78);
      const r = Math.min(w, h) * 0.22;
      ctx.strokeStyle = '#1c222a';
      ctx.lineWidth = r * 0.14;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      // Red center top stripe
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = r * 0.145;
      ctx.beginPath();
      ctx.arc(0, 0, r, -Math.PI * 0.5 - 0.09, -Math.PI * 0.5 + 0.09);
      ctx.stroke();

      // Spokes
      ctx.strokeStyle = '#252d36';
      ctx.lineWidth = r * 0.12;
      ctx.beginPath();
      ctx.moveTo(-r * 0.88, 0); ctx.lineTo(r * 0.88, 0);
      ctx.moveTo(0, 0); ctx.lineTo(0, r * 0.88);
      ctx.stroke();
      ctx.restore();

      // Subtle tunnel reflection bar on windshield
      if (tunnel > 0.25 && kmh > 10) {
        const py = ((this.trackPos * 10) % h);
        ctx.fillStyle = `rgba(255, 200, 110, ${tunnel * 0.06})`;
        ctx.fillRect(w * 0.1, py, w * 0.8, 12 * dpr);
      }
    }

    drawFlybyScene(ctx, w, h, dpr, info, kmh, brake, _slip, _running) {
      const horizonY = h * 0.48;
      this.drawSky(ctx, w, h, horizonY, info.tunnel, info.coastal);

      // Sweeping trackside asphalt band
      const roadGrad = ctx.createLinearGradient(0, horizonY, 0, h);
      roadGrad.addColorStop(0, '#1d2228');
      roadGrad.addColorStop(1, '#2a3038');
      ctx.fillStyle = roadGrad;
      ctx.beginPath();
      ctx.moveTo(w * 0.05, horizonY + 8);
      ctx.lineTo(w * 0.95, horizonY + 8);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();

      // Perspective dashed center stripe sweeping past
      const dashOff = (this.trackPos * 6) % 120;
      ctx.fillStyle = '#d5dce2';
      for (let x = -120 + dashOff; x < w + 120; x += 120) {
        ctx.fillRect(x, h * 0.68, 46, 5 * dpr);
      }

      // Compute car position on screen based on signed distance to roadside camera
      const rel = this.flybyRel || 0;
      const dist = Math.max(3.5, this.flybyDist || 12);
      const t = Math.max(-1.4, Math.min(1.4, -rel / 55));
      const sx = w * 0.5 + t * w * 0.58 * (this.flybySide > 0 ? 1 : -1);
      const scale = Math.max(0.18, Math.min(1.9, 13.5 / dist)) * (dpr * 0.9);
      const sy = horizonY + h * 0.22 + (1 - Math.min(1, dist / 90)) * h * 0.08;

      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(scale, scale);

      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.beginPath();
      ctx.ellipse(0, 26, 78, 12, 0, 0, Math.PI * 2);
      ctx.fill();

      // Low-slung side profile car
      ctx.fillStyle = '#a2aebc';
      ctx.beginPath();
      ctx.moveTo(-76, 14);
      ctx.lineTo(-70, -6);
      ctx.lineTo(-30, -24);
      ctx.lineTo(22, -24);
      ctx.lineTo(62, -6);
      ctx.lineTo(78, 14);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#18222c';
      ctx.beginPath();
      ctx.moveTo(-36, -6);
      ctx.lineTo(-24, -20);
      ctx.lineTo(18, -20);
      ctx.lineTo(38, -6);
      ctx.closePath();
      ctx.fill();

      // Wheels
      ctx.fillStyle = '#0e1013';
      ctx.beginPath();
      ctx.arc(-44, 16, 14, 0, Math.PI * 2);
      ctx.arc(44, 16, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#8b959f';
      ctx.beginPath();
      ctx.arc(-44, 16, 7, 0, Math.PI * 2);
      ctx.arc(44, 16, 7, 0, Math.PI * 2);
      ctx.fill();

      // Headlight & brake glow
      ctx.fillStyle = '#fff5cf';
      ctx.fillRect(66, -2, 10, 5);
      if (brake > 0.08) {
        ctx.fillStyle = '#ff2c2c';
        ctx.fillRect(-76, -2, 10, 5);
      }

      ctx.restore();
    }

    drawMinimap(ctx, w, _h, dpr) {
      const compact = w < 620 * dpr;
      const size = (compact ? 68 : 98) * dpr;
      const pad = (compact ? 10 : 14) * dpr;
      const x0 = w - size - pad;
      const y0 = pad;

      // Bounding box of loop coordinates
      if (!this.mapBounds) {
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const s of this.segs) {
          if (s.mx < minX) minX = s.mx;
          if (s.mx > maxX) maxX = s.mx;
          if (s.mz < minZ) minZ = s.mz;
          if (s.mz > maxZ) maxZ = s.mz;
        }
        this.mapBounds = { minX, maxX, minZ, maxZ };
      }
      const b = this.mapBounds;
      const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ, 1);
      const inner = size - 18 * dpr;
      const sc = inner / span;
      const ox = x0 + size * 0.5 - ((b.minX + b.maxX) * 0.5) * sc;
      const oz = y0 + size * 0.5 - ((b.minZ + b.maxZ) * 0.5) * sc;

      ctx.fillStyle = 'rgba(12, 14, 17, 0.72)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = dpr;
      ctx.beginPath();
      ctx.roundRect(x0, y0, size, size, 8 * dpr);
      ctx.fill();
      ctx.stroke();

      // Zone-colored track outline
      ctx.lineWidth = 3 * dpr;
      for (let i = 0; i < NUM_SEGS; i++) {
        const s0 = this.segs[i];
        const s1 = this.segs[(i + 1) % NUM_SEGS];
        ctx.strokeStyle = s0.tunnel > 0.3 ? '#f5a623'
          : s0.grade > 0.03 ? '#42d67c'
          : s0.grade < -0.03 ? '#ef6c44'
          : s0.coastal > 0.3 ? '#4da3ff'
          : '#6f7c8a';
        ctx.beginPath();
        ctx.moveTo(ox + s0.mx * sc, oz + s0.mz * sc);
        ctx.lineTo(ox + s1.mx * sc, oz + s1.mz * sc);
        ctx.stroke();
      }

      // Live car dot
      const cs = this.getSeg(this.trackPos);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ox + cs.mx * sc, oz + cs.mz * sc, 4 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1d6fd6';
      ctx.lineWidth = 1.8 * dpr;
      ctx.stroke();
    }

    quad(ctx, x1, y1, x2, y2, x3, y3, x4, y4, fill) {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.lineTo(x3, y3);
      ctx.lineTo(x4, y4);
      ctx.closePath();
      ctx.fill();
    }
  }

  window.CruiseWorld = CruiseWorld;
})();
