<script setup lang="ts">
import { useElementBounding, useEventListener, usePreferredReducedMotion, useRafFn, useTimeoutFn, useWindowSize } from '@vueuse/core'

// `::glosslint-hero`: the headline and the pitch, a prompt for agents and an install line for people, and the ways in,
// beside the neon sign that says what glosslint does.
//
// The sign hangs on two nails. Each click on a nail turns it a third of the way round; a nail turned six times falls
// out. With one nail out the sign swings and hangs from the other. With both out it falls to the bottom edge of the
// window, over the page, and its cable tears out of the board: the sign goes dark, and a stub of cable stays in the
// outlet, swaying and sparking. Thrown, the sign flies and falls back to the bottom of the window. While it is held, a
// dashed outline on the wall shows where it hangs. Drag it there to hang it on its nails, still dark; a pulsing socket
// and a dashed path then show where the cable goes, and dragging the cable's end into the socket on the board's right
// edge lights it again. Enter does each step from the keyboard.
//
// `data-state` on the root says where it is: `hung-live` (on the wall, plugged in, even on one nail), `fallen`, or
// `hung-dark` (back on the wall, unplugged).

const slots = useSlots()

const tabs = [
  { slot: 'agents', label: 'For agents' },
  { slot: 'humans', label: 'For humans' },
].filter(tab => slots[tab.slot])
const tab = ref(tabs[0]?.slot)

const tabIds = useId()
const tabButtons = ref<HTMLButtonElement[]>([])

// Arrow keys, Home and End move between tabs, as the ARIA tabs pattern does.
function onTabKey(event: KeyboardEvent, index: number) {
  const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key]
  if (next === undefined) return
  event.preventDefault()
  const target = (next + tabs.length) % tabs.length
  tab.value = nth(tabs, target).slot
  tabButtons.value[target]?.focus()
}

// ---- The sign on its nails. Wall units: the backplate is 760 × 400 at the top left of an 800 × 480 wall. ----

type Side = 'left' | 'right'
type HeroState = 'hung-live' | 'fallen' | 'hung-dark'

const nails: Record<Side, { x: number, y: number, slot: number }> = {
  left: { x: 32, y: 30, slot: 35 },
  right: { x: 728, y: 30, slot: -20 },
}
const sides: Side[] = ['left', 'right']
// The template reads these through functions: vue-tsc adds `.value` to a plain object that a `v-if` also reads.
function nailAt(side: Side) { return nails[side] }
const other = (side: Side): Side => side === 'left' ? 'right' : 'left'

// Each click turns a nail a third of the way round; six clicks, two full turns, pull it out.
const turnsToDrop = 6
const degreesPerTurn = 120
// The angle the sign settles at on one nail. Its cable on the other side keeps it from swinging all the way.
const hangAngle = 15
// Where the cable leaves the board, and the top of the plug it runs into, in wall units.
const grommetAt: [number, number] = [764, 284]
const plugAt: [number, number] = [782, 419]
// How close, in px, the board's nail holes must come to the wall's, and the cable's end to the grommet, to latch.
const hangReach = 40
const plugReach = 24

const turns = reactive<Record<Side, number>>({ left: 0, right: 0 })
const out = reactive<Record<Side, boolean>>({ left: false, right: false })
function turnsOf(side: Side) { return turns[side] }
function isOut(side: Side) { return out[side] }
const pivot = ref<Side>()
const angle = ref(0)
const state = ref<HeroState>('hung-live')
// Whether the sign has power. Both copies of the sign follow it, so they play their die and ignite animations.
const powered = ref(true)
const fallen = computed(() => state.value === 'fallen')
const announcement = ref('')

const wall = ref<HTMLElement>()
const board = ref<HTMLElement>()
const fallenSign = ref<HTMLElement>()
const fallenBody = ref<HTMLElement>()
const liveWire = ref<{ focus: () => void }>()
const nailButtons = reactive<Partial<Record<Side, HTMLButtonElement>>>({})

function setNailButton(side: Side, el: unknown) {
  nailButtons[side] = el instanceof HTMLButtonElement ? el : undefined
}

const motion = usePreferredReducedMotion()
const prefersReducedMotion = () => motion.value === 'reduce'
const { width: windowWidth, height: windowHeight } = useWindowSize()
const wallBox = useElementBounding(wall)

// A point on the board, turned with it about the nail it hangs from.
function onBoard([x, y]: [number, number]): [number, number] {
  if (!pivot.value) return [x, y]
  const { x: px, y: py } = nails[pivot.value]
  const r = angle.value * Math.PI / 180
  const [cos, sin] = [Math.cos(r), Math.sin(r)]
  return [px + (x - px) * cos - (y - py) * sin, py + (x - px) * sin + (y - py) * cos]
}

// The cable from the grommet on the board's right edge down into the plug, which follows the board as it swings.
const cable = computed(() => {
  const start = onBoard(grommetAt)
  const bend = onBoard([794, 290])
  return `M ${start.join(' ')} C ${bend.join(' ')}, 782 372, 782 420`
})

// Where the cable was going when it tore out, so the stub starts from there and drops.
const snapFrom = ref<[number, number]>(grommetAt)

const boardStyle = computed(() => pivot.value && {
  transformOrigin: `${nails[pivot.value].x / 7.6}% ${nails[pivot.value].y / 4}%`,
  transform: `rotate(${angle.value}deg)`,
})

function loosen(side: Side) {
  if (out[side] || fallen.value || dropTimers[side].isPending.value) return
  finishDrive(side)
  turns[side]++
  // The last turn shows before the nail lets go.
  if (turns[side] >= turnsToDrop) dropTimers[side].start()
}

const dropTimers = Object.fromEntries(sides.map(side => [side, useTimeoutFn(() => drop(side), () => prefersReducedMotion() ? 0 : 200, { immediate: false })])) as Record<Side, ReturnType<typeof useTimeoutFn>> // fromEntries types keys as string

const falling = ref<{ id: number, x: number, y: number, size: number, slot: number }[]>([])
let fallingId = 0

async function drop(side: Side) {
  const button = nailButtons[side]
  if (!button || out[side]) return
  // doctor-disable-next-line vueuse/prefer-use-scroll-and-element -- one read of the nail that falls, at the moment it falls
  const rect = button.getBoundingClientRect()
  falling.value.push({ id: fallingId++, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, size: rect.width, slot: nails[side].slot - turns[side] * degreesPerTurn })
  out[side] = true

  const rest = other(side)
  if (!out[rest]) {
    pivot.value = rest
    swing(rest === 'right' ? -hangAngle : hangAngle)
    announcement.value = `The ${side} nail fell out. The sign hangs from the ${rest} nail.`
    await nextTick()
    nailButtons[rest]?.focus()
  }
  else {
    await fall()
    announcement.value = 'Both nails are out. The sign fell and its cable tore out, so it went dark. Drag it back onto the wall, or press Enter to hang it back up.'
    await nextTick()
    fallenSign.value?.focus({ preventScroll: true })
  }
}

// A falling nail tumbles out of the window and is gone.
function startNailFall(el: unknown, nail: { id: number, y: number }) {
  if (!(el instanceof HTMLElement) || el.dataset.started) return
  el.dataset.started = 'true'
  const done = () => { falling.value = falling.value.filter(candidate => candidate.id !== nail.id) }
  if (prefersReducedMotion()) {
    el.animate([{ opacity: 1 }, { opacity: 0, translate: '0 12px' }], { duration: 160, easing: 'ease-in' }).onfinish = done
    return
  }
  const distance = windowHeight.value - nail.y + 60
  const drift = (Math.random() - 0.5) * 60
  el.animate([
    { translate: '0 0', rotate: '0deg', easing: 'cubic-bezier(.3,.9,.6,1)' },
    { offset: 0.12, translate: `${drift * 0.1}px -6px`, rotate: '-30deg', easing: 'cubic-bezier(.5,0,.95,.6)' },
    { translate: `${drift}px ${distance}px`, rotate: `${drift > 0 ? 400 : -400}deg` },
  ], { duration: Math.min(1200, 420 + Math.sqrt(distance) * 18) }).onfinish = done
}

// A damped swing from where the sign is to where it settles. Under reduced motion it is just there.
const swinging = { from: 0, target: 0, started: 0 }
const swingLoop = useRafFn(({ timestamp }) => {
  const { from, target, started } = swinging
  const t = (timestamp - started) / 1000
  const damping = 2.4
  const omega = 2 * Math.PI * 0.85
  if (t >= 3) {
    angle.value = target
    return swingLoop.pause()
  }
  angle.value = target + (from - target) * Math.exp(-damping * t) * (Math.cos(omega * t) + damping / omega * Math.sin(omega * t))
}, { immediate: false })

function swing(target: number) {
  swingLoop.pause()
  if (prefersReducedMotion()) {
    angle.value = target
    return
  }
  Object.assign(swinging, { from: angle.value, target, started: performance.now() })
  swingLoop.resume()
}

// ---- The fallen sign: over the page, at the bottom edge of the window, and free to pick up and throw. ----

const fallenWidth = ref(0)
// Whether the sign had power when it fell, so its fallen copy sputters out rather than lying there dark already.
const fellLit = ref(false)
const fallenPosition = ref({ x: 0, y: 0 })
// While the sign falls it takes no pointer. It starts over the nail, so a fast click after the last turn would grab it
// and end the fall before it plays.
const landing = ref(false)

const centre = (el: Element) => {
  // doctor-disable-next-line vueuse/prefer-use-scroll-and-element -- one read per nail hole, each frame of a drag
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}
const midpoint = (els: Iterable<Element>) => {
  const points = [...els].map(centre)
  return points.length ? { x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length } : undefined
}

// The board's nail holes over the wall's.
function hangMagnet() {
  const anchor = fallenSign.value && midpoint(fallenSign.value.querySelectorAll('.gl-hole-mark'))
  const target = wall.value && midpoint(wall.value.querySelectorAll('.gl-wall-hole'))
  return anchor && target && { anchor, target, radius: hangReach }
}

const throwable = useThrowable(fallenSign, {
  position: fallenPosition,
  bounds: () => ({ left: 0, top: 0, right: windowWidth.value, bottom: windowHeight.value }),
  reducedMotion: prefersReducedMotion,
  magnet: hangMagnet,
  onLatch: () => hangBack(),
  onImpact: squash,
})
const { dragging } = throwable

// It hits the floor: it squashes about its bottom edge, harder the faster it came down, and springs back.
function squash(speed: number) {
  const k = Math.min(1, speed / 2600)
  fallenBody.value?.animate([
    { scale: '1' },
    { offset: 0.3, scale: `${1 + 0.05 * k} ${1 - 0.1 * k}` },
    { offset: 0.65, scale: `${1 - 0.015 * k} ${1 + 0.025 * k}` },
    { scale: '1' },
  ], { duration: 300, easing: 'ease-out' })
}

// While the sign is held, the wall shows where it hangs: faint at first, brighter as the nail holes come close, and
// lit once letting go would hang it.
const reach = ref<'far' | 'near' | 'ready'>('far')
watch(fallenPosition, () => {
  if (!throwable.dragging.value) return
  const magnet = hangMagnet()
  const d = magnet ? Math.hypot(magnet.anchor.x - magnet.target.x, magnet.anchor.y - magnet.target.y) : Infinity
  reach.value = d <= hangReach ? 'ready' : d <= hangReach * 5 ? 'near' : 'far'
})
watch(throwable.dragging, held => held || (reach.value = 'far'))

async function fall() {
  swingLoop.pause()
  wallBox.update()
  const rect = { left: wallBox.left.value, top: wallBox.top.value, width: wallBox.width.value }
  const width = rect.width * 760 / 800
  const height = 400 * width / 760
  const left = Math.max(0, Math.min(rect.left, windowWidth.value - width - 8))
  snapFrom.value = onBoard(grommetAt)
  fallenWidth.value = width
  fallenPosition.value = { x: left, y: windowHeight.value - height }
  fellLit.value = powered.value
  state.value = 'fallen'
  powered.value = false
  await nextTick()
  const el = fallenBody.value
  if (!el) return

  if (prefersReducedMotion()) {
    el.animate([{ opacity: 0, translate: '0 -16px' }, { opacity: 1, translate: '0 0' }], { duration: 200, easing: 'ease-out' })
    return
  }
  landing.value = true

  // Start the fallen copy exactly where the hanging board is: the same box, turned the same way about its nail. The
  // copy turns about its bottom middle, so the turn about the nail becomes that turn plus a shift.
  const scale = width / 760
  const nail = pivot.value ? nails[pivot.value] : { x: 380, y: 200 }
  const toNail: readonly [number, number] = [nail.x * scale - width / 2, nail.y * scale - height]
  const r = angle.value * Math.PI / 180
  const turned: readonly [number, number] = [toNail[0] * Math.cos(r) - toNail[1] * Math.sin(r), toNail[0] * Math.sin(r) + toNail[1] * Math.cos(r)]
  const x = rect.left - left + toNail[0] - turned[0]
  const y = rect.top - (windowHeight.value - height) + toNail[1] - turned[1]
  const duration = Math.min(1400, Math.max(650, 480 + Math.sqrt(Math.abs(y)) * 22))
  // It hits the floor, squashes flat about its bottom edge, bounces once, stretching as it leaves, and lands again.
  const landed = el.animate([
    { translate: `${x}px ${y}px`, rotate: `${angle.value}deg`, scale: '1', easing: 'cubic-bezier(.45,0,.9,.55)' },
    { offset: 0.62, translate: '0 0', rotate: '1.6deg', scale: '1', easing: 'cubic-bezier(.2,.7,.4,1)' },
    { offset: 0.7, translate: '0 0', rotate: '0.8deg', scale: '1.05 0.88', easing: 'cubic-bezier(.3,.6,.4,1)' },
    { offset: 0.82, translate: `0 ${-8 * scale - 4}px`, rotate: '-2.4deg', scale: '0.98 1.03', easing: 'cubic-bezier(.6,0,.9,.5)' },
    { offset: 0.91, translate: '0 0', rotate: '-1.5deg', scale: '1.02 0.97', easing: 'cubic-bezier(.2,.7,.4,1)' },
    { translate: '0 0', rotate: '-1.2deg', scale: '1' },
  ], { duration })
  landed.onfinish = landed.oncancel = () => { landing.value = false }
}

// Back on its nails, still unplugged.
async function hangBack(fromKeyboard = false) {
  if (state.value !== 'fallen') return
  for (const side of sides) {
    turns[side] = 0
    out[side] = false
  }
  pivot.value = undefined
  angle.value = 0
  landing.value = false
  state.value = 'hung-dark'
  announcement.value = 'The sign is back on its nails, still dark. Plug the cable back into its right edge to light it.'
  await nextTick()
  driveNailsIn()
  if (fromKeyboard) liveWire.value?.focus()
}

// ---- Hanging back: the nails fly in and screw home, left then right, each with a jolt of the board and a puff of
// brick dust as it seats. Under reduced motion they are just there. A click on a nail finishes its drive. ----

const drive = { duration: 560, stagger: 280, turns: 2, seatAt: 0.72 }
const seatTimers = Object.fromEntries(sides.map((side, index) => [side, useTimeoutFn(() => seat(side), index * drive.stagger + drive.duration * drive.seatAt, { immediate: false })])) as Record<Side, ReturnType<typeof useTimeoutFn>> // fromEntries types keys as string

function driveNailsIn() {
  for (const side of sides) seatTimers[side].stop()
  if (prefersReducedMotion()) return
  const wallWidth = wall.value?.offsetWidth ?? 800
  const lift = Math.max(18, wallWidth * 0.045)
  sides.forEach((side, index) => {
    const button = nailButtons[side]
    const slot = button?.querySelector<SVGElement>('.gl-nail-slot')
    if (!button || !slot) return
    const delay = index * drive.stagger
    const base = nails[side].slot
    // In from above and outside the board, big as if close to the eye, then pressed flat to the wall.
    const from = side === 'left' ? -1 : 1
    const timing = { duration: drive.duration, delay, fill: 'backwards' as const }
    button.animate([
      { opacity: 0, scale: '2.1', translate: `calc(-50% + ${from * lift * 0.6}px) calc(-50% - ${lift}px)`, easing: 'cubic-bezier(.3,.7,.5,1)' },
      { offset: 0.22, opacity: 1 },
      { offset: drive.seatAt, scale: '0.92', translate: '-50% -50%', easing: 'cubic-bezier(.3,1.4,.5,1)' },
      { opacity: 1, scale: '1', translate: '-50% -50%' },
    ], timing)
    // About two full turns, the reverse of pulling it, overshooting a little and settling back.
    slot.animate([
      { rotate: `${base - drive.turns * 360}deg`, easing: 'cubic-bezier(.25,.6,.45,1)' },
      { offset: drive.seatAt, rotate: `${base + 12}deg`, easing: 'ease-in-out' },
      { offset: 0.86, rotate: `${base - 5}deg`, easing: 'ease-in-out' },
      { rotate: `${base}deg` },
    ], timing)
    seatTimers[side].start()
  })
}

// A nail seats: the board jolts, and dust puffs out from under its head.
function seat(side: Side) {
  const button = nailButtons[side]
  if (!button || !wall.value || state.value === 'fallen') return
  const tilt = side === 'left' ? 0.18 : -0.18
  board.value?.animate([
    { translate: '0 0', rotate: '0deg' },
    { offset: 0.3, translate: '0 2px', rotate: `${tilt}deg` },
    { offset: 0.65, translate: '0 -0.6px', rotate: `${-tilt * 0.4}deg` },
    { translate: '0 0', rotate: '0deg' },
  ], { duration: 180, easing: 'ease-out' })
  const size = button.offsetWidth
  // doctor-disable-next-line nuxt/hydration/no-browser-global-in-universal-code -- seat() runs only from a useTimeoutFn() callback, which VueUse starts on the client
  const puff = document.createElement('span')
  puff.className = 'gl-dust'
  puff.setAttribute('aria-hidden', 'true')
  puff.style.left = button.style.left
  puff.style.top = button.style.top
  wall.value.append(puff)
  const motes = 7
  const done = Array.from({ length: motes }, (_, i) => {
    // doctor-disable-next-line nuxt/hydration/no-browser-global-in-universal-code -- seat() runs only from a useTimeoutFn() callback, which VueUse starts on the client
    const mote = document.createElement('span')
    puff.append(mote)
    const a = (i / motes) * Math.PI * 2 + Math.random() * 0.6
    const r = size * (0.7 + Math.random() * 0.6)
    const d = 2 + Math.random() * 3
    Object.assign(mote.style, { width: `${d}px`, height: `${d}px`, margin: `${-d / 2}px` })
    return mote.animate([
      { opacity: 0.9, translate: `${Math.cos(a) * size * 0.35}px ${Math.sin(a) * size * 0.35}px`, scale: '0.6' },
      { opacity: 0, translate: `${Math.cos(a) * r}px ${Math.sin(a) * r + size * 0.3}px`, scale: '1.6' },
    ], { duration: 420 + Math.random() * 200, easing: 'cubic-bezier(.2,.7,.4,1)' }).finished
  })
  Promise.allSettled(done).then(() => puff.remove())
}

// A click on a nail mid-drive turns it from where it ends up, so the drive finishes first.
function finishDrive(side: Side) {
  const button = nailButtons[side]
  button?.getAnimations({ subtree: true }).forEach(animation => animation.finish())
}

// A spark at the grommet as the cable goes back in; the sign's own ignite follows it.
const plugSpark = ref(0)

async function reconnect(fromKeyboard = false) {
  if (state.value === 'fallen') {
    if (fromKeyboard) announcement.value = 'Hang the sign back on the wall before you plug it in.'
    return
  }
  if (state.value !== 'hung-dark') return
  state.value = 'hung-live'
  powered.value = true
  if (!prefersReducedMotion()) plugSpark.value++
  announcement.value = 'The cable is plugged back in, and the sign is lit.'
  if (!fromKeyboard) return
  await nextTick()
  nailButtons.left?.focus()
}

// The cable's end let go: it plugs in only on the hanging board's grommet.
function onWireRelease(point: { x: number, y: number }) {
  const grommet = board.value?.querySelector('.gl-grommet')
  if (state.value !== 'hung-dark' || !grommet) return
  const at = centre(grommet)
  if (Math.hypot(point.x - at.x, point.y - at.y) <= plugReach) reconnect()
}

// Enter or Space hangs the fallen sign back up; the left and right arrow keys slide it along the floor.
function onFallenKey(event: KeyboardEvent) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    hangBack(true)
    return
  }
  const nudge = { ArrowLeft: -24, ArrowRight: 24 }[event.key]
  if (!nudge) return
  event.preventDefault()
  fallenPosition.value = { ...fallenPosition.value, x: fallenPosition.value.x + nudge }
  throwable.clamp()
}

// A resize moves the floor, so the sign falls to the new one.
const onResize = () => fallen.value && throwable.drop()
useEventListener('resize', onResize, { passive: true })
</script>

<template>
  <section class="glosslint-hero" :data-state="state">
    <div class="glosslint-hero-copy">
      <slot />

      <div v-if="tabs.length" class="gl-hero-tabs">
        <div role="tablist" aria-label="Start with glosslint" class="gl-hero-tablist">
          <button
            v-for="(item, index) in tabs"
            :id="`${tabIds}-tab-${item.slot}`"
            :key="item.slot"
            ref="tabButtons"
            type="button"
            role="tab"
            class="gl-hero-tab"
            :aria-selected="tab === item.slot"
            :aria-controls="`${tabIds}-panel-${item.slot}`"
            :tabindex="tab === item.slot ? 0 : -1"
            @click="tab = item.slot"
            @keydown="onTabKey($event, index)"
          >
            {{ item.label }}
          </button>
        </div>
        <div
          v-for="item in tabs"
          v-show="tab === item.slot"
          :id="`${tabIds}-panel-${item.slot}`"
          :key="item.slot"
          role="tabpanel"
          class="gl-hero-panel docs-content"
          :aria-labelledby="`${tabIds}-tab-${item.slot}`"
        >
          <slot :name="item.slot" />
        </div>
      </div>

      <div class="glosslint-hero-links">
        <UButton to="/guide/installation" color="primary" size="lg" trailing-icon="i-lucide-arrow-right">
          Get started
        </UButton>
        <UButton to="https://github.com/words-with-agents/glosslint" target="_blank" color="neutral" variant="outline" size="lg" icon="i-simple-icons-github">
          GitHub
        </UButton>
      </div>
    </div>

    <div ref="wall" :class="['glosslint-hero-sign', { 'is-hanging': pivot && !fallen, 'is-fallen': fallen, 'is-powered': powered, 'is-unplugged': state === 'hung-dark' }]">
      <div class="gl-wall-bricks" aria-hidden="true" />

      <!-- The wall behind the sign: the nail holes and the outlet, which show once the sign is gone. -->
      <svg class="gl-wall-layer" viewBox="0 0 800 480" aria-hidden="true">
        <circle v-for="side in sides" :key="side" :cx="nailAt(side).x" :cy="nailAt(side).y" r="2.4" class="gl-wall-hole" />
        <g class="gl-outlet">
          <rect x="767" y="420" width="30" height="50" rx="4.5" class="gl-outlet-plate" />
          <g v-for="y in [433, 455]" :key="y" :transform="`translate(782 ${y})`">
            <rect x="-9" y="-7.5" width="18" height="15" rx="3.5" class="gl-outlet-socket" />
            <rect x="-4.6" y="-3.4" width="2" height="6" rx="1" class="gl-outlet-slot" />
            <rect x="2.6" y="-3.4" width="2" height="6" rx="1" class="gl-outlet-slot" />
          </g>
        </g>
      </svg>

      <!-- doctor-disable-next-line design-system/no-inline-styles -- Computed from the wall geometry and sign motion. -->
      <div ref="board" class="gl-board" :style="boardStyle">
        <GlosslintSign :lit="powered" />
        <span class="gl-grommet" />
      </div>

      <!-- Where the fallen sign hangs, shown while it is held. -->
      <div v-if="fallen" :class="['gl-ghost', `is-${reach}`, { 'is-shown': dragging }]" aria-hidden="true">
        <!-- doctor-disable-next-line design-system/no-inline-styles -- Computed from the wall geometry and sign motion. -->
        <span v-for="side in sides" :key="side" class="gl-ghost-hole" :style="{ left: `${nailAt(side).x / 7.6}%`, top: `${nailAt(side).y / 4}%` }" />
        <span class="gl-ghost-label">{{ reach === 'ready' ? 'Let go to hang it' : 'Hang it here' }}</span>
      </div>

      <!-- Back on the wall and dark: where the cable goes. -->
      <p v-if="state === 'hung-dark'" class="gl-plug-hint" aria-hidden="true">
        <UIcon name="i-lucide-plug" />
        Plug the cable back in
      </p>

      <!-- The cable into its plug, in front of the wall, while it is plugged into the board. -->
      <svg class="gl-wall-layer" viewBox="0 0 800 480" aria-hidden="true">
        <g v-if="state === 'hung-live'" fill="none" stroke-linecap="round">
          <path :d="cable" class="gl-cable" stroke-width="5" />
          <path :d="cable" class="gl-cable-shine" stroke-opacity="0.08" stroke-width="1" transform="translate(-1 -1)" />
        </g>
        <rect x="779" y="418" width="6" height="8" rx="1.5" class="gl-plug-body" />
        <rect x="773.5" y="424" width="17" height="19" rx="3.5" stroke-opacity="0.6" class="gl-plug gl-plug-body" />
        <rect x="775.5" y="425.5" width="13" height="1.6" rx="0.8" fill-opacity="0.1" class="gl-plug-shine" />
      </svg>

      <!-- Torn out of the board, the cable is a live stub hanging from the plug. -->
      <GlosslintLiveWire
        v-if="state !== 'hung-live'"
        ref="liveWire"
        :anchor="plugAt"
        :from="snapFrom"
        :socket="state === 'hung-dark' ? grommetAt : undefined"
        @release="onWireRelease"
        @plug="reconnect(true)"
      />

      <GlosslintSparkPop v-if="plugSpark" :key="plugSpark" :at="grommetAt" @done="plugSpark = 0" />

      <template v-for="side in sides" :key="side">
        <!-- doctor-disable-next-line design-system/no-inline-styles -- Computed from the wall geometry and sign motion. -->
        <button :style="{ left: `${nailAt(side).x / 8}%`, top: `${nailAt(side).y / 4.8}%` }"
          v-if="!isOut(side) && !fallen"
          :ref="el => setNailButton(side, el)"
          type="button"
          data-motion="none"
          :class="['gl-nail', `gl-nail-${side}`]"
          :aria-label="`Loosen the ${side} nail (${turnsToDrop - turnsOf(side)} ${turnsToDrop - turnsOf(side) === 1 ? 'turn' : 'turns'} left)`"
          @click="loosen(side)"
        >
          <svg viewBox="-18 -18 36 36" aria-hidden="true">
            <circle cx="0.8" cy="2.2" r="10" class="gl-nail-shadow" :opacity="0.5 + turnsOf(side) * 0.05" :transform="`translate(${turnsOf(side) * 0.25} ${turnsOf(side) * 0.4})`" />
            <circle r="9.5" class="gl-nail-metal" />
            <path d="M -6.6 -4.2 A 7.8 7.8 0 0 1 2.2 -7.5" class="gl-nail-shine" />
            <circle r="9.5" class="gl-nail-rim" />
            <!-- doctor-disable-next-line design-system/no-inline-styles -- Computed from the wall geometry and sign motion. -->
            <path d="M -6 0 L 6 0" class="gl-nail-slot" :style="{ rotate: `${nailAt(side).slot - turnsOf(side) * degreesPerTurn}deg` }" />
          </svg>
        </button>
      </template>

      <p class="gl-visually-hidden" aria-live="polite">
        {{ announcement }}
      </p>
    </div>

    <!-- The fallen sign lies on the bottom edge of the window, over the page, to pick up and throw or hang back up. -->
    <Teleport to="body">
      <!-- doctor-disable-next-line design-system/no-inline-styles -- Computed from the wall geometry and sign motion. -->
      <div :style="{ width: `${fallenWidth}px` }"
        v-if="fallen"
        ref="fallenSign"
        :class="['gl-fallen', { 'is-landing': landing }]"
        role="button"
        tabindex="0"
        aria-label="The fallen sign. Drag it back onto the wall, or press Enter to hang it back up. The left and right arrow keys move it."
        @keydown="onFallenKey"
      >
        <div ref="fallenBody" class="gl-fallen-body">
          <GlosslintSign :lit="powered" :was-lit="fellLit" />
          <span class="gl-grommet" />
          <!-- doctor-disable-next-line design-system/no-inline-styles -- Computed from the wall geometry and sign motion. -->
          <span :style="{ left: `${nailAt(side).x / 7.6}%`, top: `${nailAt(side).y / 4}%` }"
            v-for="side in sides"
            :key="side"
            class="gl-hole-mark"
          />
        </div>
      </div>
    </Teleport>

    <!-- doctor-disable-next-line design-system/no-inline-styles -- Computed from the wall geometry and sign motion. -->
    <div :style="{ left: `${nail.x - nail.size / 2}px`, top: `${nail.y - nail.size / 2}px`, width: `${nail.size}px` }"
      v-for="nail in falling"
      :key="nail.id"
      :ref="el => startNailFall(el, nail)"
      class="gl-falling-nail"
      aria-hidden="true"
    >
      <svg viewBox="-18 -18 36 36">
        <circle r="9.5" class="gl-nail-metal" />
        <path d="M -6.6 -4.2 A 7.8 7.8 0 0 1 2.2 -7.5" class="gl-nail-shine" />
        <circle r="9.5" class="gl-nail-rim" />
        <!-- doctor-disable-next-line design-system/no-inline-styles -- Computed from the wall geometry and sign motion. -->
        <path d="M -6 0 L 6 0" class="gl-nail-slot" :style="{ rotate: `${nail.slot}deg` }" />
      </svg>
    </div>
  </section>
</template>

<style scoped src="./GlosslintHero.css"></style>
