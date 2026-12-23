/**
 * Listens to one spoken sentence in Uzbek and returns the text.
 *  1. Records a short clip and the farm's server turns it into text (ElevenLabs, good at Uzbek).
 *  2. While the server has no speech key: Chrome's own Uzbek recognition, where there is one.
 * The app does not keep the sound.
 */
import { getCloud, insideTelegram, refreshMe, transcribe } from '../cloud'

export type ListenError = 'mic_denied' | 'mic_missing' | 'nothing' | 'offline' | 'voice_limit' | 'voice_off' | 'failed'
export interface Listening {
  /** finish now and give the text */
  stop: () => void
  cancel: () => void
}
interface Handlers {
  onPartial: (text: string) => void
  onLevel: (level: number) => void
  onWorking: () => void
  onText: (text: string) => void
  onError: (e: ListenError) => void
}

const MAX_MS = 25_000
const SILENCE_MS = 2200

interface Recognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  start(): void
  stop(): void
  abort(): void
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
}
type Ctor = new () => Recognition

/** Only Chrome has Uzbek; Safari's version doesn't, and Telegram's window has none. */
let browserWorks = true
function browserRecognition(): Ctor | null {
  if (!browserWorks || insideTelegram() || !/Chrome\//.test(navigator.userAgent)) return null
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function listen(h: Handlers, hint: string): Listening {
  if (getCloud().session?.user.voice) return record(h, hint)
  const C = browserRecognition()
  if (!C) {
    // maybe the key was added since this phone last asked
    void refreshMe(false).catch(() => {})
    const wait = window.setTimeout(() => h.onError(navigator.onLine ? 'voice_off' : 'offline'))
    return { stop: () => {}, cancel: () => clearTimeout(wait) }
  }
  let over = false
  let text = ''
  const r = new C()
  r.lang = 'uz-UZ'
  r.interimResults = true
  r.continuous = true
  let quiet = 0
  const rest = () => {
    clearTimeout(quiet)
    quiet = window.setTimeout(() => r.stop(), SILENCE_MS)
  }
  const max = window.setTimeout(() => r.stop(), MAX_MS)
  const finish = () => {
    over = true
    clearTimeout(quiet)
    clearTimeout(max)
  }
  r.onresult = (e) => {
    text = Array.from(e.results, (x) => x[0].transcript.trim()).join(' ')
    h.onPartial(text)
    rest()
  }
  r.onerror = (e) => {
    if (over || e.error === 'aborted' || e.error === 'no-speech') return
    finish()
    if (e.error === 'not-allowed') return h.onError('mic_denied')
    if (e.error === 'audio-capture') return h.onError('mic_missing')
    // Google's service can't be reached or has no Uzbek here
    browserWorks = false
    h.onError(navigator.onLine ? 'voice_off' : 'offline')
  }
  r.onend = () => {
    if (over) return
    finish()
    if (text.trim()) h.onText(text.trim())
    else h.onError('nothing')
  }
  try {
    r.start()
  } catch {
    finish()
    browserWorks = false
    return listen(h, hint)
  }
  return {
    stop: () => r.stop(),
    cancel: () => {
      finish()
      r.abort()
    },
  }
}

function record(h: Handlers, hint: string): Listening {
  let cancelled = false
  let stopNow = () => {
    cancelled = true
  }
  const run = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return h.onError('mic_missing')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true } })
    } catch (e) {
      const n = (e as Error).name
      return cancelled ? undefined : h.onError(n === 'NotFoundError' || n === 'NotReadableError' ? 'mic_missing' : 'mic_denied')
    }
    const ctx = new AudioContext()
    const end = () => {
      stream.getTracks().forEach((x) => x.stop())
      void ctx.close().catch(() => {})
    }
    if (cancelled) return end()
    const rec = new MediaRecorder(stream)
    const parts: Blob[] = []
    rec.ondataavailable = (e) => parts.push(e.data)
    const done = new Promise<void>((ok) => (rec.onstop = () => ok()))
    rec.start()
    stopNow = () => {
      if (rec.state !== 'inactive') rec.stop()
    }

    // stop by itself a little after the person stops talking
    const an = ctx.createAnalyser()
    an.fftSize = 1024
    ctx.createMediaStreamSource(stream).connect(an)
    const buf = new Float32Array(an.fftSize)
    const t0 = Date.now()
    let noise = 0.01
    let loud = 0
    let lastLoud = 0
    const watch = window.setInterval(() => {
      an.getFloatTimeDomainData(buf)
      const level = Math.sqrt(buf.reduce((a, x) => a + x * x, 0) / buf.length)
      h.onLevel(Math.min(1, level * 8))
      if (level > Math.max(0.015, noise * 2.5)) {
        loud++
        lastLoud = Date.now()
      } else noise = noise * 0.95 + level * 0.05
      if (Date.now() - t0 > MAX_MS || (loud > 3 && Date.now() - lastLoud > SILENCE_MS)) stopNow()
    }, 100)
    await done
    clearInterval(watch)
    try {
      if (cancelled) return
      h.onWorking()
      const audio = await toWav(new Blob(parts, { type: rec.mimeType }), ctx)
      const text = (await transcribe(audio, hint)).trim()
      if (cancelled) return
      if (text) h.onText(text)
      else h.onError('nothing')
    } catch (e) {
      const m = (e as Error).message
      if (!cancelled) h.onError(m === 'offline' || m === 'voice_limit' || m === 'voice_off' ? m : 'failed')
    } finally {
      end()
    }
  }
  void run()
  return {
    stop: () => stopNow(),
    cancel: () => {
      cancelled = true
      stopNow()
    },
  }
}

/** Every phone records its own format: turn it into plain 16 kHz mono WAV (small, always understood). */
async function toWav(blob: Blob, ctx: AudioContext): Promise<string> {
  const src = await ctx.decodeAudioData(await blob.arrayBuffer())
  const rate = 16000
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(src.duration * rate)), rate)
  const node = off.createBufferSource()
  node.buffer = src
  node.connect(off.destination)
  node.start()
  const pcm = (await off.startRendering()).getChannelData(0)
  const v = new DataView(new ArrayBuffer(44 + pcm.length * 2))
  const put = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  put(0, 'RIFF')
  v.setUint32(4, 36 + pcm.length * 2, true)
  put(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  put(36, 'data')
  v.setUint32(40, pcm.length * 2, true)
  pcm.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 0x7fff, true))
  const url = await new Promise<string>((ok, no) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result))
    r.onerror = () => no(new Error('failed'))
    r.readAsDataURL(new Blob([v.buffer]))
  })
  return url.slice(url.indexOf(',') + 1)
}
