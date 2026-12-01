<script setup lang="ts">
import { useDevicePixelRatio, useRafFn } from '@vueuse/core'

// One spark where the cable goes back into the board, just before the sign lights. Mount it inside the hero's wall
// (the 800 × 480 box) at `at`, in wall units; it plays once and emits `done`. The hero leaves it out under reduced motion.

const props = defineProps<{ at: [number, number] }>()
const emit = defineEmits<{ done: [] }>()

const canvas = ref<HTMLCanvasElement>()
const size = 240
const style = computed(() => ({ left: `calc(${props.at[0] / 8}% - ${size / 2}px)`, top: `calc(${props.at[1] / 4.8}% - ${size / 2}px)` }))

const field = new SparkField()
const { pixelRatio } = useDevicePixelRatio()
const colorMode = useColorMode()
let ctx: CanvasRenderingContext2D
let dpr = 1

const loop = useRafFn(({ delta }) => {
  field.step(Math.min(1 / 30, delta / 1000))
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, size, size)
  if (!field.active) {
    loop.pause()
    return emit('done')
  }
  field.draw(ctx, colorMode.value === 'dark')
}, { immediate: false })

onMounted(() => {
  const el = canvas.value!
  dpr = Math.min(2, pixelRatio.value || 1)
  ctx = el.getContext('2d')!
  el.width = el.height = Math.round(size * dpr)
  field.clipTo(el)
  // Up out of the socket on the board's right edge.
  field.burst(size / 2, size / 2, { count: 26, angle: -Math.PI / 2 - 0.3, spread: 1.1, speed: [180, 520], life: [0.2, 0.5], width: 1.5, flash: { radius: 70, life: 0.16, white: true } })
  loop.resume()
})
</script>

<template>
  <!-- doctor-disable-next-line design-system/no-inline-styles -- The spark follows the socket coordinates. -->
  <canvas ref="canvas" class="gl-spark-pop" :style="style" aria-hidden="true" />
</template>

<style scoped>
.gl-spark-pop {
  position: absolute;
  z-index: 3;
  width: 240px;
  height: 240px;
  pointer-events: none;
}
</style>
