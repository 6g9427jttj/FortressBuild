// Tilt-to-aim maths: pointing direction from sensor angles, wrap-around, smoothing and dead zone.
import assert from 'node:assert/strict';
import { pointingDirection, createTiltFilter, wrapAngle } from '../js/sensors.js?v=10';

const DEG = Math.PI / 180;
const near = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} is not within ${tolerance} of ${expected}`);

// wrapAngle keeps turns small across the compass wrap-around
near(wrapAngle(0), 0);
near(wrapAngle(350 * DEG), -10 * DEG);
near(wrapAngle(-350 * DEG), 10 * DEG);
near(wrapAngle(3 * Math.PI), Math.PI, 1e-9);

// held upright (beta 90) and facing north: the back of the phone points at the horizon, north
let p = pointingDirection(0, 90, 0);
near(p.heading, 0);
near(p.elevation, 0);

// lying flat on a table, screen up: the back points straight down
p = pointingDirection(0, 0, 0);
near(p.elevation, -Math.PI / 2);

// leaning the top of the phone back by 30 degrees (beta 120) raises the aim by 30 degrees
p = pointingDirection(0, 120, 0);
near(p.elevation, 30 * DEG);

// turning the phone anticlockwise by 90 degrees (alpha 90) turns the bearing 90 degrees left (west)
p = pointingDirection(90, 90, 0);
near(p.heading, -90 * DEG);
p = pointingDirection(270, 90, 0);
near(p.heading, 90 * DEG);

// held upright, gamma is a turn around the vertical axis: 20 degrees of it moves the bearing 20 degrees
p = pointingDirection(0, 90, 20);
near(p.heading, -20 * DEG);
near(p.elevation, 0);

// the filter: first sample only sets the centre
let filter = createTiltFilter({ smoothing: 1, deadZone: 0 });
assert.deepEqual(filter.update(1, 0.2), { dyaw: 0, dpitch: 0 });

// with no smoothing every step is passed on exactly
let step = filter.update(1 + 0.1, 0.2 + 0.05);
near(step.dyaw, 0.1);
near(step.dpitch, 0.05);

// crossing north (bearing 359 to 1 degree) is a 2 degree step, not a 358 degree one
filter = createTiltFilter({ smoothing: 1, deadZone: 0 });
filter.update(359 * DEG, 0);
step = filter.update(1 * DEG, 0);
near(step.dyaw, 2 * DEG);

// the steps add up to the real movement, however the sensor noise is smoothed
filter = createTiltFilter({ smoothing: 0.35, deadZone: 0 });
filter.update(0, 0);
let total = 0;
for (let i = 0; i < 200; i++) total += filter.update(0.5, 0).dyaw;
near(total, 0.5, 0.01);

// a phone resting still with tiny jitter produces no movement at all
filter = createTiltFilter({ smoothing: 0.35, deadZone: 0.002 });
filter.update(1, 0.3);
let moved = 0;
for (let i = 0; i < 100; i++) {
  const { dyaw, dpitch } = filter.update(1 + (i % 2 ? 0.0005 : -0.0005), 0.3 + (i % 2 ? 0.0004 : -0.0004));
  moved += Math.abs(dyaw) + Math.abs(dpitch);
}
assert.equal(moved, 0);

// reset() makes the next sample the new centre
filter = createTiltFilter({ smoothing: 1, deadZone: 0 });
filter.update(0, 0);
filter.reset();
assert.deepEqual(filter.update(2, 1), { dyaw: 0, dpitch: 0 });

console.log('sensor tests passed');
