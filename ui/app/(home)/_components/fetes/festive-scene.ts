import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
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

type Viewport = { aspect: number; heightPx: number; pointer: { x: number; y: number; active: boolean } }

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

function createSleigh(viewport: Viewport, pixelRatio: number, palette: Palette): Layer {
  const bodyMaterial = new MeshBasicMaterial({ color: palette.sleigh, transparent: true })
  const giftMaterials = [new MeshBasicMaterial({ color: palette.accents[3] }), new MeshBasicMaterial({ color: palette.accents[4] ?? palette.accents[1] })]
  const root = new Group()
  const { group: convoy, add } = silhouette(bodyMaterial)
  root.add(convoy)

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
  add(new ShapeGeometry(body), 0, 0)
  add(new PlaneGeometry(1.12, 0.035), -0.05, -0.12)
  add(new RingGeometry(0.045, 0.08, 16, 1, -Math.PI / 2, Math.PI * 1.4), 0.52, -0.06)
  add(new PlaneGeometry(0.035, 0.14), -0.4, -0.05)
  add(new PlaneGeometry(0.035, 0.14), 0.18, -0.05)
  add(new PlaneGeometry(0.2, 0.18), -0.25, 0.27, 0.08, giftMaterials[0])
  add(new PlaneGeometry(0.15, 0.14), -0.06, 0.24, -0.1, giftMaterials[1])
  add(new PlaneGeometry(0.75, 0.012), 0.82, 0.2, 0.08)

  const legs: Mesh[] = []
  const reindeers: Group[] = []
  for (const offsetX of [1.05, 1.72]) {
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
    reindeer.position.set(offsetX, 0.05, 0)
    convoy.add(reindeer)
    reindeers.push(reindeer)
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

  const PASS_DURATION = 11
  const PASS_GAP = 16
  const FIRST_PASS_DELAY = 1.5
  let curve: CatmullRomCurve3 | null = null
  let cycleTime = PASS_DURATION + PASS_GAP - FIRST_PASS_DELAY
  const z = -1
  const tangent = new Vector3()
  const tail = new Vector3()

  const BAND_CENTER_PX = HERO_TOP_MARGIN_PX / 2
  const CONVOY_HEIGHT_PX = 30
  const CONVOY_HEIGHT = 0.65
  const buildCurve = () => {
    const h = halfHeightAt(z)
    const w = h * viewport.aspect
    const pxToWorld = (2 * h) / Math.max(viewport.heightPx, 1)
    const scale = (CONVOY_HEIGHT_PX * pxToWorld) / CONVOY_HEIGHT
    const y = h - BAND_CENTER_PX * pxToWorld
    const wave = 5 * pxToWorld
    convoy.scale.setScalar(scale)
    curve = new CatmullRomCurve3([
      new Vector3(-w - 2.2 * scale, y - wave, z),
      new Vector3(-w * 0.4, y + wave, z),
      new Vector3(w * 0.2, y - wave, z),
      new Vector3(w + 0.8 * scale, y + wave, z),
    ])
  }
  buildCurve()
  convoy.visible = false

  return {
    object: root,
    resize: buildCurve,
    setPalette: (p) => {
      bodyMaterial.color.set(p.sleigh)
      giftMaterials[0].color.set(p.accents[3] ?? p.accents[0])
      giftMaterials[1].color.set(p.accents[4] ?? p.accents[1])
      accents = p.accents
    },
    update: (dt, time) => {
      cycleTime += dt
      if (cycleTime > PASS_DURATION + PASS_GAP) {
        cycleTime = 0
        buildCurve()
      }
      const flying = cycleTime < PASS_DURATION && curve !== null
      convoy.visible = flying
      if (flying && curve) {
        const t = cycleTime / PASS_DURATION
        const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
        const progress = 0.15 * t + 0.85 * eased
        convoy.position.copy(curve.getPointAt(progress))
        curve.getTangentAt(progress, tangent)
        convoy.rotation.z = Math.atan2(tangent.y, tangent.x) * 0.6
        reindeers.forEach((reindeer, i) => {
          reindeer.position.y = 0.05 + Math.sin(time * 9 + i * 1.7) * 0.03
        })
        legs.forEach((leg, i) => {
          leg.rotation.z = Math.sin(time * 12 + (i % 2) * Math.PI + Math.floor(i / 4)) * 0.5
        })
        emitBudget += dt * 45
        while (emitBudget >= 1) {
          emitBudget -= 1
          tail.set(-0.62, rand(0.05, 0.35), 0)
          convoy.localToWorld(tail)
          const i = trailCursor
          trailCursor = (trailCursor + 1) % trailCount
          trail.position.set([tail.x, tail.y, tail.z + rand(-0.1, 0.1)], i * 3)
          trailVelocity.set([rand(-0.25, 0.05), rand(-0.35, 0.05), 0], i * 3)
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
  const viewport: Viewport = { aspect: 1, heightPx: 1, pointer: { x: 0, y: 0, active: false } }

  const palette = () => PALETTES[dark ? "dark" : "light"]
  let dark = options.dark
  const { width, height } = container.getBoundingClientRect()
  viewport.aspect = width / Math.max(height, 1)
  viewport.heightPx = height
  const snowCount = Math.round(Math.min(600, Math.max(200, (width * height) / 1500)))
  const layers: Layer[] =
    season === "noel" ? [createSnow(viewport, snowCount, pixelRatio, palette()), createSleigh(viewport, pixelRatio, palette())] : [createFireworks(viewport, pixelRatio, palette())]
  for (const layer of layers) scene.add(layer.object)

  let paused = false
  const resize = () => {
    const rect = container.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    renderer.setSize(rect.width, rect.height, false)
    viewport.aspect = rect.width / rect.height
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
