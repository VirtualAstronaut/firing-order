'use strict';

(() => {
  const SEG_LEN = 10;          // metres per road segment
  const NUM_SEGS = 280;        // 2,800 m closed mountain-to-coast loop
  const TRACK_LEN = NUM_SEGS * SEG_LEN;
  const ROAD_HALF = 7.4;       // 14.8 m wide asphalt
  const DRAW_SEGS = 175;       // 1.75 km draw distance (walls & portals appear early)
  const CAM_HEIGHT_CHASE = 2.02;
  const CAM_HEIGHT_CABIN = 1.24;

  const smoothstep = (t) => {
    const x = Math.max(0, Math.min(1, t));
    return x * x * (3 - 2 * x);
  };

  function buildTrack() {
    const segs = [];
    for (let i = 0; i < NUM_SEGS; i++) {
      const s = i * SEG_LEN;
      let curve = 0;
      let grade = 0;
      let tunnel = 0;
      let underpass = 0;
      let wallL = 0;
      let wallR = 0;
      let guardrailL = false;
      let guardrailR = false;
      let zone = 'Valley Straight';
      let coastal = 0;

      if (s < 400) {
        zone = 'Valley Straight';
      } else if (s < 960) {
        zone = 'Switchback Climb';
        const u = (s - 400) / 560;
        grade = 0.088 * Math.sin(u * Math.PI);
        curve = 0.048 * Math.sin(u * Math.PI * 3.0);
        wallL = 0.52 * smoothstep(u * 2.5);
        guardrailR = true;
      } else if (s < 1360) {
        zone = 'Granite Tunnel';
        const u = (s - 960) / 400;
        grade = 0.015 * Math.cos(u * Math.PI);
        curve = 0.018 * Math.sin(u * Math.PI * 1.5);
        tunnel = smoothstep(u / 0.08) * smoothstep((1 - u) / 0.08);
        wallL = 0.85;
        wallR = 0.85;
      } else if (s < 1900) {
        zone = 'Canyon Descent';
        const u = (s - 1360) / 540;
        grade = -0.095 * Math.sin(u * Math.PI);
        curve = -0.044 * Math.sin(u * Math.PI * 2.4);
        wallL = 0.94 * smoothstep(u * 3.0) * smoothstep((1 - u) * 3.0);
        wallR = 0.14;
        guardrailR = true;
      } else if (s < 2340) {
        const u = (s - 1900) / 440;
        coastal = smoothstep(u * 3.0) * smoothstep((1 - u) * 2.5);
        curve = 0.036 * Math.sin(u * Math.PI * 2.0);
        grade = -0.012 * Math.sin(u * Math.PI * 2.0);
        guardrailL = true;
        guardrailR = true;
        if (s >= 2080 && s <= 2170) {
          zone = 'Coastal Underpass';
          const tu = (s - 2080) / 90;
          underpass = smoothstep(tu / 0.18) * smoothstep((1 - tu) / 0.18);
          tunnel = Math.max(tunnel, underpass * 0.88);
          wallL = 0.78;
          wallR = 0.78;
        } else {
          zone = 'Coastal Sweepers';
          wallR = 0.22;
        }
      } else {
        zone = 'Final Straight';
        const u = (s - 2340) / 460;
        curve = -0.008 * Math.sin(u * Math.PI);
      }

      const trees = [];
      const h1 = Math.sin(i * 12.9898) * 43758.5453;
      const r1 = h1 - Math.floor(h1);
      const h2 = Math.sin(i * 78.233) * 43758.5453;
      const r2 = h2 - Math.floor(h2);

      if (tunnel < 0.25) {
        if (wallL < 0.55 && r1 > 0.34) {
          trees.push({ side: -1, offset: ROAD_HALF + 3.6 + r2 * 10.5, scale: 0.78 + r1 * 0.9, kind: coastal > 0.4 ? 'palm' : 'pine' });
        }
        if (coastal < 0.55 && wallR < 0.55 && r2 > 0.32) {
          trees.push({ side: 1, offset: ROAD_HALF + 3.6 + r1 * 10.5, scale: 0.75 + r2 * 0.92, kind: 'pine' });
        }
      }

      const chevron = Math.abs(curve) > 0.030 && i % 4 === 0 ? (curve > 0 ? -1 : 1) : 0;
      const lamp = (tunnel > 0.25 && i % 3 === 0) || (tunnel <= 0.25 && i % 7 === 0);
      const gantry = i === 0;
      const portalStart = i === 96 || i === 208;
      const portalEnd = i === 135 || i === 216;
      const marker = (i === 86 || i === 91 || i === 198 || i === 203) ? ((i === 86 || i === 198) ? '100m' : '50m') : '';

      segs.push({
        i, s, curve, grade, tunnel, underpass, wallL, wallR, guardrailL, guardrailR,
        zone, coastal, trees, chevron, lamp, gantry, portalStart, portalEnd, marker,
        y: 0, mx: 0, mz: 0,
      });
    }

    // Close loop elevation smoothly at y = 0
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

    // Close 2D minimap shape from curvature
    let mx = 0, mz = 0, ang = 0;
    const pts = [];
    for (let i = 0; i < NUM_SEGS; i++) {
      pts.push([mx, mz]);
      ang += segs[i].curve * 1.45;
      mx += Math.sin(ang) * SEG_LEN;
      mz += Math.cos(ang) * SEG_LEN;
    }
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

      this.trackPos = 60;
      this.laneX = 0;
      this.camLagX = 0;
      this.steer = 0;
      this.speed = 0;
      this.reverse = false;
      this.reverseHold = 0;
      this.reverseSpeed = 0;
      this.roll = 0;
      this.pitch = 0;
      this.camMode = 0;
      this.lastCamMode = 0;

      // Roadside flyby camera anchor
      this.flybyPos = 185;
      this.flybySide = 1;
      this.flybyDist = 14;
      this.flybyPan = 0;
      this.flybyRel = 90;
      this.flybyLat = 8;

      // Visual juice pools
      this.smoke = [];
      this.streaks = [];
      for (let i = 0; i < 14; i++) {
        this.streaks.push({ a: Math.random() * Math.PI * 2, r: 0.28 + Math.random() * 0.55, s: 0.5 + Math.random() * 0.8 });
      }
      this.flame = 0;
      this.shake = 0;
      this.fxTime = 0;
      this.lastZone = 'Valley Straight';
      this.wallMix = 0;
      this.tunnelMix = 0;
      this.grade = 0;
      this.offTrack = false;
      this.mapBounds = null;
      this.portalFlash = 0;
      this.prevTunnel = 0;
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
      };
    }

    setCameraMode(_mode) {
      this.camMode = 0;
      this.lastCamMode = 0;
    }

    // Explicit clean reset on engine swap — prevents phantom R flashes or stale momentum
    resetDriveState() {
      this.reverse = false;
      this.reverseHold = 0;
      this.reverseSpeed = 0;
      this.speed = 0;
      this.roll = 0;
      this.pitch = 0;
      this.flame = 0;
      this.shake = 0;
      this.smoke.length = 0;
    }

    step(dt, input, telem) {
      const clampedDt = Math.min(0.05, Math.max(0.001, dt));
      const switching = !!input.switching;
      const kmh = (!switching && telem) ? telem[7] : 0;
      const g = (!switching && telem) ? telem[11] : 0;
      const slip = (!switching && telem) ? telem[10] : 0;
      const limiter = (!switching && telem) ? telem[14] > 0.5 : false;
      const throttle = (!switching && telem) ? telem[1] : 0;
      const brake = (!switching && telem) ? telem[3] : 0;
      const rpm = (!switching && telem) ? telem[0] : 0;
      const running = (!switching && telem) ? telem[13] > 0.5 : false;

      // Clean reverse engagement: requires 0.35s hold while genuinely stopped (no phantom R)
      if (!switching && running && input.brakeHeld && kmh < 0.8 && !input.gasHeld) {
        this.reverseHold += clampedDt;
        if (this.reverseHold >= 0.35) this.reverse = true;
      } else {
        this.reverseHold = 0;
        if (switching || !running || input.gasHeld || kmh > 1.8) {
          this.reverse = false;
        }
      }

      if (this.reverse) {
        this.reverseSpeed = Math.min(7.2, this.reverseSpeed + clampedDt * 5.2);
        this.speed = -this.reverseSpeed;
      } else {
        this.reverseSpeed = Math.max(0, this.reverseSpeed - clampedDt * 14.0);
        this.speed = kmh / 3.6;
      }

      // Steering gets heavier at speed and bends push harder: slow down for tight turns
      const absSpeed = Math.abs(this.speed);
      const highSpeed = smoothstep((absSpeed * 3.6 - 30) / 160);
      const steerRate = (input.steer !== 0 ? 7.8 : 9.0) * (1 - 0.4 * highSpeed);
      this.steer += (input.steer - this.steer) * Math.min(1, clampedDt * steerRate);

      const cur = this.getInterp(this.trackPos);
      const speedFactor = Math.min(1, absSpeed / 9.0);
      const steerSign = this.speed >= -0.2 ? 1 : -1;
      const cornerPush = cur.curve * absSpeed * this.speed * 0.0125;
      const highSpeedGrip = 1 - 0.65 * highSpeed;
      this.laneX += (this.steer * steerSign * (1.28 + speedFactor * 0.72) * speedFactor * highSpeedGrip - cornerPush) * clampedDt;

      // Soft guardrail / rumble shoulder bounce at edges
      this.offTrack = Math.abs(this.laneX) > 0.86;
      if (this.laneX > 1.02) { this.laneX = 1.02; this.steer = Math.min(0, this.steer); }
      if (this.laneX < -1.02) { this.laneX = -1.02; this.steer = Math.max(0, this.steer); }
      this.camLagX += (this.laneX - this.camLagX) * Math.min(1, clampedDt * 6.5);

      this.trackPos = ((this.trackPos + this.speed * clampedDt) % TRACK_LEN + TRACK_LEN) % TRACK_LEN;

      const info = this.getInterp(this.trackPos);
      this.grade = info.grade;
      this.tunnelMix = info.tunnel;
      this.lastZone = info.zone;

      // Portal light adaptation flash on tunnel entry/exit
      if (Math.abs(info.tunnel - this.prevTunnel) > 0.04) {
        this.portalFlash = Math.min(1, this.portalFlash + Math.abs(info.tunnel - this.prevTunnel) * 2.2);
      } else {
        this.portalFlash = Math.max(0, this.portalFlash - clampedDt * 2.4);
      }
      this.prevTunnel = info.tunnel;

      const leftHug = Math.max(0, (-this.laneX + 0.1) * 0.9);
      const rightHug = Math.max(0, (this.laneX + 0.1) * 0.9);
      this.wallMix = Math.max(0, Math.min(1, Math.max(info.wallL * leftHug, info.wallR * rightHug, info.tunnel * 0.65)));

      // Chassis dynamics + redline/rumble shake
      const wantRoll = this.steer * speedFactor * 0.095 - cornerPush * 0.04;
      const wantPitch = Math.max(-0.085, Math.min(0.085, -g * 0.036));
      this.roll += (wantRoll - this.roll) * Math.min(1, clampedDt * 9);
      this.pitch += (wantPitch - this.pitch) * Math.min(1, clampedDt * 8);

      const limiterShake = limiter ? 1.1 : 0;
      const rumbleShake = (this.offTrack && Math.abs(this.speed) > 3) ? 1.45 : 0;
      this.shake += (Math.min(2.2, limiterShake + rumbleShake) - this.shake) * Math.min(1, clampedDt * 12);

      // Overrun / limiter exhaust backfire flames
      if (limiter || (running && rpm > 4200 && throttle < 0.08 && Math.random() < 0.16)) {
        this.flame = Math.min(1, this.flame + 0.62);
      } else {
        this.flame = Math.max(0, this.flame - clampedDt * 6.5);
      }

      // Tire smoke puffs
      if ((Math.abs(slip) > 0.28 || (brake > 0.5 && kmh > 35) || this.offTrack) && Math.abs(this.speed) > 4) {
        if (this.smoke.length < 40) {
          this.smoke.push({
            x: (Math.random() - 0.5) * 1.45,
            y: 0,
            life: 1,
            size: 10 + Math.random() * 14,
            vx: (Math.random() - 0.5) * 20,
            vy: -16 - Math.random() * 22,
          });
        }
      }
      for (let i = this.smoke.length - 1; i >= 0; i--) {
        const p = this.smoke[i];
        p.life -= clampedDt * 2.2;
        p.x += p.vx * clampedDt;
        p.y += p.vy * clampedDt;
        p.size += clampedDt * 30;
        if (p.life <= 0) this.smoke.splice(i, 1);
      }

      // Roadside Flyby camera tracking
      if (this.camMode === 2) {
        let rel = this.flybyPos - this.trackPos;
        if (rel < -TRACK_LEN / 2) rel += TRACK_LEN;
        if (rel > TRACK_LEN / 2) rel -= TRACK_LEN;
        if (rel < -54 || rel > 175) {
          this.flybyPos = (this.trackPos + Math.max(66, Math.min(138, Math.abs(this.speed) * 2.6 + 44))) % TRACK_LEN;
          this.flybySide = -this.flybySide;
          rel = this.flybyPos - this.trackPos;
          if (rel < -TRACK_LEN / 2) rel += TRACK_LEN;
        }
        const latOffset = this.flybySide * (ROAD_HALF + 3.4) - this.laneX * (ROAD_HALF * 0.78);
        this.flybyDist = Math.max(3.6, Math.hypot(rel, latOffset));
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

    draw(telem, switching = false) {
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
      const kmh = (!switching && telem) ? (this.reverse ? Math.abs(this.speed * 3.6) : telem[7]) : 0;
      const brake = (!switching && telem) ? telem[3] : 0;
      const rpm = (!switching && telem) ? telem[0] : 0;
      const slip = (!switching && telem) ? telem[10] : 0;
      const running = (!switching && telem) ? telem[13] > 0.5 : false;

      // Apply subtle camera shake
      if (this.shake > 0.05) {
        ctx.translate((Math.random() - 0.5) * this.shake * 2.4 * dpr, (Math.random() - 0.5) * this.shake * 1.8 * dpr);
      }

      if (this.camMode === 2) {
        this.drawFlybyScene(ctx, w, h, dpr, info, kmh, brake, running);
      } else {
        this.drawRoadScene(ctx, w, h, dpr, info, kmh, brake, rpm, slip, running);
      }

      // Tunnel entry/exit brief exposure bloom
      if (this.portalFlash > 0.04) {
        ctx.fillStyle = `rgba(255, 224, 170, ${this.portalFlash * 0.16})`;
        ctx.fillRect(0, 0, w, h);
      }

      this.drawMinimap(ctx, w, h, dpr);
      ctx.restore();
    }

    drawSky(ctx, w, h, horizonY, tunnelDark, coastal) {
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY + 14);
      const d = tunnelDark * 0.78;
      const mix = (a, b) => Math.round(a * (1 - d) + b * d);
      skyGrad.addColorStop(0, `rgb(${mix(11, 7)}, ${mix(20, 9)}, ${mix(38, 12)})`);
      skyGrad.addColorStop(0.5, `rgb(${mix(29, 12)}, ${mix(50, 15)}, ${mix(78, 20)})`);
      skyGrad.addColorStop(0.84, `rgb(${mix(88 + Math.round(coastal * 10), 17)}, ${mix(96 + Math.round(coastal * 14), 19)}, ${mix(108 + Math.round(coastal * 18), 24)})`);
      skyGrad.addColorStop(1, `rgb(${mix(196, 26)}, ${mix(144, 24)}, ${mix(102, 26)})`);
      ctx.fillStyle = skyGrad;
      ctx.fillRect(-10, -10, w + 20, Math.max(0, horizonY + 18));

      // Warm horizon sun & atmospheric glow
      if (tunnelDark < 0.78) {
        const sunX = w * 0.70 - ((this.trackPos * 0.03) % (w * 0.35));
        const sunY = horizonY - h * 0.045;
        const sunGrad = ctx.createRadialGradient(sunX, sunY, 2, sunX, sunY, h * 0.38);
        sunGrad.addColorStop(0, `rgba(255, 232, 184, ${(1 - tunnelDark) * 0.52})`);
        sunGrad.addColorStop(0.22, `rgba(255, 182, 104, ${(1 - tunnelDark) * 0.24})`);
        sunGrad.addColorStop(1, 'rgba(245, 166, 82, 0)');
        ctx.fillStyle = sunGrad;
        ctx.fillRect(-10, -10, w + 20, horizonY + 40);

        // Soft layered atmospheric cloud bands
        for (let i = 0; i < 4; i++) {
          const cx = ((w * (0.2 + i * 0.28) - this.trackPos * (0.01 + i * 0.004)) % (w * 1.4) + w * 1.4) % (w * 1.4) - w * 0.2;
          const cy = horizonY * (0.34 + i * 0.14);
          const cw = w * (0.14 + (i % 2) * 0.06);
          const ch = h * 0.022;
          const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, cw);
          cg.addColorStop(0, `rgba(255, 218, 180, ${(1 - tunnelDark) * 0.12})`);
          cg.addColorStop(0.55, `rgba(255, 206, 166, ${(1 - tunnelDark) * 0.05})`);
          cg.addColorStop(1, 'rgba(255, 206, 166, 0)');
          ctx.fillStyle = cg;
          ctx.beginPath();
          ctx.ellipse(cx, cy, cw, ch * 1.6, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 3-layer hazy mountain silhouettes
      const drawRidge = (color, amp, freq, phase, baseDrop) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(-10, horizonY + 14);
        const steps = 48;
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const x = -10 + u * (w + 20);
          const n = Math.sin(u * freq + phase) * 0.52 + Math.sin(u * freq * 2.2 + phase * 1.7) * 0.30 + Math.cos(u * freq * 0.55 + phase * 0.5) * 0.22;
          ctx.lineTo(x, horizonY + baseDrop - (n * 0.5 + 0.5) * amp);
        }
        ctx.lineTo(w + 10, horizonY + 16);
        ctx.closePath();
        ctx.fill();
      };
      const shift = this.trackPos * 0.0022;
      drawRidge(tunnelDark > 0.6 ? '#14171c' : '#2a384a', h * 0.15, 4.8, shift * 0.45, 2);
      drawRidge(tunnelDark > 0.6 ? '#101317' : '#202c3a', h * 0.105, 6.9, shift * 0.95 + 1.5, 4);
      drawRidge(tunnelDark > 0.6 ? '#0c0f12' : '#161f29', h * 0.068, 9.2, shift * 1.5 + 3.1, 7);

      // Ground / coastal ocean fill beneath horizon
      const gGrad = ctx.createLinearGradient(0, horizonY, 0, h);
      if (coastal > 0.32 && tunnelDark < 0.5) {
        gGrad.addColorStop(0, '#1f445c');
        gGrad.addColorStop(0.28, '#17303c');
        gGrad.addColorStop(1, '#10171b');
      } else {
        gGrad.addColorStop(0, tunnelDark > 0.5 ? '#101316' : '#1c2b21');
        gGrad.addColorStop(0.32, tunnelDark > 0.5 ? '#0c0f12' : '#142018');
        gGrad.addColorStop(1, '#0c1012');
      }
      ctx.fillStyle = gGrad;
      ctx.fillRect(-10, horizonY, w + 20, h - horizonY + 20);
    }

    drawRoadScene(ctx, w, h, dpr, info, kmh, brake, rpm, slip, running) {
      const speedEase = smoothstep(kmh / 200);
      const fovBoost = 0.33 * speedEase;
      const focal = (this.camMode === 1 ? 0.88 - 0.20 * speedEase : 0.78 - fovBoost) * w;
      const camH = this.camMode === 1 ? CAM_HEIGHT_CABIN : CAM_HEIGHT_CHASE;
      const horizonY = h * (this.camMode === 1 ? (0.40 + info.grade * 0.45 + this.pitch * 0.38) : (0.43 + info.grade * 0.52 + this.pitch * 0.48));
      const baseSeg = Math.floor(this.trackPos / SEG_LEN) % NUM_SEGS;
      const baseOffset = this.trackPos % SEG_LEN;
      const camX = (this.camLagX * 0.8 + this.laneX * 0.2) * (ROAD_HALF * 0.86);
      const camY = info.y + camH;
      const camZ = this.camMode === 1 ? 2.1 : 5.6;

      this.drawSky(ctx, w, h, horizonY, info.tunnel, info.coastal);

      const projected = [];
      const camTilt = this.roll * w * 0.06;
      const nearZ = 1.2;
      const camRel = baseOffset - camZ;
      const segAt = (rel) => {
        const idx = ((baseSeg + Math.floor(rel / SEG_LEN)) % NUM_SEGS + NUM_SEGS) % NUM_SEGS;
        return this.segs[idx];
      };
      let roadX = 0;
      let heading = 0;
      let cursor = camRel;
      const advanceTo = (target) => {
        while (cursor < target - 1e-9) {
          const seg = segAt(cursor);
          const segEnd = (Math.floor(cursor / SEG_LEN + 1e-9) + 1) * SEG_LEN;
          const end = Math.min(target, segEnd);
          const ds = end - cursor;
          const bend = seg.curve * 0.19;
          roadX += (heading + 0.5 * bend * ds) * ds;
          heading += bend * ds;
          cursor = end;
        }
      };
      const project = (z, rel, seg, y) => {
        advanceTo(rel);
        const scale = focal / z;
        return {
          seg, z, scale,
          sx: w * 0.5 + (roadX - camX) * scale + camTilt * (1 - Math.min(1, z / 280)),
          sy: horizonY - (y - camY) * scale,
          rw: ROAD_HALF * scale,
        };
      };

      // Keep a near-plane point so the closest band always reaches the car.
      const nearRel = camRel + nearZ;
      const nearInfo = this.getInterp(this.trackPos - camZ + nearZ);
      projected.push(project(nearZ, nearRel, segAt(nearRel), nearInfo.y));

      for (let n = 0; n < DRAW_SEGS; n++) {
        const z = n * SEG_LEN - camRel;
        if (z <= nearZ) continue;
        const seg = this.segs[(baseSeg + n) % NUM_SEGS];
        projected.push(project(z, n * SEG_LEN, seg, seg.y));
      }

      // Compute visible hill-crest clip height per segment (front-to-back) so ground behind a hill never pokes through
      let minCrestY = h + 40;
      for (let k = 0; k < projected.length; k++) {
        projected[k].clipY = minCrestY;
        if (projected[k].sy < minCrestY) minCrestY = projected[k].sy;
      }

      const ov = 0.85 * dpr; // eliminates 1px horizontal seams on Retina displays

      for (let k = projected.length - 1; k >= 1; k--) {
        const p1 = projected[k];
        const p0 = projected[k - 1];
        const s = p0.seg;
        const s1 = p1.seg;
        const fog = Math.min(1, p0.z / (DRAW_SEGS * SEG_LEN));
        const stripe = Math.floor(s.i / 2) % 2 === 0;
        const roadVisible = p0.sy > p1.sy && p1.sy < p0.clipY;

        // 1. Ground / grass / ocean band (only when not occluded by a closer crest)
        if (roadVisible) {
          ctx.fillStyle = s.tunnel > 0.3
            ? '#121518'
            : (s.coastal > 0.45 ? (stripe ? '#1d3644' : '#182c38') : (stripe ? '#1b2b20' : '#152319'));
          ctx.fillRect(-10, p1.sy - ov, w + 20, Math.max(0, p0.sy - p1.sy) + ov * 2);
        }

        // 2. Smooth continuous canyon / embankment walls on BOTH sides (no sudden >0.2 pop-in!)
        if ((s.wallL > 0.005 || s1.wallL > 0.005) && s.tunnel < 0.06 && s1.tunnel < 0.06) {
          const wh0 = p0.rw * s.wallL * 1.65;
          const wh1 = p1.rw * s1.wallL * 1.65;
          const out0 = p0.sx - p0.rw * 4.2;
          const out1 = p1.sx - p1.rw * 4.2;
          const in0 = p0.sx - p0.rw * 1.12;
          const in1 = p1.sx - p1.rw * 1.12;
          const rockCol = stripe ? '#4b3e37' : '#3e332d';
          const capCol = stripe ? '#615249' : '#52453e';
          this.quad(ctx, out0, p0.sy - wh0 * 0.92, in0, p0.sy - wh0, in1, p1.sy - wh1, out1, p1.sy - wh1 * 0.92, capCol);
          this.quad(ctx, out0, p0.sy + ov, in0, p0.sy + ov, in0, p0.sy - wh0, out0, p0.sy - wh0 * 0.92, rockCol);
          this.quad(ctx, in0, p0.sy + ov, in0, p0.sy - wh0, in1, p1.sy - wh1, in1, p1.sy + ov, rockCol);
        }
        if ((s.wallR > 0.005 || s1.wallR > 0.005) && s.tunnel < 0.06 && s1.tunnel < 0.06) {
          const wh0 = p0.rw * s.wallR * 1.45;
          const wh1 = p1.rw * s1.wallR * 1.45;
          const in0 = p0.sx + p0.rw * 1.12;
          const in1 = p1.sx + p1.rw * 1.12;
          const out0 = p0.sx + p0.rw * 4.2;
          const out1 = p1.sx + p1.rw * 4.2;
          const rockCol = stripe ? '#453b35' : '#38302b';
          const capCol = stripe ? '#594c44' : '#4a3f38';
          this.quad(ctx, in0, p0.sy - wh0, out0, p0.sy - wh0 * 0.92, out1, p1.sy - wh1 * 0.92, in1, p1.sy - wh1, capCol);
          this.quad(ctx, in0, p0.sy + ov, out0, p0.sy + ov, out0, p0.sy - wh0 * 0.92, in0, p0.sy - wh0, rockCol);
          this.quad(ctx, in0, p0.sy + ov, in0, p0.sy - wh0, in1, p1.sy - wh1, in1, p1.sy + ov, rockCol);
        }

        // 3. Road surface, edge lines, curbs & dashes
        if (roadVisible) {
          const y0 = p0.sy + ov;
          const y1 = p1.sy - ov;
          const asphalt = (s.tunnel > 0.08)
            ? (stripe ? '#252a30' : '#1e2228')
            : (stripe ? '#2c323a' : '#232830');
          this.quad(ctx, p0.sx - p0.rw, y0, p0.sx + p0.rw, y0, p1.sx + p1.rw, y1, p1.sx - p1.rw, y1, asphalt);

          // Crisp white edge lines (separated cleanly from the red/white curbs)
          this.quad(ctx, p0.sx - p0.rw * 0.935, y0, p0.sx - p0.rw * 0.895, y0, p1.sx - p1.rw * 0.895, y1, p1.sx - p1.rw * 0.935, y1, 'rgba(232, 238, 244, 0.82)');
          this.quad(ctx, p0.sx + p0.rw * 0.895, y0, p0.sx + p0.rw * 0.935, y0, p1.sx + p1.rw * 0.935, y1, p1.sx + p1.rw * 0.895, y1, 'rgba(232, 238, 244, 0.82)');

          // Racing rumble curbs
          const curbCol = stripe ? '#d13d3d' : '#dfe5eb';
          this.quad(ctx, p0.sx - p0.rw * 1.07, y0, p0.sx - p0.rw * 0.98, y0, p1.sx - p1.rw * 0.98, y1, p1.sx - p1.rw * 1.07, y1, curbCol);
          this.quad(ctx, p0.sx + p0.rw * 0.98, y0, p0.sx + p0.rw * 1.07, y0, p1.sx + p1.rw * 1.07, y1, p1.sx + p1.rw * 0.98, y1, curbCol);

          // Center dashed line
          if (stripe) {
            this.quad(ctx, p0.sx - p0.rw * 0.032, y0, p0.sx + p0.rw * 0.032, y0, p1.sx + p1.rw * 0.032, y1, p1.sx - p1.rw * 0.032, y1, '#e4ebf2');
          }
        }

        // 4. Steel guardrails with posts on BOTH sides (run cleanly up to tunnel portals)
        if (s.tunnel < 0.06 && p0.sy > p1.sy) {
          const rh0 = p0.rw * 0.14;
          const rh1 = p1.rw * 0.14;
          if (s.guardrailR) {
            this.quad(ctx, p0.sx + p0.rw * 1.11, p0.sy - rh0 * 0.72, p0.sx + p0.rw * 1.15, p0.sy - rh0 * 0.72, p1.sx + p1.rw * 1.15, p1.sy - rh1 * 0.72, p1.sx + p1.rw * 1.11, p1.sy - rh1 * 0.72, '#9aa5b1');
            if (s.i % 2 === 0) {
              ctx.fillStyle = '#525d68';
              ctx.fillRect(p0.sx + p0.rw * 1.11, p0.sy - rh0, Math.max(1.5, p0.rw * 0.024), rh0);
            }
          }
          if (s.guardrailL) {
            this.quad(ctx, p0.sx - p0.rw * 1.15, p0.sy - rh0 * 0.72, p0.sx - p0.rw * 1.11, p0.sy - rh0 * 0.72, p1.sx - p1.rw * 1.11, p1.sy - rh1 * 0.72, p1.sx - p1.rw * 1.15, p1.sy - rh1 * 0.72, '#9aa5b1');
            if (s.i % 2 === 0) {
              ctx.fillStyle = '#525d68';
              ctx.fillRect(p0.sx - p0.rw * 1.14, p0.sy - rh0, Math.max(1.5, p0.rw * 0.024), rh0);
            }
          }
        }

        // 5. Solid Tunnel / Underpass walls, mountain surround & ceiling (starts early at > 0.02!)
        if (s.tunnel > 0.02 || s1.tunnel > 0.02) {
          const th0 = p0.rw * (s.underpass > 0.1 ? 0.94 : 1.12);
          const th1 = p1.rw * (s1.underpass > 0.1 ? 0.94 : 1.12);
          const outerCol = s.underpass > 0.1 ? '#262b33' : '#24211f';
          const wallCol = s.i % 2 === 0 ? '#31363e' : '#272c33';
          const ceilCol = s.i % 3 === 0 ? '#1c2127' : '#15181d';
          const y0 = p0.sy + ov;
          const y1 = p1.sy - ov;
          const flank0 = p0.rw * 4.2;
          const flank1 = p1.rw * 4.2;

          // Solid outer mountain/embankment mass proportional to road width (fills screen up close, stays natural far away)
          this.quad(ctx, p0.sx - flank0, y0, p0.sx - p0.rw * 1.07, y0, p1.sx - p1.rw * 1.07, y1, p1.sx - flank1, y1, outerCol);
          this.quad(ctx, p0.sx - flank0, p0.sy - th0 * 1.35, p0.sx - p0.rw * 1.07, p0.sy - th0, p1.sx - p1.rw * 1.07, p1.sy - th1, p1.sx - flank1, p1.sy - th1 * 1.35, outerCol);
          this.quad(ctx, p0.sx + p0.rw * 1.07, y0, p0.sx + flank0, y0, p1.sx + flank1, y1, p1.sx + p1.rw * 1.07, y1, outerCol);
          this.quad(ctx, p0.sx + p0.rw * 1.07, p0.sy - th0, p0.sx + flank0, p0.sy - th0 * 1.35, p1.sx + flank1, p1.sy - th1 * 1.35, p1.sx + p1.rw * 1.07, p1.sy - th1, outerCol);

          // Inner concrete tunnel side walls
          this.quad(ctx, p0.sx - p0.rw * 1.12, p0.sy - th0, p0.sx - p0.rw * 1.07, y0, p1.sx - p1.rw * 1.07, y1, p1.sx - p1.rw * 1.12, p1.sy - th1, wallCol);
          this.quad(ctx, p0.sx + p0.rw * 1.07, y0, p0.sx + p0.rw * 1.12, p0.sy - th0, p1.sx + p1.rw * 1.12, p1.sy - th1, p1.sx + p1.rw * 1.07, y1, wallCol);
          // Ceiling deck
          this.quad(ctx, p0.sx - p0.rw * 1.16, p0.sy - th0, p0.sx + p0.rw * 1.16, p0.sy - th0, p1.sx + p1.rw * 1.16, p1.sy - th1, p1.sx - p1.rw * 1.16, p1.sy - th1, ceilCol);

          // Amber cat's eyes along tunnel walls
          if (s.i % 2 === 0 && p0.rw > 4) {
            const dot = Math.max(1.5, p0.rw * 0.026);
            ctx.fillStyle = '#ffbf5e';
            ctx.fillRect(p0.sx - p0.rw * 1.08, p0.sy - th0 * 0.28, dot, dot);
            ctx.fillRect(p0.sx + p0.rw * 1.06, p0.sy - th0 * 0.28, dot, dot);
          }
          if (s.lamp) {
            this.quad(ctx, p0.sx - p0.rw * 0.24, p0.sy - th0 * 0.96, p0.sx + p0.rw * 0.24, p0.sy - th0 * 0.96, p1.sx + p1.rw * 0.24, p1.sy - th1 * 0.96, p1.sx - p1.rw * 0.24, p1.sy - th1 * 0.96, '#ffd68a');
            const glow = Math.max(0.08, (1 - fog) * 0.26);
            this.quad(ctx, p0.sx - p0.rw * 0.88, y0, p0.sx + p0.rw * 0.88, y0, p1.sx + p1.rw * 0.88, y1, p1.sx - p1.rw * 0.88, y1, `rgba(255, 192, 92, ${glow})`);
          }
        }

        // 6. Tunnel portals wrapped in sculpted mountain rock (always visible, natural silhouette far away!)
        if (s.portalStart || s.portalEnd) {
          const ph = p0.rw * 1.16;
          const mCol = s.underpass > 0.1 ? '#323942' : '#2e2925';
          const trimCol = s.underpass > 0.1 ? '#454d58' : '#463f39';
          const span = p0.rw * (s.underpass > 0.1 ? 3.2 : 4.2);
          ctx.fillStyle = mCol;
          // Sculpted rock ridge arching around the portal mouth
          ctx.beginPath();
          ctx.moveTo(p0.sx - span, p0.sy + ov);
          ctx.lineTo(p0.sx - span * 0.65, p0.sy - ph * 1.55);
          ctx.lineTo(p0.sx - p0.rw * 1.4, p0.sy - ph * (s.underpass > 0.1 ? 1.55 : 2.15));
          ctx.lineTo(p0.sx + p0.rw * 1.4, p0.sy - ph * (s.underpass > 0.1 ? 1.55 : 2.15));
          ctx.lineTo(p0.sx + span * 0.65, p0.sy - ph * 1.55);
          ctx.lineTo(p0.sx + span, p0.sy + ov);
          ctx.lineTo(p0.sx + p0.rw * 1.06, p0.sy + ov);
          ctx.lineTo(p0.sx + p0.rw * 1.06, p0.sy - ph);
          ctx.lineTo(p0.sx - p0.rw * 1.06, p0.sy - ph);
          ctx.lineTo(p0.sx - p0.rw * 1.06, p0.sy + ov);
          ctx.closePath();
          ctx.fill();
          // Concrete arch lintel & collar
          ctx.fillStyle = trimCol;
          ctx.fillRect(p0.sx - p0.rw * 1.24, p0.sy - ph * 1.16, p0.rw * 2.48, Math.max(2, ph * 0.16));
          ctx.fillRect(p0.sx - p0.rw * 1.24, p0.sy - ph, Math.max(2, p0.rw * 0.18), ph + ov);
          ctx.fillRect(p0.sx + p0.rw * 1.06, p0.sy - ph, Math.max(2, p0.rw * 0.18), ph + ov);
        }

        // 7. Distance marker signs (100m / 50m to tunnel — lower threshold so no pop-in)
        if (s.marker && p0.rw > 6) {
          const mx = p0.sx + p0.rw * 1.32;
          const mw = Math.max(5, p0.rw * 0.34);
          const mh = Math.max(4, p0.rw * 0.22);
          ctx.fillStyle = '#56606b';
          ctx.fillRect(mx - Math.max(1, mw * 0.06), p0.sy - mh * 1.6, Math.max(2, mw * 0.12), mh * 1.6);
          ctx.fillStyle = '#f5a623';
          ctx.fillRect(mx - mw / 2, p0.sy - mh * 1.9, mw, mh);
          if (p0.rw > 22) {
            ctx.fillStyle = '#0e1114';
            ctx.font = `700 ${Math.max(8, Math.round(mh * 0.56))}px "JetBrains Mono", monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(s.marker, mx, p0.sy - mh * 1.4);
          }
        }

        // 8. Start/finish gantry
        if (s.gantry) {
          const gh = p0.rw * 1.18;
          ctx.fillStyle = '#2e353f';
          ctx.fillRect(p0.sx - p0.rw * 1.14, p0.sy - gh, Math.max(2, p0.rw * 0.08), gh);
          ctx.fillRect(p0.sx + p0.rw * 1.06, p0.sy - gh, Math.max(2, p0.rw * 0.08), gh);
          ctx.fillStyle = '#1565c0';
          ctx.fillRect(p0.sx - p0.rw * 1.18, p0.sy - gh * 1.06, p0.rw * 2.36, Math.max(4, p0.rw * 0.22));
          if (p0.rw > 46) {
            ctx.fillStyle = '#eaf0f4';
            ctx.font = `700 ${Math.max(8, Math.round(p0.rw * 0.11))}px "JetBrains Mono", monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('FIRING ORDER', p0.sx, p0.sy - gh * 0.95);
          }
        }

        // 9. Apex chevron boards
        if (s.chevron !== 0 && s.tunnel < 0.05) {
          const chX = p0.sx + s.chevron * p0.rw * 1.24;
          const cw = Math.max(3, p0.rw * 0.12);
          const ch = Math.max(4, p0.rw * 0.16);
          ctx.fillStyle = '#f5a623';
          ctx.fillRect(chX - cw / 2, p0.sy - ch * 1.45, cw, ch);
          ctx.fillStyle = '#101418';
          ctx.beginPath();
          const dir = -s.chevron;
          ctx.moveTo(chX - dir * cw * 0.25, p0.sy - ch * 1.28);
          ctx.lineTo(chX + dir * cw * 0.25, p0.sy - ch * 0.95);
          ctx.lineTo(chX - dir * cw * 0.25, p0.sy - ch * 0.62);
          ctx.fill();
        }

        // 10. Roadside reflector posts: close reference points that sell speed
        if (s.tunnel < 0.05 && p0.rw > 2.2) {
          const ph = 1.1 * p0.scale;
          if (ph > 2.5 * dpr) {
            const pw = Math.max(dpr, 0.11 * p0.scale);
            for (const side of [-1, 1]) {
              const blocked = side < 0
                ? (s.wallL > 0.05 || s.guardrailL)
                : (s.wallR > 0.05 || s.guardrailR);
              if (blocked) continue;
              const px = p0.sx + side * (p0.rw * 1.25 + 0.55 * p0.scale);
              const py = p0.sy - ph;
              ctx.fillStyle = '#cbd3db';
              ctx.fillRect(px - pw * 0.5, py, pw, ph);
              ctx.fillStyle = '#f2a93b';
              ctx.fillRect(px - pw, py, pw * 2, Math.max(dpr, ph * 0.16));
            }
          }
        }

        // 11. Trees (two-tier layered silhouettes)
        for (const tr of s.trees) {
          const tx = p0.sx + tr.side * tr.offset * p0.scale;
          const th = 7.4 * tr.scale * p0.scale;
          const tw = 2.6 * tr.scale * p0.scale;
          if (tw < 1.1) continue;
          ctx.fillStyle = '#2d231a';
          ctx.fillRect(tx - tw * 0.1, p0.sy - th * 0.28, tw * 0.2, th * 0.28);
          ctx.fillStyle = tr.kind === 'palm' ? '#244e34' : (stripe ? '#163b29' : '#123122');
          ctx.beginPath();
          ctx.moveTo(tx, p0.sy - th * 0.78);
          ctx.lineTo(tx - tw * 1.04, p0.sy - th * 0.24);
          ctx.lineTo(tx + tw * 1.04, p0.sy - th * 0.24);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = tr.kind === 'palm' ? '#2e6343' : (stripe ? '#1f5038' : '#19422e');
          ctx.beginPath();
          ctx.moveTo(tx, p0.sy - th);
          ctx.lineTo(tx - tw * 0.76, p0.sy - th * 0.5);
          ctx.lineTo(tx + tw * 0.76, p0.sy - th * 0.5);
          ctx.closePath();
          ctx.fill();
        }

        if (fog > 0.42 && s.tunnel < 0.15 && roadVisible) {
          ctx.fillStyle = `rgba(34, 44, 58, ${(fog - 0.42) * 0.32})`;
          ctx.fillRect(-10, p1.sy, w + 20, Math.max(0, p0.sy - p1.sy));
        }
      }

      // Peripheral speed streaks, kept clear of the steering view
      const now = performance.now();
      const dt = this.fxTime ? Math.min(0.05, (now - this.fxTime) / 1000) : 0.016;
      this.fxTime = now;
      const streakEase = smoothstep((kmh - 90) / 130);
      if (streakEase > 0.01) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.ellipse(w * 0.5, h * 0.45, w * 0.34, h * 0.34, 0, 0, Math.PI * 2);
        ctx.clip('evenodd');
        ctx.strokeStyle = `rgba(220, 232, 244, ${streakEase * 0.16})`;
        ctx.lineWidth = Math.max(1, dpr);
        for (const st of this.streaks) {
          st.r += 0.03 * (0.2 + 0.8 * streakEase) * st.s * dt * 60;
          if (st.r > 0.98) { st.r = 0.28 + Math.random() * 0.2; st.a = Math.random() * Math.PI * 2; }
          const r0 = st.r * w * 0.62;
          const r1 = (st.r + 0.02 + 0.06 * streakEase) * w * 0.62;
          ctx.beginPath();
          ctx.moveTo(w * 0.5 + Math.cos(st.a) * r0, h * 0.45 + Math.sin(st.a) * r0 * 0.62);
          ctx.lineTo(w * 0.5 + Math.cos(st.a) * r1, h * 0.45 + Math.sin(st.a) * r1 * 0.62);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Light speed vignette focuses the eye down the road
      if (speedEase > 0.02 && this.camMode === 0) {
        const cx = w * 0.5;
        const cy = h * 0.47;
        const vg = ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.32, cx, cy, Math.max(w, h) * 0.72);
        vg.addColorStop(0, 'rgba(5, 7, 10, 0)');
        vg.addColorStop(0.6, `rgba(5, 7, 10, ${(0.07 * speedEase).toFixed(3)})`);
        vg.addColorStop(1, `rgba(5, 7, 10, ${(0.42 * speedEase).toFixed(3)})`);
        ctx.fillStyle = vg;
        ctx.fillRect(-10, -10, w + 20, h + 20);
      }

      this.drawSmoke(ctx, w, h, dpr);

      if (this.camMode === 0) {
        this.drawChaseCar(ctx, w, h, dpr, brake, rpm, slip, running, speedEase);
      } else {
        this.drawCockpit(ctx, w, h, dpr, info.tunnel, kmh);
      }
    }

    drawSmoke(ctx, w, h, dpr) {
      const cx = w * 0.5 + this.steer * 12 * dpr;
      const cy = h * 0.81;
      for (const p of this.smoke) {
        ctx.fillStyle = `rgba(218, 226, 234, ${p.life * 0.28})`;
        ctx.beginPath();
        ctx.arc(cx + p.x * 26 * dpr, cy + p.y * dpr, p.size * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawChaseCar(ctx, w, h, dpr, brake, _rpm, _slip, running, speedEase) {
      ctx.save();
      const vib = running ? (Math.random() - 0.5) * 1.1 * dpr : 0;
      // Positioned cleanly above the slim bottom HUD strip
      ctx.translate(w * 0.5 + this.steer * 14 * dpr, h * 0.77 + this.pitch * 88 * dpr + vib);
      ctx.rotate(this.roll * 0.48);
      const s = Math.min(w / 920, 1.12) * (dpr * 0.92) * (1 - 0.15 * speedEase);
      ctx.scale(s, s);

      // Asphalt reflection glow on backfire flame
      if (this.flame > 0.08) {
        const rg = ctx.createRadialGradient(0, 44, 6, 0, 44, 96 * this.flame);
        rg.addColorStop(0, `rgba(255, 138, 34, ${this.flame * 0.36})`);
        rg.addColorStop(1, 'rgba(255, 80, 10, 0)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.ellipse(0, 44, 96, 22, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Ground shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
      ctx.beginPath();
      ctx.ellipse(0, 44, 120, 18, 0, 0, Math.PI * 2);
      ctx.fill();

      // Rear tyres
      ctx.fillStyle = '#0c0f12';
      ctx.fillRect(-100, 6, 33, 39);
      ctx.fillRect(67, 6, 33, 39);

      // Rear diffuser
      ctx.fillStyle = '#14181d';
      ctx.beginPath();
      ctx.moveTo(-80, 32); ctx.lineTo(80, 32); ctx.lineTo(74, 12); ctx.lineTo(-74, 12);
      ctx.closePath(); ctx.fill();

      // Dual exhaust tips
      ctx.fillStyle = '#737f8c';
      for (const tx of [-38, 38]) {
        ctx.beginPath(); ctx.arc(tx, 26, 7.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#090b0d';
        ctx.beginPath(); ctx.arc(tx, 26, 5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#737f8c';
      }

      // Exhaust pop backfire flames
      if (this.flame > 0.08) {
        for (const tx of [-38, 38]) {
          const r = (9 + Math.random() * 14) * this.flame;
          const fg = ctx.createRadialGradient(tx, 26, 1, tx, 26, r);
          fg.addColorStop(0, 'rgba(255, 248, 210, 0.96)');
          fg.addColorStop(0.45, 'rgba(255, 136, 32, 0.85)');
          fg.addColorStop(1, 'rgba(255, 64, 16, 0)');
          ctx.fillStyle = fg;
          ctx.beginPath(); ctx.arc(tx, 26, r, 0, Math.PI * 2); ctx.fill();
        }
      }

      // Sculpted rear body
      const bodyGrad = ctx.createLinearGradient(0, -34, 0, 26);
      bodyGrad.addColorStop(0, '#d6dee6');
      bodyGrad.addColorStop(0.4, '#8d99a6');
      bodyGrad.addColorStop(1, '#39414c');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.moveTo(-98, 16); ctx.lineTo(-93, -15); ctx.lineTo(-56, -24);
      ctx.lineTo(56, -24); ctx.lineTo(93, -15); ctx.lineTo(98, 16);
      ctx.closePath(); ctx.fill();

      // Glasshouse
      ctx.fillStyle = '#17212b';
      ctx.beginPath();
      ctx.moveTo(-58, -24); ctx.lineTo(-42, -52); ctx.lineTo(42, -52); ctx.lineTo(58, -24);
      ctx.closePath(); ctx.fill();

      ctx.fillStyle = 'rgba(186, 216, 246, 0.18)';
      ctx.beginPath();
      ctx.moveTo(-38, -48); ctx.lineTo(14, -48); ctx.lineTo(2, -26); ctx.lineTo(-50, -26);
      ctx.closePath(); ctx.fill();

      // Rear wing
      ctx.fillStyle = '#14181d';
      ctx.fillRect(-52, -32, 6, 12);
      ctx.fillRect(46, -32, 6, 12);
      ctx.fillRect(-86, -37, 172, 7);

      // Taillights / brake glow
      ctx.fillStyle = brake > 0.08 ? '#ff2a2a' : '#ad2222';
      ctx.fillRect(-85, -13, 38, 9);
      ctx.fillRect(47, -13, 38, 9);
      if (brake > 0.08) {
        const bg = ctx.createRadialGradient(0, -8, 10, 0, -8, 120);
        bg.addColorStop(0, 'rgba(255, 38, 38, 0.36)');
        bg.addColorStop(1, 'rgba(255, 38, 38, 0)');
        ctx.fillStyle = bg;
        ctx.fillRect(-135, -52, 270, 96);
      }

      // White reverse lights when in Reverse gear
      if (this.reverse) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-56, -11, 12, 6);
        ctx.fillRect(44, -11, 12, 6);
      }

      ctx.restore();
    }

    // Refined Cabin framing: dash & wheel stay clearly ABOVE the slim bottom HUD strip
    drawCockpit(ctx, w, h, dpr, tunnel, kmh) {
      const hudClear = Math.min(72 * dpr, h * 0.14);

      // Hood visible above dash cowl
      const hoodGrad = ctx.createLinearGradient(0, h * 0.56, 0, h * 0.69);
      hoodGrad.addColorStop(0, tunnel > 0.3 ? '#3b4048' : '#7a8796');
      hoodGrad.addColorStop(1, '#262d36');
      ctx.fillStyle = hoodGrad;
      ctx.beginPath();
      ctx.moveTo(w * 0.22, h * 0.69 - hudClear * 0.1);
      ctx.lineTo(w * 0.33, h * 0.57 + this.pitch * 34 * dpr);
      ctx.lineTo(w * 0.67, h * 0.57 + this.pitch * 34 * dpr);
      ctx.lineTo(w * 0.78, h * 0.69 - hudClear * 0.1);
      ctx.closePath();
      ctx.fill();

      // Slim windshield A-pillars & roof visor
      ctx.fillStyle = '#0b0e12';
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(w * 0.085, 0); ctx.lineTo(w * 0.025, h); ctx.lineTo(0, h);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(w, 0); ctx.lineTo(w * 0.915, 0); ctx.lineTo(w * 0.975, h); ctx.lineTo(w, h);
      ctx.closePath(); ctx.fill();
      ctx.fillRect(0, 0, w, h * 0.032);

      // Sleek dash cowl sitting cleanly behind wheel & above HUD
      const cowlTop = h - hudClear - h * 0.16;
      ctx.fillStyle = '#11151a';
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(0, cowlTop + h * 0.04);
      ctx.quadraticCurveTo(w * 0.5, cowlTop - h * 0.02, w, cowlTop + h * 0.04);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Steering wheel positioned cleanly above the bottom HUD strip (never obscured)
      const r = Math.min(w * 0.105, h * 0.138);
      const wy = h - hudClear - r * 1.02;
      ctx.save();
      ctx.translate(w * 0.5, wy);
      ctx.rotate(this.steer * 0.78);
      ctx.strokeStyle = '#1d232b';
      ctx.lineWidth = r * 0.16;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = r * 0.165;
      ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI * 0.5 - 0.11, -Math.PI * 0.5 + 0.11); ctx.stroke();
      ctx.strokeStyle = '#2a333e';
      ctx.lineWidth = r * 0.13;
      ctx.beginPath();
      ctx.moveTo(-r * 0.88, 0); ctx.lineTo(r * 0.88, 0);
      ctx.moveTo(0, 0); ctx.lineTo(0, r * 0.88);
      ctx.stroke();
      ctx.restore();

      if (tunnel > 0.25 && kmh > 10) {
        const py = (this.trackPos * 10) % (h * 0.7);
        ctx.fillStyle = `rgba(255, 200, 110, ${tunnel * 0.07})`;
        ctx.fillRect(w * 0.08, py, w * 0.84, 10 * dpr);
      }
    }

    // Sculpted 3/4 perspective Flyby camera (replaces flat cutout)
    drawFlybyScene(ctx, w, h, dpr, info, kmh, brake, _running) {
      const horizonY = h * 0.44;
      this.drawSky(ctx, w, h, horizonY, info.tunnel, info.coastal);

      // Sweeping perspective tarmac with vanishing depth
      const vpX = w * 0.5 - this.flybySide * w * 0.08;
      this.quad(ctx, 0, h, w, h, vpX + w * 0.14, horizonY + 4, vpX - w * 0.14, horizonY + 4, '#242930');
      this.quad(ctx, w * 0.06, h, w * 0.08, h, vpX - w * 0.132, horizonY + 4, vpX - w * 0.14, horizonY + 4, '#dfe5eb');
      this.quad(ctx, w * 0.92, h, w * 0.94, h, vpX + w * 0.14, horizonY + 4, vpX + w * 0.132, horizonY + 4, '#dfe5eb');

      // Perspective dashed center line
      ctx.fillStyle = 'rgba(226, 232, 238, 0.8)';
      for (let i = 0; i < 9; i++) {
        const u0 = Math.pow((i + ((this.trackPos * 0.12) % 1)) / 9, 1.8);
        const u1 = Math.pow((i + 0.45 + ((this.trackPos * 0.12) % 1)) / 9, 1.8);
        if (u0 > 1) continue;
        const y0 = horizonY + 6 + u0 * (h - horizonY - 6);
        const y1 = horizonY + 6 + Math.min(1, u1) * (h - horizonY - 6);
        const w0 = (1.5 + u0 * 7) * dpr;
        const w1 = (1.5 + Math.min(1, u1) * 7) * dpr;
        const cx0 = vpX + (w * 0.5 - vpX) * u0;
        const cx1 = vpX + (w * 0.5 - vpX) * Math.min(1, u1);
        this.quad(ctx, cx0 - w0, y0, cx0 + w0, y0, cx1 + w1, y1, cx1 - w1, y1, 'rgba(226, 232, 238, 0.82)');
      }

      // Compute approaching vs receding 3/4 car view
      const rel = this.flybyRel || 0;
      const dist = Math.max(4.0, this.flybyDist || 14);
      const approaching = rel >= 0;
      const progress = Math.max(-1, Math.min(1, (45 - rel) / 90));
      const uLane = Math.max(0.05, Math.min(0.95, Math.pow(Math.min(1, 22 / (dist + 6)), 0.72)));
      const laneCenter = vpX + (w * 0.5 - vpX) * uLane;
      const sx = laneCenter + (approaching ? (this.flybySide * w * 0.08 * (1 - Math.abs(progress))) : (-this.flybySide * w * 0.12 * progress));
      const sy = horizonY + (h * 0.42) * uLane;
      const sc = Math.max(0.22, Math.min(1.85, 16 / dist)) * (dpr * 0.92);

      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(approaching ? sc : sc * 0.96, sc);

      // Headlight beam cones when approaching
      if (approaching) {
        const bg = ctx.createLinearGradient(0, 6, 0, 110);
        bg.addColorStop(0, 'rgba(255, 244, 198, 0.26)');
        bg.addColorStop(1, 'rgba(255, 244, 198, 0)');
        ctx.fillStyle = bg;
        ctx.beginPath(); ctx.moveTo(-64, 6); ctx.lineTo(-150, 110); ctx.lineTo(150, 110); ctx.lineTo(64, 6); ctx.closePath(); ctx.fill();
      } else if (kmh > 30) {
        // Red taillight speed trails when receding
        ctx.fillStyle = `rgba(255, 38, 38, ${brake > 0.08 ? 0.36 : 0.16})`;
        ctx.beginPath(); ctx.moveTo(-68, -6); ctx.lineTo(-120, 44); ctx.lineTo(-22, 44); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(68, -6); ctx.lineTo(120, 44); ctx.lineTo(22, 44); ctx.closePath(); ctx.fill();
      }

      // Ground contact shadow
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.beginPath(); ctx.ellipse(0, 32, 92, 15, 0, 0, Math.PI * 2); ctx.fill();

      // Tyres
      ctx.fillStyle = '#0c0f12';
      ctx.fillRect(-84, 4, 24, 30);
      ctx.fillRect(60, 4, 24, 30);

      // Sculpted coupe silhouette
      const grad = ctx.createLinearGradient(0, -36, 0, 26);
      grad.addColorStop(0, '#d8e0e8');
      grad.addColorStop(0.45, '#8996a4');
      grad.addColorStop(1, '#323a44');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-84, 14); ctx.lineTo(-78, -14); ctx.lineTo(-46, -24);
      ctx.lineTo(46, -24); ctx.lineTo(78, -14); ctx.lineTo(84, 14);
      ctx.closePath(); ctx.fill();

      // Cabin glasshouse
      ctx.fillStyle = '#151e27';
      ctx.beginPath();
      ctx.moveTo(-48, -22); ctx.lineTo(-34, -44); ctx.lineTo(34, -44); ctx.lineTo(48, -22);
      ctx.closePath(); ctx.fill();

      if (approaching) {
        // Front splitter, dark grille & bright LED headlights
        ctx.fillStyle = '#101418';
        ctx.fillRect(-46, 2, 92, 12);
        ctx.fillStyle = '#fff5cf';
        ctx.fillRect(-74, -10, 24, 7);
        ctx.fillRect(50, -10, 24, 7);
      } else {
        // Rear wing & crimson taillights
        ctx.fillStyle = '#14181d';
        ctx.fillRect(-74, -32, 148, 6);
        ctx.fillStyle = brake > 0.08 ? '#ff2a2a' : '#c92a2a';
        ctx.fillRect(-74, -10, 28, 7);
        ctx.fillRect(46, -10, 28, 7);
      }

      ctx.restore();
    }

    drawMinimap(ctx, w, _h, dpr) {
      const compact = w < 620 * dpr;
      const size = (compact ? 64 : 88) * dpr;
      const pad = (compact ? 10 : 12) * dpr;
      const x0 = w - size - pad;
      const y0 = pad;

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
      const inner = size - 16 * dpr;
      const sc = inner / span;
      const ox = x0 + size * 0.5 - ((b.minX + b.maxX) * 0.5) * sc;
      const oz = y0 + size * 0.5 - ((b.minZ + b.maxZ) * 0.5) * sc;

      ctx.fillStyle = 'rgba(10, 12, 15, 0.68)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = dpr;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x0, y0, size, size, 7 * dpr);
      else ctx.rect(x0, y0, size, size);
      ctx.fill();
      ctx.stroke();

      ctx.lineWidth = 2.6 * dpr;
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

      const cs = this.getSeg(this.trackPos);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ox + cs.mx * sc, oz + cs.mz * sc, 3.6 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1565c0';
      ctx.lineWidth = 1.6 * dpr;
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
