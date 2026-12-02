import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  RingGeometry,
  Scene,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  Vector3,
  WebGLRenderer,
} from "three"

import type { FestiveSeason } from "./festive-season"
import { HERO_DECORATION_TOP_PX, HERO_DOTTED_PATH } from "./hero-dotted-path"

export type FestiveScene = {
  setPaused: (paused: boolean) => void
  setDark: (dark: boolean) => void
  dispose: () => void
}

type Palette = { snow: string; snowAlpha: number; sleigh: string; accents: string[] }

// Palette DSFR ; en sombre, Bleu France et Bleu Écume disparaissent sur le fond gris foncé du hero.
const PALETTES: Record<"light" | "dark", Palette> = {
  light: { snow: "#000091", snowAlpha: 0.35, sleigh: "#000091", accents: ["#000091", "#2f4077", "#37635a", "#00a95f", "#009099"] },
  dark: { snow: "#ffffff", snowAlpha: 0.85, sleigh: "#e3e3fd", accents: ["#8585f6", "#00a95f", "#009099", "#ffffff"] },
}

const FOV = 50
const CAMERA_Z = 10
const TAN_HALF_FOV = Math.tan(((FOV / 2) * Math.PI) / 180)
const MAX_PIXEL_RATIO = 1.5
// Padding haut du hero (12v) : seule bande dégagée, la carte de recherche opaque couvre le dessous et le texte des étapes suit.
const HERO_TOP_MARGIN_PX = 48

const SPARKLE_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aShape;
  attribute vec3 aColor;
  uniform float uPixelRatio;
  varying float vAlpha;
  varying float vShape;
  varying vec3 vColor;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixelRatio * (${CAMERA_Z.toFixed(1)} / -mv.z);
    vAlpha = aAlpha;
    vShape = aShape;
    vColor = aColor;
  }
`

const SPARKLE_FRAGMENT = /* glsl */ `
  uniform float uAlphaScale;
  varying float vAlpha;
  varying float vShape;
  varying vec3 vColor;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p);
    float a;
    if (vShape > 0.5) {
      float branches = 0.12 + 0.34 * pow(abs(cos(3.0 * atan(p.y, p.x))), 4.0);
      a = 1.0 - smoothstep(branches - 0.05, branches, r);
    } else {
      a = 1.0 - smoothstep(0.15, 0.5, r);
    }
    a *= vAlpha * uAlphaScale;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a);
  }
`

const rand = (min: number, max: number) => min + Math.random() * (max - min)
const pick = <T>(items: T[]) => items[Math.floor(Math.random() * items.length)]

/** Demi-hauteur visible à la profondeur z. */
const halfHeightAt = (z: number) => TAN_HALF_FOV * (CAMERA_Z - z)

type SparkleBuffer = {
  points: Points<BufferGeometry, ShaderMaterial>
  position: Float32Array
  color: Float32Array
  alpha: Float32Array
  size: Float32Array
  shape: Float32Array
  flush: () => void
}

function createSparkleBuffer(count: number, pixelRatio: number): SparkleBuffer {
  const position = new Float32Array(count * 3)
  const color = new Float32Array(count * 3)
  const alpha = new Float32Array(count)
  const size = new Float32Array(count)
  const shape = new Float32Array(count)
  const geometry = new BufferGeometry()
  geometry.setAttribute("position", new BufferAttribute(position, 3))
  geometry.setAttribute("aColor", new BufferAttribute(color, 3))
  geometry.setAttribute("aAlpha", new BufferAttribute(alpha, 1))
  geometry.setAttribute("aSize", new BufferAttribute(size, 1))
  geometry.setAttribute("aShape", new BufferAttribute(shape, 1))
  const material = new ShaderMaterial({
    vertexShader: SPARKLE_VERTEX,
    fragmentShader: SPARKLE_FRAGMENT,
    uniforms: { uPixelRatio: { value: pixelRatio }, uAlphaScale: { value: 1 } },
    transparent: true,
    depthWrite: false,
  })
  const points = new Points(geometry, material)
  points.frustumCulled = false
  return {
    points,
    position,
    color,
    alpha,
    size,
    shape,
    flush: () => {
      for (const name of ["position", "aColor", "aAlpha", "aSize", "aShape"]) {
        geometry.getAttribute(name).needsUpdate = true
      }
    },
  }
}

function setColor(target: Float32Array, index: number, hex: string) {
  const c = new Color(hex)
  target[index * 3] = c.r
  target[index * 3 + 1] = c.g
  target[index * 3 + 2] = c.b
}

type Layer = {
  object: Group | Points
  update: (dt: number, time: number) => void
  resize?: () => void
  setPalette: (palette: Palette) => void
}

type Viewport = { aspect: number; widthPx: number; heightPx: number; pointer: { x: number; y: number; active: boolean } }

function createSnow(viewport: Viewport, count: number, pixelRatio: number, palette: Palette): Layer {
  const buffer = createSparkleBuffer(count, pixelRatio)
  const speed = new Float32Array(count)
  const phase = new Float32Array(count)
  const sway = new Float32Array(count)

  const spawn = (i: number, anywhere: boolean) => {
    const z = rand(-6, 4)
    const h = halfHeightAt(z)
    const w = h * viewport.aspect
    buffer.position[i * 3] = rand(-w, w)
    buffer.position[i * 3 + 1] = anywhere ? rand(-h, h) : h + rand(0.1, 0.6)
    buffer.position[i * 3 + 2] = z
  }

  for (let i = 0; i < count; i++) {
    spawn(i, true)
    const star = Math.random() < 0.15
    buffer.shape[i] = star ? 1 : 0
    buffer.size[i] = star ? rand(9, 12) : rand(3, 7)
    buffer.alpha[i] = rand(0.35, 1)
    speed[i] = rand(0.35, 0.9)
    phase[i] = rand(0, Math.PI * 2)
    sway[i] = rand(0.1, 0.35)
  }

  const setPalette = (p: Palette) => {
    for (let i = 0; i < count; i++) setColor(buffer.color, i, p.snow)
    buffer.points.material.uniforms.uAlphaScale.value = p.snowAlpha
    buffer.flush()
  }
  setPalette(palette)

  return {
    object: buffer.points,
    setPalette,
    update: (dt, time) => {
      const { pointer, aspect } = viewport
      for (let i = 0; i < count; i++) {
        const ix = i * 3
        const z = buffer.position[ix + 2]
        const h = halfHeightAt(z)
        const w = h * aspect
        let x = buffer.position[ix] + Math.sin(time * 0.6 + phase[i]) * sway[i] * dt
        let y = buffer.position[ix + 1] - speed[i] * dt
        if (pointer.active) {
          const dx = x - pointer.x * w
          const dy = y - pointer.y * h
          const radius = h * 0.18
          const d = Math.hypot(dx, dy)
          if (d > 0.0001 && d < radius) {
            const push = ((radius - d) / radius) * 6 * dt
            x += (dx / d) * push
            y += (dy / d) * push
          }
        }
        if (x > w) x -= 2 * w
        else if (x < -w) x += 2 * w
        buffer.position[ix] = x
        buffer.position[ix + 1] = y
        if (y < -h - 0.6) spawn(i, false)
      }
      buffer.flush()
    },
  }
}

function silhouette(material: Material) {
  const group = new Group()
  const add = (geometry: BufferGeometry, x: number, y: number, rotation = 0, mat: Material = material) => {
    const mesh = new Mesh(geometry, mat)
    mesh.position.set(x, y, 0)
    mesh.rotation.z = rotation
    group.add(mesh)
    return mesh
  }
  return { group, add }
}

const SVG_NS = "http://www.w3.org/2000/svg"
const TRACK_STEP = 2
const TRACK_LEAD = 400

/** Tracé échantillonné à pas constant, en unités du viewBox de la décoration. */
type Track = { points: Float32Array; step: number; length: number }

function sampleTrack(d: string): Track | null {
  // getTotalLength exige un chemin rattaché au document dans certains navigateurs.
  const svg = document.createElementNS(SVG_NS, "svg")
  svg.setAttribute("width", "0")
  svg.setAttribute("height", "0")
  svg.style.position = "absolute"
  svg.style.visibility = "hidden"
  const path = document.createElementNS(SVG_NS, "path")
  path.setAttribute("d", d)
  svg.appendChild(path)
  document.body.appendChild(svg)
  try {
    const total = path.getTotalLength()
    if (!(total > 0)) return null
    const n = Math.ceil(total / TRACK_STEP)
    const step = total / n
    const lead = Math.ceil(TRACK_LEAD / step)
    const count = n + 1 + 2 * lead
    const points = new Float32Array(count * 2)
    for (let i = 0; i <= n; i++) {
      const point = path.getPointAtLength(i * step)
      points[(lead + i) * 2] = point.x
      points[(lead + i) * 2 + 1] = point.y
    }
    // Prolonge le tracé en ligne droite aux deux bouts : l'attelage entre et sort hors champ.
    const extend = (from: number, towards: number, direction: 1 | -1) => {
      const dx = points[from * 2] - points[towards * 2]
      const dy = points[from * 2 + 1] - points[towards * 2 + 1]
      const norm = Math.hypot(dx, dy) || 1
      for (let k = 1; k <= lead; k++) {
        const i = from + direction * k
        points[i * 2] = points[from * 2] + (dx / norm) * step * k
        points[i * 2 + 1] = points[from * 2 + 1] + (dy / norm) * step * k
      }
    }
    extend(lead, lead + 5, -1)
    extend(lead + n, lead + n - 5, 1)
    return { points, step, length: (count - 1) * step }
  } finally {
    svg.remove()
  }
}

function createSleigh(viewport: Viewport, pixelRatio: number, palette: Palette, track: Track): Layer {
  const bodyMaterial = new MeshBasicMaterial({ color: palette.sleigh, transparent: true })
  const giftMaterials = [new MeshBasicMaterial({ color: palette.accents[3] }), new MeshBasicMaterial({ color: palette.accents[4] ?? palette.accents[1] })]
  const root = new Group()
  const { group: sleigh, add } = silhouette(bodyMaterial)
  root.add(sleigh)

  const body = new Shape()
  body.moveTo(-0.6, 0.02)
  body.lineTo(0.28, 0.02)
  body.quadraticCurveTo(0.5, 0.04, 0.48, 0.3)
  body.lineTo(0.4, 0.32)
  body.quadraticCurveTo(0.3, 0.16, 0.12, 0.17)
  body.lineTo(-0.38, 0.17)
  body.quadraticCurveTo(-0.44, 0.48, -0.56, 0.5)
  body.lineTo(-0.66, 0.46)
  body.closePath()
  add(new ShapeGeometry(body), 0, 0.14)
  add(new PlaneGeometry(1.12, 0.035), -0.05, 0.02)
  add(new RingGeometry(0.045, 0.08, 16, 1, -Math.PI / 2, Math.PI * 1.4), 0.52, 0.08)
  add(new PlaneGeometry(0.035, 0.14), -0.4, 0.09)
  add(new PlaneGeometry(0.035, 0.14), 0.18, 0.09)
  add(new PlaneGeometry(0.2, 0.18), -0.25, 0.41, 0.08, giftMaterials[0])
  add(new PlaneGeometry(0.15, 0.14), -0.06, 0.38, -0.1, giftMaterials[1])

  // Chaque renne est posé sur le tracé à sa propre distance devant le traîneau, pour épouser les boucles.
  const REINDEER_OFFSETS = [0.82, 1.38]
  const legs: Mesh[] = []
  const reindeers: Array<{ holder: Group; body: Group; offset: number }> = []
  for (const offset of REINDEER_OFFSETS) {
    const { group: reindeer, add: addPart } = silhouette(bodyMaterial)
    const torso = new Shape()
    torso.absellipse(0, 0, 0.26, 0.1, 0, Math.PI * 2, false, 0)
    addPart(new ShapeGeometry(torso, 16), 0, 0)
    addPart(new PlaneGeometry(0.06, 0.2), 0.24, 0.12, -0.5)
    const head = new Shape()
    head.absellipse(0, 0, 0.09, 0.06, 0, Math.PI * 2, false, 0)
    addPart(new ShapeGeometry(head, 12), 0.33, 0.22, -0.2)
    addPart(new PlaneGeometry(0.025, 0.16), 0.27, 0.33, 0.35)
    addPart(new PlaneGeometry(0.025, 0.08), 0.3, 0.37, -0.6)
    addPart(new PlaneGeometry(0.025, 0.16), 0.33, 0.33, -0.1)
    addPart(new PlaneGeometry(0.06, 0.04), -0.27, 0.05, 0.6)
    for (const legX of [-0.17, -0.1, 0.12, 0.19]) {
      const leg = addPart(new PlaneGeometry(0.035, 0.2), legX, -0.12)
      const geometry = leg.geometry as PlaneGeometry
      geometry.translate(0, -0.06, 0)
      legs.push(leg)
    }
    const holder = new Group()
    holder.add(reindeer)
    root.add(holder)
    reindeers.push({ holder, body: reindeer, offset })
  }

  const trailCount = 160
  const trail = createSparkleBuffer(trailCount, pixelRatio)
  const trailVelocity = new Float32Array(trailCount * 3)
  const trailLife = new Float32Array(trailCount)
  const trailMaxLife = new Float32Array(trailCount)
  let trailCursor = 0
  let emitBudget = 0
  root.add(trail.points)
  let accents = palette.accents

  const SPEED_PX = 150
  const PASS_GAP = 12
  const FIRST_PASS_DELAY = 1.5
  const CONVOY_HEIGHT_PX = 28
  const CONVOY_HEIGHT = 0.65
  const unitPx = CONVOY_HEIGHT_PX / CONVOY_HEIGHT
  const svgScale = () => viewport.widthPx / HERO_DOTTED_PATH.viewBoxWidth
  const lastOffset = REINDEER_OFFSETS[REINDEER_OFFSETS.length - 1]
  const passDuration = () => (track.length * svgScale() - lastOffset * unitPx) / SPEED_PX
  let cycleTime = passDuration() + PASS_GAP - FIRST_PASS_DELAY
  const tail = new Vector3()
  const ahead = new Vector3()
  const behind = new Vector3()

  const pointAt = (distance: number, out: Vector3) => {
    const lastIndex = track.points.length / 2 - 1
    const position = Math.min(Math.max(distance / track.step, 0), lastIndex)
    const i = Math.min(Math.floor(position), lastIndex - 1)
    const f = position - i
    const sx = track.points[i * 2] * (1 - f) + track.points[(i + 1) * 2] * f
    const sy = track.points[i * 2 + 1] * (1 - f) + track.points[(i + 1) * 2 + 1] * f
    const scale = svgScale()
    const h = halfHeightAt(0)
    const w = h * viewport.aspect
    out.set(((sx * scale) / viewport.widthPx) * 2 * w - w, h - ((HERO_DECORATION_TOP_PX + sy * scale) / viewport.heightPx) * 2 * h, 0)
    return out
  }

  const place = (object: Group, distance: number) => {
    pointAt(distance, object.position)
    pointAt(distance + 4, ahead)
    pointAt(distance - 4, behind)
    object.rotation.z = Math.atan2(ahead.y - behind.y, ahead.x - behind.x)
  }

  const objects = [sleigh, ...reindeers.map(({ holder }) => holder)]
  const setVisible = (visible: boolean) => {
    for (const object of objects) object.visible = visible
  }
  setVisible(false)

  return {
    object: root,
    setPalette: (p) => {
      bodyMaterial.color.set(p.sleigh)
      giftMaterials[0].color.set(p.accents[3] ?? p.accents[0])
      giftMaterials[1].color.set(p.accents[4] ?? p.accents[1])
      accents = p.accents
    },
    update: (dt, time) => {
      const duration = passDuration()
      cycleTime += dt
      if (cycleTime > duration + PASS_GAP) cycleTime = 0
      const flying = cycleTime < duration
      setVisible(flying)
      if (flying) {
        const scale = svgScale()
        const partScale = (CONVOY_HEIGHT_PX * ((2 * halfHeightAt(0)) / Math.max(viewport.heightPx, 1))) / CONVOY_HEIGHT
        const distance = (cycleTime * SPEED_PX) / scale
        for (const object of objects) object.scale.setScalar(partScale)
        place(sleigh, distance)
        for (const [i, reindeer] of reindeers.entries()) {
          place(reindeer.holder, distance + (reindeer.offset * unitPx) / scale)
          reindeer.body.position.y = 0.28 + Math.sin(time * 9 + i * 1.7) * 0.03
        }
        legs.forEach((leg, i) => {
          leg.rotation.z = Math.sin(time * 12 + (i % 2) * Math.PI + Math.floor(i / 4)) * 0.5
        })
        emitBudget += dt * 45
        while (emitBudget >= 1) {
          emitBudget -= 1
          tail.set(-0.62, rand(0.15, 0.45), 0)
          sleigh.localToWorld(tail)
          const i = trailCursor
          trailCursor = (trailCursor + 1) % trailCount
          trail.position.set([tail.x, tail.y, tail.z + rand(-0.1, 0.1)], i * 3)
          trailVelocity.set([rand(-0.15, 0.15), rand(-0.35, 0.05), 0], i * 3)
          trailMaxLife[i] = rand(1, 1.6)
          trailLife[i] = trailMaxLife[i]
          trail.size[i] = rand(7, 13)
          trail.shape[i] = Math.random() < 0.5 ? 1 : 0
          setColor(trail.color, i, pick(accents))
        }
      }
      for (let i = 0; i < trailCount; i++) {
        if (trailLife[i] <= 0) {
          trail.alpha[i] = 0
          continue
        }
        trailLife[i] -= dt
        trail.position[i * 3] += trailVelocity[i * 3] * dt
        trail.position[i * 3 + 1] += trailVelocity[i * 3 + 1] * dt
        trail.alpha[i] = Math.max(0, trailLife[i] / trailMaxLife[i])
      }
      trail.flush()
    },
  }
}

function createFireworks(viewport: Viewport, pixelRatio: number, palette: Palette): Layer {
  const SPARKS_PER_BURST = 90
  const count = SPARKS_PER_BURST * 7
  const buffer = createSparkleBuffer(count, pixelRatio)
  const velocity = new Float32Array(count * 3)
  const life = new Float32Array(count)
  const maxLife = new Float32Array(count)
  const baseSize = new Float32Array(count)
  let cursor = 0
  let nextBurst = 0.4
  let accents = palette.accents

  const burst = () => {
    const z = rand(-3, 1)
    const h = halfHeightAt(z)
    const w = h * viewport.aspect
    const pxToWorld = (2 * h) / Math.max(viewport.heightPx, 1)
    const cx = rand(-w * 0.9, w * 0.9)
    // Gerbe centrée sur le bord haut de la carte : sa moitié haute s'ouvre dans HERO_TOP_MARGIN_PX.
    const cy = h - rand(HERO_TOP_MARGIN_PX * 0.75, HERO_TOP_MARGIN_PX * 1.05) * pxToWorld
    const colors = [pick(accents), pick(accents)]
    const power = rand(40, 60) * pxToWorld * 1.4
    for (let k = 0; k < SPARKS_PER_BURST; k++) {
      const i = cursor
      cursor = (cursor + 1) % count
      const theta = rand(0, Math.PI * 2)
      const cosPhi = rand(-1, 1)
      const sinPhi = Math.sqrt(1 - cosPhi * cosPhi)
      const s = power * rand(0.75, 1)
      buffer.position.set([cx, cy, z], i * 3)
      velocity.set([s * sinPhi * Math.cos(theta), s * sinPhi * Math.sin(theta), s * cosPhi * 0.3], i * 3)
      maxLife[i] = rand(1.3, 2)
      life[i] = maxLife[i]
      baseSize[i] = rand(8, 13)
      buffer.shape[i] = Math.random() < 0.3 ? 1 : 0
      setColor(buffer.color, i, colors[k % 2])
    }
  }

  return {
    object: buffer.points,
    setPalette: (p) => {
      accents = p.accents
    },
    update: (dt) => {
      nextBurst -= dt
      if (nextBurst <= 0) {
        burst()
        nextBurst = rand(0.9, 1.8)
      }
      const drag = Math.exp(-1.4 * dt)
      for (let i = 0; i < count; i++) {
        if (life[i] <= 0) {
          buffer.alpha[i] = 0
          continue
        }
        life[i] -= dt
        const ix = i * 3
        velocity[ix] *= drag
        velocity[ix + 1] = velocity[ix + 1] * drag - 0.9 * dt
        velocity[ix + 2] *= drag
        buffer.position[ix] += velocity[ix] * dt
        buffer.position[ix + 1] += velocity[ix + 1] * dt
        buffer.position[ix + 2] += velocity[ix + 2] * dt
        const remaining = Math.max(0, life[i] / maxLife[i])
        buffer.alpha[i] = remaining ** 1.5
        buffer.size[i] = baseSize[i] * (0.4 + 0.6 * remaining)
      }
      buffer.flush()
    },
  }
}

/** Renvoie null si WebGL est indisponible : l'animation est décorative, son absence n'est pas une erreur. */
export function createFestiveScene(container: HTMLElement, season: FestiveSeason, options: { dark: boolean }): FestiveScene | null {
  let renderer: WebGLRenderer
  try {
    renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" })
  } catch {
    return null
  }
  const pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)
  renderer.setPixelRatio(pixelRatio)
  renderer.setClearColor(0x000000, 0)
  const canvas = renderer.domElement
  canvas.style.display = "block"
  canvas.style.width = "100%"
  canvas.style.height = "100%"
  container.appendChild(canvas)

  const scene = new Scene()
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 50)
  camera.position.z = CAMERA_Z
  const viewport: Viewport = { aspect: 1, widthPx: 1, heightPx: 1, pointer: { x: 0, y: 0, active: false } }

  const palette = () => PALETTES[dark ? "dark" : "light"]
  let dark = options.dark
  const { width, height } = container.getBoundingClientRect()
  viewport.aspect = width / Math.max(height, 1)
  viewport.widthPx = width
  viewport.heightPx = height
  const snowCount = Math.round(Math.min(600, Math.max(200, (width * height) / 1500)))
  const layers: Layer[] = []
  if (season === "noel") {
    layers.push(createSnow(viewport, snowCount, pixelRatio, palette()))
    const track = sampleTrack(HERO_DOTTED_PATH.d)
    if (track) layers.push(createSleigh(viewport, pixelRatio, palette(), track))
  } else {
    layers.push(createFireworks(viewport, pixelRatio, palette()))
  }
  for (const layer of layers) scene.add(layer.object)

  let paused = false
  const resize = () => {
    const rect = container.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    renderer.setSize(rect.width, rect.height, false)
    viewport.aspect = rect.width / rect.height
    viewport.widthPx = rect.width
    viewport.heightPx = rect.height
    camera.aspect = viewport.aspect
    camera.updateProjectionMatrix()
    for (const layer of layers) layer.resize?.()
    // setSize vide le canvas : en pause, sans boucle de rendu, il resterait blanc.
    if (paused) renderer.render(scene, camera)
  }
  resize()

  let inView = true
  let lastFrame = 0
  let time = 0
  const tick = (now: number) => {
    const dt = lastFrame ? Math.min((now - lastFrame) / 1000, 0.05) : 0
    lastFrame = now
    time += dt
    for (const layer of layers) layer.update(dt, time)
    renderer.render(scene, camera)
  }
  const syncLoop = () => {
    const running = !paused && inView && document.visibilityState === "visible"
    lastFrame = 0
    renderer.setAnimationLoop(running ? tick : null)
  }

  // Le canvas est en pointer-events: none pour ne rien capter du formulaire : on écoute la fenêtre.
  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return
    const rect = container.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width
    const y = (event.clientY - rect.top) / rect.height
    viewport.pointer.active = x >= 0 && x <= 1 && y >= 0 && y <= 1
    viewport.pointer.x = x * 2 - 1
    viewport.pointer.y = 1 - y * 2
  }
  window.addEventListener("pointermove", onPointerMove, { passive: true })
  document.addEventListener("visibilitychange", syncLoop)
  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(container)
  const intersectionObserver = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting
    syncLoop()
  })
  intersectionObserver.observe(container)
  syncLoop()

  return {
    setPaused: (value) => {
      paused = value
      syncLoop()
    },
    setDark: (value) => {
      dark = value
      for (const layer of layers) layer.setPalette(palette())
      if (paused) renderer.render(scene, camera)
    },
    dispose: () => {
      renderer.setAnimationLoop(null)
      window.removeEventListener("pointermove", onPointerMove)
      document.removeEventListener("visibilitychange", syncLoop)
      resizeObserver.disconnect()
      intersectionObserver.disconnect()
      scene.traverse((object) => {
        if (object instanceof Mesh || object instanceof Points) {
          object.geometry.dispose()
          const materials: Material[] = Array.isArray(object.material) ? object.material : [object.material]
          for (const material of materials) material.dispose()
        }
      })
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
