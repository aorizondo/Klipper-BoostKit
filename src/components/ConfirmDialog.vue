<script setup lang="ts">
import { dialog, answer } from '../store/confirm'
</script>

<template>
  <div v-if="dialog.open" class="veil" @click.self="answer(false)">
    <div class="dlg" :class="{ danger: dialog.danger }">
      <div class="t">{{ dialog.title }}</div>
      <p class="b">{{ dialog.text }}</p>
      <div class="f">
        <button class="btn" @click="answer(false)">No</button>
        <button class="btn" :class="dialog.danger ? 'danger' : 'primary'" @click="answer(true)">{{ dialog.okLabel }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.veil { position: fixed; inset: 0; background: rgba(0,0,0,.55); display: grid; place-items: center; z-index: 70; backdrop-filter: blur(2px); }
.dlg { width: min(400px, 92vw); background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 16px; box-shadow: 0 20px 60px rgba(0,0,0,.5); }
.dlg.danger { border-color: color-mix(in srgb, var(--err) 50%, var(--line)); }
.t { font-weight: 700; margin-bottom: 8px; }
.b { margin: 0 0 14px; color: var(--mute); font-size: 13px; }
.f { display: flex; gap: 8px; justify-content: flex-end; }
</style>
