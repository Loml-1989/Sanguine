// Translated from scene/pulse.blood by tools/scene.py. Edit that, not this.
"use strict";
const Pulse = (() => {
const TIME = 0;
const LEFT = 1;
const RIGHT = 2;
const BOTTOM = 3;
const TOP = 4;
const FINGER = 5;
const FINGER_X = 6;
const FINGER_Y = 7;
const FINGER_VX = 8;
const FINGER_VY = 9;
const BEAT = 10;
const CELLS = 11;
const NEXT_JET = 12;
const JETS = 13;
const MIDDLE_X = 14;
const MIDDLE_Y = 15;
const HEADER = 16;
const PARTICLES = 900;
const PER_PARTICLE = 10;
const CELLS_AT = 9016;
const MAX_CELLS = 18;
const PER_CELL = 12;
const TOTAL = 9232;
const UP = 0.0;
const DOWN = 1.0;
const RESTING = 2.0;
const REACH = 0.3;
const GX = 24;
const GY = 20;
const GZ = 12;
const BOXES = 5760;
const SCRATCH = 7561;
const STEP = 0.016666;
const REST = 4.4;
const FASTEST = 9.0;
function limit(x, lo, hi) {
    return x > lo ? (x < hi ? x : hi) : lo;
}
function chance(a, b) {
    let x = Math.sin(a * 12.9898 + b * 78.233) * 437.585;
    return x - Math.floor(x);
}
function bump(d2, reach) {
    let q = 1.0 - d2 / (reach * reach);
    return q > 0.0 ? q * q : 0.0;
}
function heart(t) {
    let q = t / 1.25;
    let p = q - Math.floor(q);
    let a = (p - 0.12) / 0.055;
    let b = (p - 0.36) / 0.065;
    return Math.exp(-a * a) + 0.55 * Math.exp(-b * b);
}
function box_of(x, lo, count) {
    let q = limit((x - lo) / REACH, 0.0, count - 1.0);
    return Math.trunc(q);
}
function sort_boxes(w, g) {
    let boxes = BOXES + 1;
    let order = boxes + PARTICLES;
    for (let b = 0, end = boxes; b < end; b++) { g[b] = 0; }
    for (let i = 0, end = PARTICLES; i < end; i++) {
        let p = HEADER + i * PER_PARTICLE;
        let bx = box_of(w[p], -3.6, 24.0);
        let by = box_of(w[p + 1], -3.0, 20.0);
        let bz = box_of(w[p + 2], -1.8, 12.0);
        let b = (bz * GY + by) * GX + bx;
        g[boxes + i] = Math.trunc(b);
        g[b] += 1;
    }
    let sum = 0;
    for (let b = 0, end = boxes; b < end; b++) {
        sum += g[b];
        g[b] = sum;
    }
    for (let i = 0, end = PARTICLES; i < end; i++) {
        let b = Math.trunc(g[boxes + i]);
        g[b] -= 1;
        let at = Math.trunc(g[b]);
        g[order + at] = Math.trunc(i);
    }
}
function relax(w, g) {
    let boxes = BOXES + 1;
    let order = boxes + PARTICLES;
    for (let i = 0, end = PARTICLES; i < end; i++) {
        let p = HEADER + i * PER_PARTICLE;
        let x = w[p];
        let y = w[p + 1];
        let z = w[p + 2];
        let bx = box_of(x, -3.6, 24.0);
        let by = box_of(y, -3.0, 20.0);
        let bz = box_of(z, -1.8, 12.0);
        let x0 = bx > 0 ? bx - 1 : 0;
        let y0 = by > 0 ? by - 1 : 0;
        let z0 = bz > 0 ? bz - 1 : 0;
        let x1 = bx + 2 < GX ? bx + 2 : GX;
        let y1 = by + 2 < GY ? by + 2 : GY;
        let z1 = bz + 2 < GZ ? bz + 2 : GZ;
        let crowd = 0.0;
        let close = 0.0;
        for (let cz = z0, end = z1; cz < end; cz++) {
            for (let cy = y0, end = y1; cy < end; cy++) {
                let row = (cz * GY + cy) * GX;
                let first = Math.trunc(g[row + x0]);
                let last = Math.trunc(g[row + x1]);
                for (let k = first, end = last; k < end; k++) {
                    let j = Math.trunc(g[order + k]);
                    if (j === i) { continue; }
                    let q = HEADER + j * PER_PARTICLE;
                    let dx = w[q] - x;
                    let dy = w[q + 1] - y;
                    let dz = w[q + 2] - z;
                    let d2 = dx * dx + dy * dy + dz * dz;
                    if (d2 < REACH * REACH) {
                        let near = 1.0 - Math.sqrt(d2) / REACH;
                        crowd += near * near;
                        close += near * near * near;
                    }
                }
            }
        }
        let press = limit((crowd - REST) * 0.0016, -0.0035, 0.012);
        let shove = close * 0.0034;
        let mx = 0.0;
        let my = 0.0;
        let mz = 0.0;
        for (let cz = z0, end = z1; cz < end; cz++) {
            for (let cy = y0, end = y1; cy < end; cy++) {
                let row = (cz * GY + cy) * GX;
                let first = Math.trunc(g[row + x0]);
                let last = Math.trunc(g[row + x1]);
                for (let k = first, end = last; k < end; k++) {
                    let j = Math.trunc(g[order + k]);
                    if (j === i) { continue; }
                    let q = HEADER + j * PER_PARTICLE;
                    let dx = w[q] - x;
                    let dy = w[q + 1] - y;
                    let dz = w[q + 2] - z;
                    let d2 = dx * dx + dy * dy + dz * dz;
                    if (d2 < REACH * REACH) {
                        let d = Math.sqrt(d2) + 0.00001;
                        let near = 1.0 - d / REACH;
                        let move_by = (press * near + shove * near * near) * 0.5 / d;
                        w[q] += dx * move_by;
                        w[q + 1] += dy * move_by;
                        w[q + 2] += dz * move_by;
                        mx -= dx * move_by;
                        my -= dy * move_by;
                        mz -= dz * move_by;
                    }
                }
            }
        }
        w[p] += mx;
        w[p + 1] += my;
        w[p + 2] += mz;
    }
}
function pull(w) {
    let t = w[TIME];
    let beat = w[BEAT];
    let finger = w[FINGER];
    let fx = w[FINGER_X];
    let fy = w[FINGER_Y];
    let fvx = limit(w[FINGER_VX], -6.0, 6.0);
    let fvy = limit(w[FINGER_VY], -6.0, 6.0);
    for (let i = 0, end = PARTICLES; i < end; i++) {
        let p = HEADER + i * PER_PARTICLE;
        let x = w[p];
        let y = w[p + 1];
        let z = w[p + 2];
        let r = Math.sqrt(x * x + y * y + z * z) + 0.001;
        let inward = -3.0 * limit(r, 0.0, 1.3) / r;
        let push = beat * 4.2 * limit(r, 0.0, 1.0) / r;
        if (r > 1.25) { push = 0.0; }
        let ax = x * (inward + push);
        let ay = y * (inward + push);
        let az = z * (inward + push) * 1.15;
        ax += z * 0.55 + 0.35 * Math.sin(y * 2.3 + t * 0.9);
        az -= x * 0.55;
        ay += 0.35 * Math.sin(x * 2.1 - t * 0.7);
        if (finger > 0.0) {
            let dx = fx - x;
            let dy = fy - y;
            let d2 = dx * dx + dy * dy;
            if (finger > 1.5) {
                let grip = bump(d2, 0.95);
                ax += (dx * 42.0 - w[p + 4] * 3.0 + fvx * 3.0) * grip;
                ay += (dy * 42.0 - w[p + 5] * 3.0 + fvy * 3.0) * grip;
                az += (0.55 - z) * 9.0 * grip;
            } else {
                let near = bump(d2, 0.55);
                ax += (fvx * 7.0 - dx * 16.0) * near;
                ay += (fvy * 7.0 - dy * 16.0) * near;
            }
        }
        let hold = 0.992 - 0.10 * w[p + 3];
        w[p + 4] = limit((w[p + 4] + ax * STEP) * hold, -FASTEST, FASTEST);
        w[p + 5] = limit((w[p + 5] + ay * STEP) * hold, -FASTEST, FASTEST);
        w[p + 6] = limit((w[p + 6] + az * STEP) * hold, -FASTEST, FASTEST);
    }
}
function jet(w) {
    if (w[TIME] < w[NEXT_JET]) { return; }
    w[JETS] += 1.0;
    let n = w[JETS];
    w[NEXT_JET] = w[TIME] + 2.5 + 2.5 * chance(n, 1.0);
    let a = 6.2832 * chance(n, 2.0);
    let ux = Math.cos(a) * 0.92;
    let uy = Math.sin(a) * 0.92;
    let turn = chance(n, 3.0) > 0.5 ? 1.0 : -1.0;
    for (let i = 0, end = PARTICLES; i < end; i++) {
        let p = HEADER + i * PER_PARTICLE;
        let along = w[p] * ux + w[p + 1] * uy + w[p + 2] * 0.38;
        if (along < 0.55) { continue; }
        let r2 = w[p] * w[p] + w[p + 1] * w[p + 1] + w[p + 2] * w[p + 2];
        let aside = r2 - along * along;
        let force = bump(aside, 0.34) * (2.2 + 2.6 * chance(i, n));
        w[p + 4] += (ux - uy * turn * 0.75) * force;
        w[p + 5] += (uy + ux * turn * 0.75) * force;
        w[p + 6] += 0.3 * force;
    }
}
function float_cells(w) {
    let count = cell_count(w);
    let t = w[TIME];
    let sway = 0.30 * Math.sin(t * 0.31);
    let nod = 0.16 * Math.sin(t * 0.23 + 1.0);
    let mx = 0.0;
    let my = 0.0;
    for (let i = 0, end = PARTICLES; i < end; i++) {
        let p = HEADER + i * PER_PARTICLE;
        w[p + 3] = w[p + 3] * 0.988;
        mx += w[p];
        my += w[p + 1];
    }
    w[MIDDLE_X] += (mx / 900.0 - w[MIDDLE_X]) * 0.12;
    w[MIDDLE_Y] += (my / 900.0 - w[MIDDLE_Y]) * 0.12;
    for (let k = 0, end = count; k < end; k++) {
        let c = CELLS_AT + k * PER_CELL;
        let x = w[c];
        let y = w[c + 1];
        let z = w[c + 2];
        let size = w[c + 3];
        let is_down = w[c + 7] === DOWN;
        let sx = 0.0;
        let sy = 0.0;
        let sz = 0.0;
        let touching = 0.001;
        let room = size * 0.78;
        for (let i = 0, end = PARTICLES; i < end; i++) {
            let p = HEADER + i * PER_PARTICLE;
            let dx = w[p] - x;
            let dy = w[p + 1] - y;
            let dz = (w[p + 2] - z) * 1.5;
            let d2 = dx * dx + dy * dy + dz * dz;
            let feel = bump(d2, size + 0.25);
            if (feel > 0.0) {
                sx += w[p + 4] * feel;
                sy += w[p + 5] * feel;
                sz += w[p + 6] * feel;
                touching += feel;
                if (d2 < room * room) {
                    let d = Math.sqrt(d2) + 0.0001;
                    let out = (room - d) / d * 0.35;
                    w[p] += dx * out;
                    w[p + 1] += dy * out;
                    w[p + 2] += dz * out;
                }
            }
            if (is_down) {
                let crust = bump(d2, size + 0.62);
                w[p + 3] += (1.0 - w[p + 3]) * limit(crust * 2.2, 0.0, 1.0) * 0.14;
                let cling = limit(crust * 2.0, 0.0, 1.0) * w[p + 3] * 0.10;
                w[p] += (w[c + 4] - w[p + 4]) * STEP * cling;
                w[p + 1] += (w[c + 5] - w[p + 5]) * STEP * cling;
            }
        }
        let hx = w[c + 8];
        let hy = w[c + 9];
        let hz = w[c + 10];
        let beat = 1.06 + 0.07 * w[BEAT];
        let gx = w[MIDDLE_X] + (hx * Math.cos(sway) + hz * Math.sin(sway)) * beat;
        let gz = (hz * Math.cos(sway) - hx * Math.sin(sway)) * beat + 0.10;
        let gy = w[MIDDLE_Y] + (hy * Math.cos(nod) + 0.4 * hz * Math.sin(nod)) * beat;
        let ax = (gx - x) * 26.0 + (sx / touching - w[c + 4]) * 5.0;
        let ay = (gy - y) * 26.0 + (sy / touching - w[c + 5]) * 5.0;
        let az = (gz - z) * 26.0 + (sz / touching - w[c + 6]) * 5.0;
        if (w[FINGER] > 0.0 && !is_down) {
            let dx = w[FINGER_X] - x;
            let dy = w[FINGER_Y] - y;
            let near = bump(dx * dx + dy * dy, 0.9);
            let pulls = w[FINGER] > 1.5 ? 30.0 : 0.0;
            ax += dx * pulls * near;
            ay += dy * pulls * near;
        }
        for (let m = 0, end = count; m < end; m++) {
            if (m === k) { continue; }
            let o = CELLS_AT + m * PER_CELL;
            let dx = x - w[o];
            let dy = y - w[o + 1];
            let d = Math.sqrt(dx * dx + dy * dy) + 0.001;
            let apart = (size + w[o + 3]) * 0.98 - d;
            if (apart > 0.0) {
                ax += dx / d * apart * 90.0;
                ay += dy / d * apart * 90.0;
            }
        }
        w[c + 4] = limit((w[c + 4] + ax * STEP) * 0.93, -FASTEST, FASTEST);
        w[c + 5] = limit((w[c + 5] + ay * STEP) * 0.93, -FASTEST, FASTEST);
        w[c + 6] = limit((w[c + 6] + az * STEP) * 0.93, -FASTEST, FASTEST);
        w[c] = limit(x + w[c + 4] * STEP, w[LEFT] + size, w[RIGHT] - size);
        w[c + 1] = limit(y + w[c + 5] * STEP, w[BOTTOM] + size, w[TOP] - size);
        w[c + 2] = limit(z + w[c + 6] * STEP, -0.4, 1.4);
    }
}
function cell_count(w) {
    let n = limit(w[CELLS], 0.0, 18.0);
    return Math.trunc(n);
}
function ready(w, g) { return w.length >= TOTAL && g.length >= SCRATCH; }
function total() { return Math.trunc(TOTAL); }
function scratch() { return Math.trunc(SCRATCH); }
function start(w) {
    if (w.length < TOTAL) { return; }
    for (let i = 0, end = TOTAL; i < end; i++) { w[i] = 0.0; }
    w[LEFT] = -2.0;
    w[RIGHT] = 2.0;
    w[BOTTOM] = -1.5;
    w[TOP] = 1.5;
    w[NEXT_JET] = 3.0;
    for (let i = 0, end = PARTICLES; i < end; i++) {
        let p = HEADER + i * PER_PARTICLE;
        let n = i + 0.5;
        let up = 1.0 - 2.0 * chance(n, 4.0);
        let ring = Math.sqrt(1.0 - up * up);
        let out = 0.95 * Math.pow(n / 900.0, 0.3333);
        w[p] = Math.cos(n * 2.399963) * ring * out;
        w[p + 1] = up * out;
        w[p + 2] = Math.sin(n * 2.399963) * ring * out;
    }
}
function bounds(w, left, right, bottom, top) {
    if (w.length < TOTAL) { return; }
    w[LEFT] = limit(left, -3.5, -0.5);
    w[RIGHT] = limit(right, 0.5, 3.5);
    w[BOTTOM] = limit(bottom, -2.9, -0.5);
    w[TOP] = limit(top, 0.5, 2.9);
}
function cells(w, count) {
    if (w.length < TOTAL) { return; }
    let before = cell_count(w);
    w[CELLS] = limit(count, 0.0, 18.0);
    let n = cell_count(w);
    let shown = limit(w[CELLS], 1.0, 18.0);
    for (let k = 0, end = n; k < end; k++) {
        let c = CELLS_AT + k * PER_CELL;
        let i = k;
        let out = 0.86 * Math.sqrt((i + 0.35) / shown);
        if (n === 1) { out = 0.0; }
        let a = i * 2.399963 + 0.6;
        w[c + 3] = limit(0.62 / Math.sqrt(shown), 0.15, 0.36) * (0.92 + 0.16 * chance(i, 5.0));
        w[c + 8] = Math.cos(a) * out;
        w[c + 9] = Math.sin(a) * out;
        w[c + 10] = Math.sqrt(1.0 - out * out);
        if (k >= before) {
            w[c] = w[c + 8];
            w[c + 1] = w[c + 9];
            w[c + 2] = w[c + 10];
        }
    }
}
function health(w, cell, state) {
    if (w.length < TOTAL) { return; }
    let k = Math.trunc(cell);
    if (k >= cell_count(w)) { return; }
    let c = CELLS_AT + k * PER_CELL;
    let was = w[c + 7];
    w[c + 7] = state;
    let x = w[c];
    let y = w[c + 1];
    if (was === DOWN && state === UP) { splash(w, x, y, 1.0); }
}
function finger(w, mode, x, y, vx, vy) {
    if (w.length < TOTAL) { return; }
    w[FINGER] = mode;
    w[FINGER_X] = limit(x, -4.0, 4.0);
    w[FINGER_Y] = limit(y, -4.0, 4.0);
    w[FINGER_VX] = limit(vx, -9.0, 9.0);
    w[FINGER_VY] = limit(vy, -9.0, 9.0);
}
function splash(w, x, y, force) {
    if (w.length < TOTAL) { return; }
    let hard = limit(force, 0.0, 2.0);
    for (let i = 0, end = PARTICLES; i < end; i++) {
        let p = HEADER + i * PER_PARTICLE;
        let dx = w[p] - x;
        let dy = w[p + 1] - y;
        let d2 = dx * dx + dy * dy;
        let near = bump(d2, 0.72) * hard;
        if (near <= 0.0) { continue; }
        let d = Math.sqrt(d2) + 0.05;
        let luck = 0.30 + chance(i, w[TIME]) * 1.5;
        w[p + 4] += dx / d * near * 5.2 * luck;
        w[p + 5] += dy / d * near * 5.2 * luck;
        w[p + 6] += w[p + 2] > 0.25 ? near * 2.6 * luck : -near * 1.6;
    }
    for (let k = 0, end = cell_count(w); k < end; k++) {
        let c = CELLS_AT + k * PER_CELL;
        let dx = w[c] - x;
        let dy = w[c + 1] - y;
        let near = bump(dx * dx + dy * dy, 0.95) * hard;
        w[c + 4] += dx * near * 9.0;
        w[c + 5] += dy * near * 9.0;
        w[c + 6] += near * 1.5;
    }
}
function step(w, g) {
    if (!ready(w, g)) { return; }
    w[TIME] += STEP;
    w[BEAT] = heart(w[TIME]);
    pull(w);
    jet(w);
    for (let i = 0, end = PARTICLES; i < end; i++) {
        let p = HEADER + i * PER_PARTICLE;
        w[p + 7] = w[p];
        w[p + 8] = w[p + 1];
        w[p + 9] = w[p + 2];
        w[p] += w[p + 4] * STEP;
        w[p + 1] += w[p + 5] * STEP;
        w[p + 2] += w[p + 6] * STEP;
    }
    sort_boxes(w, g);
    relax(w, g);
    float_cells(w);
    for (let i = 0, end = PARTICLES; i < end; i++) {
        let p = HEADER + i * PER_PARTICLE;
        w[p + 4] = limit((w[p] - w[p + 7]) / STEP, -FASTEST, FASTEST);
        w[p + 5] = limit((w[p + 1] - w[p + 8]) / STEP, -FASTEST, FASTEST);
        w[p + 6] = limit((w[p + 2] - w[p + 9]) / STEP, -FASTEST, FASTEST);
        if (w[p] < w[LEFT]) {
            w[p] = w[LEFT];
            w[p + 4] = Math.abs(w[p + 4]) * 0.4;
        }
        if (w[p] > w[RIGHT]) {
            w[p] = w[RIGHT];
            w[p + 4] = -Math.abs(w[p + 4]) * 0.4;
        }
        if (w[p + 1] < w[BOTTOM]) {
            w[p + 1] = w[BOTTOM];
            w[p + 5] = Math.abs(w[p + 5]) * 0.4;
        }
        if (w[p + 1] > w[TOP]) {
            w[p + 1] = w[TOP];
            w[p + 5] = -Math.abs(w[p + 5]) * 0.4;
        }
        w[p + 2] = limit(w[p + 2], -1.5, 1.5);
    }
}
function pulse_total() { return total(); }
function pulse_scratch() { return scratch(); }
function pulse_start(w) { return start(w); }
function pulse_bounds(w, left, right, bottom, top) {
    return bounds(w, left, right, bottom, top);
}
function pulse_cells(w, count) { return cells(w, count); }
function pulse_health(w, cell, state) { return health(w, cell, state); }
function pulse_finger(w, mode, x, y, vx, vy) {
    return finger(w, mode, x, y, vx, vy);
}
function pulse_splash(w, x, y, force) { return splash(w, x, y, force); }
function pulse_step(w, g) { return step(w, g); }
function root(connect) {
    if (connect === 1) {
        let w = new Array(32).fill(0.0);
        let g = new Array(4).fill(0);
        pulse_start(w);
        pulse_bounds(w, 0.0, 0.0, 0.0, 0.0);
        pulse_cells(w, 0);
        pulse_health(w, 0, 0.0);
        pulse_finger(w, 0.0, 0.0, 0.0, 0.0, 0.0);
        pulse_splash(w, 0.0, 0.0, 0.0);
        pulse_step(w, g);
        return pulse_total() + pulse_scratch();
    }
    return 0;
}
return { pulse_total: pulse_total, pulse_scratch: pulse_scratch, pulse_start: pulse_start, pulse_bounds: pulse_bounds, pulse_cells: pulse_cells, pulse_health: pulse_health, pulse_finger: pulse_finger, pulse_splash: pulse_splash, pulse_step: pulse_step };
})();
