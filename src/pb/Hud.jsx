// Piezas de la interfaz inspiradas en VengeanceUI (vengenceui.com), reescritas sin Tailwind ni framer-motion:
// - BarraFoco: la "Spotlight Navbar": una luz azul sigue al cursor sobre las categorías y un foco azul se desliza a la activa.
// - Dock: el "Glass Dock": barra de vidrio con íconos que crecen al pasar y una etiqueta que se desliza al ícono.
import { useLayoutEffect, useRef, useState } from 'react'
import { Icono } from '../ui/mapa2d/Iconos.jsx'
import { REDUCIR } from './rendimiento.js'

export function BarraFoco({ items, activo = null, onElegir }) {
  const nav = useRef(null)
  const fila = useRef(null)
  const foco = useRef(null)
  const previo = useRef(null)
  const [luz, setLuz] = useState(false)

  // el foco azul se desliza a la categoría activa (va dentro de la fila: se desplaza con ella). Se anima solo con
  // transform (FLIP): toma de golpe el ancho nuevo, arranca encogido o estirado donde estaba y vuelve a escala 1 en su
  // lugar. Si antes no había ninguna, aparece en su sitio sin viajar; sin categoría, se apaga
  useLayoutEffect(() => {
    const f = fila.current, p = foco.current
    if (!f || !p) return
    const b = activo ? f.querySelector(`[data-id="${activo}"]`) : null
    if (!b) { p.style.opacity = '0'; previo.current = null; return }
    const x = b.offsetLeft, w = b.offsetWidth
    const antes = previo.current
    p.classList.add('quieto')
    if (antes) p.style.transform = `translateX(${antes.x}px) scaleX(${antes.w / w})`
    else p.style.transform = `translateX(${x}px)`
    p.style.width = `${w}px`
    p.style.opacity = '1'
    void p.offsetWidth
    p.classList.remove('quieto')
    p.style.transform = `translateX(${x}px)`
    previo.current = { x, w }
    // la categoría activa se desliza a la vista si quedó cortada
    f.scrollTo({ left: Math.max(0, b.offsetLeft - (f.clientWidth - b.offsetWidth) / 2), behavior: REDUCIR ? 'auto' : 'smooth' })
  }, [activo])

  const mover = (e) => {
    const r = nav.current.getBoundingClientRect()
    nav.current.style.setProperty('--luz-x', `${e.clientX - r.left}px`)
  }

  return (
    <nav ref={nav} className={`foco-nav${luz ? ' luz' : ''}`} aria-label="Categorías" onPointerMove={mover} onPointerEnter={() => setLuz(true)} onPointerLeave={() => setLuz(false)}>
      <div ref={fila} className="foco-fila">
        <span ref={foco} className="foco-sel" aria-hidden="true" />
        {items.map((c) => (
          <button key={c.id} data-id={c.id} className={`foco-item${activo === c.id ? ' on' : ''}`} aria-pressed={activo === c.id} onClick={() => onElegir(c)}>
            <span className="foco-ic" style={{ '--c': c.color }}><Icono nombre={c.icono} size={14} color="#fff" grosor={2.2} /></span>
            {c.nombre}
          </button>
        ))}
      </div>
      <span className="foco-luz" aria-hidden="true" />
      <span className="foco-amb" aria-hidden="true" />
    </nav>
  )
}

export function Dock({ items, vertical = true }) {
  const [sobre, setSobre] = useState(null)
  const caja = useRef(null)
  const [pos, setPos] = useState(0)
  const entrar = (i, e) => {
    setSobre(i)
    const r = caja.current.getBoundingClientRect(), b = e.currentTarget.getBoundingClientRect()
    setPos(vertical ? b.top - r.top + b.height / 2 : b.left - r.left + b.width / 2)
  }
  return (
    <div ref={caja} className={`dock${vertical ? ' vertical' : ''}`} onPointerLeave={() => setSobre(null)}>
      {items.map((it, i) => it.raya ? <span key={it.id} className="dock-raya" aria-hidden="true" /> : (
        <button key={it.id} className={`dock-btn${it.clase ? ` ${it.clase}` : ''}${it.on ? ' on' : ''}${sobre === i ? ' sobre' : ''}${sobre !== null && Math.abs(sobre - i) === 1 ? ' vecino' : ''}`}
          onPointerEnter={(e) => entrar(i, e)} onFocus={(e) => entrar(i, e)} onBlur={() => setSobre(null)} onClick={it.onClick} aria-label={it.titulo} aria-pressed={it.on ?? undefined}>
          {it.texto ? <b>{it.texto}</b> : <Icono nombre={it.icono} size={19} grosor={2} />}
        </button>
      ))}
      <span className={`dock-tip${sobre !== null ? ' ver' : ''}`} style={{ '--p': `${pos}px` }} aria-hidden="true">
        <span key={sobre}>{sobre !== null ? items[sobre].titulo : ''}</span>
      </span>
    </div>
  )
}
