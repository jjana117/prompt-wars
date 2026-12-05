import { getPalette, type RobotLook } from './robots.ts'

export type Vec3 = readonly [number, number, number]
type Point = readonly [number, number]

export interface MascotMesh {
  color: string
  positions: number[]
  normals: number[]
}

const DARK = '#171321'
const WHITE = '#FFFDFB'
const SIDES = 16
const TAU = 2 * Math.PI

function unit(x: number, y: number, z: number): Vec3 {
  const length = Math.hypot(x, y, z) || 1
  return [x / length, y / length, z / length]
}

function faceNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const [u, v, w] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  return unit(y * w - z * v, z * u - x * w, x * v - y * u)
}

function triangle(mesh: MascotMesh, a: Vec3, b: Vec3, c: Vec3, normals?: readonly Vec3[]): void {
  const normal = faceNormal(a, b, c)
  mesh.positions.push(...a, ...b, ...c)
  mesh.normals.push(...(normals?.[0] ?? normal), ...(normals?.[1] ?? normal), ...(normals?.[2] ?? normal))
}

function quad(mesh: MascotMesh, a: Vec3, b: Vec3, c: Vec3, d: Vec3): void {
  triangle(mesh, a, b, c)
  triangle(mesh, a, c, d)
}

function roundedRect(x: number, y: number, halfWidth: number, halfHeight: number, radius: number): Point[] {
  return ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([sx, sy], corner) =>
    Array.from({ length: 5 }, (_, step): Point => {
      const angle = (corner + step / 4) * Math.PI / 2
      return [x + sx * (halfWidth - radius) + radius * Math.cos(angle),
        y + sy * (halfHeight - radius) + radius * Math.sin(angle)]
    }),
  )
}

/** Geometry is in world units with Y up, feet at Y = 0, and the screen facing +Z. */
export function createMascotModel(look: RobotLook): MascotMesh[] {
  const { from, to, trim } = getPalette(look.palette)
  const meshes = new Map<string, MascotMesh>()

  function material(color: string): MascotMesh {
    const mesh = meshes.get(color) ?? { color, positions: [], normals: [] }
    meshes.set(color, mesh)
    return mesh
  }

  // Profiles wind counterclockwise around a point visible from every edge.
  function shell(color: string, outline: readonly Point[], center: Point, back: number, front: number, bevel = 0): void {
    const mesh = material(color)
    const ring = (z: number, scale: number) => outline.map(([x, y]): Vec3 =>
      [center[0] + (x - center[0]) * scale, center[1] + (y - center[1]) * scale, z])
    const rings = bevel
      ? [ring(back, 1 - bevel), ring(back + .08, 1), ring(front - .08, 1), ring(front, 1 - bevel)]
      : [ring(back, 1), ring(front, 1)]
    const first = rings[0]
    const last = rings[rings.length - 1]
    outline.forEach((_, i) => {
      const j = (i + 1) % outline.length
      triangle(mesh, [center[0], center[1], back], first[j], first[i])
      for (let k = 1; k < rings.length; k++) {
        quad(mesh, rings[k - 1][i], rings[k - 1][j], rings[k][j], rings[k][i])
      }
      triangle(mesh, [center[0], center[1], front], last[i], last[j])
    })
  }

  function tube(color: string, path: readonly Vec3[], radius: number, closed = false): void {
    const mesh = material(color)
    const rings = path.map(([x, y, z], i) => {
      const prev = path[i - 1] ?? (closed ? path[path.length - 1] : path[i])
      const next = path[i + 1] ?? (closed ? path[0] : path[i])
      const [nx, ny] = unit(prev[1] - next[1], next[0] - prev[0], 0)
      return Array.from({ length: SIDES }, (_, j) => {
        const angle = j * TAU / SIDES
        const normal: Vec3 = [nx * Math.cos(angle), ny * Math.cos(angle), Math.sin(angle)]
        const position: Vec3 = [x + radius * normal[0], y + radius * normal[1], z + radius * normal[2]]
        return { position, normal }
      })
    })
    const segments = closed ? rings.length : rings.length - 1
    for (let i = 0; i < segments; i++) {
      const next = rings[(i + 1) % rings.length]
      for (let j = 0; j < SIDES; j++) {
        const k = (j + 1) % SIDES
        const [a, b, c, d] = [rings[i][j], rings[i][k], next[k], next[j]]
        triangle(mesh, a.position, b.position, c.position, [a.normal, b.normal, c.normal])
        triangle(mesh, a.position, c.position, d.position, [a.normal, c.normal, d.normal])
      }
    }
  }

  function oval(color: string, center: Vec3, size: Vec3): void {
    const mesh = material(color)
    const { PI, sin, cos } = Math
    function vertex(y: number, x: number) {
      const phi = PI * y / 10
      const theta = TAU * x / SIDES
      const normal = unit(sin(phi) * cos(theta) / size[0], cos(phi) / size[1], sin(phi) * sin(theta) / size[2])
      const position: Vec3 = [center[0] + size[0] * sin(phi) * cos(theta), center[1] + size[1] * cos(phi),
        center[2] + size[2] * sin(phi) * sin(theta)]
      return { normal, position }
    }
    for (let y = 0; y < 10; y++) {
      for (let x = 0; x < SIDES; x++) {
        const [a, b, c, d] = [vertex(y, x), vertex(y + 1, x), vertex(y + 1, x + 1), vertex(y, x + 1)]
        triangle(mesh, a.position, b.position, c.position, [a.normal, b.normal, c.normal])
        triangle(mesh, a.position, c.position, d.position, [a.normal, c.normal, d.normal])
      }
    }
  }

  const head: Point[] = [
    [-.90, 1.35], [-.77, 1.25], [.77, 1.25], [.90, 1.35], [.95, 1.49],
    [.95, 2.66], [.89, 2.78], [.78, 2.79], [.66, 2.73], [.09, 2.34],
    [0, 2.31], [-.09, 2.34], [-.66, 2.73], [-.78, 2.79], [-.89, 2.78],
    [-.95, 2.66], [-.95, 1.49],
  ]
  shell(from, head, [0, 1.9], -.47, .39, .085)
  shell(DARK, roundedRect(0, 1.80, .83, .45, .16), [0, 1.80], .37, .465)

  for (const x of [-.365, .365]) {
    const eye = Array.from({ length: 28 }, (_, i): Vec3 => {
      const angle = i * TAU / 28
      return [x + .212 * Math.cos(angle), 1.85 + .212 * Math.sin(angle), .48]
    })
    tube(WHITE, eye, .052, true)
  }
  tube(WHITE, [[-.135, 1.52, .48], [-.07, 1.492, .48], [0, 1.483, .48], [.07, 1.492, .48], [.135, 1.52, .48]], .033)
  oval(WHITE, [-.135, 1.52, .48], [.033, .033, .033])
  oval(WHITE, [.135, 1.52, .48], [.033, .033, .033])

  tube(to, [[-.82, 1.57, -.08], [-1.08, 1.55, -.06], [-1.28, 1.68, -.03], [-1.37, 1.90, .06]], .115)
  tube(from, [[.81, 1.65, -.08], [1.10, 1.71, 0], [1.31, 1.63, .10], [1.34, 1.43, .21], [1.22, 1.23, .30]], .115)
  oval(to, [-1.37, 1.90, .06], [.116, .13, .116])
  oval(from, [1.22, 1.23, .30], [.12, .13, .12])
  tube(from, [[-.28, 1.31, .04], [-.32, .91, .08], [-.46, .51, .14], [-.58, .15, .19]], .13)
  tube(to, [[.28, 1.31, -.04], [.36, .93, -.13], [.57, .56, -.23], [.66, .15, -.31]], .13)
  oval(from, [-.60, .12, .28], [.205, .12, .255])
  oval(to, [.69, .12, -.23], [.205, .12, .25])

  switch (look.hair) {
    case 'quiff':
      shell(trim, [[-.92, 2.51], [-.97, 2.67], [-.88, 2.91], [-.73, 3.05], [-.72, 2.92],
        [-.53, 2.97], [-.36, 3.11], [-.34, 2.98], [-.41, 2.82], [-.25, 2.84], [-.34, 2.69], [-.57, 2.59]],
      [-.66, 2.75], -.22, .39, .13)
      break
    case 'curls':
      oval(trim, [.52, 2.65, .15], [.20, .20, .25])
      oval(trim, [.65, 2.80, .06], [.20, .21, .28])
      oval(trim, [.86, 2.86, .04], [.22, .22, .27])
      oval(trim, [.99, 2.68, .14], [.20, .21, .24])
      break
  }

  switch (look.accessory) {
    case 'glasses':
      for (const x of [-.365, .365]) {
        tube(trim, roundedRect(x, 1.86, .328, .307, .125).map(([px, py]) => [px, py, .545]), .029, true)
      }
      tube(trim, [[-.056, 1.85, .545], [0, 1.89, .55], [.056, 1.85, .545]], .029)
      break
    case 'bowtie':
      shell(trim, [[-.38, 1.10], [0, 1.24], [.38, 1.10], [.38, 1.43], [0, 1.29], [-.38, 1.43]],
        [0, 1.265], .23, .48, .11)
      oval(DARK, [0, 1.265, .49], [.092, .092, .054])
      break
    case 'scarf':
      oval(trim, [0, 1.265, .07], [.66, .14, .47])
      shell(trim, [[.17, 1.32], [.36, 1.29], [.49, .80], [.27, .74]], [.33, 1.06], .32, .53, .10)
      break
    case 'headphones':
      tube('#8E87A8', Array.from({ length: 19 }, (_, i): Vec3 => {
        const angle = i * Math.PI / 18
        return [1.02 * Math.cos(angle), 1.92 + 1.04 * Math.sin(angle), -.04]
      }), .062)
      for (const x of [-.98, .98]) {
        oval('#312940', [x, 1.95, .02], [.21, .34, .32])
        oval(trim, [x * 1.14, 1.95, .02], [.14, .26, .255])
      }
      break
    case 'crown':
      shell('#FFD36A', [[-.37, 2.34], [.37, 2.34], [.44, 2.81], [.22, 2.70],
        [0, 2.94], [-.22, 2.70], [-.44, 2.81]], [0, 2.54], -.24, .25, .10)
      oval('#D85086', [0, 2.49, .25], [.075, .089, .045])
      break
    case 'cape':
      shell(trim, [[-.91, .33], [-.35, .38], [.40, .23], [.63, .42],
        [.44, 1.34], [-.44, 1.35], [-.61, .77]], [-.12, .78], -.64, -.51)
      break
  }

  return [...meshes.values()]
}
