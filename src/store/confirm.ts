// Diálogo de confirmación (una sola promesa a la vez).
import { reactive } from 'vue'

export const dialog = reactive({
  open: false,
  title: '',
  text: '',
  okLabel: 'Sí',
  danger: false,
})
let resolver: ((v: boolean) => void) | null = null

export function confirmBox(title: string, text: string, danger = false): Promise<boolean> {
  if (dialog.open) return Promise.resolve(false)
  dialog.title = title
  dialog.text = text
  dialog.danger = danger
  dialog.open = true
  return new Promise((resolve) => (resolver = resolve))
}
export function answer(v: boolean) {
  dialog.open = false
  resolver?.(v)
  resolver = null
}
