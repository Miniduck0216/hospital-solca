// Contenido tapado por un campo de píxeles (canvas) que se disuelve desde el punto tocado. Adaptado del componente
// «tap-reveal» de VengeanceUI, sin Tailwind ni TypeScript: los estilos están en src/ui/mapa2d/mapa2d.css (.tap-reveal),
// que cargan tanto el mapa como el prototipo. Respeta prefers-reduced-motion; en modo ligero no hay destellos.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { LIGERO } from './rendimiento.js'

// Tope de celdas: en tarjetas grandes las celdas crecen para que pintar y ordenar no se dispare (tótem).
const MAX_CELDAS = 4000
// Un toque solo fija el origen de la disolución si la revelación llega enseguida.
const VIDA_ORIGEN_MS = 250

const PALETA = {
  base: '#FFFFFF',
  tonos: ['#F1F4F7', '#EAEEF3', '#DDE3EA'],
  destello: '#C9D3DF',
  barrido: '#2F5BEA',
}

function hash(v) {
  let n = Math.imul(v ^ 0x9e3779b9, 0x85ebca6b)
  n ^= n >>> 13
  n = Math.imul(n, 0xc2b2ae35)
  n ^= n >>> 16
  return n >>> 0
}

function hashTexto(t) {
  let h = 2166136261
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function leerPaleta(el) {
  const s = getComputedStyle(el)
  const leer = (nombre, defecto) => s.getPropertyValue(nombre).trim() || defecto
  const fondo = s.backgroundColor
  const opaco = fondo && fondo !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(fondo)
  return {
    // las juntas entre celdas usan el fondo de la tarjeta para que el campo se lea como una sola superficie
    base: opaco ? fondo : leer('--tap-base', PALETA.base),
    tonos: [leer('--tap-1', PALETA.tonos[0]), leer('--tap-2', PALETA.tonos[1]), leer('--tap-3', PALETA.tonos[2])],
    destello: leer('--tap-destello', PALETA.destello),
    barrido: leer('--tap-barrido', PALETA.barrido),
  }
}

function IconoOjo({ tachado = false, size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {tachado && <path d="M3 3l18 18" />}
    </svg>
  )
}

export function TapReveal({
  children,
  etiqueta = 'Toca para ver el código QR',
  ocultar = 'Ocultar código QR',
  celda = 8,
  duracion = 650,
  brillo = !LIGERO,
  revelado,
  inicialRevelado = false,
  onCambio,
  ocultable = true,
  className = '',
}) {
  const id = useId()
  const raizRef = useRef(null)
  const canvasRef = useRef(null)
  const campoRef = useRef(null)
  const origenRef = useRef(null)
  const [interno, setInterno] = useState(inicialRevelado)
  const abierto = revelado ?? interno
  const abiertoRef = useRef(abierto)

  const cambiar = (v) => {
    if (revelado === undefined) setInterno(v)
    onCambio?.(v)
  }

  // El campo vive en el canvas y se maneja fuera de los renders de React. Se pinta antes del primer cuadro
  // (useLayoutEffect) para que el código no alcance a verse.
  useLayoutEffect(() => {
    const raiz = raizRef.current
    const canvas = canvasRef.current
    const ctx = canvas?.getContext?.('2d')
    if (!raiz || !canvas || !ctx) return

    const pedida = Math.max(2, Math.round(Number.isFinite(celda) ? celda : 8))
    const ms = Number.isFinite(duracion) ? Math.max(0, duracion) : 650
    let c = pedida
    let junta = 1
    const semilla = hashTexto(id)
    const reducir = window.matchMedia('(prefers-reduced-motion: reduce)')

    let estado = abiertoRef.current ? 'abierto' : 'tapado'
    let paleta = leerPaleta(raiz)
    let ancho = 0, alto = 0, cols = 0, filas = 0
    let visible = true
    let cuadroRev = 0, cuadroBrillo = 0, esperaBrillo = 0, proximo = 0
    const brillos = new Map()

    const tonoDe = (i) => {
      const h = hash(i + semilla) % 10
      return paleta.tonos[h < 6 ? 0 : h < 9 ? 1 : 2]
    }
    const pintar = (i, color) => {
      const x = (i % cols) * c
      const y = Math.floor(i / cols) * c
      ctx.fillStyle = paleta.base
      ctx.fillRect(x, y, c, c)
      ctx.fillStyle = color
      ctx.fillRect(x, y, c - junta, c - junta)
    }
    const borrar = (i) => ctx.clearRect((i % cols) * c, Math.floor(i / cols) * c, c, c)
    const borrarTodo = () => ctx.clearRect(0, 0, ancho, alto)
    const pintarTodo = () => {
      brillos.clear()
      ctx.fillStyle = paleta.base
      ctx.fillRect(0, 0, ancho, alto)
      for (let i = 0, n = cols * filas; i < n; i++) pintar(i, tonoDe(i))
    }

    const pasoBrillo = (ahora) => {
      cuadroBrillo = 0
      if (estado !== 'tapado' || !visible || !brillo || reducir.matches) return
      brillos.forEach((hasta, i) => {
        if (ahora > hasta) { pintar(i, tonoDe(i)); brillos.delete(i) }
      })
      if (ahora > proximo && cols * filas > 0) {
        for (let k = 0; k < 2; k++) {
          const i = Math.floor(Math.random() * cols * filas)
          pintar(i, Math.random() < 0.5 ? paleta.destello : paleta.tonos[2])
          brillos.set(i, ahora + 380 + Math.random() * 420)
        }
        proximo = ahora + 90 + Math.random() * 120
      }
      // no hace falta un cuadro por refresco: despierta cada ~100 ms y pinta solo las celdas que cambian
      cuadroBrillo = -1
      esperaBrillo = setTimeout(() => { esperaBrillo = 0; cuadroBrillo = requestAnimationFrame(pasoBrillo) }, 100)
    }
    const iniciarBrillo = () => { if (!cuadroBrillo) cuadroBrillo = requestAnimationFrame(pasoBrillo) }

    const terminar = () => {
      cancelAnimationFrame(cuadroRev)
      estado = 'abierto'
      borrarTodo()
    }

    const medir = () => {
      const w = raiz.clientWidth
      const h = raiz.clientHeight
      if (w === ancho && h === alto) return
      ancho = w
      alto = h
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(ancho * dpr)
      canvas.height = Math.round(alto * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      c = Math.max(pedida, Math.ceil(Math.sqrt((ancho * alto) / MAX_CELDAS)))
      while (Math.ceil(ancho / c) * Math.ceil(alto / c) > MAX_CELDAS) c++
      junta = c >= 4 ? 1 : 0
      cols = Math.ceil(ancho / c)
      filas = Math.ceil(alto / c)
      if (estado === 'tapado') pintarTodo()
      else terminar()
    }

    const revelar = (origen) => {
      if (estado !== 'tapado') return
      estado = 'revelando'
      brillos.clear()
      if (reducir.matches || ms <= 0) { terminar(); return }
      const ox = origen?.x ?? ancho / 2
      const oy = origen?.y ?? alto / 2
      const alcance = Math.max(
        Math.hypot(ox, oy), Math.hypot(ancho - ox, oy), Math.hypot(ox, alto - oy), Math.hypot(ancho - ox, alto - oy),
      ) || 1
      const destello = Math.min(70, ms * 0.12)
      const azar = ms * 0.2
      const tramo = Math.max(0, ms - destello - azar)
      const n = cols * filas
      const inicio = new Float32Array(n)
      const orden = new Uint32Array(n)
      for (let i = 0; i < n; i++) {
        const cx = (i % cols) * c + c / 2
        const cy = Math.floor(i / cols) * c + c / 2
        inicio[i] = (Math.hypot(cx - ox, cy - oy) / alcance) * tramo + ((hash(i ^ semilla) % 1000) / 1000) * azar
        orden[i] = i
      }
      orden.sort((a, b) => inicio[a] - inicio[b])
      let encendidas = 0, borradas = 0, t0 = -1
      const cuadro = (ahora) => {
        if (t0 < 0) t0 = ahora
        const t = ahora - t0
        while (encendidas < n && inicio[orden[encendidas]] <= t) pintar(orden[encendidas++], paleta.barrido)
        while (borradas < encendidas && inicio[orden[borradas]] + destello <= t) borrar(orden[borradas++])
        if (borradas < n) cuadroRev = requestAnimationFrame(cuadro)
        else terminar()
      }
      cuadroRev = requestAnimationFrame(cuadro)
    }

    const tapar = () => {
      if (estado === 'tapado') return
      cancelAnimationFrame(cuadroRev)
      estado = 'tapado'
      paleta = leerPaleta(raiz)
      pintarTodo()
      iniciarBrillo()
    }

    medir()
    iniciarBrillo()
    campoRef.current = { revelar, tapar }

    const obsTam = typeof ResizeObserver === 'function' ? new ResizeObserver(medir) : null
    obsTam?.observe(raiz)
    const obsVista = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) iniciarBrillo() })
      : null
    obsVista?.observe(raiz)
    const alCambiarMov = () => {
      if (reducir.matches && estado === 'revelando') terminar()
      iniciarBrillo()
    }
    reducir.addEventListener?.('change', alCambiarMov)

    return () => {
      campoRef.current = null
      cancelAnimationFrame(cuadroRev)
      cancelAnimationFrame(cuadroBrillo)
      clearTimeout(esperaBrillo)
      obsTam?.disconnect()
      obsVista?.disconnect()
      reducir.removeEventListener?.('change', alCambiarMov)
    }
  }, [id, celda, duracion, brillo])

  useEffect(() => {
    abiertoRef.current = abierto
    const pendiente = origenRef.current
    origenRef.current = null
    const campo = campoRef.current
    if (!campo) return
    // un toque viejo (un padre controlado que reveló más tarde) disuelve desde el centro
    if (abierto) campo.revelar(pendiente && performance.now() - pendiente.t < VIDA_ORIGEN_MS ? pendiente.punto : null)
    else campo.tapar()
  }, [abierto])

  const revelarDesde = (punto) => {
    origenRef.current = punto ? { punto, t: performance.now() } : null
    cambiar(true)
  }

  const alTocar = (e) => {
    if (abierto) return
    // detail es 0 en los clics que genera el teclado
    if (e.detail === 0) return revelarDesde(null)
    // el rectángulo incluye transformaciones (scale) y el borde; el canvas usa la caja de relleno sin transformar
    const el = e.currentTarget
    const r = el.getBoundingClientRect()
    const ex = el.offsetWidth ? r.width / el.offsetWidth : 1
    const ey = el.offsetHeight ? r.height / el.offsetHeight : 1
    revelarDesde({ x: (e.clientX - r.left) / ex - el.clientLeft, y: (e.clientY - r.top) / ey - el.clientTop })
  }

  const alTecla = (e) => {
    if (abierto || e.target !== e.currentTarget) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      revelarDesde(null)
    }
  }

  const alOcultar = (e) => {
    e.stopPropagation()
    cambiar(false)
    requestAnimationFrame(() => raizRef.current?.focus())
  }

  return (
    <div
      ref={raizRef}
      role={abierto ? undefined : 'button'}
      // -1 al quedar abierto: el foco del teclado se queda en la tarjeta y no cae al body
      tabIndex={abierto ? -1 : 0}
      aria-label={abierto ? undefined : etiqueta}
      data-state={abierto ? 'revealed' : 'sealed'}
      onClick={alTocar}
      onKeyDown={alTecla}
      className={`tap-reveal${className ? ` ${className}` : ''}`}
    >
      {/* antes del contenido en el DOM: Tab pasa por la tarjeta, el botón de ocultar y luego lo de adentro */}
      {ocultable && (
        <button type="button" className="tap-reveal-ocultar" aria-label={ocultar} title={ocultar}
          tabIndex={abierto ? 0 : -1} onClick={alOcultar}>
          <IconoOjo tachado />
        </button>
      )}
      {/* tapado: fuera del lector de pantalla y del teclado, pero ya pintado debajo del canvas, para que al
          descubrirlo el navegador no tenga que dibujar el QR en medio de la disolución */}
      <div className="tap-reveal-contenido" aria-hidden={abierto ? undefined : true} inert={abierto ? undefined : ''}>{children}</div>
      <canvas ref={canvasRef} className="tap-reveal-canvas" aria-hidden="true" />
      <div className="tap-reveal-capa" aria-hidden="true">
        <span className="tap-reveal-etiqueta"><IconoOjo size={15} />{etiqueta}</span>
      </div>
    </div>
  )
}

export default TapReveal
