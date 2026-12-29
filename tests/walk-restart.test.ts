import { beforeAll, expect, it, vi } from 'vitest';
import { CameraRig } from '../web/src/engine/camera.ts';
import { StreetWalk } from '../web/src/ui/walk.ts';
import type { Walk } from '../web/src/engine/path.ts';

/** Just enough of a page for the walk's card. */
const node = (): any => new Proxy({ style: {}, classList: { add() {}, remove() {}, contains: () => false }, setAttribute() {}, append() {}, addEventListener() {}, remove() {}, contains: () => false, querySelector: () => null }, { set: (t, k, v) => Reflect.set(t, k, v) });
beforeAll(() => { vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('Node', class {}); vi.stubGlobal('matchMedia', () => ({ matches: false })); vi.stubGlobal('document', { createElement: node, createTextNode: node, createElementNS: node, body: node(), activeElement: null }); });

it('a second walk begins where the first was, without ending it by hand', () => {
  const rig = new CameraRig(node(), () => null, () => 0), walk = new StreetWalk(rig, () => 0, node()), to = (id: string, x: number): Walk => ({ id, name: id, from: 'a', to: 'b', line: [[x, 0], [x + 500, 0]] });
  walk.start(to('one', 0)); walk.start(to('two', 900), 50);
  expect(walk.walk?.id).toBe('two'); expect(walk.playing).toBe(true); expect(rig.street?.x).toBe(950); expect(rig.low).toBe(true);
});
