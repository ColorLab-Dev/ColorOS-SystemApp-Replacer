import { useEffect, useRef } from 'react'

interface Props {
  theme: 'dark' | 'light'
  running: boolean
}

const BLOBS_DARK = [
  { x: 0.22, y: 0.22, r: 0.44, c: 'rgba(10, 132, 255, 0.48)', sx: 0.9, sy: 0.7, p: 0 },
  { x: 0.80, y: 0.28, r: 0.40, c: 'rgba(191, 90, 242, 0.38)', sx: 0.7, sy: 1.0, p: 1.8 },
  { x: 0.50, y: 0.78, r: 0.44, c: 'rgba(90, 200, 250, 0.34)', sx: 0.8, sy: 0.8, p: 3.1 },
  { x: 0.16, y: 0.72, r: 0.35, c: 'rgba(255, 55, 95, 0.30)', sx: 1.0, sy: 0.6, p: 4.5 },
  { x: 0.84, y: 0.72, r: 0.34, c: 'rgba(48, 209, 88, 0.24)', sx: 0.6, sy: 0.9, p: 2.3 }
]

const BLOBS_LIGHT = [
  { x: 0.22, y: 0.22, r: 0.42, c: 'rgba(0, 122, 255, 0.46)', sx: 0.9, sy: 0.7, p: 0 },
  { x: 0.80, y: 0.28, r: 0.38, c: 'rgba(175, 82, 222, 0.40)', sx: 0.7, sy: 1.0, p: 1.8 },
  { x: 0.50, y: 0.78, r: 0.44, c: 'rgba(50, 173, 230, 0.42)', sx: 0.8, sy: 0.8, p: 3.1 },
  { x: 0.16, y: 0.72, r: 0.34, c: 'rgba(255, 107, 61, 0.34)', sx: 1.0, sy: 0.6, p: 4.5 },
  { x: 0.84, y: 0.72, r: 0.34, c: 'rgba(48, 209, 88, 0.30)', sx: 0.6, sy: 0.9, p: 2.3 }
]

export function FluidBackdrop({ theme, running }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const timeRef = useRef(0)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let w = 0, h = 0
    let rafId: number | null = null

    const draw = () => {
      ctx.clearRect(0, 0, w, h)
      ctx.fillStyle = theme === 'dark' ? '#050811' : '#eaf0f8'
      ctx.fillRect(0, 0, w, h)
      const list = theme === 'dark' ? BLOBS_DARK : BLOBS_LIGHT
      const base = Math.max(w, h)
      for (const b of list) {
        const cx = (b.x + Math.sin(timeRef.current * b.sx + b.p) * 0.17) * w
        const cy = (b.y + Math.cos(timeRef.current * b.sy + b.p) * 0.15) * h
        const rad = b.r * base
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad)
        g.addColorStop(0, b.c)
        g.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(cx, cy, rad, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      w = window.innerWidth
      h = window.innerHeight
      canvas.width = w * dpr
      canvas.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      draw()
    }
    resize()
    window.addEventListener('resize', resize)

    const tick = () => {
      timeRef.current += 0.016
      draw()
      rafId = requestAnimationFrame(tick)
    }

    if (running) rafId = requestAnimationFrame(tick)

    return () => {
      window.removeEventListener('resize', resize)
      if (rafId !== null) cancelAnimationFrame(rafId)
    }
  }, [theme, running])

  return (
    <>
      <canvas ref={canvasRef} className="lg-canvas" aria-hidden="true" />
      <div className="lg-grid" aria-hidden="true" />
    </>
  )
}
