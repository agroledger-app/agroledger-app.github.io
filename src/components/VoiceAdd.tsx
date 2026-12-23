import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { attendanceKey, currentDB, useDB, type DB, type SeasonCrop } from '../lib/store'
import { formatNumber, todayISO } from '../lib/format'
import { formatMoney } from '../lib/money'
import { href } from '../lib/router'
import { useT } from '../lib/i18n'
import { listen, type ListenError, type Listening } from '../lib/voice/listen'
import { norm, parseVoice, type Draft, type VoiceContext, type VoiceSection } from '../lib/voice/parse'
import { draftError, openEntry, saveDraft, unpaidDays } from '../lib/voice/save'
import { MoneyInput, num, str } from './ui'

const SECTIONS: { id: VoiceSection; label: string; tab: string }[] = [
  { id: 'expense', label: 'Expenses', tab: 'expenses' },
  { id: 'deal', label: 'Give & take', tab: 'deals' },
  { id: 'income', label: 'Income', tab: 'income' },
  { id: 'harvest', label: 'Harvest', tab: 'harvest' },
  { id: 'day', label: 'Worker’s day', tab: 'workers' },
  { id: 'pay', label: 'Pay to a worker', tab: 'workers' },
  { id: 'worker', label: 'New worker', tab: 'workers' },
]
const tabOf = (s: VoiceSection) => SECTIONS.find((x) => x.id === s)!

const ERRORS: Record<ListenError, string> = {
  mic_denied: 'The microphone is not allowed. Allow it in the phone’s settings, or write the sentence below.',
  mic_missing: 'The microphone could not be opened here. Write the sentence below.',
  nothing: 'Nothing was heard. Try again, closer to the phone.',
  offline: 'No internet. Write the sentence below: it is understood without internet too.',
  voice_limit: 'Too many recordings today. Write the sentence below.',
  voice_off: 'Listening is not switched on yet. Write the sentence below, or say it with the microphone on your keyboard.',
  failed: 'Listening did not work. Try again or write the sentence below.',
}

function MicIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
    </svg>
  )
}

/** One microphone for the whole crop: say what happened, check the card, save. */
export function VoiceAdd({ crop }: { crop: SeasonCrop }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="voice-fab"
        aria-label={t('Add by speaking')}
        title={t('Add by speaking')}
        onClick={() => setOpen(true)}
      >
        <MicIcon />
        <span>{t('Add by speaking')}</span>
      </button>
      {open && <VoiceSheet crop={crop} onClose={() => setOpen(false)} />}
    </>
  )
}

type Phase = 'listening' | 'working' | 'check' | 'saved'

function VoiceSheet({ crop, onClose }: { crop: SeasonCrop; onClose: () => void }) {
  const db = useDB()
  const t = useT()
  const [phase, setPhase] = useState<Phase>('listening')
  const [text, setText] = useState('')
  const [level, setLevel] = useState(0)
  const [error, setError] = useState<ListenError | null>(null)
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [read, setRead] = useState(false)
  const [tried, setTried] = useState(false)
  const [saved, setSaved] = useState<VoiceSection[]>([])
  const mic = useRef<Listening | null>(null)
  const sheet = useRef<HTMLDivElement>(null)

  const context = (): VoiceContext => {
    const d = currentDB()
    const newest = <T extends { createdAt: string }>(l: T[]) => [...l].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return {
      today: todayISO(),
      workers: d.workers.map((w) => ({ id: w.id, name: w.name })),
      people: [...new Set(newest(d.deals).map((x) => x.person))],
      items: [...new Set([...newest(d.expenses).map((x) => x.name), ...newest(d.deals).map((x) => x.item)].filter(Boolean))],
      currency: 'UZS',
    }
  }

  function understand(said: string) {
    const list = parseVoice(said, context()).map((d) => {
      // "nasosni qaytardi" without a number: everything that was still open
      const o = openEntry(currentDB(), crop, d)
      if (!o) return d
      if (o.deal.kind === 'product' && !d.quantity) return { ...d, quantity: o.left, unit: o.deal.unit, unsure: false }
      if (o.deal.kind === 'money' && !d.amount) return { ...d, amount: o.left, currency: o.deal.currency, unsure: false }
      return d
    })
    setDrafts(list)
    setRead(true)
    setTried(false)
    setPhase('check')
  }

  function start() {
    mic.current?.cancel()
    setError(null)
    setText('')
    setDrafts([])
    setRead(false)
    setLevel(0)
    setPhase('listening')
    const c = context()
    // names and things of this farm help the server hear them right
    const hint = [...c.workers.map((w) => w.name), ...c.people, ...c.items].slice(0, 50).join(', ')
    mic.current = listen(
      {
        onPartial: setText,
        onLevel: setLevel,
        onWorking: () => setPhase('working'),
        onText: (x) => {
          setText(x)
          understand(x)
        },
        onError: (e) => {
          setError(e)
          setPhase('check')
        },
      },
      hint,
    )
  }

  useEffect(() => {
    start()
    const before = document.activeElement as HTMLElement | null
    sheet.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => {
      mic.current?.cancel()
      window.removeEventListener('keydown', onKey)
      before?.focus()
    }
    // only when the sheet opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const change = (i: number, patch: Partial<Draft>) => setDrafts(drafts.map((d, j) => (j === i ? { ...d, unsure: false, ...patch } : d)))

  function save() {
    setTried(true)
    if (!drafts.length || drafts.some(draftError)) return
    for (const d of drafts) saveDraft(currentDB(), crop, d)
    setSaved([...new Set(drafts.map((d) => d.section))])
    setPhase('saved')
  }

  return createPortal(
    <div className="voice-back" onClick={(e) => e.target === e.currentTarget && phase !== 'check' && onClose()}>
      <div ref={sheet} tabIndex={-1} className="voice-sheet" role="dialog" aria-modal="true" aria-label={t('Add by speaking')}>
        <div className="voice-top">
          <b>
            {phase === 'listening'
              ? t('Listening…')
              : phase === 'working'
                ? t('Understanding…')
                : phase === 'saved'
                  ? t('Saved')
                  : drafts.length
                    ? t('Check and save')
                    : t('Add by speaking')}
          </b>
          <button type="button" className="voice-x" aria-label={t('Close')} onClick={onClose}>
            ✕
          </button>
        </div>

        {phase === 'listening' && (
          <div className="voice-hear">
            <p className="voice-text" aria-live="polite">
              {text || t('Say it in Uzbek, for example:')}
            </p>
            {!text && (
              <ul className="voice-eg">
                <li>Salima yangi ishchi qo‘shildi</li>
                <li>Salfetka ellikta Akmaldan olindi</li>
                <li>50 kilo o‘g‘it oldim, 400 ming so‘m</li>
              </ul>
            )}
            <button
              type="button"
              className="voice-stop"
              style={{ boxShadow: `0 0 0 ${6 + level * 22}px var(--brand-soft)` }}
              onClick={() => mic.current?.stop()}
            >
              <MicIcon />
              <span>{t('I’m done')}</span>
            </button>
          </div>
        )}
        {phase === 'working' && <div className="voice-wait" aria-live="polite" aria-label={t('Understanding…')} />}

        {phase === 'check' && (
          <>
            {error && (
              <p className="voice-note" role="alert">
                {t(ERRORS[error])}
              </p>
            )}
            <form
              className="voice-said"
              onSubmit={(e) => {
                e.preventDefault()
                setError(null)
                understand(text)
              }}
            >
              <input
                id="voice-text"
                className="input"
                aria-label={t('What was said')}
                placeholder={t('Write or say the sentence')}
                value={text}
                onChange={(e) => {
                  setText(e.target.value)
                  setRead(false)
                }}
              />
              {!read && text.trim() && (
                <button type="submit" className="btn btn-primary">
                  {t('Read')}
                </button>
              )}
              <button type="button" className="voice-again" aria-label={t('Speak again')} title={t('Speak again')} onClick={start}>
                <MicIcon />
              </button>
            </form>
            {read && !drafts.length && (
              <p className="voice-note">
                {t('This was not understood. Say who, what and how much, for example “Akmaldan 50 ta salfetka oldim”.')}
              </p>
            )}
            <div className="voice-cards">
              {drafts.map((d, i) => (
                <Card
                  key={i}
                  id={`voice-${i}`}
                  d={d}
                  db={db}
                  crop={crop}
                  showError={tried}
                  onChange={(p) => change(i, p)}
                  onDrop={drafts.length > 1 ? () => setDrafts(drafts.filter((_, j) => j !== i)) : undefined}
                />
              ))}
            </div>
            {drafts.length > 0 && (
              <div className="voice-actions">
                <button type="button" className="btn btn-ghost" onClick={onClose}>
                  {t('Cancel')}
                </button>
                <button type="button" className="btn btn-primary" onClick={save}>
                  {drafts.length > 1 ? t('Save all ({n})', { n: drafts.length }) : t('Save')}
                </button>
              </div>
            )}
          </>
        )}

        {phase === 'saved' && (
          <div className="voice-done">
            <p>✓ {saved.map((s) => t(tabOf(s).label)).join(', ')}</p>
            <div className="voice-actions">
              <a className="btn btn-ghost" href={href('season', crop.seasonId, 'crop', crop.id, tabOf(saved[0]).tab)} onClick={onClose}>
                {t('Go there')}
              </a>
              <button type="button" className="btn btn-primary" onClick={start}>
                <MicIcon /> {t('Say another')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

/** Number field that keeps what is being typed ("12,") and still follows changes from outside. */
function Num({ id, value, onChange, label }: { id: string; value: number | null; onChange: (n: number | null) => void; label: string }) {
  const [text, setText] = useState(str(value))
  const shown = num(text) === value ? text : str(value)
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input
        id={id}
        className="input"
        inputMode="decimal"
        value={shown}
        onChange={(e) => {
          setText(e.target.value)
          onChange(num(e.target.value))
        }}
      />
    </label>
  )
}

function Money({ id, label, d, value, onChange, onCurrency }: MoneyProps) {
  const [text, setText] = useState(str(value))
  const shown = num(text) === value ? text : str(value)
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <MoneyInput
        id={id}
        value={shown}
        currency={d.currency}
        onCurrency={onCurrency}
        onChange={(v) => {
          setText(v)
          onChange(num(v))
        }}
      />
      {(value ?? 0) >= 1000 && <span className="field-hint voice-sum">{formatMoney(value, d.currency)}</span>}
    </label>
  )
}
interface MoneyProps {
  id: string
  label: string
  d: Draft
  value: number | null
  onChange: (n: number | null) => void
  onCurrency: (c: string) => void
}

function Two<V extends string>({
  label,
  value,
  options,
  onPick,
}: {
  label: string
  value: V | ''
  options: [V, string][]
  onPick: (v: V) => void
}) {
  return (
    <div className="field field-wide">
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            className={value === v ? 'is-on is-good' : ''}
            onClick={() => onPick(v)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}

interface CardProps {
  id: string
  d: Draft
  db: DB
  crop: SeasonCrop
  onChange: (p: Partial<Draft>) => void
  onDrop?: () => void
  showError: boolean
}

function Card({ id, d, db, crop, onChange, onDrop, showError }: CardProps) {
  const t = useT()
  const s = d.section
  const err = showError ? draftError(d) : null

  function setSection(to: VoiceSection) {
    const p: Partial<Draft> = { section: to }
    // what was heard as boxes is a quantity elsewhere, and the other way round
    if ((to === 'harvest' || to === 'day') && d.boxes === null) p.boxes = d.quantity
    if (to === 'deal' || to === 'expense') {
      if (d.quantity === null && d.boxes !== null) Object.assign(p, { quantity: d.boxes, unit: 'quti' })
    }
    if ((to === 'day' || to === 'pay') && !d.workerId) p.workerId = db.workers.find((w) => norm(w.name) === norm(d.person))?.id ?? null
    onChange(p)
  }

  const text = (key: 'person' | 'item' | 'note' | 'unit', label: string, wide = false, placeholder = '') => (
    <label className={`field${wide ? ' field-wide' : ''}`}>
      <span className="field-label">{label}</span>
      <input
        id={`${id}-${key}`}
        className="input"
        placeholder={placeholder}
        value={d[key]}
        onChange={(e) => onChange({ [key]: e.target.value })}
      />
    </label>
  )
  const money = (label: string, key: 'amount' | 'daily' | 'perBox' = 'amount') => (
    <Money
      id={`${id}-${key}`}
      label={label}
      d={d}
      value={d[key]}
      onChange={(n) => onChange({ [key]: n })}
      onCurrency={(currency) => onChange({ currency })}
    />
  )
  const number = (key: 'quantity' | 'boxes' | 'kgPerBox', label: string) => (
    <Num id={`${id}-${key}`} label={label} value={d[key]} onChange={(n) => onChange({ [key]: n })} />
  )
  const worker = (
    <label className="field">
      <span className="field-label">{t('Worker')}</span>
      <select
        id={`${id}-worker`}
        className="input"
        value={d.workerId ?? ''}
        onChange={(e) => onChange({ workerId: e.target.value || null })}
      >
        <option value="">{t('Choose…')}</option>
        {db.workers.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </select>
    </label>
  )

  // short facts worth knowing before saving
  const hints: string[] = []
  if (s === 'worker' && db.workers.some((w) => norm(w.name) === norm(d.person)))
    hints.push(t('A worker with this name is already in the list.'))
  if ((s === 'day' || s === 'pay') && d.person && !d.workerId)
    hints.push(t('{name} is not in the workers’ list yet. Choose a worker or add a new one.', { name: d.person }))
  if (s === 'day' && d.workerId && d.boxes !== null && d.status === 'on') {
    const had = db.attendance[attendanceKey(crop.id, d.workerId, d.date)]?.boxes ?? 0
    if (had && d.more) hints.push(t('{old} + {new} = {sum} boxes', { old: had, new: d.boxes, sum: had + d.boxes }))
    else if (had) hints.push(t('{old} boxes were written for this day; they will be replaced.', { old: had }))
  }
  if (s === 'pay' && d.workerId) {
    const days = unpaidDays(db, crop, d.workerId)
    if (days.length) {
      const cur = days[0].a.currency
      const owed = days.filter((x) => x.a.currency === cur).reduce((a, x) => a + x.owed, 0)
      hints.push(t('Unpaid days are paid first, oldest first. Owed now: {amount}', { amount: formatMoney(owed, cur) }))
    } else hints.push(t('No unpaid days: it is saved as an extra payment to the worker.'))
  }
  const back = openEntry(db, crop, d)
  if (s === 'deal' && d.back) {
    if (back) {
      const left =
        back.deal.kind === 'product' ? `${formatNumber(back.left)} ${back.deal.unit}`.trim() : formatMoney(back.left, back.deal.currency)
      hints.push(t('Closes the open entry with {name}: {left} left.', { name: back.deal.person, left }))
    } else hints.push(t('No open entry matches, so it is saved as a new one.'))
  }

  return (
    <section className={`voice-card${d.unsure ? ' is-unsure' : ''}`}>
      <div className="voice-card-top">
        <select id={`${id}-section`} aria-label={t('Section')} value={s} onChange={(e) => setSection(e.target.value as VoiceSection)}>
          {SECTIONS.map((x) => (
            <option key={x.id} value={x.id}>
              {t(x.label)}
            </option>
          ))}
        </select>
        {d.unsure && <span className="voice-check">{t('Please check')}</span>}
        {onDrop && (
          <button type="button" className="voice-x" aria-label={t('Remove')} onClick={onDrop}>
            ✕
          </button>
        )}
      </div>
      <div className="voice-fields">
        {s === 'worker' && (
          <>
            {text('person', t('Name'), true)}
            <Two
              label={t('Gender')}
              value={d.gender}
              options={[
                ['male', t('Man')],
                ['female', t('Woman')],
              ]}
              onPick={(gender) => onChange({ gender })}
            />
            {d.daily !== null && money(t('Daily salary'), 'daily')}
            {d.perBox !== null && money(t('Pay per box'), 'perBox')}
          </>
        )}
        {s === 'day' && (
          <>
            {worker}
            {d.status === 'on' && number('boxes', t('Boxes'))}
            <Two
              label={t('Status')}
              value={d.status}
              options={[
                ['on', t('Worked')],
                ['off', t('Day off')],
              ]}
              onPick={(status) => onChange({ status })}
            />
          </>
        )}
        {s === 'pay' && (
          <>
            {worker}
            {money(t('Amount paid'))}
          </>
        )}
        {s === 'harvest' && (
          <>
            {number('boxes', t('Boxes packed'))}
            {number('kgPerBox', t('Kg per box (optional)'))}
          </>
        )}
        {s === 'income' && (
          <>
            {text('item', t('What the money is from'))}
            {money(t('Amount received'))}
            {text('person', t('From whom (optional)'))}
          </>
        )}
        {s === 'expense' && (
          <>
            {!d.forWorkers && text('item', t('Product or service'), true)}
            {!d.forWorkers && number('quantity', t('Quantity (optional)'))}
            {!d.forWorkers && d.quantity !== null && text('unit', t('unit'))}
            {money(d.forWorkers ? t('Amount paid') : t('Amount spent'))}
            <Two
              label={t('What kind of spending')}
              value={d.forWorkers ? 'w' : 'o'}
              options={[
                ['o', t('Other expense')],
                ['w', t('For workers')],
              ]}
              onPick={(v) => onChange({ forWorkers: v === 'w' })}
            />
            <Two
              label={t('Payment')}
              value={d.unpaid ? 'n' : 'y'}
              options={[
                ['y', t('Paid')],
                ['n', t('Not paid')],
              ]}
              onPick={(v) => onChange({ unpaid: v === 'n' })}
            />
          </>
        )}
        {s === 'deal' && (
          <>
            <Two
              label={t('Direction')}
              value={d.direction}
              options={
                d.back
                  ? [
                      ['gave', t('We gave back')],
                      ['got', t('Given back to us')],
                    ]
                  : [
                      ['gave', `↗ ${t('We gave')}`],
                      ['got', `↙ ${t('We got')}`],
                    ]
              }
              onPick={(direction) => onChange({ direction })}
            />
            {text('person', t('Person'))}
            {text('item', t('Product'), false, t('empty for money'))}
            {(d.item.trim() || d.quantity !== null) && number('quantity', t('Quantity'))}
            {(d.item.trim() || d.quantity !== null) && text('unit', t('unit'))}
            {money(d.item.trim() ? t('Value (optional)') : t('Amount'))}
          </>
        )}
        {s !== 'worker' && (
          <label className="field">
            <span className="field-label">{t('Date')}</span>
            <input id={`${id}-date`} className="input" type="date" value={d.date} onChange={(e) => onChange({ date: e.target.value })} />
          </label>
        )}
        {d.note && s !== 'day' && s !== 'worker' && text('note', t('Note (optional)'), true)}
      </div>
      {hints.map((h) => (
        <p key={h} className="field-hint">
          {h}
        </p>
      ))}
      {err && (
        <p className="form-error" role="alert">
          {t(err)}
        </p>
      )}
    </section>
  )
}
