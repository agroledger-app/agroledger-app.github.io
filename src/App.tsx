import { useEffect, useState } from 'react'
import { LoadingScreen } from './components/LoadingScreen'
import { Logo } from './components/Logo'
import { Empty } from './components/ui'
import { CURRENCIES, formatNumber } from './lib/format'
import { cropName } from './lib/crops'
import { dayOfCrop } from './lib/weather'
import { LANGS, LOCALES, useT } from './lib/i18n'
import { goBack, href, usePath } from './lib/router'
import { currentSettings, seasonLabel, setCurrency, setLang, useDB, type Lang, type Theme } from './lib/store'
import { SeasonsPage } from './pages/SeasonsPage'
import { SeasonPage } from './pages/SeasonPage'
import { CropPage } from './pages/CropPage'
import { SettingsPage } from './pages/SettingsPage'
import { AlertGuidePage } from './pages/AlertGuidePage'
import { ConnectPage, LinkedPage } from './pages/AssistantSetup'
import { fetchRatesOnline, formatMoney } from './lib/money'
import { cloudAvailable, useCloud } from './lib/cloud'
import { WelcomeGate } from './pages/AccountSettings'
import { startAssistantSync } from './lib/assistantSync'

startAssistantSync()

// How long the loading screen shows at minimum, so it doesn't just flash.
const MIN_SPLASH_MS = 2100
const FADE_MS = 600

export default function App() {
  const [phase, setPhase] = useState<'loading' | 'leaving' | 'done'>('loading')
  const { lang, theme } = useDB().settings
  useTheme(theme)
  const gated = useGated()

  useEffect(() => {
    const t1 = setTimeout(() => setPhase('leaving'), MIN_SPLASH_MS)
    const t2 = setTimeout(() => setPhase('done'), MIN_SPLASH_MS + FADE_MS)
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
    }
  }, [])

  // Refresh exchange rates online at most twice a day, unless they were typed in by hand.
  // (In a locked-down preview this request is blocked and nothing happens.)
  useEffect(() => {
    const s = currentSettings()
    const old = !s.ratesUpdatedAt || Date.now() - new Date(s.ratesUpdatedAt).getTime() > 12 * 3600 * 1000
    // Also switch right away to the Central Bank rates if the saved ones came from elsewhere.
    if (s.ratesSource !== 'manual' && (old || s.ratesSource !== 'cbu')) void fetchRatesOnline()
  }, [])

  useEffect(() => {
    document.documentElement.lang = LOCALES[lang].slice(0, 2)
  }, [lang])

  return (
    <>
      {phase !== 'done' && <LoadingScreen leaving={phase === 'leaving'} />}
      <div className="app" aria-hidden={phase !== 'done'}>
        <Header gated={gated} />
        <main className="content">
          {gated ? (
            <WelcomeGate />
          ) : (
            <>
              <BackButton />
              <Routes />
            </>
          )}
        </main>
      </div>
    </>
  )
}

/**
 * Until this device is signed in and let into a farm, only the welcome screen opens
 * (the assistant's link pages still work, they are separate).
 */
function useGated() {
  const c = useCloud()
  const first = usePath()[0]
  if (!cloudAvailable() || first === 'connect' || first === 'linked') return false
  const s = c.session
  return !s?.farms.some((f) => f.id === s.farmId && f.status === 'active')
}

/** Puts data-theme="day" or "night" on the page; "auto" follows the device and changes with it. */
function useTheme(theme: Theme) {
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    const apply = () => {
      const night = theme === 'night' || (theme === 'auto' && !!media?.matches)
      document.documentElement.dataset.theme = night ? 'night' : 'day'
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', night ? '#0f1a14' : '#eef6f0')
    }
    apply()
    if (theme !== 'auto' || !media) return
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])
}

function Header({ gated }: { gated: boolean }) {
  const db = useDB()
  const t = useT()
  const { rates, currency } = db.settings
  const other = currency === 'USD' ? 'UZS' : currency
  // Whole numbers for big rates (1 USD = 11 826 UZS), decimals for small ones (1 USD = 0.92 EUR).
  const rate = rates[other] && rates[other] >= 100 ? Math.round(rates[other]) : rates[other]
  const rateText = rate ? `1 USD = ${formatMoney(rate, other)}` : t('Set exchange rate')
  const path = usePath()
  const crop = !gated && path[0] === 'season' && path[2] === 'crop' ? db.crops.find((c) => c.id === path[3]) : undefined
  const season = crop && db.seasons.find((s) => s.id === crop.seasonId)
  const day = crop?.plantedAt ? dayOfCrop(crop.plantedAt) : 0
  return (
    <header className={`topbar${crop ? ' topbar-crop' : ''}${gated ? '' : ' topbar-in'}`}>
      {crop && season && (
        <div className="bar-crop">
          <button type="button" className="bar-back" aria-label={t('Back')} onClick={goBack}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <span className="bar-names">
            <b>{cropName(crop.crop, db.settings.lang)}</b>
            <span>
              {[seasonLabel(season), crop.areaHa ? `${formatNumber(crop.areaHa)} ${t('ha')}` : '', day > 0 ? t('Day {n}', { n: day }) : '']
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
        </div>
      )}
      <a href={href()} className="logo-link" aria-label="AgroLedger">
        <Logo size={40} />
      </a>
      <div className="topbar-controls">
        <label className="control bar-lang">
          <span className="sr-only">{t('Language')}</span>
          <svg className="control-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18" fill="none" stroke="currentColor" strokeWidth="1.8" />
          </svg>
          <select
            id="lang-select"
            className="input input-compact with-icon"
            value={db.settings.lang}
            onChange={(e) => setLang(e.target.value as Lang)}
          >
            {LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        {!gated && (
          <>
            <label className="control bar-lang">
              <span className="sr-only">{t('Currency')}</span>
              <select
                id="currency-select"
                className="input input-compact"
                value={db.settings.currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <a className="rate-chip" href={href('settings')} title={t('Exchange rate')}>
              <svg className="control-icon-inline" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M4 8h13l-3-3M20 16H7l3 3"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="rate-text">{rateText}</span>
            </a>
            <SyncBadge />
            <a className="icon-link" href={href('settings')} aria-label={t('Settings')} title={t('Settings')}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <path
                  d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
              </svg>
            </a>
          </>
        )}
      </div>
    </header>
  )
}

/** "‹ Back" on every page except the first one. */
function BackButton() {
  const t = useT()
  const path = usePath()
  if (path.length === 0) return null
  return (
    <button type="button" className="back-btn" onClick={goBack}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {t('Back')}
    </button>
  )
}

function Routes() {
  const db = useDB()
  const path = usePath()
  const [first, seasonId, sub, cropId, tab] = path

  if (!first) return <SeasonsPage />
  if (first === 'settings') return <SettingsPage />
  if (first === 'alerts') return <AlertGuidePage />
  if (first === 'connect') return <ConnectPage code={seasonId ?? ''} />
  if (first === 'linked') return <LinkedPage />

  const season = first === 'season' ? db.seasons.find((s) => s.id === seasonId) : undefined
  if (!season) return <NotFound />

  if (!sub) return <SeasonPage season={season} />
  if (sub === 'crop') {
    const crop = db.crops.find((c) => c.id === cropId && c.seasonId === season.id)
    if (crop) return <CropPage key={crop.id} season={season} crop={crop} tab={tab ?? 'overview'} />
  }
  return <NotFound />
}

function NotFound() {
  const t = useT()
  return (
    <Empty title={t("This page doesn't exist")}>
      {t('It may have been deleted.')} <a href={href()}>{t('Go to seasons')}</a>
    </Empty>
  )
}

/** Small sign in the top bar: is everything saved to the farm? Shown only when signed in to a farm. */
function SyncBadge() {
  const t = useT()
  const c = useCloud()
  if (!c.session?.farmId) return null
  const [icon, label] =
    c.status === 'syncing'
      ? ['⟳', t('Saving to the farm…')]
      : c.status === 'offline'
        ? ['⚠', t('No internet: {n} changes will be sent when it is back.', { n: c.pending })]
        : c.status === 'error' && c.error === 'farm_full'
          ? ['⚠', t('This farm is full. Ask the owner to delete old records.')]
          : c.status === 'error'
            ? ['⚠', t('Could not reach the farm. It will try again.')]
            : c.pending
              ? ['⟳', t('{n} changes waiting to be sent', { n: c.pending })]
              : ['✓', t('All saved to the farm')]
  return (
    <a className={`sync-badge sync-${c.status}`} href={href('settings')} title={label} aria-label={label}>
      {icon}
    </a>
  )
}
