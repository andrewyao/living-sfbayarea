import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { CITY } from '../shared/city.ts';
import { CameraRig, MIN_DIST } from '../web/src/engine/camera.ts';

beforeAll(() => { vi.stubGlobal('addEventListener', () => {}); });
const GROUND = 20;
function onStreet() {
  const rig = new CameraRig({ addEventListener() {} } as unknown as HTMLElement, () => null, () => GROUND), hands = { look: vi.fn(), step: vi.fn(), ended: vi.fn() };
  const { x, z } = CITY.view.open; rig.enterStreet({ x, z, h: 1.7, yaw: 90, pitch: 0, fov: 62 }, hands); rig.update(0.016);
  return { rig, hands, x, z };
}

describe('the lens on a street', () => {
  it('stands at eye height over the ground and looks along the street', () => {
    const { rig, x, z } = onStreet(), d = rig.cam.getWorldDirection(new THREE.Vector3());
    expect(rig.cam.position.toArray()).toEqual([x, GROUND + 1.7, z]);
    expect(d.x).toBeCloseTo(1); expect(d.y).toBeCloseTo(0);
    expect(rig.cam.near).toBeLessThan(1); expect(rig.cam.fov).toBe(62); expect(rig.low).toBe(true);
  });
  it.each([
    ['flyTo', (r: CameraRig) => r.flyTo({ dist: 40 })],
    ['snap', (r: CameraRig) => r.snap({ dist: 40 })],
    ['startFollow', (r: CameraRig) => r.startFollow(() => new THREE.Vector3(0, 0, 0))],
  ])('%s hands back the usual lens and distance', (_n, leave) => {
    const { rig, hands } = onStreet(); leave(rig); for (let i = 0; i < 300; i++) rig.update(0.016);
    expect(rig.street).toBeNull(); expect(hands.ended).toHaveBeenCalledTimes(1);
    expect(rig.cam.fov).toBe(20); expect(rig.pose.dist).toBeGreaterThanOrEqual(MIN_DIST - 1e-6);
    expect(rig.cam.position.distanceTo(rig.focus)).toBeGreaterThan(MIN_DIST - 1);
  });
});
