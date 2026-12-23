/** Puts a checked voice draft into the right section, with the same rules as the ordinary forms. */
import {
  addRecord,
  attendanceKey,
  cropDays,
  dayPay,
  payment,
  setAttendancePayments,
  setWorkerDay,
  type DB,
  type Deal,
  type PayStatus,
  type SeasonCrop,
} from '../store'
import { convert } from '../money'
import { dealProgress } from '../../pages/cropTotals'
import { norm, type Draft } from './parse'

const same = (a: string, b: string) => norm(a).trim() === norm(b).trim()
const dealKind = (d: Draft) => (d.item.trim() ? 'product' : 'money')

/** The open give & take entry that this give-back closes. */
export function openEntry(db: DB, crop: SeasonCrop, d: Draft): { deal: Deal; left: number } | null {
  if (d.section !== 'deal' || !d.back) return null
  const list = db.deals.filter((r) => r.cropId === crop.id)
  const prog = dealProgress(list)
  const kind = dealKind(d)
  const size = kind === 'product' ? d.quantity : d.amount
  const open = list
    .filter((r) => !r.returnOf && !prog.get(r.id)!.done && r.direction !== d.direction && r.kind === kind && same(r.person, d.person))
    .filter((r) => (kind === 'product' ? same(r.item, d.item) : !d.amount || r.currency === d.currency))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((deal) => ({ deal, left: prog.get(deal.id)!.remaining }))
  return open.find((x) => size === x.left) ?? open.find((x) => !size || size <= x.left) ?? null
}

/** Unpaid days of a worker on this crop, oldest first. */
export function unpaidDays(db: DB, crop: SeasonCrop, workerId: string) {
  return cropDays(db, crop.id)
    .filter((a) => a.workerId === workerId && a.status === 'on')
    .map((a) => ({ a, owed: payment(dayPay(a), a.payStatus, a.paidAmount).owed }))
    .filter((x) => x.owed > 0.005)
    .sort((x, y) => x.a.date.localeCompare(y.a.date))
}

/** What is still missing, as a text key; null when it can be saved. */
export function draftError(d: Draft): string | null {
  if (!d.date) return 'Enter the date.'
  if ((d.amount ?? 0) < 0 || (d.daily ?? 0) < 0 || (d.perBox ?? 0) < 0) return 'Amounts cannot be negative.'
  const boxes = (n: number | null) => n === null || n <= 0 || !Number.isInteger(n)
  switch (d.section) {
    case 'worker':
      return !d.person.trim() ? "Enter the worker's name." : !d.gender ? 'Choose man or woman.' : null
    case 'day':
      if (!d.workerId) return 'Choose the worker.'
      return d.status === 'on' && d.boxes !== null && boxes(d.boxes) ? 'Enter the number of boxes (a whole number).' : null
    case 'pay':
      return !d.workerId ? 'Choose the worker.' : !d.amount ? 'Enter the amount paid.' : null
    case 'harvest':
      return boxes(d.boxes) ? 'Enter the number of boxes (a whole number).' : null
    case 'income':
      return !d.item.trim() ? 'Enter what the money is from.' : !d.amount ? 'Enter how much came in.' : null
    case 'expense':
      return !d.forWorkers && !d.item.trim() ? 'Enter what was bought or paid for.' : d.amount === null ? 'Enter how much was spent.' : null
    case 'deal':
      if (!d.person.trim()) return 'Enter who the deal is with.'
      if (dealKind(d) === 'money') return !d.amount ? 'Enter the amount of money.' : null
      return !d.quantity || d.quantity <= 0 ? 'Enter the quantity.' : null
  }
}

/** `db` must be the newest data, so several drafts saved together see each other. */
export function saveDraft(db: DB, crop: SeasonCrop, d: Draft) {
  const base = { cropId: crop.id, date: d.date }
  const note = d.note.trim()
  if (d.section === 'worker') {
    const last = db.workers.at(-1)
    const currency = d.daily !== null || d.perBox !== null ? d.currency : (last?.currency ?? d.currency)
    const usual = last && last.currency === currency ? last : null
    addRecord('workers', {
      name: d.person.trim(),
      phone: '',
      gender: d.gender || undefined,
      dailySalary: d.daily ?? usual?.dailySalary ?? 0,
      payPerBox: d.perBox ?? usual?.payPerBox ?? 0,
      currency,
    })
  } else if (d.section === 'day') {
    const w = db.workers.find((x) => x.id === d.workerId)
    if (!w) return
    const before = db.attendance[attendanceKey(crop.id, w.id, d.date)]?.boxes ?? 0
    const boxes = d.boxes === null ? undefined : d.more ? before + d.boxes : d.boxes
    setWorkerDay(crop, w, d.date, d.status === 'off' ? { status: 'off' } : { status: 'on', ...(boxes === undefined ? {} : { boxes }) })
  } else if (d.section === 'pay') {
    const w = db.workers.find((x) => x.id === d.workerId)
    if (!w || !d.amount) return
    // first the days still unpaid, so the pay is not counted twice; anything over is an extra payment
    let left = d.amount
    const updates: Record<string, { payStatus: PayStatus; paidAmount: number | null }> = {}
    for (const { a, owed } of unpaidDays(db, crop, w.id)) {
      if (left <= 0.005) break
      const have = convert(left, d.currency, a.currency, db.settings.rates)
      if (have === null) continue
      const used = Math.min(have, owed)
      const paid = dayPay(a) - owed + used
      updates[attendanceKey(crop.id, w.id, a.date)] =
        used >= owed - 0.005 ? { payStatus: 'paid', paidAmount: null } : { payStatus: 'partial', paidAmount: Math.round(paid * 100) / 100 }
      left -= (left * used) / have
    }
    if (Object.keys(updates).length) setAttendancePayments(updates)
    left = Math.round(left * 100) / 100
    if (left > 0) {
      const extra = { quantity: null, unit: '', payStatus: 'paid' as const, paidAmount: null, forWorkers: true }
      addRecord('expenses', { ...base, ...extra, name: w.name, amount: left, currency: d.currency, note })
    }
  } else if (d.section === 'harvest') {
    const boxes = d.boxes ?? 0
    const totalKg = d.kgPerBox !== null ? Math.round(boxes * d.kgPerBox * 100) / 100 : null
    addRecord('harvests', { ...base, boxes, kgPerBox: d.kgPerBox, totalKg, note })
  } else if (d.section === 'income') {
    addRecord('incomes', { ...base, source: d.item.trim(), from: d.person.trim(), amount: d.amount ?? 0, currency: d.currency, note })
  } else if (d.section === 'expense') {
    addRecord('expenses', {
      ...base,
      name: d.item.trim(),
      quantity: d.forWorkers ? null : d.quantity,
      unit: d.forWorkers || d.quantity === null ? '' : d.unit.trim(),
      amount: d.amount ?? 0,
      currency: d.currency,
      payStatus: d.unpaid ? 'unpaid' : 'paid',
      paidAmount: null,
      note,
      forWorkers: d.forWorkers,
    })
  } else {
    const product = dealKind(d) === 'product'
    const open = openEntry(db, crop, d)
    const o = open?.deal
    addRecord('deals', {
      ...base,
      person: o?.person ?? d.person.trim(),
      direction: d.direction,
      kind: product ? 'product' : 'money',
      item: product ? (o?.item ?? d.item.trim()) : '',
      quantity: product ? d.quantity : null,
      unit: product ? (o?.unit ?? d.unit.trim()) : '',
      amount: product && o?.amount && o.quantity && d.quantity ? Math.round(((o.amount * d.quantity) / o.quantity) * 100) / 100 : d.amount,
      currency: o?.currency ?? d.currency,
      note,
      returnOf: o?.id ?? null,
    })
  }
}
