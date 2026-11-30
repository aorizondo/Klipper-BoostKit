<script setup lang="ts">
// Ajustes en pestañas: Impresión (velocidad/flujo/ventilador/PA), Movimiento
// (velocidad y aceleración globales, esquinas y tope por eje) y Motores (corriente).
// Todos con tope suave (🔒), tope duro absoluto y confirmación en saltos grandes.
import { computed, ref } from 'vue'
import { state, gcode, fans, prettyName, ready, toast } from '../store/printer'
import BkSlider from './BkSlider.vue'

const tab = ref<'print' | 'move' | 'motor'>((localStorage.getItem('bk.stab') as any) ?? 'print')
localStorage.setItem('bk.stab', tab.value)

const cfg = computed(() => state.settings.printer ?? {})
const th = computed(() => state.status.toolhead ?? {})
const gm = computed(() => state.status.gcode_move ?? {})
const ex = computed(() => state.status.extruder ?? {})
const maxVel = computed(() => cfg.value.max_velocity ?? 150)
const maxAcc = computed(() => cfg.value.max_accel ?? 2500)

// tope duro: nunca por encima de lo de printer.cfg más un margen acotado
const velCap = computed(() => ({ soft: maxVel.value, hard: Math.round(maxVel.value * 1.25) }))
const accCap = computed(() => ({ soft: maxAcc.value, hard: Math.round(maxAcc.value * 1.5) }))
const flowCap = { soft: 115, hard: 150 }
const speedCap = { soft: 150, hard: 300 }
const tempCap = () => {
  const mt = state.settings.extruder?.max_temp ?? 270
  return { soft: Math.round(mt - 10), hard: mt }
}

// corriente de motores: MK4 con PWM (output_pin _vref_*) o drivers TMC
const vrefs = computed(() =>
  Object.keys(state.status).filter((o) => o.startsWith('output_pin _vref')).sort()
)
const tmc = computed(() =>
  Object.keys(state.status).filter((o) => /^tmc\d+ stepper_/.test(o)).sort()
)
function pinAmps(pin: string) {
  const s = state.status[pin]
  const scale = state.settings[pin]?.scale ?? 1
  return Math.round(((s?.value ?? 0) * scale) * 1000)
}
const CURRENT_TOPE = 1500
const current = ref<Record<string, number>>({})
function setCurrentVref(pin: string, mA: number) {
  gcode(`SET_PIN PIN=${pin} VALUE=${(mA / 1000 / (state.settings[pin]?.scale ?? 1)).toFixed(4)}`)
}
function setTmc(obj: string, amps: number) {
  const stepper = obj.split(' ')[1]
  gcode(`SET_TMC_CURRENT STEPPER=${stepper} CURRENT=${(amps / 1000).toFixed(3)}`)
}
const vrefLabel = (p: string) => ({ '_vref_xy': 'XY', '_vref_z': 'Z', '_vref_e': 'E' }[p.replace('output_pin ', '')] ?? p)

function fanSet(f: string, pct: number) {
  if (f === 'fan') gcode(`M106 S${Math.round((pct / 100) * 255)}`)
  else gcode(`SET_FAN_SPEED FAN=${f.replace(/^fan_generic /, '')} SPEED=${(pct / 100).toFixed(2)}`)
}

// tope por eje
const limits = computed(() => state.status.boostkit?.axis_limits ?? { velocity: [0, 0, 0], accel: [0, 0, 0] })
const ax = ref<'X' | 'Y' | 'Z'>('X')
const i = computed(() => 'XYZ'.indexOf(ax.value))
const axV = computed(() => limits.value.velocity?.[i.value] ?? 0)
const axA = computed(() => limits.value.accel?.[i.value] ?? 0)
const setAxis = (kind: 'VELOCITY' | 'ACCEL', v: number) => {
  gcode(`AXIS_LIMIT AXIS=${ax.value} ${kind}=${v}`)
  toast(`${ax.value}: ${kind === 'VELOCITY' ? 'velocidad' : 'aceleración'} ${v === 0 ? 'sin tope' : v}`, 'ok', 2500)
}
const clearAxis = () => gcode(`AXIS_LIMIT AXIS=${ax.value} ENABLE=1`)

// pressure advance a la vista
function setPa(v: number) { gcode(`SET_PRESSURE_ADVANCE ADVANCE=${v}`) }
function setSm(v: number) { gcode(`SET_PRESSURE_ADVANCE SMOOTH_TIME=${v}`) }
</script>

<template>
  <section class="card">
    <h2>
      <div class="seg tabs">
        <button :class="{ on: tab === 'print' }" @click="tab = 'print'">Impresión</button>
        <button :class="{ on: tab === 'move' }" @click="tab = 'move'">Movimiento</button>
        <button :class="{ on: tab === 'motor' }" @click="tab = 'motor'">Motores</button>
      </div>
    </h2>

    <!-- ---------------------------------------------------- impresión -->
    <template v-if="tab === 'print'">
      <BkSlider label="Velocidad" unit="%" :min="10" :max="speedCap.hard" :presets="[50, 75, 100, 125, 150]"
        :value="(gm.speed_factor ?? 1) * 100" :cap="speedCap" :jump="40" :disabled="!ready"
        confirm="Esto va sobre lo que dice el slicer. Pasa de 150%?"
        @commit="(v) => gcode(`M220 S${Math.round(v)}`)" />
      <BkSlider label="Flujo" unit="%" :min="50" :max="flowCap.hard" :presets="[85, 95, 100, 105, 115]"
        :value="(gm.extrude_factor ?? 1) * 100" :cap="flowCap" :jump="20" :disabled="!ready"
        confirm="Flujo fuera de la sección segura (más de 115% extruye de más). ¿Seguro?"
        @commit="(v) => gcode(`M221 S${Math.round(v)}`)" />
      <BkSlider v-for="f in fans" :key="f" :label="'Vent. ' + prettyName(f)" unit="%" :min="0" :max="100"
        :presets="[0, 30, 50, 75, 100]" :value="(state.status[f]?.speed ?? 0) * 100" :disabled="!ready"
        @commit="(v) => fanSet(f, v)" />
      <div class="sep" />
      <BkSlider label="Pressure adv." :min="0" :max="1" :step="0.005" :decimals="3"
        :value="ex.pressure_advance ?? 0" :presets="[0, 0.02, 0.04, 0.06, 0.08, 0.1, 0.2, 0.5]"
        :jump="0.1" :disabled="!ready" :confirm="(v) => `Pressure advance ${v}: valor de prueba. Fijarlo solo con retira de la torre.`"
        @commit="setPa" />
      <BkSlider label="Smooth time" unit=" s" :min="0" :max="0.2" :step="0.005" :decimals="3"
        :value="ex.smooth_time ?? 0.04" :presets="[0.02, 0.04, 0.06]" :disabled="!ready" @commit="setSm" />
      <p class="hint">Velocidad y flujo son porcentajes sobre el slicer. El original de Marlin (M900) aquí
        es «pressure advance»; para fijarlo: <code>pressure_advance</code> en [extruder] de printer.cfg.</p>
    </template>

    <!-- ---------------------------------------------------- movimiento -->
    <template v-else-if="tab === 'move'">
      <BkSlider label="Vel. global" unit=" mm/s" :min="10" :max="velCap.hard" :step="5"
        :value="th.max_velocity ?? 0" :cap="velCap" :jump="50" :disabled="!ready"
        :presets="[100, maxVel]"
        :confirm="() => `printer.cfg dice ${maxVel} mm/s. Pasar por encima solo en pruebas.`"
        @commit="(v) => gcode(`SET_VELOCITY_LIMIT VELOCITY=${v}`)" />
      <BkSlider label="Acel. global" unit=" mm/s²" :min="100" :max="accCap.hard" :step="100"
        :value="th.max_accel ?? 0" :cap="accCap" :jump="800" :disabled="!ready"
        :presets="[500, 1000, 2000, maxAcc]"
        :confirm="() => `printer.cfg dice ${maxAcc} mm/s². Más aceleración = pérdida de pasos.`"
        @commit="(v) => gcode(`SET_VELOCITY_LIMIT ACCEL=${v}`)" />
      <BkSlider label="Esquinas (jerk)" :min="1" :max="20" :step="0.5" :decimals="1"
        :value="th.square_corner_velocity ?? 5" :cap="{ soft: 10, hard: 20 }" :jump="3" :disabled="!ready"
        :presets="[2, 5, 8, 10]" confirm="Klipper no tiene jerk por eje; este valor es global. ¿Subirlo?"
        @commit="(v) => gcode(`SET_VELOCITY_LIMIT SQUARE_CORNER_VELOCITY=${v}`)" />
      <BkSlider label="Mín. recorrido" unit="%" :min="0" :max="90" :step="5"
        :value="Math.round((th.minimum_cruise_ratio ?? 0.5) * 100)" :cap="{ soft: 60, hard: 90 }" :jump="25"
        :disabled="!ready" :presets="[0, 25, 50]"
        confirm="Sube la parada entre trazos. Muy alto = la impresora va a tirones. ¿Seguro?"
        @commit="(v) => gcode(`SET_VELOCITY_LIMIT MINIMUM_CRUISE_RATIO=${(v / 100).toFixed(2)}`)" />
      <div class="sep" />
      <div class="row">
        <span class="mute small">Tope por eje</span>
        <div class="seg mini">
          <button v-for="a in ['X', 'Y', 'Z']" :key="a" :class="{ on: ax === a }" @click="ax = a as any">{{ a }}</button>
        </div>
        <span class="grow" />
        <span class="mute small">Klipper no lo trae: el extra lo aplica a cada movimiento</span>
      </div>
      <BkSlider :label="ax + ' vel.'" unit=" mm/s" :min="0" :max="Math.round(velCap.hard)" :step="5"
        :value="axV" :cap="{ soft: 0, hard: velCap.hard }" :disabled="!ready"
        confirm="Sin tope hasta ahora. Dejar un tope de velocidad a este eje?"
        @commit="(v) => setAxis('VELOCITY', v)" />
      <BkSlider :label="ax + ' acel.'" unit=" mm/s²" :min="0" :max="accCap.hard" :step="100"
        :value="axA" :cap="{ soft: 0, hard: accCap.hard }" :disabled="!ready"
        confirm="Sin tope hasta ahora. Dejar un tope de aceleración a este eje?"
        @commit="(v) => setAxis('ACCEL', v)" />
      <div class="row" style="margin-top:4px">
        <button class="btn sm" :disabled="!ready || (axV === 0 && axA === 0)" @click="clearAxis">Quitar tope de {{ ax }}</button>
        <span class="mute small">0 = sin tope (por defecto). Bajar de 15 mm/s en XY rompe el homing por choque.</span>
      </div>
    </template>

    <!-- ---------------------------------------------------- motores -->
    <template v-else>
      <template v-if="vrefs.length">
        <BkSlider v-for="p in vrefs" :key="p" :label="'Corriente ' + vrefLabel(p)" unit=" mA" :min="100"
          :max="CURRENT_TOPE" :step="25" :value="current[p] ?? pinAmps(p)"
          :cap="{ soft: 1000, hard: CURRENT_TOPE }" :jump="250" :disabled="!ready"
          :presets="[350, 500, 800, 1000]"
          confirm="Más corriente = más calor y más vibración. ¿Seguro?"
          @commit="(v) => { current[p] = v; setCurrentVref(p, v) }" />
        <p class="hint">MK4: PWM sobre el Vref de los A4988 (lo mismo que <code>M907</code>, tope 1500 mA).
          X e Y comparten un canal. Cambia solo en caliente; al reiniciar vuelve a printer.cfg.</p>
      </template>
      <template v-else-if="tmc.length">
        <BkSlider v-for="o in tmc" :key="o" :label="'Corriente ' + o.split(' ')[1]" unit=" mA" :min="100"
          :max="1500" :step="50" :value="Math.round(((state.status[o]?.run_current) ?? 0) * 1000)"
          :cap="{ soft: 1000, hard: 1500 }" :jump="250" :disabled="!ready"
          :presets="[500, 800, 1000]"
          confirm="Más corriente = más calor y más vibración. ¿Seguro?"
          @commit="(v) => gcode(`SET_TMC_CURRENT STEPPER=${o.split(' ')[1]} CURRENT=${(v / 1000).toFixed(3)}`)" />
        <p class="hint">Drivers TMC: <code>SET_TMC_CURRENT</code>. Cambia solo en caliente.</p>
      </template>
      <p v-else class="mute">No hay objetos de corriente de motores (<code>output_pin _vref_*</code> ni TMC).</p>
      <div class="sep" />
      <div class="kv small">
        <span>max_vel / max_accel</span><span class="mono">{{ maxVel }} mm/s · {{ maxAcc }} mm/s²</span>
        <span>Esquinas</span><span class="mono">{{ th.square_corner_velocity ?? '—' }} mm/s</span>
        <span>Velocity/Flow factor</span><span class="mono">{{ ((gm.speed_factor ?? 1) * 100).toFixed(0) }}% / {{ ((gm.extrude_factor ?? 1) * 100).toFixed(0) }}%</span>
      </div>
    </template>
  </section>
</template>

<style scoped>
.tabs button { padding: 3px 10px; font-size: 12px; text-transform: none; letter-spacing: 0; }
.hint { margin-top: 6px; }
code { background: var(--bg); padding: 0 4px; border-radius: 4px; font-family: var(--mono); font-size: 11.5px; }
.seg.mini button { padding: 3px 9px; font-size: 12px; text-transform: none; letter-spacing: 0; }
</style>
