const CORNER = 1, MID = 2, CENTER = 3

export function weldUV(parents, uvCount, vertexCount) {
  const fail = msg => { throw new Error(`weldUV: ${msg}`) }
  const isCount = n => Number.isInteger(n) && n >= 0

  if (!Array.isArray(parents)) fail('parents must be an array')
  if (!isCount(uvCount) || !isCount(vertexCount)) fail('counts must be non-negative integers')

  // every UV id plays exactly one role, and a face point belongs to one face
  const role = new Uint8Array(uvCount)
  const mark = (id, kind) => {
    if (!Number.isInteger(id) || id < 0 || id >= uvCount) fail(`id ${id} out of range`)
    if (role[id] && (role[id] !== kind || kind === CENTER)) fail(`id ${id} has conflicting uses`)
    role[id] = kind
  }

  // disjoint set, smaller id wins as root
  const root = Uint32Array.from({ length: uvCount }, (_, i) => i)
  const find = i => {
    while (root[i] !== i) i = root[i] = root[root[i]]
    return i
  }
  const union = (a, b) => {
    a = find(a)
    b = find(b)
    if (a !== b) root[Math.max(a, b)] = Math.min(a, b)
  }

  // collect the directed edges using each mid id
  const edges = new Map()
  for (const face of parents) {
    const { corners, mids, center } = face ?? {}
    if (!Array.isArray(corners) || !Array.isArray(mids)) fail('parent needs corners and mids')
    const n = corners.length
    if ((n !== 3 && n !== 4) || mids.length !== n) fail('parent must be a tri or quad with one mid per edge')
    mark(center, CENTER)
    corners.forEach((from, i) => {
      const to = corners[(i + 1) % n], mid = mids[i]
      mark(from, CORNER)
      mark(mid, MID)
      if (from === to) fail(`degenerate edge at mid ${mid}`)
      const uses = edges.get(mid) ?? []
      if (uses.length === 2) fail(`mid ${mid} used by more than two edges`)
      uses.push([from, to])
      edges.set(mid, uses)
    })
  }
  if (role.includes(0)) fail('uvCount does not match the ids used by parents')

  // uncut edges must be shared with opposite orientation, the rest are seam edges
  const cut = []
  for (const [mid, [a, b]] of edges) {
    if (!b) cut.push(mid)
    else if (a[0] !== b[1] || a[1] !== b[0]) fail(`mid ${mid} edges are not opposite oriented`)
  }

  // sorted seam mids pair up consecutively with adjacent ids
  cut.sort((a, b) => a - b)
  for (let i = 0; i < cut.length; i += 2) {
    const mid = cut[i], twin = cut[i + 1]
    if (twin !== mid + 1) fail(`unmatched seam edge at mid ${mid}`)
    const [[a0, a1]] = edges.get(mid), [[b0, b1]] = edges.get(twin)
    union(mid, twin)
    union(a0, b1)
    union(a1, b0)
  }

  // walk UV vertices, giving each welded group the next contiguous XYZ id
  const xyzOfRoot = new Int32Array(uvCount).fill(-1)
  const xyz = new Uint32Array(uvCount)
  let next = 0
  for (let uv = 0; uv < uvCount; uv++) {
    const r = find(uv)
    if (xyzOfRoot[r] < 0) xyzOfRoot[r] = next++
    else if (xyzOfRoot[r] !== next - 1) fail(`uv ${uv} welds to a noncontiguous group`)
    xyz[uv] = xyzOfRoot[r]
  }
  if (next !== vertexCount) fail(`expected ${vertexCount} vertices, welded ${next}`)

  return xyz
}
