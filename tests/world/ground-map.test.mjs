/* The decor's ground map is computed from plain arrays (runtime/ground-raster.js), in the page or, in the player, in a worker (runtime/ground-worker.js). It must be
   the very map the three.js version made, cell for cell and bit for bit, or the same world would grow different decor. That version is kept here as the oracle. */
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { groundMap, scanGround, GROUND } from '../../public/archipelago/preview/runtime/decor.js'
import { rasterGround, drain } from '../../public/archipelago/preview/runtime/ground-raster.js'
import { getTerrainQuery } from '../../public/archipelago/preview/terrain-query.js'

const SOURCES = [['broadleaf', /^Broadleaf Tree\b/], ['cherry', /^Cherry Blossom\b/], ['snowPine', /^Snow Pine\b/], ['pine', /^Pine\b/], ['palm', /^Palm Tree\b/], ['flowers', /^Flower Patch\b/], ['rocks', /^Rock Cluster\b/]]
const shown = (o) => { for (let p = o; p; p = p.parent) if ((!p.visible && !p.userData.batched) || p.userData.deleted || p.userData.editorOnly) return false; return true }
const isTerrain = (d) => d.terrain || d.landTile || d.mapTerrainGenerated
const isWater = (d) => d.sea || d.waterObject || d.waterSurface || d.derivedWater || d.surface_type === 'water'
const isSurface = (o, d) => (d.ground_surface && !isTerrain(d)) || d.road_points || d.roadDefinition || d.roadPart || d.experienceSurface || d.mapSurface || d.surfaceDefinition || /^Ground_/.test(o.material?.name ?? '')
const sourceOf = (o) => { for (let p = o.parent; p; p = p.parent) { const hit = SOURCES.find(([, re]) => re.test(p.name)); if (hit) return hit[0] } return null }
function rasterise(ax, az, bx, bz, cx, cz, map, fn, pad = 0) {
  const { minX, minZ, w, h, cell } = map, x0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - pad - minX) / cell)), x1 = Math.min(w - 1, Math.floor((Math.max(ax, bx, cx) + pad - minX) / cell))
  const z0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - pad - minZ) / cell)), z1 = Math.min(h - 1, Math.floor((Math.max(az, bz, cz) + pad - minZ) / cell))
  if (x0 > x1 || z0 > z1) return
  const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(d) < 1e-9) return
  const eps = pad > 0 ? pad / Math.max(1e-3, Math.min(Math.hypot(bx - ax, bz - az), Math.hypot(cx - bx, cz - bz), Math.hypot(ax - cx, az - cz))) : 1e-6
  for (let j = z0; j <= z1; j++) { const pz = minZ + (j + 0.5) * cell; for (let i = x0; i <= x1; i++) { const px = minX + (i + 0.5) * cell, u = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / d, v = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / d; if (u >= -eps && v >= -eps && u + v <= 1 + eps) fn(j * w + i, u, v) } }
}
/** groundMap() as it was: three's Vector3 over the live meshes. */
function oracle(root, { cell = 1, seaLevel = root.userData.seaLevel } = {}) {
  root.updateMatrixWorld(true)
  const terrains = [], surfaces = [], solids = [], box = new THREE.Box3(), bounds = new THREE.Box3()
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes.position || !shown(o)) return; const d = o.userData
    if (d.runtime_collider || d.meadowGrass || (d.unselectable && !isTerrain(d) && !isSurface(o, d))) return
    const plant = sourceOf(o); if (plant === 'flowers' || (plant && plant !== 'rocks' && !/Trunk|stem/i.test(o.name))) return
    if (isTerrain(d) && !d.sea) { terrains.push(o); if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); bounds.union(box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)); return }
    if (isWater(d)) { solids.push(o); return }
    if (isSurface(o, d)) { surfaces.push(o); return }
    solids.push(o)
  })
  if (bounds.isEmpty()) bounds.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 0, 1))
  const minX = Math.floor(bounds.min.x), minZ = Math.floor(bounds.min.z), w = Math.ceil((bounds.max.x - minX) / cell) + 1, h = Math.ceil((bounds.max.z - minZ) / cell) + 1
  const map = { minX, minZ, w, h, cell, kind: new Uint8Array(w * h), paved: new Float32Array(w * h).fill(NaN), stats: { terrains: terrains.length, surfaces: surfaces.length, solids: solids.length } }
  const v = new THREE.Vector3(), A = new Float64Array(9), C = new Float64Array(9)
  const triangles = (o, each) => {
    const g = o.geometry, p = g.attributes.position, c = g.attributes.color, idx = g.index?.array, n = idx ? idx.length : p.count, m = o.matrixWorld
    for (let t = 0; t + 2 < n; t += 3) {
      for (let k = 0; k < 3; k++) { const i = idx ? idx[t + k] : t + k; v.fromBufferAttribute(p, i).applyMatrix4(m); A[k * 3] = v.x; A[k * 3 + 1] = v.y; A[k * 3 + 2] = v.z; if (c) { C[k * 3] = c.getX(i); C[k * 3 + 1] = c.getY(i); C[k * 3 + 2] = c.getZ(i) } }
      each(A, c ? C : null)
    }
  }
  const kind = map.kind, paved = map.paved
  for (const o of terrains) {
    const base = o.material?.color, green = !o.geometry.attributes.color && base && base.g > base.r * 1.1
    triangles(o, (a, col) => {
      if (Math.min(a[1], a[4], a[7]) < seaLevel + 0.12) return
      let k = green ? GROUND.grass : GROUND.soil
      if (col) { const r = (col[0] + col[3] + col[6]) / 3, g = (col[1] + col[4] + col[7]) / 3, b = (col[2] + col[5] + col[8]) / 3; k = g > r * 1.15 && g > b * 1.5 ? GROUND.grass : GROUND.soil }
      rasterise(a[0], a[2], a[3], a[5], a[6], a[8], map, (i) => { if (kind[i] === GROUND.none || (kind[i] === GROUND.soil && k === GROUND.grass)) kind[i] = k })
    })
  }
  for (const o of surfaces) triangles(o, (a) => { rasterise(a[0], a[2], a[3], a[5], a[6], a[8], map, (i, u, w2) => { if (kind[i] !== GROUND.blocked) { kind[i] = GROUND.paved; const y = a[1] * u + a[4] * w2 + a[7] * (1 - u - w2); if (!(paved[i] >= y)) paved[i] = y } }, cell * 0.5) })
  const fill = (bx, flat, pad) => {
    const x0 = Math.max(0, Math.floor((bx.min.x - pad - minX) / cell)), x1 = Math.min(w - 1, Math.floor((bx.max.x + pad - minX) / cell)), z0 = Math.max(0, Math.floor((bx.min.z - pad - minZ) / cell)), z1 = Math.min(h - 1, Math.floor((bx.max.z + pad - minZ) / cell))
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) { const at = j * w + i; if (flat) { if (kind[at] !== GROUND.blocked) { kind[at] = GROUND.paved; if (!(paved[at] >= bx.max.y)) paved[at] = bx.max.y } } else kind[at] = GROUND.blocked }
  }
  const im = new THREE.Matrix4()
  for (const o of solids) {
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox()
    if (o.isInstancedMesh) { for (let k = 0; k < o.count; k++) { o.getMatrixAt(k, im); box.copy(o.geometry.boundingBox).applyMatrix4(im.premultiply(o.matrixWorld)); if (box.min.y <= 2.2 && box.max.y >= seaLevel) fill(box, false, 0.25) } continue }
    box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)
    if (box.min.y > 2.2 || box.max.y < seaLevel) continue
    const water = isWater(o.userData), flat = box.max.y - box.min.y < 0.12 && !water
    if ((box.max.x - box.min.x) * (box.max.z - box.min.z) <= 12) { fill(box, flat, flat ? 0 : 0.25); continue }
    const top = box.min.y + 1.4
    triangles(o, (a) => { if (Math.min(a[1], a[4], a[7]) > top) return; rasterise(a[0], a[2], a[3], a[5], a[6], a[8], map, (i) => { if (flat) { if (kind[i] !== GROUND.blocked) { kind[i] = GROUND.paved; const y = Math.max(a[1], a[4], a[7]); if (!(paved[i] >= y)) paved[i] = y } } else kind[i] = GROUND.blocked }, 0.25) })
  }
  const query = getTerrainQuery(root)
  map.heightAt = (x, z) => { const i = Math.floor((x - minX) / cell) + Math.floor((z - minZ) / cell) * w; const inside = x - minX >= 0 && z - minZ >= 0 && Math.floor((x - minX) / cell) < w && Math.floor((z - minZ) / cell) < h; if (inside && kind[i] === GROUND.paved && paved[i] === paved[i]) return paved[i]; return query.heightAt(x, z, { minHeight: seaLevel, fallback: null }) }
  return map
}
const random = (seed) => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }

/** Every kind of thing the map reads, in every way three can store it: vertex colours as floats and as normalised bytes (four to a vertex), an interleaved road, a half-float
 * floor, a quantised one, a road with no index, a geometry shared by two meshes, instanced, small, flat and large solids, water, a tree (its trunk counts, its canopy does not), a flower patch,
 * hidden things and a batched one, all under moved, turned and scaled parents. */
function world() {
  const rnd = random(5), root = new THREE.Group(); root.userData.seaLevel = 0
  const land = new THREE.Group(); land.position.set(4.3, 0.2, -7.9); land.rotation.y = 0.37; land.scale.set(1.2, 1, 0.85); root.add(land)
  const n = 36, step = 2.3, positions = [], colours = [], index = []
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { positions.push((i - n / 2) * step, Math.sin(i * 0.31) * 1.6 + Math.cos(j * 0.27) * 1.2 + rnd() * 0.5, (j - n / 2) * step); const green = rnd() > 0.35; colours.push(green ? 0.3 : 0.6, green ? 0.7 : 0.5, green ? 0.2 : 0.35) }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1; if ((i + j) % 2) index.push(a, c, b, b, c, d); else index.push(a, c, d, a, d, b) }
  const grid = new THREE.BufferGeometry(); grid.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); grid.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3)); grid.setIndex(index)
  const terrain = new THREE.Mesh(grid, new THREE.MeshStandardMaterial()); terrain.userData.terrain = true; land.add(terrain)
  // A tile with RGBA colours in normalised bytes, no index.
  const tile = new THREE.PlaneGeometry(14, 10, 7, 5).rotateX(-Math.PI / 2).toNonIndexed(), bytes = new Uint8Array(tile.attributes.position.count * 4)
  for (let i = 0; i < bytes.length; i += 4) { bytes[i] = 40 + (i % 7) * 20; bytes[i + 1] = 200 - (i % 5) * 30; bytes[i + 2] = 30; bytes[i + 3] = 255 }
  tile.setAttribute('color', new THREE.BufferAttribute(bytes, 4, true))
  const patch = new THREE.Mesh(tile, new THREE.MeshBasicMaterial()); patch.userData.landTile = true; patch.position.set(48, 1.3, 30); patch.rotation.y = 0.2; root.add(patch)
  // Green by its material, no colours.
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(9, 9, 3, 3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x40a030 })); lawn.userData.mapTerrainGenerated = true; lawn.position.set(-44, 0.8, 40); root.add(lawn)
  // An interleaved road (stride 5, position at 1), and a floor in half floats.
  const roadPoints = [], roadIndex = []; for (let k = 0; k <= 20; k++) { const x = -30 + k * 3, z = Math.sin(k * 0.4) * 6; roadPoints.push(0, x, 1.0 + k * 0.01, z - 2.5, 0, 0, x, 1.0 + k * 0.012, z + 2.5, 0) }
  for (let k = 0; k < 20; k++) { const a = k * 2; roadIndex.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
  const road = new THREE.BufferGeometry(); road.setAttribute('position', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Float32Array(roadPoints), 5), 3, 1)); road.setIndex(roadIndex)
  const roadMesh = new THREE.Mesh(road, new THREE.MeshBasicMaterial()); roadMesh.userData.roadPart = true; land.add(roadMesh)
  const floor = new THREE.BufferGeometry(), fp = new THREE.PlaneGeometry(8, 6, 4, 3).rotateX(-Math.PI / 2); floor.setAttribute('position', new THREE.Float16BufferAttribute(Array.from(fp.attributes.position.array), 3)); floor.setIndex(fp.index)
  const floorMesh = new THREE.Mesh(floor, new THREE.MeshBasicMaterial()); floorMesh.userData.experienceSurface = true; floorMesh.position.set(12, 1.37, 22); root.add(floorMesh)
  // A quantised floor (normalised 16-bit positions, glTF's KHR_mesh_quantization), scaled up by its mesh.
  const qp = new THREE.PlaneGeometry(1.6, 1.2, 4, 3).rotateX(-Math.PI / 2), shorts = Int16Array.from(qp.attributes.position.array, (x) => Math.round((x / 1.6) * 32767))
  const quant = new THREE.BufferGeometry(); quant.setAttribute('position', new THREE.BufferAttribute(shorts, 3, true)); quant.setIndex(qp.index)
  const quantMesh = new THREE.Mesh(quant, new THREE.MeshBasicMaterial()); quantMesh.userData.surfaceDefinition = true; quantMesh.scale.set(6.5, 1, 6.5); quantMesh.position.set(30, 1.2, 8); root.add(quantMesh)
  // A paving slab shared by two meshes, one of them through a ground material's name.
  const slab = new THREE.PlaneGeometry(3, 3).rotateX(-Math.PI / 2)
  const s1 = new THREE.Mesh(slab, new THREE.MeshBasicMaterial()); s1.userData.mapSurface = true; s1.position.set(-8, 1.1, -12); root.add(s1)
  const s2 = new THREE.Mesh(slab, new THREE.MeshBasicMaterial({ name: 'Ground_stone' })); s2.position.set(-14, 1.15, -6); s2.rotation.y = 0.5; root.add(s2)
  // Solids: instanced stones, small crates, a flat mat, a large hall, a pond, a tree, a flower patch, hidden and batched things.
  const stones = new THREE.InstancedMesh(new THREE.BoxGeometry(0.8, 0.6, 0.8), new THREE.MeshBasicMaterial(), 30), m = new THREE.Matrix4()
  for (let k = 0; k < 30; k++) stones.setMatrixAt(k, m.makeTranslation(-20 + rnd() * 40, 0.5 + rnd() * 2.5, -20 + rnd() * 40))
  root.add(stones)
  for (let k = 0; k < 12; k++) { const crate = new THREE.Mesh(new THREE.BoxGeometry(1 + rnd(), 1, 1 + rnd()), new THREE.MeshBasicMaterial()); crate.position.set(-25 + rnd() * 50, 1.2, -25 + rnd() * 50); crate.rotation.y = rnd() * 3; land.add(crate) }
  const mat = new THREE.Mesh(new THREE.BoxGeometry(2, 0.05, 1.5), new THREE.MeshBasicMaterial()); mat.position.set(6, 1.4, 6); root.add(mat)
  const hall = new THREE.Mesh(new THREE.BoxGeometry(12, 4, 7, 4, 2, 3), new THREE.MeshBasicMaterial()); hall.position.set(18, 2.1, -10); hall.rotation.y = 0.3; root.add(hall)
  const pond = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 0.05, 16), new THREE.MeshBasicMaterial()); pond.userData.waterObject = true; pond.position.set(-18, 0.9, 18); root.add(pond)
  const tree = new THREE.Group(); tree.name = 'Pine 3'; tree.position.set(2, 1, -20); root.add(tree)
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 3), new THREE.MeshBasicMaterial()); trunk.name = 'Trunk'; trunk.position.y = 1.5; tree.add(trunk)
  const canopy = new THREE.Mesh(new THREE.ConeGeometry(3, 5), new THREE.MeshBasicMaterial()); canopy.name = 'Needles'; canopy.position.y = 2; tree.add(canopy)
  const flowers = new THREE.Group(); flowers.name = 'Flower Patch 2'; flowers.position.set(-5, 1, 25); root.add(flowers); flowers.add(new THREE.Mesh(new THREE.BoxGeometry(2, 0.4, 2), new THREE.MeshBasicMaterial()))
  const hidden = new THREE.Mesh(new THREE.BoxGeometry(5, 2, 5), new THREE.MeshBasicMaterial()); hidden.visible = false; hidden.position.set(0, 1, 0); root.add(hidden)
  const batched = new THREE.Group(); batched.visible = false; batched.userData.batched = true; root.add(batched); const bench = new THREE.Mesh(new THREE.BoxGeometry(2, 0.6, 0.6), new THREE.MeshBasicMaterial()); bench.position.set(9, 1.2, 14); batched.add(bench)
  const collider = new THREE.Mesh(new THREE.BoxGeometry(30, 3, 30), new THREE.MeshBasicMaterial()); collider.userData.runtime_collider = true; root.add(collider)
  return root
}

const sameCells = (a, b, what) => {
  assert.equal(a.kind.length, b.kind.length)
  for (let i = 0; i < a.kind.length; i++) { assert.equal(a.kind[i], b.kind[i], `${what}: cell ${i}`); assert.ok(Object.is(a.paved[i], b.paved[i]), `${what}: paving height at ${i}: ${a.paved[i]} vs ${b.paved[i]}`) }
}

test('the ground map from plain arrays is the three.js one, cell for cell', () => {
  const root = world(), old = oracle(root), now = groundMap(root)
  for (const k of ['minX', 'minZ', 'w', 'h', 'cell']) assert.equal(now[k], old[k], k)
  assert.deepEqual(now.stats, old.stats)
  sameCells(now, old, 'in the page')
  const counts = [0, 0, 0, 0, 0]; for (const k of now.kind) counts[k]++
  assert.ok(counts.every((c) => c > 20), `the world has every kind of cell (${counts})`)
  const r = random(17)
  for (let k = 0; k < 4000; k++) { const x = old.minX + r() * old.w, z = old.minZ + r() * old.h; assert.ok(Object.is(now.heightAt(x, z), old.heightAt(x, z)), `height at ${x}, ${z}`) }
})

test('sent to a worker (its own copies, transferred), the job gives the same cells, and leaves the world\'s geometry as it was', () => {
  const root = world(), old = oracle(root), scan = scanGround(root, { copy: true })
  const arrays = []; root.traverse((o) => { if (o.isMesh) arrays.push(o.geometry.attributes.position.array, o.geometry.index?.array) })
  assert.ok(scan.transfer.length > 0)
  const cells = drain(rasterGround(structuredClone(scan.job, { transfer: scan.transfer })))
  sameCells(cells, old, 'in a worker')
  assert.ok(arrays.every((a) => !a || a.buffer.byteLength > 0), 'nothing of the world was detached')
  assert.equal(scan.transfer.length, new Set(scan.transfer).size, 'each buffer sent once')
})

test('the rasteriser yields as it goes, and its slices add up to the whole', () => {
  const root = world(), scan = scanGround(root), steps = rasterGround(scan.job)
  let r, yields = 0; while (!(r = steps.next()).done) yields++
  assert.ok(yields > 10, `${yields} slices`)
  sameCells(r.value, oracle(root), 'in slices')
})
