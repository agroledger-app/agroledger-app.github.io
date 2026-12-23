/**
 * Turns a spoken Uzbek sentence into records, without the internet:
 *   "Salima yangi ishchi qo'shildi"            → new worker, woman
 *   "salfetka ellikta Akmaldan olindi"         → give & take: we got 50 from Akmal
 *   "50 kilo o'g'it oldim 400 ming so'm"       → expense
 * Nothing is saved here: the person checks every field first (see VoiceAdd.tsx).
 */
import { genderOf, isName } from './names.ts'

export type VoiceSection = 'worker' | 'day' | 'pay' | 'deal' | 'expense' | 'income' | 'harvest'

export interface Draft {
  section: VoiceSection
  date: string
  /** worker, partner or payer */
  person: string
  workerId: string | null
  gender: 'male' | 'female' | ''
  /** give & take */
  direction: 'gave' | 'got'
  back: boolean
  /** product, what was bought, or what the money is from */
  item: string
  quantity: number | null
  unit: string
  amount: number | null
  currency: string
  /** expense bought on credit */
  unpaid: boolean
  /** expense that is pay for workers */
  forWorkers: boolean
  /** worker day / harvest */
  boxes: number | null
  /** "yana 20 quti": add to the boxes already written for the day */
  more: boolean
  kgPerBox: number | null
  status: 'on' | 'off'
  /** new worker's pay, if it was said */
  daily: number | null
  perBox: number | null
  note: string
  /** the section or a field is only a guess: the card asks to check it */
  unsure: boolean
}

export interface VoiceContext {
  today: string
  workers: { id: string; name: string }[]
  /** people from give & take */
  people: string[]
  /** things bought or lent before */
  items: string[]
  currency: string
}

// ---------- letters ----------
const CYR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya',
  ў: "o'", қ: 'q', ғ: "g'", ҳ: 'h',
} // prettier-ignore

/** Lower case, Latin letters, one kind of apostrophe and only in o' and g'. */
export function norm(s: string) {
  return s
    .toLowerCase()
    .replace(/(^|[^а-яёўқғҳ])е/g, '$1ye')
    .replace(/[а-яёўқғҳ]/g, (c) => CYR[c] ?? c)
    .replace(/[ʻʼ’‘`´′]/g, "'")
    .replace(/õ|ō|ö/g, "o'")
    .replace(/ğ/g, "g'")
    .replace(/([^og])'/g, '$1')
}

// ---------- numbers ----------
const UNITS: Record<string, number> = {
  bir: 1, ikki: 2, iki: 2, uch: 3, "to'rt": 4, tort: 4, besh: 5, olti: 6, yetti: 7, etti: 7, yeti: 7, sakkiz: 8, sakiz: 8, "to'qqiz": 9, toqqiz: 9, "to'qiz": 9,
} // prettier-ignore
const TENS: Record<string, number> = {
  "o'n": 10, on: 10, yigirma: 20, "o'ttiz": 30, ottiz: 30, "o'tiz": 30, qirq: 40, ellik: 50, elik: 50, oltmish: 60, yetmish: 70, etmish: 70, sakson: 80, "to'qson": 90, toqson: 90,
} // prettier-ignore
const SCALES: Record<string, number> = { ming: 1e3, min: 1e3, million: 1e6, milion: 1e6, milyon: 1e6, mln: 1e6, milliard: 1e9, mlrd: 1e9 }
const NUM_WORD = new Set([...Object.keys(UNITS), ...Object.keys(TENS), ...Object.keys(SCALES), 'yuz', 'yarim', 'nol'])
const NUM_SUFFIX = /^(.+?)(tadan|taga|tasi|tacha|ta|dan|ga|lik|inchi|nchi)$/

const CUR: Record<string, string> = {
  "so'm": 'UZS', som: 'UZS', sum: 'UZS', "so'mlik": 'UZS', uzs: 'UZS', dollar: 'USD', dollor: 'USD', dolar: 'USD', $: 'USD', usd: 'USD',
  rubl: 'RUB', rubil: 'RUB', yevro: 'EUR', euro: 'EUR', tenge: 'KZT', tanga: 'KZT', yuan: 'CNY',
} // prettier-ignore
const MEASURE: Record<string, string> = {
  kilo: 'kg', kg: 'kg', kilogram: 'kg', kilogramm: 'kg', kila: 'kg', litr: 'l', lit: 'l', l: 'l', metr: 'm', m: 'm', tonna: 't', tona: 't', gramm: 'g', gram: 'g',
  sentner: 'sentner', dona: 'dona', ta: 'dona', quti: 'quti', qutti: 'quti', yashik: 'quti', yashchik: 'quti', korobka: 'quti', karobka: 'quti',
  qop: 'qop', paket: 'paket', rulon: 'rulon', bochka: 'bochka', pachka: 'pachka', bidon: 'bidon', chelak: 'chelak', juft: 'juft', komplekt: 'komplekt', mashina: 'mashina',
} // prettier-ignore
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr']
const WEEK = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba']

interface Tok {
  w: string
  /** ended with , . ; in the text */
  stop: boolean
}
type Case = '' | 'dan' | 'ga' | 'ni'

/** "kilodan" → kilo + dan. The bare word is tried first by the callers. */
function split(w: string): { stem: string; c: Case }[] {
  const out: { stem: string; c: Case }[] = [{ stem: w, c: '' }]
  // -ka and -qa only after k and q (Ulug'bekka), so "salfetka" stays one word
  const m = w.match(/^(.{2,}?)(dan|(?<=[kptsqxfch])tan|ga|(?<=k)ka|(?<=q)qa|ni|ning)$/)
  if (m) out.push({ stem: m[1], c: m[2] === 'dan' || m[2] === 'tan' ? 'dan' : m[2] === 'ni' || m[2] === 'ning' ? 'ni' : 'ga' })
  return out
}
function look<V>(w: string, table: Record<string, V>): { v: V; c: Case } | null {
  for (const { stem, c } of split(w)) if (Object.hasOwn(table, stem)) return { v: table[stem], c }
  return null
}

function tokens(text: string): Tok[] {
  let s = norm(text)
    .replace(/\$/g, ' $ ')
    .replace(/(\d)[\s\u00a0\u202f](?=\d{3}(?!\d))/g, '$1') // 400 000
    .replace(/(\d)[.,](?=\d{3}(?!\d))/g, '$1') // 400.000
    .replace(/(\d),(?=\d)/g, '$1.') // 2,5
    .replace(/(\d)\s*-\s*(?=[a-z])/g, '$1 ') // 50-ta
    .replace(/(\d)(?=[a-z])/g, '$1 ') // 50kg
  s = s
    .replace(/\.(?!\d)/g, ' . ')
    .replace(/[;:!?…\n]/g, ' . ')
    .replace(/,/g, ' , ')
  const out: Tok[] = []
  for (const x of s.split(/\s+/)) {
    if (x === '.' || x === ',') {
      if (out.length) out[out.length - 1].stop = true
      continue
    }
    const w = x.replace(/[^a-z0-9.'$%-]/g, '').replace(/^[-'.]+|[-.]+$|(?<![og])'+$/g, '')
    if (!w) continue
    for (const part of /^\d/.test(w) ? [w] : w.split('-').filter(Boolean)) out.push({ w: part, stop: false })
  }
  return out
}

interface Num {
  from: number
  to: number // after the last token
  value: number
  suffix: string
  scaled: boolean
}

function readNumber(t: Tok[], i: number): Num | null {
  let total = 0
  let cur = 0
  let scale = 0
  let any = false
  let suffix = ''
  let j = i
  for (; j < t.length && !suffix; j++) {
    let w = t[j].w
    if (!/^\d/.test(w) && !NUM_WORD.has(w)) {
      const m = w.match(NUM_SUFFIX)
      if (!m || !NUM_WORD.has(m[1])) break
      w = m[1]
      suffix = m[2]
    }
    const digits = /^\d+(\.\d+)?$/.test(w)
    let ok = true
    if (digits) {
      if (cur) ok = false
      else cur = Number(w)
    } else if (w in UNITS) {
      if (cur % 10 || cur < 0) ok = false
      else cur += UNITS[w]
    } else if (w in TENS) {
      if (cur % 100) ok = false
      else cur += TENS[w]
    } else if (w === 'yuz') {
      if (cur >= 100) ok = false
      else cur = (cur || 1) * 100
    } else if (w === 'yarim') {
      const next = t[j + 1]?.w ?? ''
      const isScale = next in SCALES || (next.match(NUM_SUFFIX)?.[1] ?? '') in SCALES
      if (!cur && scale && !isScale) total += scale / 2
      else cur += 0.5
    } else if (w in SCALES) {
      const s = SCALES[w]
      if (scale && s >= scale) ok = false
      else {
        total += (cur || 1) * s
        cur = 0
        scale = s
      }
    }
    if (!ok) {
      suffix = ''
      break
    }
    any = true
    if (t[j].stop) {
      j++
      break
    }
  }
  if (!any) return null
  // "400 000" written with "ta" / "dan" as its own word
  if (!suffix && t[j] && /^(ta|tadan|dan|ga)$/.test(t[j].w) && !t[j - 1].stop) suffix = t[j++].w
  return { from: i, to: j, value: Math.round((total + cur) * 1000) / 1000, suffix, scaled: scale > 0 }
}

// ---------- word lists ----------
const TITLES = new Set([
  'aka',
  'opa',
  'uka',
  'singil',
  'xola',
  'hola',
  'amaki',
  "tog'a",
  'toga',
  'amma',
  'hoji',
  'usta',
  'kelin',
  'pochcha',
])
/** Where something was bought or what it is for: never a person. */
const PLACES = new Set(
  "bozor do'kon dokon magazin market dorixona apteka baza zavod sklad ombor shahar qishloq tuman viloyat uy dala issiqxona parnik teplitsa gulxona toshkent andijon farg'ona fargona namangan samarqand buxoro xorazm jizzax sirdaryo surxondaryo qashqadaryo navoiy nukus termiz qarshi urganch xitoy rossiya qozog'iston qirg'iziston turkiya internet bank kassa karta firma kompaniya ferma optom ulgurji naqd".split(
    ' ',
  ),
)
/** Things money is paid for with "-ga": not a person either. */
const SERVICES = new Set(
  "svet elektr tok gaz suv soliq benzin salyarka solyarka dizel metan propan moy remont ta'mir tamir ijara arenda kredit yo'l yo'lkira yolkira mashina traktor transport taksi yuk ovqat tushlik nonushta choy non bozorlik telefon aloqa ustaxona dori o'g'it ogit ko'chat kochat urug' urug plyonka shlang quvur nasos kompressor haydovchi shofyor shofer usta ustalar qorovul dorilash sug'orish shudgor yer kasal shifoxona to'y bayram paxta sement g'isht yog'och ko'mir komir o'tin otin nitrat selitra karbamid ammofos kaliy kalsiy salfetka pomidor bodring qalampir baqlajon qulupnay karam piyoz sabzi kartoshka olma uzum anor limon tarvuz qovun mol tovar material skotch ip sim lampa kanistr un guruch yog' go'sht kira".split(
    ' ',
  ),
)
const WORKER_ALL = /^(ishchi|ayol|erkak|qiz|yigit|mardikor|xotin)lar$/
const FILLER = new Set(
  "men biz u ular va ham uchun bilan jami hammasi bo'lib bolib bo'ldi boldi edi yana shu bu o'sha osha pul puli pulni pulini pulga pullik narxi narxda narxga summa summasi summaga qancha deb kerak bizga menga bizdan mendan bizning mening o'zi ozi kishi nomli ismli degan faqat keyin so'ng song esa dedi qilib qilindi qildik qildim qilgan yozib yoz qo'y qoy qo'shib qoshib iltimos hisobiga hisobidan xullas demak haa ha xop mayli marta tomonidan kun kuni kunda soat hozir bittadan bo'yicha uni xarajat xarajatga harajat harajatga chiqim kirim kirimga daromad tushum hosil ish haqi haqqi oylik oyligi kunlik kunligi maosh maoshi avans qarz qarzga qarzi qarzini nasiya nasiyaga oldi-berdi yangi ishchi ishchisi ishga ishda bugungi kechagi quti qutidan qutini turdim turdi turdik yubordim yubordi yubordik qo'ydim qo'ydi qo'ydik kuniga kunlikdan puliga".split(
    ' ',
  ),
)
const UNIT_PRICE =
  /^(har|donasi|donasini|donasiga|biri|biriga|birini|kilosi|kilosini|kilosiga|bittasi|bittasini|bittasiga|qutisi|qutisini|qutisiga|litri|litrini|metri|metrini|qopi|qopini|tonnasi|tonnasini)$/

// ---------- verbs ----------
type Verb = 'take' | 'give' | 'buy' | 'back' | 'pick' | 'sell' | 'income' | 'spend' | 'join' | 'come' | 'absent' | 'work' | 'out'
interface Act {
  v: Verb
  first: boolean // oldim, oldik
  passive: boolean // olindi
  end: boolean // finishes a sentence
}
function verb(w: string, prev: string, next: string): Act | null {
  const first = /(di|ti)(m|k|q)$/.test(w)
  const passive = /(il|in|lan)(di|gan)$/.test(w)
  const end = /(di|ti)(m|k|q|lar|ng|ngiz)?$/.test(w) || /gan$/.test(w)
  const is = (v: Verb): Act => ({ v, first, passive, end })
  if (/^(sotib|sotvol|satib)/.test(w)) return /^ol/.test(next) || /^sotvol/.test(w) ? { ...is('buy'), end } : is('sell')
  if (/^(xarid|harid)/.test(w)) return is('buy')
  if (/^ol(di|gan|in|ib|yap|ish)/.test(w) && !/^oldin/.test(w)) return prev === 'dam' ? is('absent') : is('take')
  if (/^(ber(di|gan|il|ib|yap)|uzat(di|ild))/.test(w)) return is('give')
  if (/^qayt(ar|ib|di)/.test(w)) return is('back')
  if (/^(ter(di|ild|il|ib|gan|im|ish)|uz(di|ild|ib)|yig'?(di|il|ib|ish)|yeg'di|qadoqla)/.test(w)) return is('pick')
  if (/^sot(di|ild|gan|uv|ish|il)/.test(w)) return is('sell')
  if (/^(tushdi|tushgan|tushum|kirim|daromad)/.test(w)) return is('income')
  if (/^(xarajat|harajat|chiqim|sarfla|sarf|to'?la(di|nd|n|b|gan)|to'?lov|ketdi|ketgan)/.test(w)) return is('spend')
  if (/^(qo'?sh(il|di|gan|ing)|qowil|kirdi|kirgan)/.test(w)) return is('join')
  if (/^(kelmadi|kelmagan|kemadi|chiqmadi|ishlamadi|kelolmadi)/.test(w)) return is('absent')
  if (/^(keldi|kelgan|kelib)/.test(w)) return is('come')
  if (/^ishla(di|gan|yap)/.test(w)) return is('work')
  if (/^chiq(di|qan|ib)/.test(w)) return is('out')
  return null
}

// ---------- people ----------
function near(a: string, b: string) {
  if (a === b) return true
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const ra = a.slice(i)
  const rb = b.slice(i)
  return ra.slice(1) === rb.slice(1) || ra.slice(1) === rb || ra === rb.slice(1)
}

interface Person {
  from: number
  to: number
  name: string
  c: Case
  workerId: string | null
  /** found in the app or a common name; false = guessed from "-dan" / "-ga" */
  sure: boolean
}
const cap = (s: string) =>
  s
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')

function findPeople(t: Tok[], used: boolean[], ctx: VoiceContext, guess: boolean): Person[] {
  const known = [
    ...ctx.workers.map((w) => ({ name: w.name, id: w.id as string | null })),
    ...ctx.people.map((p) => ({ name: p, id: null as string | null })),
  ].map((k) => ({ ...k, words: norm(k.name).split(/\s+/).filter(Boolean) }))
  const items = new Set(ctx.items.map((x) => norm(x)))
  const out: Person[] = []
  // a person already named with "-dan" / "-ga": no need to guess another
  const named = t.some(
    (x, i) =>
      !used[i] &&
      split(x.w).some(
        ({ stem, c }) => (c === 'dan' || c === 'ga') && !items.has(stem) && (isName(stem) || known.some((k) => k.words.includes(stem))),
      ),
  )
  for (let i = 0; i < t.length; i++) {
    if (used[i]) continue
    let hit: Person | null = null
    for (const exact of [true, false]) {
      for (const { stem, c } of split(t[i].w)) {
        if (stem.length < 3 || TITLES.has(stem)) continue
        const same = known.filter((k) => k.words.some((x) => !TITLES.has(x) && (exact ? x === stem : near(x, stem) && !isName(stem))))
        if (!same.length) continue
        // several people share the name: the next words may tell them apart (Akmal Karimov)
        let best = same[0]
        let to = i + 1
        let cc = c
        if (!c)
          for (const k of same) {
            let j = i + 1
            let kc: Case = ''
            while (j < t.length && !used[j] && !kc) {
              const s = split(t[j].w).find((x) => k.words.includes(x.stem))
              if (!s) break
              kc = s.c
              j++
            }
            if (j > to) [best, to, cc] = [k, j, kc]
          }
        hit = { from: i, to, name: best.name, c: cc, workerId: best.id, sure: exact }
        break
      }
      if (hit) break
    }
    if (!hit)
      for (const { stem, c } of split(t[i].w))
        if (isName(stem) && !items.has(stem)) {
          hit = { from: i, to: i + 1, name: cap(stem), c, workerId: null, sure: true }
          break
        }
    // "qo'shnidan", "Xudoyberdidan": an unknown word that something was taken from or given to
    if (!hit && guess && !named) {
      const s = split(t[i].w)[1]
      const title = split(t[i + 1]?.w ?? '').find((x) => TITLES.has(x.stem))
      const ok = (w: string) =>
        w.length > 2 &&
        !PLACES.has(w.replace(/(im|imiz)$/, '')) &&
        !SERVICES.has(w) &&
        !items.has(w) &&
        !FILLER.has(w) &&
        !WORKER_ALL.test(w) &&
        !(w in MEASURE)
      if (title?.c && !used[i + 1] && ok(t[i].w)) hit = { from: i, to: i + 1, name: cap(t[i].w), c: '', workerId: null, sure: true }
      else if (s && s.c !== 'ni' && ok(s.stem) && !verb(t[i].w, '', ''))
        hit = { from: i, to: i + 1, name: cap(s.stem), c: s.c, workerId: null, sure: false }
    }
    if (!hit) continue
    // Akmal akadan, Salima opaga, Salima Karimova
    while (hit.to < t.length && !hit.c && !used[hit.to] && !t[hit.to - 1].stop) {
      const s = split(t[hit.to].w).find((x) => TITLES.has(x.stem) || (x.stem.length > 5 && /(ov|ova|ev|eva)$/.test(x.stem)))
      if (!s) break
      if (!hit.workerId && !known.some((k) => k.name === hit!.name)) hit.name += ' ' + (TITLES.has(s.stem) ? s.stem : cap(s.stem))
      hit.c = s.c
      hit.to++
    }
    for (let j = hit.from; j < hit.to; j++) used[j] = true
    out.push(hit)
    i = hit.to - 1
  }
  return out
}

// ---------- dates ----------
function shift(iso: string, days: number) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

function findDate(t: Tok[], used: boolean[], today: string): string | null {
  const take = (i: number, n: number, d: string) => {
    for (let j = i; j < i + n; j++) used[j] = true
    return d
  }
  for (let i = 0; i < t.length; i++) {
    const w = t[i].w
    const kun = /^kun/.test(t[i + 1]?.w ?? '')
    if (/^bugun/.test(w)) return take(i, 1, today)
    if (/^kecha(gi)?$/.test(w)) return take(i, 1, shift(today, -1))
    if (/^(o'tgan|otgan|avvalgi|oldingi)$/.test(w) && kun) return take(i, 2, shift(today, -2))
    const wd = WEEK.indexOf(w.replace(/(da|dagi)$/, ''))
    if (wd >= 0) {
      const [y, m, d] = today.split('-').map(Number)
      const back = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() - wd + 7) % 7
      return take(i, kun ? 2 : 1, shift(today, -back))
    }
    const n = readNumber(t, i)
    if (!n) continue
    if (/^kun/.test(t[n.to]?.w ?? '') && /^(oldin|avval|ilgari)/.test(t[n.to + 1]?.w ?? ''))
      return take(i, n.to + 2 - i, shift(today, -n.value))
    const mo = MONTHS.findIndex((x) => (t[n.to]?.w ?? '').replace(/(da|dagi|ning)$/, '').startsWith(x.slice(0, x === 'may' ? 3 : 5)))
    if (mo >= 0 && n.value >= 1 && n.value <= 31 && Number.isInteger(n.value)) {
      const y = Number(today.slice(0, 4))
      const iso = (yy: number) => `${yy}-${String(mo + 1).padStart(2, '0')}-${String(n.value).padStart(2, '0')}`
      return take(i, n.to + 1 - i, iso(y) > today ? iso(y - 1) : iso(y))
    }
    i = n.to - 1
  }
  return null
}

// ---------- one sentence ----------
interface Money {
  value: number
  cur: string
  each: boolean // price of one, not the total
  kind: 'daily' | 'perBox' | ''
  into: boolean // "400 mingga": the price paid
}
interface Qty {
  value: number
  unit: string
  at: number
  each: boolean // "8 kilodan": weight of one box
}

function amounts(t: Tok[], used: boolean[]) {
  const money: Money[] = []
  const qty: Qty[] = []
  for (let i = 0; i < t.length; i++) {
    if (used[i]) continue
    const n = readNumber(t, i)
    if (!n) continue
    const before = t[i - 1]?.w ?? ''
    const before2 = t[i - 2]?.w ?? ''
    const next = t[n.to]
    const joined = next && !used[n.to] && !t[n.to - 1].stop
    const c = joined ? look(next.w, CUR) : null
    const isTa = /^ta/.test(n.suffix)
    const u = joined && !isTa ? look(next.w, MEASURE) : null
    let end = n.to
    if (c || (!u && !isTa && (n.scaled || n.value >= 1000))) {
      if (c) end++
      const cs = c?.c || n.suffix
      const each = cs === 'dan' || UNIT_PRICE.test(before) || (before2 === 'har' && /^(bir|dona|quti|kilo)/.test(before))
      const kind = /^(kunlik|kunlig|kuniga|kunig)/.test(before) ? 'daily' : /^(qutisi|quti|qutiga|donasiga)/.test(before) ? 'perBox' : ''
      money.push({ value: n.value, cur: c?.v ?? 'UZS', each, kind, into: cs === 'ga' })
    } else if (u || isTa || n.suffix !== 'inchi') {
      if (u) end++
      // "bir" on its own is just "a": bir ayol keldi
      if (n.value === 1 && !u && !isTa && t[i].w === 'bir') {
        used[i] = true
        continue
      }
      qty.push({ value: n.value, unit: u?.v ?? (isTa ? 'dona' : ''), at: i, each: u?.c === 'dan' })
    }
    for (let j = i; j < end; j++) used[j] = true
    if (UNIT_PRICE.test(before)) used[i - 1] = true
    if (before2 === 'har') used[i - 2] = true
    i = end - 1
  }
  return { money, qty }
}

function clause(t: Tok[], ctx: VoiceContext, date: string | null): { drafts: Draft[]; date: string | null } {
  const used = t.map(() => false)
  const acts: Act[] = []
  t.forEach((x, i) => {
    const a = verb(x.w, t[i - 1]?.w ?? '', t[i + 1]?.w ?? '')
    if (a) {
      acts.push(a)
      used[i] = true
    }
    if (x.w === 'dam') used[i] = true
  })
  const has = (...v: Verb[]) => acts.some((a) => v.includes(a.v))
  const last = acts.at(-1)
  const said = (re: RegExp) => t.some((x) => re.test(x.w))

  const when = findDate(t, used, ctx.today)
  const { money, qty } = amounts(t, used)
  const newWorker =
    (said(/^ishchi(si)?$/) && (said(/^yangi$/) || has('join', 'come'))) || (said(/^ishga$/) && has('take', 'join') && !qty.length)
  const toStaff = t.findIndex((x) => WORKER_ALL.test(split(x.w)[1]?.stem ?? '') && split(x.w)[1].c === 'ga')
  const crowd = said(/^(ayol|ishchi|mardikor|erkak|yigit)(lar)?$/) && money.length > 0 && !newWorker
  const wages = toStaff >= 0 || crowd || (said(/^(maosh|oylik|kunlik|avans)/) && !newWorker) || (said(/^ish$/) && said(/^haq/))
  if (toStaff >= 0) used[toStaff] = true
  const people = findPeople(t, used, ctx, !newWorker && has('take', 'give', 'back', 'sell') && toStaff < 0)

  const d: Draft = {
    section: 'expense',
    date: when ?? date ?? ctx.today,
    person: '',
    workerId: null,
    gender: '',
    direction: 'got',
    back: false,
    item: '',
    quantity: null,
    unit: '',
    amount: null,
    currency: ctx.currency,
    unpaid: false,
    forWorkers: false,
    boxes: null,
    more: said(/^yana$/),
    kgPerBox: null,
    status: 'on',
    daily: null,
    perBox: null,
    note: '',
    unsure: false,
  }
  const done = (...drafts: Draft[]) => ({ drafts, date: when ?? date })
  const setPerson = (p: Person | undefined, x: Draft = d) => {
    if (!p) return x
    x.person = p.name
    x.workerId = p.workerId
    if (!p.sure) x.unsure = true
    return x
  }

  // words left over: the product, plus where or what for (kept as a note)
  const words: string[] = []
  const notes: string[] = []
  t.forEach((x, i) => {
    if (used[i]) return
    const s = split(x.w)
    const place = s.find((y) => PLACES.has(y.stem.replace(/(im|imiz|da)$/, '')))
    if (/^qarz/.test(x.w)) return
    if (t[i + 1]?.w === 'uchun' && !t.some((y, j) => j > i + 1 && !used[j] && !FILLER.has(y.w))) return void words.push(x.w)
    if (place || t[i + 1]?.w === 'uchun' || /^vaqtin/.test(x.w)) return void notes.push(x.w)
    if (FILLER.has(x.w) || TITLES.has(x.w) || WORKER_ALL.test(x.w) || UNIT_PRICE.test(x.w)) {
      // "100 ta quti oldim": here the box itself is the product
      if (x.w === 'quti' || x.w === 'qutini') words.push('quti')
      return
    }
    words.push(x.w)
  })
  const itemText = (() => {
    let w = [...words]
    if (w.length > 1) w = w.filter((x) => x !== 'quti')
    const thing = (x: string) => SERVICES.has(x) || ctx.items.some((y) => norm(y) === x)
    const bare = (x: string) =>
      thing(x)
        ? x
        : split(x)[1] && thing(split(x)[1].stem)
          ? split(x)[1].stem
          : split(x)[1] && !['', 'dan'].includes(split(x)[1].c) && x.length > 4
            ? split(x)[1].stem
            : x
    w = w.map((x, i) => (i === w.length - 1 || /ni$/.test(x) ? bare(x) : x))
    const s = w.join(' ')
    const old = ctx.items.find((x) => norm(x) === s) ?? ctx.items.find((x) => near(norm(x), s))
    return old ?? (s ? s.charAt(0).toUpperCase() + s.slice(1) : '')
  })()
  const note = notes.length ? notes.join(' ').replace(/^./, (c) => c.toUpperCase()) : ''

  // ----- workers -----
  if (newWorker) {
    const list = people.length
      ? people.map((p) => p.name)
      : [
          cap(
            words
              .filter((w) => w !== 'quti' && !/^(ayol|erkak|qiz|yigit|bola)/.test(w))
              .slice(0, 2)
              .join(' '),
          ),
        ]
    const woman = said(/^(ayol|qiz|xotin|opa|xola|singil)/)
    const man = said(/^(erkak|yigit|o'g'il|aka|uka|amaki)/)
    const daily = money.find((m) => m.kind === 'daily') ?? money.find((m) => !m.kind && !m.each)
    const per = money.find((m) => m.kind === 'perBox' || (!m.kind && m.each))
    return done(
      ...list.map((name) => {
        const g = genderOf(norm(name))
        const m = daily ?? per
        return {
          ...d,
          section: 'worker' as const,
          person: name,
          gender: woman !== man ? (woman ? ('female' as const) : ('male' as const)) : g.gender,
          daily: daily?.value ?? null,
          perBox: per?.value ?? null,
          currency: m?.cur ?? ctx.currency,
          unsure: !name || (woman === man && !g.sure),
        }
      }),
    )
  }
  const crew = people.filter((p) => p.workerId && !p.c)
  const boxQty = qty.filter(
    (q) => !q.each && (q.unit === 'quti' || q.unit === '' || (q.unit === 'dona' && (words.includes('quti') || !itemText))),
  )
  // Salima 20 quti, Karim 30 quti terdi
  if (
    (crew.length || people.some((p) => !p.c)) &&
    boxQty.length &&
    !money.length &&
    (has('pick', 'out') || (crew.length && !acts.length))
  ) {
    const who = crew.length ? crew : people.filter((p) => !p.c)
    const pairs = who.map((p, i) => ({
      p,
      q: boxQty.find((q) => q.at >= p.from && q.at < (who[i + 1]?.from ?? 1e9)) ?? (boxQty.length === 1 ? boxQty[0] : undefined),
    }))
    return done(...pairs.map(({ p, q }) => setPerson(p, { ...d, section: 'day', boxes: q?.value ?? null, unsure: !p.workerId || !q })))
  }
  if (crew.length && !money.length && !qty.length && has('absent', 'come', 'work', 'out')) {
    const off = has('absent')
    return done(...crew.map((p) => setPerson(p, { ...d, section: 'day', status: off ? 'off' : 'on' })))
  }

  // ----- money and quantity -----
  const q = qty.find((x) => !x.each) ?? qty[0]
  const m = money.find((x) => !x.each) ?? money[0]
  if (m) {
    d.currency = m.cur
    d.amount = m.each && q ? Math.round(m.value * q.value * 100) / 100 : m.value
  }
  const boxesAreItem = !words.length && q?.unit === 'quti'
  d.item = itemText || (boxesAreItem ? 'Quti' : '')
  d.quantity = q?.value ?? null
  d.unit = q ? (boxesAreItem ? 'dona' : q.unit || 'dona') : ''
  d.note = note
  const credit = said(/^(qarz|nasiya)/)

  // ----- harvest -----
  const boxes = qty.find((x) => !x.each && x.unit !== 'kg')
  if (has('pick') || (said(/^hosil/) && qty.length) || (has('out') && boxes && !money.length)) {
    d.section = 'harvest'
    d.boxes = boxes?.value ?? null
    d.kgPerBox = qty.find((x) => x.each && x.unit === 'kg')?.value ?? null
    d.unsure = !boxes
    return done(d)
  }

  const p = people.find((x) => x.c === 'dan' || x.c === 'ga') ?? people.find((x) => !x.c || wages)
  // 3rd person: "Akmal berdi" = we got it from him, "Akmal oldi" = we gave it
  const he = !!p && !p.c && !!last && !last.first && !last.passive

  // ----- pay to a worker -----
  if (p?.workerId && m && !credit && !itemText && !has('back', 'sell', 'buy') && (p.c === 'ga' || (he && has('take')) || wages)) {
    d.section = 'pay'
    return done(setPerson(p))
  }
  if (wages && m && !p) {
    d.section = 'expense'
    d.forWorkers = true
    d.item = ''
    d.quantity = null
    d.unit = ''
    return done(d)
  }

  // ----- income -----
  if (has('sell') || has('income') || (has('come') && m)) {
    d.section = 'income'
    setPerson(p)
    d.workerId = null
    const amount = d.quantity ? `${d.quantity} ${d.unit}` : ''
    d.note = [amount, note].filter(Boolean).join(' · ')
    d.item = has('sell')
      ? `${boxesAreItem || !itemText ? '' : itemText + ' '}sotuvi`.replace(/^./, (c) => c.toUpperCase())
      : itemText || 'Tushum'
    d.unsure ||= !m
    return done(d)
  }

  // ----- give & take -----
  if (p && !m && !q && !has('take', 'give', 'back')) return done()
  if (p && !has('buy') && !(m?.into && d.item && p.c === 'dan') && !(has('spend') && !p.sure)) {
    d.section = 'deal'
    setPerson(p)
    d.workerId = null
    d.back = has('back')
    if (d.back && last?.first && last.v === 'back') d.direction = 'gave'
    else if (p.c === 'dan') d.direction = 'got'
    else if (p.c === 'ga') d.direction = 'gave'
    else if (he) d.direction = has('take') ? 'gave' : 'got'
    else d.direction = has('give', 'spend') || (has('back') && !!last?.first) ? 'gave' : 'got'
    // the sentence and the ending disagree, or no verb was heard
    if (!acts.length || (p.c === 'ga' && has('take') && !has('back') && last?.v === 'take') || (!p.c && !he)) d.unsure = true
    if (!d.item && !m) d.unsure = true
    // money for something ("salfetka puli"): a money entry, the thing goes to the note
    if (m && !q && d.item) {
      d.note = [d.item, note].filter(Boolean).join(' · ')
      d.item = ''
    }
    if (d.item && !q) d.unsure = true
    // a long string of unknown words: the sentence was probably misheard
    if (d.item.split(' ').length > 3) d.unsure = true
    return done(d)
  }

  // ----- expense -----
  if (m || has('buy', 'take', 'spend', 'give')) {
    d.section = 'expense'
    d.unpaid = credit
    if (p) d.note = [p.name + (p.c === 'dan' ? 'dan' : ''), note].filter(Boolean).join(' · ')
    d.unsure = !m || (!d.item && !d.forWorkers) || !acts.length
    if (!acts.length && !d.item && !m) return done()
    return done(d)
  }
  // "bugun 120 quti"
  if (boxes?.unit === 'quti') {
    d.section = 'harvest'
    d.boxes = boxes.value
    d.unsure = true
    return done(d)
  }
  return done()
}

/** Whole text → one draft per thing said. Empty when nothing was understood. */
export function parseVoice(text: string, ctx: VoiceContext): Draft[] {
  const t = tokens(text)
  const parts: Tok[][] = []
  let cur: Tok[] = []
  const ends = t.map((x, i) => !!verb(x.w, t[i - 1]?.w ?? '', t[i + 1]?.w ?? '')?.end)
  for (let i = 0; i < t.length; i++) {
    cur.push(t[i])
    if (!ends[i]) continue
    if (ends[i + 1]) continue
    if (!ends.slice(i + 1).some(Boolean)) {
      // nothing more happens: what follows still belongs here ("oldim, 400 ming so'm")
      cur.push(...t.slice(i + 1))
      break
    }
    // "…oldim 400 ming so'm. Akmalga…": a price said after the verb
    const n = readNumber(t, i + 1)
    if (
      n &&
      !amounts(
        cur,
        cur.map(() => false),
      ).money.length
    ) {
      const end = n.to + (look(t[n.to]?.w ?? '', CUR) && !t[n.to - 1].stop ? 1 : 0)
      const rest = t.slice(end, ends.indexOf(true, i + 1) + 1)
      const isMoney = end > n.to || n.scaled || n.value >= 1000
      if (
        isMoney &&
        (t[end - 1].stop ||
          amounts(
            rest,
            rest.map(() => false),
          ).money.length)
      ) {
        cur.push(...t.slice(i + 1, end))
        i = end - 1
      }
    }
    parts.push(cur)
    cur = []
  }
  if (cur.length) parts.push(cur)
  const out: Draft[] = []
  let date: string | null = null
  let before: Tok[] = []
  for (const p of parts) {
    let r = clause(p, ctx, date)
    // "5 ta ayol keldi, har biriga 100 mingdan berdim": the first half means something only with the second
    if (before.length) {
      const both = clause([...before, ...p], ctx, date)
      if (both.drafts.length === 1) r = both
    }
    before = r.drafts.length ? [] : [...before, ...p]
    date = r.date
    out.push(...r.drafts)
  }
  return out.slice(0, 12)
}
