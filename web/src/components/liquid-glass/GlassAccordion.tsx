import { useState } from 'react'
import { GlassSurface } from './GlassSurface'

export interface AccordionEntry {
  title: string
  text: string
}

interface Props {
  heading: string
  items: AccordionEntry[]
}

export function GlassAccordion({ heading, items }: Props) {
  const [openIdx, setOpenIdx] = useState(0)
  const step = (delta: number) => setOpenIdx(cur => (cur < 0 ? 0 : (cur + delta + items.length) % items.length))

  return (
    <GlassSurface as="section" className="lg-acc">
      <div className="lg-acc-head">
        <strong>{heading}</strong>
        <div className="lg-acc-nav">
          <button type="button" aria-label="Previous" onClick={() => step(-1)}>&#8593;</button>
          <button type="button" aria-label="Next" onClick={() => step(1)}>&#8595;</button>
          <button type="button" aria-label="Close all" onClick={() => setOpenIdx(-1)}>&#10005;</button>
        </div>
      </div>
      <div className="lg-acc-list">
        {items.map((item, idx) => {
          const isOpen = idx === openIdx
          return (
            <div key={item.title} className={`lg-acc-item ${isOpen ? 'open' : ''}`}>
              <button type="button" className="lg-acc-trigger" onClick={() => setOpenIdx(isOpen ? -1 : idx)}>
                <span>{item.title}</span>
                <span>{isOpen ? '−' : '+'}</span>
              </button>
              <div className="lg-acc-body">{item.text}</div>
            </div>
          )
        })}
      </div>
    </GlassSurface>
  )
}
