'use client'

import { useEffect, useRef } from 'react'
import { TitleScene } from './TitleScene'
import './TitleScreen.css'

export type TitleStage = 'checking' | 'title' | 'awakening'

type TitleScreenProps = {
  onBegin: () => void
  onSkip: () => void
  stage: TitleStage
}

const symbols = [
  { name: 'Wave', asset: 'wave', className: 'symbol-wave' },
  { name: 'Leaf', asset: 'leaf', className: 'symbol-leaf' },
  { name: 'Moon', asset: 'moon', className: 'symbol-moon' },
  { name: 'Flame', asset: 'flame', className: 'symbol-flame' },
  { name: 'Sun', asset: 'sun', className: 'symbol-sun' },
]

export function TitleScreen({ onBegin, onSkip, stage }: TitleScreenProps) {
  const startRef = useRef<HTMLButtonElement>(null)
  const awakening = stage === 'awakening'

  function activate() {
    if (stage === 'title') onBegin()
    if (stage === 'awakening') onSkip()
  }

  useEffect(() => {
    if (stage === 'title') startRef.current?.focus({ preventScroll: true })
  }, [stage])

  useEffect(() => {
    if (stage === 'checking') return undefined
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return
      event.preventDefault()
      if (stage === 'title') onBegin()
      if (stage === 'awakening') onSkip()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onBegin, onSkip, stage])

  return (
    <main
      className={`title-screen stage-${stage}`}
      data-stage={stage}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('.title-start')) return
        activate()
      }}
    >
      <TitleScene active={awakening} />
      <div className="title-vignette" aria-hidden="true" />
      <div className="title-energy-ring" aria-hidden="true" />

      <div className="title-symbols" aria-hidden="true">
        {symbols.map((symbol) => (
          <div className={`title-symbol ${symbol.className}`} key={symbol.name}>
            <span className="title-symbol-trail" />
            <img src={`/assets/cards/symbol-art-${symbol.asset}.webp`} alt="" />
          </div>
        ))}
      </div>

      <div className="title-composition" aria-hidden="true">
        <img className="title-logo" src="/assets/mosaic-logo.webp" alt="" />
        <div className="title-card-fan">
          <img className="title-card title-card-left" src="/assets/mosaic-card-back.png" alt="" />
          <img className="title-card title-card-center" src="/assets/mosaic-card-back.png" alt="" />
          <img className="title-card title-card-right" src="/assets/mosaic-card-back.png" alt="" />
        </div>
        <div className="title-seal" />
      </div>

      {stage !== 'checking' && (
        <button
          ref={startRef}
          className="title-start"
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            activate()
          }}
          aria-label={awakening ? 'Skip MOSAIC opening' : 'Begin MOSAIC'}
        >
          <span>{awakening ? 'ENTER THE TABLE' : 'CLICK TO BEGIN'}</span>
        </button>
      )}
    </main>
  )
}
