<script setup lang="ts">
// Deslizador con tope de seguridad: sección suave (hay que desbloquear 🔓),
// tope duro absoluto y confirmación si cambia mucho de golpe.
// Envía solo al soltar, y siempre muestra el valor real de la impresora.
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { confirmBox } from '../store/confirm'

const props = withDefaults(
  defineProps<{
    label: string
    value: number
    min: number
    max: number
    step?: number
    unit?: string
    presets?: number[]
    decimals?: number
    disabled?: boolean
    target?: number | null
    color?: string
    /** tope: soft = con aviso y seccionado, hard = nunca pasa de aquí */
    cap?: { soft: number; hard: number }
    /** si el salto desde el valor actual es mayor que esto, pide confirmación */
    jump?: number
    /** texto de la confirmación, o función que recibe el valor nuevo */
    confirm?: string | ((v: number) => string)
  }>(),
  { step: 1, unit: '', decimals: 0, disabled: false, target: null, color: '', cap: undefined, jump: 0, confirm: undefined }
)
const emit = defineEmits<{ commit: [value: number] }>()

const dragging = ref(false)
const armed = ref(false)
const set = computed(() => props.target ?? props.value)
const local = ref(set.value)
watch(set, (v) => { if (!dragging.value) { local.value = v; if (v <= (props.cap?.soft ?? Infinity)) armed.value = false } })

const fmt = (v: number) => (isFinite(v) ? v.toFixed(props.decimals) : '—')
const confirmText = (v: number) => typeof props.confirm === 'function' ? props.confirm(v) : props.confirm
const pct = (v: number) => `${((v - props.min) / (props.max - props.min)) * 100}%`
const barPct = computed(() => pct(local.value))
const softPct = computed(() => (props.cap ? pct(props.cap.soft) : null))
const bandPct = computed(() =>
  props.cap ? Math.max(0, ((props.cap.hard - props.cap.soft) / (props.max - props.min)) * 100) : 0)
const overCap = computed(() => !!props.cap && local.value > props.cap.soft)

async function commit(raw: number) {
  dragging.value = false
  if (!props.cap) {
    local.value = raw
    emit('commit', raw)
    return
  }
  const { soft, hard } = props.cap
  let v = raw
  if (v > hard) v = hard
  // sección "seccionada": pedir permiso
  if (v > soft && !armed.value) {
    if (await confirmBox(props.label, confirmText(v) ?? `"${props.label}" limitado a ${fmt(soft)}${props.unit}. Pasar a ${fmt(v)}${props.unit}?`)) {
      armed.value = true
    } else {
      v = Math.min(v, soft)
    }
  }
  if (v <= soft) armed.value = false
  // salto grande
  if (props.jump && Math.abs(v - set.value) >= props.jump) {
    if (!(await confirmBox(props.label, `${confirmText(v) ?? props.label}: de ${fmt(set.value)}${props.unit} a ${fmt(v)}${props.unit}. ¿Seguro?}`, true))) {
      v = set.value
    }
  }
  local.value = v
  emit('commit', v)
}
function onNum(ev: Event) {
  const v = parseFloat((ev.target as HTMLInputElement).value)
  if (!isNaN(v)) void commit(v)
}
const menu = ref(false)
const root = ref<HTMLElement>()
const outside = (ev: MouseEvent) => { if (menu.value && root.value && !root.value.contains(ev.target as Node)) menu.value = false }
document.addEventListener('mousedown', outside)
onBeforeUnmount(() => document.removeEventListener('mousedown', outside))
</script>

<template>
  <div ref="root" class="bks" :class="{ disabled, over: overCap }" :style="color ? { '--accent': color } : {}">
    <span class="lbl" :title="label">{{ label }}</span>
    <span class="live mono" :class="{ hot: target !== null && target > 0, warn: overCap }">{{ fmt(value) }}<small>{{ unit }}</small></span>
    <span class="track">
      <input
        type="range" :min="min" :max="max" :step="step" :value="local" :disabled="disabled"
        :style="{ '--p': barPct }"
        @input="dragging = true; local = +($event.target as HTMLInputElement).value"
        @change="commit(+($event.target as HTMLInputElement).value)"
      />
      <i v-if="softPct" class="soft" :style="{ left: softPct, width: bandPct + '%' }" title="tope: pulsar 🔓 para pasar" />
    </span>
    <input class="num" type="number" :min="min" :max="max" :step="step" :value="fmt(local)" :disabled="disabled"
           @change="onNum" @keydown.enter="onNum" />
    <button v-if="cap" class="lock" :class="{ on: armed }" :title="armed ? 'tope desbloqueado' : `tope ${fmt(cap.soft)}${unit}`"
            @click="armed = !armed">{{ armed ? '🔓' : '🔒' }}</button>
    <button v-if="presets?.length" class="more" :disabled="disabled" title="atajos" @click="menu = !menu">▾</button>
    <span v-else-if="!cap" class="more-sp" />
    <div v-if="menu" class="pop">
      <button v-for="p in presets" :key="p" class="btn sm" :class="{ on: Math.abs(set - p) < step / 2 }" @click="menu = false; commit(p)">{{ p }}{{ unit }}</button>
    </div>
  </div>
</template>

<style scoped>
.bks { position: relative; display: grid; grid-template-columns: 84px 58px 1fr 58px auto 20px; align-items: center; gap: 7px; height: 30px; }
.lbl { font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.live { font-size: 13px; font-weight: 600; text-align: right; }
.live.hot { color: var(--accent2); }
.live.warn { color: var(--warn); }
.live small { font-size: 10px; color: var(--mute); margin-left: 1px; font-weight: 400; }
.track { position: relative; display: block; }
.soft { position: absolute; top: 0; bottom: 0; border-left: 1px solid color-mix(in srgb, var(--warn) 75%, transparent); background: repeating-linear-gradient(45deg, transparent 0 3px, color-mix(in srgb, var(--warn) 26%, transparent) 3px 6px); pointer-events: none; z-index: 2; }
.num { width: 58px; padding: 3px 6px; font-size: 12px; }
.lock, .more { background: none; border: 1px solid var(--line); border-radius: 6px; color: var(--mute); cursor: pointer; padding: 0; height: 22px; font-size: 11px; line-height: 1; width: 22px; }
.lock.on { border-color: var(--warn); }
.more:hover:not(:disabled) { color: var(--text); border-color: var(--accent); }
.pop { position: absolute; right: 0; top: 30px; z-index: 20; display: flex; gap: 4px; flex-wrap: wrap; max-width: 300px; justify-content: flex-end;
  background: var(--card2); border: 1px solid var(--line); border-radius: 10px; padding: 6px; box-shadow: 0 10px 30px rgba(0, 0, 0, .45); }
.disabled { opacity: .6; }
.over input[type=range]::-webkit-slider-runnable-track { background: linear-gradient(90deg, var(--warn) var(--p), var(--line) var(--p)) !important; }
input[type=range] { height: 20px; }
</style>
