<script setup lang="ts">
// Gráficas apiladas con el mismo eje de tiempo. Ocupa una fila entera:
// ancho grande, panel redondeado, degradado bajo la línea, puntos de lectura
// bajo el cursor y etiqueta de tiempo.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { state, heaters, prettyName } from '../store/printer'
import { tele, tick, accelStream } from '../store/telemetry'

interface Series { key: string; label: string; color: string; dash?: boolean; fmt?: number }
interface Lane { id: string; title: string; unit: string; series: Series[]; min?: number; needs?: string }

const C = { orange: '#ff7a1a', blue: '#4ea8ff', green: '#3ecf8e', violet: '#c58cff', yellow: '#f5c542', pink: '#ff6b9a', red: '#ff6b6b', grey: '#8b94a0' }
const HEAT = [C.orange, C.blue, C.pink, C.yellow]

const hasBk = computed(() => state.objects.includes('boostkit'))
const hasChip = computed(() => !!state.settings.boostkit?.accel_chip)
const chipSuspended = computed(() => !!state.status.boostkit?.accel_chip?.suspended)

const lanes = computed<Lane[]>(() => [
  {
    id: 'temp', title: 'Temperatura', unit: '°C',
    series: heaters.value.flatMap((h, i) => [
      { key: 'temp:' + h, label: prettyName(h), color: HEAT[i % HEAT.length], fmt: 1 },
      { key: 'target:' + h, label: 'obj', color: HEAT[i % HEAT.length], dash: true, fmt: 0 },
    ]),
  },
  { id: 'vel', title: 'Velocidad', unit: 'mm/s', series: [{ key: 'vel', label: 'real', color: C.green, fmt: 1 }] },
  {
    id: 'acc', title: 'Aceleración', unit: 'mm/s²', needs: 'boostkit',
    series: [
      { key: 'acc_cmd', label: 'ordenada', color: C.yellow, fmt: 0 },
      { key: 'acc_meas', label: 'medida XY', color: C.violet, fmt: 0 },
    ],
  },
  { id: 'flow', title: 'Flujo', unit: 'mm³/s', series: [{ key: 'flow', label: 'volumétrico', color: C.blue, fmt: 2 }] },
  {
    id: 'adxl', title: 'Acelerómetro', unit: 'mm/s²', needs: 'chip',
    series: [
      { key: 'ax', label: 'X', color: C.red, fmt: 0 },
      { key: 'ay', label: 'Y', color: C.green, fmt: 0 },
      { key: 'az', label: 'Z', color: C.blue, fmt: 0 },
    ],
  },
  {
    id: 'fac', title: 'Factores', unit: '%',
    series: [
      { key: 'speed_f', label: 'vel', color: C.green, fmt: 0 },
      { key: 'flow_f', label: 'flujo', color: C.blue, fmt: 0 },
    ],
  },
])

const saved = JSON.parse(localStorage.getItem('bk.tele') ?? '{}')
const visible = ref<string[]>(saved.visible ?? ['temp', 'vel', 'acc', 'flow'])
const minutes = ref<number>(saved.minutes ?? 5)
const paused = ref(false)
watch([visible, minutes], () => localStorage.setItem('bk.tele', JSON.stringify({ visible: visible.value, minutes: minutes.value })), { deep: true })
function toggle(id: string) {
  const i = visible.value.indexOf(id)
  if (i >= 0) visible.value.splice(i, 1)
  else visible.value.push(id)
}
const shown = computed(() => lanes.value.filter((l) => visible.value.includes(l.id)))
const missing = (l: Lane) => (l.needs === 'boostkit' && !hasBk.value) || (l.needs === 'chip' && !hasChip.value)

const wantAccel = computed(() => visible.value.includes('adxl') || visible.value.includes('acc'))
watch([wantAccel, hasChip, () => state.klippy], () => accelStream(wantAccel.value && state.klippy === 'ready'), { immediate: true })
onBeforeUnmount(() => accelStream(false))

const cv = ref<HTMLCanvasElement>()
const hoverX = ref<number | null>(null)
const BODY = 230            // altura fija del bloque de pistas: la tarjeta no crece
const HEAD = 16
const L = 46
const R = 8
const LANE_H = computed(() => Math.max(44, Math.min(72, BODY / Math.max(1, shown.value.length))))
const height = computed(() => Math.round(LANE_H.value * shown.value.length))

function niceMax(v: number) {
  if (!(v > 0)) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p) return m * p
  return 10 * p
}
const fmtNum = (v: number, d = 1) => (isFinite(v) ? v.toFixed(d) : '—')
function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(x + w, y, x + w, y + h, r)
  g.arcTo(x + w, y + h, x, y + h, r)
  g.arcTo(x, y + h, x, y, r)
  g.arcTo(x, y, x + w, y, r)
  g.closePath()
}

function draw() {
  const c = cv.value
  if (!c) return
  const dpr = window.devicePixelRatio || 1
  const w = c.clientWidth
  const h = height.value
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr)
    c.height = Math.round(h * dpr)
  }
  const g = c.getContext('2d')!
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  g.clearRect(0, 0, w, h)
  const T = tele.t
  const tEnd = T.length ? T[T.length - 1] : Date.now()
  const span = minutes.value * 60000
  const t0 = tEnd - span
  let i0 = T.length
  while (i0 > 0 && T[i0 - 1] >= t0) i0--
  const W = w - L - R
  const xOf = (t: number) => L + ((t - t0) / span) * W

  let hi = T.length - 1
  if (hoverX.value !== null && T.length) {
    const th = t0 + ((hoverX.value - L) / W) * span
    let lo = i0, up = T.length - 1
    while (lo < up) { const m = (lo + up) >> 1; if (T[m] < th) lo = m + 1; else up = m }
    hi = lo
  }

  shown.value.forEach((lane, li) => {
    const lh = LANE_H.value
    const y0 = li * lh + 4
    const top = y0 + HEAD + 4
    const bot = y0 + lh - 6
    let mx = 0
    for (const s of lane.series) {
      const a = tele.s[s.key]
      if (!a) continue
      for (let i = i0; i < a.length; i++) if (a[i] > mx) mx = a[i]
    }
    mx = niceMax(mx * 1.08)
    const yOf = (v: number) => bot - (v / mx) * (bot - top)

    // panel de la pista
    g.fillStyle = li % 2 ? 'rgba(255,255,255,.018)' : 'rgba(255,255,255,.032)'
    roundRect(g, L - 6, y0, W + 12, lh - 8, 9)
    g.fill()
    g.strokeStyle = 'rgba(255,255,255,.05)'
    g.stroke()

    // rejilla
    g.save()
    g.setLineDash([3, 5])
    g.strokeStyle = 'rgba(255,255,255,.07)'
    g.lineWidth = 1
    for (const f of [0.5, 1]) {
      const y = Math.round(yOf(mx * f)) + 0.5
      g.beginPath(); g.moveTo(L - 6, y); g.lineTo(L + W + 6, y); g.stroke()
    }
    g.restore()
    g.fillStyle = '#6b7480'
    g.font = '9.5px ui-monospace, monospace'
    g.textAlign = 'right'
    g.fillText(mx >= 1000 ? (mx / 1000).toFixed(mx % 1000 ? 1 : 0) + 'k' : String(+mx.toFixed(2)), L - 10, top + 7)
    g.fillText('0', L - 10, bot)

    // series con degradado + brillo
    lane.series.forEach((s, si) => {
      const a = tele.s[s.key]
      if (!a) return
      let pts: [number, number][] = []
      for (let i = i0; i < a.length; i++) {
        const v = a[i]
        if (!isFinite(v)) { if (pts.length > 1) { drawSeg(g, pts, s, mx, yOf, xOf, lane, si, false, bot) } ; pts = []; continue }
        pts.push([xOf(T[i]), yOf(v)])
      }
      if (pts.length > 1) drawSeg(g, pts, s, mx, yOf, xOf, lane, si, true, bot)
    })

    // etiqueta de pista
    g.font = '600 11.5px Inter, system-ui, sans-serif'
    g.fillStyle = '#d3d9e0'
    g.textAlign = 'left'
    g.fillText(lane.title, L + 2, y0 + 12)
    let x = L + 2 + g.measureText(lane.title).width + 10
    g.font = '10.5px ui-monospace, monospace'
    if (missing(lane)) {
      g.fillStyle = '#6b7480'
      g.fillText(lane.needs === 'chip' ? 'falta [boostkit] accel_chip:' : 'falta el extra [boostkit]', x, y0 + 12)
    } else if (lane.needs === 'chip' && chipSuspended.value) {
      const txt = '‖ chip en uso (homing/sonda)'
      g.fillStyle = '#e0b341'
      g.fillText(txt, x, y0 + 12)
      x += g.measureText(txt).width + 20
    }
    for (const s of lane.series) {
      const a = tele.s[s.key]
      const v = a?.[hi]
      if (s.dash && !(v > 0)) continue
      const txt = `${s.label} ${fmtNum(v, s.fmt ?? 1)}`
      g.fillStyle = s.dash ? '#8b94a0' : s.color
      if (!s.dash) { g.fillRect(x, y0 + 7, 8, 3) }
      else { g.fillRect(x, y0 + 8, 8, 1) }
      g.fillStyle = s.dash ? '#8b94a0' : '#eef1f5'
      g.fillText(txt, x + 11, y0 + 12)
      x += g.measureText(txt).width + 20
    }
    g.fillStyle = '#6b7480'
    g.textAlign = 'right'
    g.fillText(lane.unit, L + W + 2, y0 + 12)
    g.textAlign = 'left'
  })

  // eje de tiempo abajo
  g.font = '9.5px ui-monospace, monospace'
  g.fillStyle = '#6b7480'
  const stepSec = span <= 60000 ? 10 : span <= 300000 ? 30 : span <= 900000 ? 60 : 300
  const lastSec = Math.floor(tEnd / 1000)
  for (let s = lastSec - (span / 1000) + 1; s <= lastSec; s += stepSec) {
    if (s % stepSec !== 0) continue
    const x = xOf(s * 1000)
    if (x < L - 10) continue
    const ago = lastSec - s
    const lbl = ago < 1 ? 'ahora' : ago >= 60 ? `-${Math.floor(ago / 60)}m${String(ago % 60).padStart(2, '0')}` : `-${ago}s`
    g.fillText(lbl, Math.min(x, w - 30), h - 2)
    g.strokeStyle = 'rgba(255,255,255,.08)'
    g.beginPath(); g.moveTo(x, h - 14); g.lineTo(x, h - 11); g.stroke()
  }

  // cursor
  if (hoverX.value !== null && T.length && hi >= i0 && hi < T.length) {
    const x = Math.round(xOf(T[hi])) + 0.5
    g.strokeStyle = 'rgba(255,176,102,.55)'
    g.lineWidth = 1
    g.beginPath(); g.moveTo(x, 4); g.lineTo(x, h - 14); g.stroke()
    shown.value.forEach((lane, li) => {
      const lh = LANE_H.value
      const top = li * lh + 4 + HEAD + 4
      const bot = li * lh + 4 + lh - 6
      let mx = 0
      for (const s of lane.series) {
        const arr = tele.s[s.key]
        if (!arr) continue
        for (let i = i0; i < arr.length; i++) if (arr[i] > mx) mx = arr[i]
      }
      mx = niceMax(mx * 1.08)
      const yOf = (v: number) => bot - (v / mx) * (bot - top)
      for (const s of lane.series) {
        const v = tele.s[s.key]?.[hi]
        if (!isFinite(v) || (s.dash && !(v > 0))) continue
        g.beginPath()
        g.arc(x, yOf(v), 3.4, 0, Math.PI * 2)
        g.fillStyle = s.color
        g.fill()
        g.strokeStyle = '#0e1013'
        g.lineWidth = 1.5
        g.stroke()
      }
    })
  }
}

function drawSeg(g: CanvasRenderingContext2D, pts: [number, number][], s: Series, _mx: number, yOf: any, xOf: any, lane: Lane, si: number, fill: boolean, base: number) {
  g.save()
  if (fill && !s.dash) {
    const grad = g.createLinearGradient(0, base - 40, 0, base)
    grad.addColorStop(0, hexA(s.color, 0.28))
    grad.addColorStop(1, hexA(s.color, 0.02))
    g.beginPath()
    g.moveTo(pts[0][0], base)
    for (const p of pts) g.lineTo(p[0], p[1])
    g.lineTo(pts[pts.length - 1][0], base)
    g.closePath()
    g.fillStyle = grad
    g.fill()
  }
  g.beginPath()
  for (let i = 0; i < pts.length; i++) (i ? g.lineTo : g.moveTo).call(g, pts[i][0], pts[i][1])
  g.setLineDash(s.dash ? [4, 4] : [])
  g.globalAlpha = s.dash ? 0.65 : 1
  g.strokeStyle = s.color
  g.lineWidth = s.dash ? 1.1 : 1.7
  g.lineJoin = 'round'
  g.lineCap = 'round'
  if (!s.dash && si === 0) { g.shadowColor = hexA(s.color, 0.55); g.shadowBlur = 6 }
  g.stroke()
  g.restore()
}
function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

let raf = 0
function schedule() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw() }) }
watch(tick, () => !paused.value && schedule())
watch([shown, minutes, hoverX, paused], schedule, { deep: true })
let ro: ResizeObserver | undefined
onMounted(() => { ro = new ResizeObserver(schedule); ro.observe(cv.value!); schedule() })
onBeforeUnmount(() => ro?.disconnect())
function onMove(ev: MouseEvent) {
  const r = cv.value!.getBoundingClientRect()
  hoverX.value = ev.clientX - r.left >= L - 6 ? ev.clientX - r.left : null
}
</script>

<template>
  <section class="card tele">
    <h2>
      Gráficas
      <span class="spacer" />
      <div class="seg mini">
        <button v-for="m in [1, 5, 15, 30]" :key="m" :class="{ on: minutes === m }" @click="minutes = m">{{ m }}m</button>
      </div>
      <button class="btn sm" :class="{ on: paused }" :title="paused ? 'Reanudar' : 'Congelar'" @click="paused = !paused">{{ paused ? '▶' : '❚❚' }}</button>
    </h2>
    <div class="chips">
      <button v-for="l in lanes" :key="l.id" class="chip" :class="{ on: visible.includes(l.id) }" @click="toggle(l.id)">{{ l.title }}</button>
      <span class="grow" />
      <span class="mute small">pasa el ratón por encima para leer todos a la vez</span>
    </div>
    <canvas ref="cv" :style="{ height: height + 'px' }" @mousemove="onMove" @mouseleave="hoverX = null" />
  </section>
</template>

<style scoped>
canvas { width: 100%; display: block; cursor: crosshair; }
.chips { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; margin-bottom: 6px; }
.chip { background: transparent; border: 1px solid var(--line); border-radius: 99px; padding: 1px 10px; font-size: 11.5px; color: var(--mute); cursor: pointer; }
.chip.on { border-color: color-mix(in srgb, var(--accent) 60%, var(--line)); color: var(--text); background: color-mix(in srgb, var(--accent) 12%, transparent); }
.seg.mini button { padding: 2px 8px; font-size: 11.5px; }
</style>
