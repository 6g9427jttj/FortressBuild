/**
 * Tilt-to-aim: steer the cannon by pointing the phone, using the DeviceOrientation sensor API.
 *
 * The browser reports the phone's attitude as three Euler angles in degrees (W3C
 * DeviceOrientation Event spec): `alpha` turns around the vertical axis, `beta` is the
 * front-to-back tilt and `gamma` the left-to-right tilt. From them we compute where the BACK of
 * the phone points, like a camera. That direction does not depend on how the screen is rotated,
 * so tilt-to-aim works in portrait and landscape alike.
 *
 * The module has two layers:
 *  - pure functions (`pointingDirection`, `createTiltFilter`) with no browser access, covered by
 *    tests/sensors.test.js;
 *  - `createTiltAim`, which connects them to the `deviceorientation` event and handles the
 *    permission prompt that iOS requires.
 *
 * Nothing here knows about the game: callers receive turn deltas in radians and apply them.
 */

const DEG = Math.PI / 180;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * Wrap an angle into the range -PI..PI so that turning across the compass wrap-around
 * (359 degrees to 1 degree) is a small step instead of a full turn.
 * @param {number} angle Radians.
 * @returns {number} The same direction, within -PI..PI.
 */
export const wrapAngle = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

/**
 * Where the back of the phone points.
 *
 * Builds the device's screen-normal vector from the Z-X'-Y'' rotation defined by the
 * DeviceOrientation spec, in a frame where x is east, y is north and z is up. The back of the
 * phone points opposite to the screen normal.
 *
 * @param {number} alpha Rotation around the vertical axis, degrees (0..360).
 * @param {number} beta Front-to-back tilt, degrees (-180..180). 90 means held upright.
 * @param {number} gamma Left-to-right tilt, degrees (-90..90).
 * @returns {{heading: number, elevation: number}} `heading` is the compass bearing in radians,
 *   growing clockwise (turning right). `elevation` is the angle above the horizon in radians.
 */
export function pointingDirection(alpha, beta, gamma) {
  const [a, b, g] = [alpha * DEG, beta * DEG, gamma * DEG];
  const normalX = Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g);
  const normalY = Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g);
  const normalZ = Math.cos(b) * Math.cos(g);
  return {
    heading: Math.atan2(-normalX, -normalY),
    elevation: Math.asin(clamp(-normalZ, -1, 1)),
  };
}

/**
 * A stateful filter that turns a stream of pointing directions into small turn steps.
 *
 * Sensor readings jitter, so each sample is first smoothed with an exponential moving average
 * (`smoothing` is the weight of the new sample). Then the change since the previous smoothed
 * value is reported; changes smaller than `deadZone` are held back so a phone resting on a table
 * does not make the cannon creep.
 *
 * @param {{smoothing?: number, deadZone?: number}} [options]
 *   `smoothing` 0..1, higher reacts faster (default 0.35); `deadZone` in radians (default 0.002).
 * @returns {{update: function(number, number): {dyaw: number, dpitch: number}, reset: function(): void}}
 *   `update(heading, elevation)` returns the step to apply since the last call (zero on the first
 *   call, which only records where the phone points). `reset()` forgets the current pose so the
 *   next sample becomes the new centre.
 */
export function createTiltFilter({ smoothing = 0.35, deadZone = 0.002 } = {}) {
  let smooth = null; // smoothed pose: { heading, elevation }
  let reported = null; // the pose that was last turned into a step

  return {
    update(heading, elevation) {
      if (!smooth) {
        smooth = { heading, elevation };
        reported = { heading, elevation };
        return { dyaw: 0, dpitch: 0 };
      }
      smooth.heading += wrapAngle(heading - smooth.heading) * smoothing;
      smooth.elevation += (elevation - smooth.elevation) * smoothing;
      let dyaw = wrapAngle(smooth.heading - reported.heading);
      let dpitch = smooth.elevation - reported.elevation;
      if (Math.abs(dyaw) < deadZone) dyaw = 0;
      else reported.heading = smooth.heading;
      if (Math.abs(dpitch) < deadZone) dpitch = 0;
      else reported.elevation = smooth.elevation;
      return { dyaw, dpitch };
    },
    reset() {
      smooth = null;
      reported = null;
    },
  };
}

/**
 * Connect the tilt filter to the phone's orientation sensor.
 *
 * @param {object} options
 * @param {function(number, number): void} options.onTurn Called with `(dyaw, dpitch)` in radians.
 *   A positive `dyaw` means the phone turned to the right, a positive `dpitch` that it tilted up.
 * @param {function(): void} [options.onUnavailable] Called when no usable sensor data arrives
 *   (a desktop browser, or a phone without a gyroscope).
 * @returns {{supported: boolean, active: boolean, start: function(): Promise<boolean>,
 *   stop: function(): void, recenter: function(): void}}
 *   `start()` must be called from a tap or click, because iOS asks the person for permission
 *   there. It resolves to whether tilt aiming is now running.
 */
export function createTiltAim({ onTurn, onUnavailable = () => {} }) {
  const filter = createTiltFilter();
  const supported = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window && 'ontouchstart' in window;
  let active = false;
  let gotData = false;
  let watchdog;

  function onOrientation(e) {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    gotData = true;
    const { heading, elevation } = pointingDirection(e.alpha, e.beta, e.gamma);
    const { dyaw, dpitch } = filter.update(heading, elevation);
    if (dyaw || dpitch) onTurn(dyaw, dpitch);
  }

  const api = {
    supported,
    get active() {
      return active;
    },
    async start() {
      if (!supported || active) return active;
      // iOS 13+ hides the sensor until the person agrees; other browsers have no such method.
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        try {
          if ((await DeviceOrientationEvent.requestPermission()) !== 'granted') return false;
        } catch {
          return false;
        }
      }
      filter.reset();
      gotData = false;
      window.addEventListener('deviceorientation', onOrientation);
      active = true;
      // Browsers without a sensor still fire one event with null angles, or none at all.
      watchdog = setTimeout(() => {
        if (!gotData) {
          api.stop();
          onUnavailable();
        }
      }, 1500);
      return true;
    },
    stop() {
      window.removeEventListener('deviceorientation', onOrientation);
      clearTimeout(watchdog);
      active = false;
    },
    /** Make the direction the phone points at right now the new centre of the aim. */
    recenter() {
      filter.reset();
    },
  };
  return api;
}
