import { createMascotModel } from '../../shared/mascotModel.ts'
import type { RobotLook } from '../../shared/robots.ts'

const WIDTH = 384
const HEIGHT = 448

const VERTEX_SHADER = `
  attribute vec3 position;
  attribute vec3 normal;
  uniform float yaw;
  varying mediump vec3 surfaceNormal;

  vec3 cameraRotate(vec3 point) {
    const float pitch = .274;
    float c = cos(yaw);
    float s = sin(yaw);
    vec3 turned = vec3(c * point.x - s * point.z, point.y, s * point.x + c * point.z);
    return vec3(turned.x, cos(pitch) * turned.y - sin(pitch) * turned.z,
      sin(pitch) * turned.y + cos(pitch) * turned.z);
  }

  void main() {
    vec3 view = cameraRotate(position);
    surfaceNormal = cameraRotate(normal);
    gl_Position = vec4(view.x / 1.70, (view.y - 1.46) / 1.98333, -view.z / 4.0, 1.0);
  }
`

const FRAGMENT_SHADER = `
  precision mediump float;
  uniform vec3 paint;
  varying mediump vec3 surfaceNormal;

  void main() {
    vec3 n = normalize(surfaceNormal);
    vec3 key = normalize(vec3(-.55, .75, .65));
    float diffuse = max(dot(n, key), 0.0);
    float shine = pow(max(dot(n, normalize(key + vec3(0.0, 0.0, 1.0))), 0.0), 20.0);
    float rim = pow(1.0 - max(n.z, 0.0), 3.0) * max(0.0, n.y + .2);
    gl_FragColor = vec4(paint * (.60 + .43 * diffuse) + (.12 * shine + .09 * rim), 1.0);
  }
`

function shader(gl: WebGLRenderingContext, type: number, source: string) {
  const compiled = gl.createShader(type)
  if (!compiled) return null
  gl.shaderSource(compiled, source)
  gl.compileShader(compiled)
  if (gl.getShaderParameter(compiled, gl.COMPILE_STATUS)) return compiled
  gl.deleteShader(compiled)
  return null
}

function createRenderer() {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const gl = canvas.getContext('webgl', { antialias: true, premultipliedAlpha: false })
  if (!gl) return null

  const program = gl.createProgram()
  const vertex = shader(gl, gl.VERTEX_SHADER, VERTEX_SHADER)
  const fragment = shader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER)
  if (!program || !vertex || !fragment) return null
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.linkProgram(program)
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null

  const positions = gl.createBuffer()
  const normals = gl.createBuffer()
  if (!positions || !normals) return null
  gl.useProgram(program)
  gl.viewport(0, 0, WIDTH, HEIGHT)
  gl.enable(gl.DEPTH_TEST)
  gl.clearColor(0, 0, 0, 0)
  const yawUniform = gl.getUniformLocation(program, 'yaw')
  const colorUniform = gl.getUniformLocation(program, 'paint')
  const positionIndex = gl.getAttribLocation(program, 'position')
  const normalIndex = gl.getAttribLocation(program, 'normal')
  gl.enableVertexAttribArray(positionIndex)
  gl.enableVertexAttribArray(normalIndex)

  const upload = (buffer: WebGLBuffer, index: number, data: number[]) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STREAM_DRAW)
    gl.vertexAttribPointer(index, 3, gl.FLOAT, false, 0, 0)
  }

  return (look: RobotLook, yaw: number): string | null => {
    if (gl.isContextLost()) return null
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.uniform1f(yawUniform, yaw)
    for (const mesh of createMascotModel(look)) {
      const rgb = Number.parseInt(mesh.color.slice(1), 16)
      gl.uniform3f(colorUniform, (rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255)
      upload(positions, positionIndex, mesh.positions)
      upload(normals, normalIndex, mesh.normals)
      gl.drawArrays(gl.TRIANGLES, 0, mesh.positions.length / 3)
    }
    return canvas.toDataURL()
  }
}

// Share a single WebGL context across all previews and fighters.
let renderer: ReturnType<typeof createRenderer> | undefined

export function renderMascot(look: RobotLook, yaw: number): string | null {
  if (renderer === undefined) renderer = createRenderer()
  return renderer?.(look, yaw) ?? null
}
