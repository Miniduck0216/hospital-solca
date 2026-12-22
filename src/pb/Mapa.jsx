// Mapa 2D: calles, parqueaderos y manzanas reales de OpenStreetMap (OpenFreeMap) con la planta baja real del
// hospital encima, como un mapa de interiores: pisos planos de pocos colores, pasillos claros, muros de grosor parejo,
// nombres e íconos por importancia (los destinos de pacientes primero; lo interno, en gris y solo de cerca) y la ruta
// encima de todo. Qué se destaca y desde qué zoom se decide en estilo2d.js.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { renderToStaticMarkup } from 'react-dom/server'
import { aLonLat, dePlano, rumbo, CATS } from './datos.js'
import { Icono } from '../ui/mapa2d/Iconos.jsx'
import { LIGERO, REDUCIR } from './rendimiento.js'
import { respetarControles } from './zonasLibres.js'
import { BLOQUE_2D, DISCO_2D, FACHADA_2D, MURO_TECHO_2D, FONDO_2D, MURO_2D, RUTA_2D, TINTA_2D, TRAMOS_ICONOS, encuadre, grupo2d, juntarIconos, nivelIcono, ordenIcono, rotuloDe, rotulosDe, tinta2d } from './estilo2d.js'

const ESTILO = 'https://tiles.openfreemap.org/styles/positron'
const FONDO = { version: 8, sources: {}, layers: [{ id: 'fondo', type: 'background', paint: { 'background-color': '#ECEFF3' } }] }
const FC = (features) => ({ type: 'FeatureCollection', features })
const relleno = (k) => (CATS[k] || CATS.otro).relleno
// textos e íconos un poco más grandes en el tótem (se mira de pie, a un brazo de distancia)
const ESCALA = LIGERO ? 1.3 : 1
// inclinación del 2D: la de antes del rediseño, para que se lea el relieve de cuartos y muros (los nombres van
// siempre de frente a la pantalla, no se deforman)
const INCLINACION = 40
// relieve del 2D: cuartos como bloques bajos y muros un poco más altos que les hacen de borde. Pasillos y salas de
// espera quedan en el piso. Bajos a propósito: dan volumen sin tapar la ruta ni los nombres
const ALTO = 0.8
const ALTO_MURO = 1.15
// el único color fuerte del mapa: destino, ruta y flecha del recorrido
const AZUL = RUTA_2D.linea
// velocidad de la flecha del recorrido en metros por segundo (antes 1,3 y 2,6: se veía lenta)
const VELOCIDAD_FLECHA = 3.6
const esPlano = (a) => a.cat === 'circulacion' || a.cat === 'espera' || (!a.nombre && a.area >= 30)
// pin del tótem (elegir y ver, dentro de OM3): con los colores de OM3, naranja con el punto azul marino
const PIN_SVG = '<svg width="34" height="46" viewBox="0 0 30 40" aria-hidden="true"><path d="M15 39C15 39 28 23.5 28 14A13 13 0 0 0 2 14C2 23.5 15 39 15 39Z" fill="#F89A42" stroke="#fff" stroke-width="2"/><circle cx="15" cy="14" r="5.2" fill="#003057"/></svg>'

const anillos = (pg) => pg.map((r) => r.map(([x, y]) => aLonLat(x, y)))
const polis = (lista, props = () => ({})) => FC(lista.map((pg, i) => ({ type: 'Feature', properties: props(pg, i), geometry: { type: 'Polygon', coordinates: anillos(pg) } })))
const polisLL = (lista) => FC(lista.map((pg) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: pg } })))
const lineas = (lista) => FC(lista.map((l) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: l.map(([x, y]) => aLonLat(x, y)) } })))

function capas(d) {
  const amb = FC(d.ambientes.filter((a) => a.pg.length).map((a) => ({
    type: 'Feature', id: Number(a.id.slice(1)),
    properties: { id: a.id, color: esPlano(a) ? relleno(a.cat === 'espera' ? 'espera' : 'circulacion') : relleno(a.cat), color2d: FONDO_2D[grupo2d(a)], bloque: BLOQUE_2D[grupo2d(a)], alto: esPlano(a) ? 0 : ALTO },
    geometry: { type: 'Polygon', coordinates: anillos(a.pg) },
  })))
  // parqueaderos: solo una señal «P» en el centro de cada uno (el área ya se ve en el mapa base)
  const centro = (ll) => [ll.reduce((s, p) => s + p[0], 0) / ll.length, ll.reduce((s, p) => s + p[1], 0) / ll.length]
  const parqueos = FC(d.parqueos.map((p) => ({ type: 'Feature', properties: { nombre: p.nombre }, geometry: { type: 'Point', coordinates: centro(p.ll) } })))
  return {
    huella: polis(d.huella),
    perfil: polis(d.perfil || []),
    ambientes: amb,
    muros: polis(d.muros),
    // barandas de las escaleras (barra entre tramos): bajas, no muros
    barandas: polis(d.barandas || []),
    gradas: lineas(d.gradas),
    // pasos abiertos por el administrador (puertas que el plano no tiene)
    pasos: lineas(d.pasosAbiertos || []),
    viseras: polis(d.viseras),
    parqueos,
    // dibujo del plano (DWG) para la vista Plano: muebles y sanitarios, sus trazos, las hojas de puerta y las ventanas
    muebles: polis((d.muebles || []).map((m) => m.pg)),
    trazos: lineas(d.trazos || []),
    arcos: lineas(d.trazos_puertas || []),
    // puertas (vista 2D): el segmento del vano, de jamba a jamba
    puertas: lineas((d.puertas || []).filter((p) => !p.vidrio).map((p) => [p.a, p.b])),
    // puertas de las mamparas de vidrio (entradas principales): la línea del vidrio en el vano, en 2D y en Plano
    mamparas: lineas((d.puertas || []).filter((p) => p.vidrio).map((p) => [p.a, p.b])),
    ventanas: polis(d.ventanas || []),
    // alrededores propios (solo si exterior.json trae «tapa»): ya vienen en lon/lat
    extTapa: polisLL(d.tapa || []),
    extVeredas: polisLL(d.tapa?.length ? d.veredasExt || [] : []),
    extCalles: polisLL(d.tapa?.length ? d.calles || [] : []),
    extNombres: FC((d.nombresCalles || []).map((n) => ({ type: 'Feature', properties: { nombre: n.nombre }, geometry: { type: 'LineString', coordinates: n.ll } }))),
  }
}

// vista Plano: el plano del piso visto de frente (sin inclinación), como un mapa de navegación sobre el dibujo del
// DWG: muros oscuros, ventanas, puertas y muebles. Se cambia sin recrear el mapa: solo se muestran u ocultan capas
const CAPAS_2D = ['bloques-sombra', 'ambientes-3d', 'ventanas-2d', 'muros-pie', 'muros', 'fachada', 'puertas', 'barandas', 'viseras-3d']
const CAPAS_PLANO = ['plano-muebles', 'plano-muebles-borde', 'plano-trazos', 'plano-arcos', 'plano-ventanas', 'plano-muros']
const colorPiso = (plano) => ['case', ['boolean', ['feature-state', 'destino'], false], RUTA_2D.destino, ['get', plano ? 'color' : 'color2d']]
// rótulos: una capa por cada medio nivel de zoom (maplibre solo compara el zoom entero en los filtros). Las de los más
// importantes van arriba: son las primeras en tomar sitio y las demás se acomodan o esperan a que se acerque
// (en el tótem, por zoom entero: menos capas y letra más grande, que pide más sitio)
const ZOOMS_ROTULO = LIGERO ? [21, 20, 19, 18, 16.5] : [20.5, 20, 19.5, 19, 18.5, 18, 17.5, 16.5]
const zoomRotulo = (z) => (LIGERO && z > 16.5 ? Math.ceil(z) : z)
const CAPAS_ROTULO = ZOOMS_ROTULO.map((z) => `rotulos-${z}`)
const CAPAS_ICONO = TRAMOS_ICONOS.map((_, i) => `iconos-${i}`)
// con una ruta, lo demás se atenúa: pisos, nombres e íconos quedan como referencia y los nombres de lo interno se quitan
function atenuar(map, si) {
  if (!map.getLayer('ambientes')) return
  map.setPaintProperty('ambientes', 'fill-opacity', si ? ['case', ['boolean', ['feature-state', 'destino'], false], 1, ['boolean', ['feature-state', 'hover'], false], 0.9, 0.5] : 1)
  for (const id of CAPAS_ROTULO) if (map.getLayer(id)) map.setPaintProperty(id, 'text-opacity', si ? ['case', ['==', ['get', 'interno'], 1], 0, ['==', ['get', 'tipo'], 0], 0.85, 0.6] : 1)
  for (const id of CAPAS_ICONO) if (map.getLayer(id)) {
    const op = (n) => ['case', ['==', ['get', 'privado'], 1], 0.45 * n, n]
    map.setPaintProperty(id, 'icon-opacity', op(si ? 0.6 : 1))
    map.setPaintProperty(id, 'text-opacity', op(si ? 0.7 : 1))
  }
}
function aplicarModo(map, plano) {
  const ver = (ids, si) => { for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', si ? 'visible' : 'none') }
  ver(CAPAS_2D, !plano)
  ver(CAPAS_PLANO, plano)
  // mismos pisos, dos paletas: el plano conserva los colores de CATS
  if (map.getLayer('ambientes')) map.setPaintProperty('ambientes', 'fill-color', colorPiso(plano))
  if (plano) {
    map.touchPitch.disable()
    // se endereza con suavidad y recién entonces se fija sin inclinación
    if (map.getPitch() > 0.5) { map.easeTo({ pitch: 0, duration: 300 }); map.once('moveend', () => { if (map._plano) map.setMaxPitch(0) }) }
    else map.setMaxPitch(0)
  } else {
    map.setMaxPitch(70)
    map.touchPitch.enable()
    if (map.getPitch() < 1) map.easeTo({ pitch: INCLINACION, duration: 300 })
  }
  map._plano = plano
}
// rumbo del mapa para que una dirección del plano (dx, dy) apunte hacia arriba de la pantalla
const rumboHacia = (dx, dy) => rumbo() + (Math.atan2(dx, dy) * 180) / Math.PI
const girarHacia = (b, meta, k) => b + ((((meta - b) % 360) + 540) % 360 - 180) * k   // por el lado más corto

const vacio = FC([])
// la parte de la ruta ya caminada: desde el origen hasta la distancia s (metros), con el último punto en la flecha
const tramoHecho = (pts, s) => {
  const out = [aLonLat(pts[0][0], pts[0][1])]
  let acum = 0
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]
    const seg = Math.hypot(x1 - x0, y1 - y0)
    if (acum + seg >= s) {
      const t = seg ? (s - acum) / seg : 0
      out.push(aLonLat(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t))
      return out
    }
    acum += seg
    out.push(aLonLat(x1, y1))
  }
  return out
}

// puntos de la ruta cada tantos metros
function cadaTantos(pts, paso) {
  const out = []
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / paso))
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n])
  }
  return out
}

// íconos de lugares: se dibujan dentro del mapa (en la tarjeta gráfica) y no como elementos de la página, que el mapa
// debía reubicar uno por uno en cada cuadro. Así también se apartan entre ellos y de los nombres. Cada uno es un disco
// del color de su tipo con el dibujo en blanco, hecho una vez como imagen
const colorIcono = (l) => (l.entrada ? DISCO_2D[nivelIcono(l) === 4 ? 'acceso' : 'entrada'] : DISCO_2D[l.cat] || DISCO_2D.otro)
const imagenIcono = (l) => `pin|${l.icono}|${colorIcono(l)}`
async function imagenesPines(map, lista, vivo) {
  const hechas = new Set()
  for (const l of lista) {
    const k = imagenIcono(l)
    // si el mapa ya se eliminó (cambio de piso o de vista), no se sigue
    if (!vivo() || map.hasImage(k) || hechas.has(k)) continue
    hechas.add(k)
    // el dibujo (24 × 24) se corre al centro con un grupo: el svg del ícono ya trae su ancho y alto
    const icono = renderToStaticMarkup(<Icono nombre={l.icono} size={28} color="#fff" grosor={2.2} />)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="84" height="84" viewBox="0 0 56 56"><circle cx="28" cy="28" r="25" fill="${colorIcono(l)}" stroke="#fff" stroke-width="4"/><g transform="translate(14 14)">${icono}</g></svg>`
    const img = new Image(84, 84)
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    try { await img.decode() } catch { continue }
    if (!vivo()) return
    if (!map.hasImage(k)) map.addImage(k, img, { pixelRatio: 3 })
  }
}

// «P» de los parqueaderos: disco gris azulado con borde blanco (26 px, dibujado al doble para pantallas densas)
function imagenParqueo() {
  const r = 2, t = 26 * r, c = document.createElement('canvas')
  c.width = c.height = t
  const g = c.getContext('2d')
  g.beginPath(); g.arc(t / 2, t / 2, t / 2 - 2 * r, 0, Math.PI * 2)
  g.fillStyle = '#5B6880'; g.fill(); g.lineWidth = 2 * r; g.strokeStyle = '#FFFFFF'; g.stroke()
  g.fillStyle = '#FFFFFF'; g.font = `700 ${14 * r}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillText('P', t / 2, t / 2 + r)
  return g.getImageData(0, 0, t, t)
}

export const Mapa = forwardRef(function Mapa({ d, ruta, sigue = null, onSeguir, origen, aqui = null, destino, pin = null, foco, hover, onElegir, onHover, lugaresIcono, pick = false, onPick, recorrer = false, pausa = false, dormido = false, onFinRecorrer, onAvance, desde, trazo = null, plano = false, libre = false, onLibre, editor = false }, fwd) {
  const ref = useRef(null)
  const mapa = useRef(null)
  const [listo, setListo] = useState(false)
  // ¿ya cargó el estilo y se encuadró la ruta? (lo consulta el «paso a paso» antes de mover la vista a un paso)
  const listoRef = useRef(false)
  useEffect(() => { listoRef.current = listo }, [listo])
  const cb = useRef({})
  cb.current = { onElegir, onHover, onPick, pick, onFinRecorrer, onAvance, desde, pausa, dormido, plano, onSeguir, foco, pin, libre, onLibre, editor }
  const marcasRuta = useRef([])
  const anim = useRef(0)
  const andado = useRef(null)   // metros recorridos por el personaje (null: sin recorrido)
  const animCam = useRef(0)
  const reanudarCam = useRef(null)   // vuelve a poner en marcha el cuadro a cuadro del recorrido tras mapa-pausa

  useImperativeHandle(fwd, () => ({
    // +/−: 1,5 niveles por toque; si se toca de nuevo mientras anima, suma sobre la meta anterior (no sobre el zoom a
    // medio camino), así dos toques rápidos acercan 3 niveles y no se "traba"
    acercar: () => zoomBoton(1.5),
    alejar: () => zoomBoton(-1.5),
    // centrar: durante el recorrido, en la flecha (y vuelve a seguirla); con una ruta, la ruta; si no, el edificio
    centrar: () => {
      const m = mapa.current
      if (m && andado.current != null && posFlecha.current) {
        soltarCamara.current?.()
        m.easeTo({ center: aLonLat(posFlecha.current.x, posFlecha.current.y), zoom: Math.max(m.getZoom(), 19.5), duration: 400 })
      } else encuadrar(ruta?.pts)
    },
    // en celular la hoja de abajo tapa parte del mapa: el punto cae en el centro de la zona libre
    irA: (x, y, z = 20) => {
      const alto = window.matchMedia('(max-width: 700px)').matches ? document.querySelector('.pb-ruta')?.offsetHeight || 0 : 0
      mapa.current?.easeTo({ center: aLonLat(x, y), zoom: z, duration: 400, padding: { top: 0, bottom: alto, left: 0, right: 0 } })
    },
    listo: () => listoRef.current,
    // brújula: deja el plano derecho (como al abrir)
    norte: () => { soltarCamara.current?.(); mapa.current?.easeTo({ bearing: rumbo(), duration: 300 }) },
  }))

  const metaZoom = useRef(null)
  const posFlecha = useRef(null)   // dónde va la flecha del recorrido (coordenadas del plano)
  const soltarCamara = useRef(null)   // vuelve a seguir la flecha aunque la persona haya movido el mapa
  const refrescarRuta = useRef(null)   // repinta lo caminado (en gris) sobre la línea de la ruta
  const zoomBoton = (dz) => {
    const m = mapa.current
    if (!m) return
    const ahora = performance.now()
    const base = metaZoom.current && ahora < metaZoom.current.hasta ? metaZoom.current.z : m.getZoom()
    const z = Math.min(m.getMaxZoom(), Math.max(m.getMinZoom(), base + dz))
    metaZoom.current = { z, hasta: ahora + 350 }
    m.easeTo({ zoom: z, duration: 200 })
  }

  const encuadrar = (pts) => {
    const map = mapa.current
    if (!map) return
    let xs, ys
    if (pts && pts.length) { xs = pts.map((p) => p[0]); ys = pts.map((p) => p[1]) } else {
      const h = d.huella.flatMap((pg) => pg[0]); xs = h.map((p) => p[0]); ys = h.map((p) => p[1])
    }
    const { clientWidth: ancho = 800, clientHeight: alto = 800 } = ref.current || {}
    // el panel de la izquierda (ruta o administración) tapa una parte: el plano va a su lado o debajo, donde quepa más
    // grande. En el celular la hoja de la ruta tapa la mitad de abajo
    const celular = ancho < 700
    const p = !celular && document.querySelector('.pb-ruta, .admin-panel, .pb-elegir')?.getBoundingClientRect()
    const margen = celular ? { top: 100, bottom: pts ? Math.round(alto * 0.55) : 40, left: 20, right: 76 } : { top: 92, bottom: 40, left: 36, right: 92 }
    const aire = pts ? 3 : 0   // metros alrededor de la ruta (las marcas y sus nombres)
    const plano = cb.current.plano
    const v = encuadre([Math.min(...xs) - aire, Math.min(...ys) - aire, Math.max(...xs) + aire, Math.max(...ys) + aire], { ancho, alto }, margen,
      p && p.width ? { right: p.right, bottom: p.bottom } : null, { lat: map.getCenter().lat, inclinacion: plano ? 0 : INCLINACION, zoomMax: pts && alto < 1200 ? 19.8 : 20.4 })
    map.easeTo({ center: aLonLat(...v.centro), zoom: v.zoom, offset: v.offset, bearing: rumbo(), pitch: plano ? 0 : INCLINACION, duration: 500 })
  }

  // datos con los que se armaron las fuentes del mapa (ver «datos nuevos del mismo piso», más abajo)
  const dRef = useRef(d)
  dRef.current = d
  const dPintado = useRef(null)
  // el mapa se crea una vez por piso: un cambio del administrador (o la configuración publicada que llega en vivo al
  // tótem) trae datos nuevos del mismo piso y solo se repintan las fuentes, sin recrear el mapa ni mover la cámara
  const pisoMapa = d.piso?.id ?? ''

  // ---------- creación del mapa
  useEffect(() => {
    const c = aLonLat(54, 60)
    // al recrear el mapa (otro piso) se espera a que cargue su estilo
    setListo(false)
    listoRef.current = false
    const map = new maplibregl.Map({
      container: ref.current, style: ESTILO, center: c, zoom: 17.6, minZoom: 15, maxZoom: 21.5, bearing: rumbo(), pitch: plano ? 0 : INCLINACION, maxPitch: plano ? 0 : 70,
      // cámara libre como en el 3D: clic derecho (o Ctrl + arrastrar) gira e inclina; con dos dedos, girar e inclinar
      pitchWithRotate: true, touchPitch: true, dragRotate: true, attributionControl: { compact: true },
      // los nombres aparecen con un fundido corto. Además maplibre los reacomoda una vez por fundido y no en cada cuadro
      fadeDuration: 250,
      ...(LIGERO ? { pixelRatio: 1, antialias: false } : {}),
    })
    mapa.current = map
    // rueda del ratón más rápida (por defecto 1/450: había que girar mucho para acercarse)
    map.scrollZoom.setWheelZoomRate(1 / 200)
    window.__mapa2d = map   // para revisar desde la consola o pruebas automáticas (como window.__vista3d)
    const ro = new ResizeObserver(() => map.resize())
    ro.observe(ref.current)
    // los nombres e íconos no caen bajo los botones y paneles que flotan sobre el mapa
    const sinControles = respetarControles(map, ref.current)
    let respaldo = false
    map.on('error', () => { if (!respaldo && !map.getSource('huella')) { respaldo = true; map.setStyle(FONDO) } })
    const preparar = () => {
      if (map.getSource('huella')) return
      const C = capas(dRef.current)
      dPintado.current = dRef.current
      // el mapa base más suave: menos rótulos de comercios; en modo ligero (tótem), ninguno (ni nombres de calles):
      // ubicarlos en cada cuadro es de lo que más trabaja el procesador al mover el mapa
      for (const l of map.getStyle().layers) if (/poi|housenumber/.test(l.id) || (LIGERO && l.type === 'symbol')) map.setLayoutProperty(l.id, 'visibility', 'none')
      for (const [k, v] of Object.entries(C)) map.addSource(k, { type: 'geojson', data: v })
      map.addSource('ruta', { type: 'geojson', data: vacio })
      map.addSource('ruta-hecha', { type: 'geojson', data: vacio })
      map.addSource('trazo', { type: 'geojson', data: vacio })
      map.addSource('caminante', { type: 'geojson', data: vacio })
      const fuente = map.getStyle().glyphs ? ['Noto Sans Bold'] : undefined
      // exterior apagado: áreas verdes de OSM en un verde grisáceo, manzanas claras
      try {
        for (const l of map.getStyle().layers) {
          if (l.type === 'background') map.setPaintProperty(l.id, 'background-color', '#E9EFE3')
          else if (l.type === 'fill' && /park|grass|wood|garden|pitch|cemetery|scrub|forest|meadow/.test(l.id)) { map.setPaintProperty(l.id, 'fill-color', '#CFDCC6'); map.setPaintProperty(l.id, 'fill-opacity', 1) }
          else if (l.type === 'fill' && /building/.test(l.id)) map.setPaintProperty(l.id, 'fill-color', '#DDDAD4')
          else if (l.type === 'fill' && /residential|landuse/.test(l.id)) map.setPaintProperty(l.id, 'fill-color', '#E9EDE4')
        }
      } catch { /* estilo de respaldo sin esas capas */ }
      // alrededores propios de la sede (exterior.json con «tapa»): las calles de OSM que no calzan con el edificio se
      // tapan con el color del suelo y encima van las calles abiertas, sus veredas y sus nombres (el mapa base de
      // OpenFreeMap no se puede cambiar). Debajo del edificio y de los parqueaderos
      if (C.extTapa.features.length) {
        map.addLayer({ id: 'ext-tapa', type: 'fill', source: 'extTapa', paint: { 'fill-color': '#E9EDE4' } })
        map.addLayer({ id: 'ext-veredas', type: 'fill', source: 'extVeredas', paint: { 'fill-color': '#F3F2EE' } })
        map.addLayer({ id: 'ext-calles', type: 'fill', source: 'extCalles', paint: { 'fill-color': '#FFFFFF', 'fill-outline-color': '#D3D7DD' } })
        if (fuente && !LIGERO) {
          map.addLayer({ id: 'ext-nombres', type: 'symbol', source: 'extNombres', minzoom: 15.5,
            layout: { 'symbol-placement': 'line', 'text-field': ['get', 'nombre'], 'text-font': fuente, 'text-size': 11, 'text-max-angle': 30 },
            paint: { 'text-color': '#6B7480', 'text-halo-color': '#FFFFFF', 'text-halo-width': 1.4 } })
        }
      }
      // parqueaderos: un ícono «P» que cede el sitio a los nombres e íconos del hospital (va debajo de ellos y se oculta
      // si los taparía, como «Entrada principal» junto a la Puerta 1 en el celular)
      if (!map.hasImage('parqueo')) map.addImage('parqueo', imagenParqueo(), { pixelRatio: 2 })
      map.addLayer({ id: 'parqueos', type: 'symbol', source: 'parqueos', minzoom: 16, layout: { 'icon-image': 'parqueo', 'icon-size': ['interpolate', ['linear'], ['zoom'], 16, 0.55, 20, 1], 'icon-padding': 2 } })
      // edificio: losa clara con sombra suave
      map.addLayer({ id: 'viseras', type: 'fill', source: 'viseras', paint: { 'fill-color': '#E9ECF1', 'fill-opacity': 0.8 } })
      // perfil del hospital (planta baja) bajo los pisos altos: losa gris clara con su borde
      map.addLayer({ id: 'perfil', type: 'fill', source: 'perfil', paint: { 'fill-color': '#E3E7ED', 'fill-opacity': 0.9 } })
      map.addLayer({ id: 'perfil-borde', type: 'line', source: 'perfil', paint: { 'line-color': '#9AA6B6', 'line-width': 1.2 } })
      map.addLayer({ id: 'huella-sombra', type: 'line', source: 'huella', layout: { 'line-join': 'round' }, paint: { 'line-color': '#4A5D78', 'line-width': 14, 'line-opacity': 0.14, 'line-blur': 10, 'line-translate': [0, 4] } })
      map.addLayer({ id: 'huella', type: 'fill', source: 'huella', paint: { 'fill-color': FONDO_2D.circulacion } })
      // piso de cada ambiente (plano): pasillos y salas de espera se ven aquí; es también la capa que recibe el clic
      map.addLayer({ id: 'ambientes', type: 'fill', source: 'ambientes', paint: { 'fill-color': colorPiso(false) } })
      map.addLayer({ id: 'gradas', type: 'line', source: 'gradas', minzoom: LIGERO ? 19 : 17.5, paint: { 'line-color': '#9AA8BA', 'line-width': 0.8 } })
      const grosor = (a, b, c) => ['interpolate', ['exponential', 1.5], ['zoom'], 16, a, 19, b, 22, c]
      // ventanas y mamparas: vidrio celeste, para que el contorno se lea cerrado
      map.addLayer({ id: 'ventanas-2d', type: 'fill', source: 'ventanas', minzoom: 17.5, paint: { 'fill-color': '#A7C6DF' } })
      // relieve: una sombra suave al pie de cada bloque (de cerca), los cuartos como bloques
      // bajos del color de su tipo y, encima, los muros claros un poco más altos con una línea oscura en su pie que
      // marca el contorno de cada cuarto. La luz viene de arriba a la izquierda de la pantalla: los techos quedan claros
      // y los costados un tono más oscuros
      map.setLight({ anchor: 'viewport', color: '#FFFFFF', intensity: 0.38, position: [1.25, 210, 38] })
      map.addLayer({ id: 'bloques-sombra', type: 'line', source: 'ambientes', minzoom: 18, filter: ['>', ['get', 'alto'], 0], layout: { 'line-join': 'round' },
        paint: { 'line-color': '#2B3A55', 'line-opacity': 0.16, 'line-blur': 3, 'line-width': grosor(1.5, 4, 8), 'line-translate': [1.5, 2.5], 'line-translate-anchor': 'viewport' } })
      map.addLayer({ id: 'ambientes-3d', type: 'fill-extrusion', source: 'ambientes', filter: ['>', ['get', 'alto'], 0], paint: {
        'fill-extrusion-color': ['case', ['boolean', ['feature-state', 'destino'], false], RUTA_2D.destino, ['boolean', ['feature-state', 'hover'], false], '#B5CBF3', ['get', 'bloque']],
        'fill-extrusion-height': ['get', 'alto'], 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': true,
      } })
      map.addLayer({ id: 'muros-pie', type: 'line', source: 'muros', layout: { 'line-join': 'round' }, paint: { 'line-color': MURO_2D, 'line-width': grosor(0.4, 1.1, 1.8) } })
      map.addLayer({ id: 'muros', type: 'fill-extrusion', source: 'muros', paint: { 'fill-extrusion-color': MURO_TECHO_2D, 'fill-extrusion-height': ALTO_MURO, 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': true } })
      map.addLayer({ id: 'barandas', type: 'fill-extrusion', source: 'barandas', paint: { 'fill-extrusion-color': '#B4BDCB', 'fill-extrusion-height': 1.0, 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 1 } })
      // pasos abiertos desde el editor (puertas que el plano no tiene): el vano en el muro; en el editor, en verde
      map.addLayer({ id: 'pasos', type: 'line', source: 'pasos', paint: { 'line-color': cb.current.editor ? '#2E9D5B' : FONDO_2D.circulacion, 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 17, 1.5, 22, 24] } })
      // borde del edificio, más oscuro: separa el interior de la calle
      map.addLayer({ id: 'fachada', type: 'line', source: 'huella', layout: { 'line-join': 'round' }, paint: { 'line-color': FACHADA_2D, 'line-width': grosor(1, 2.2, 4) } })
      // puertas: una raya clara en el vano, solo de cerca
      map.addLayer({ id: 'puertas', type: 'line', source: 'puertas', minzoom: 19, paint: { 'line-color': '#B4BDCB', 'line-width': ['interpolate', ['linear'], ['zoom'], 19, 0.8, 21, 2] } })
      // mamparas de vidrio: el vano abierto con su línea de vidrio (en 2D y en Plano)
      map.addLayer({ id: 'viseras-3d', type: 'fill-extrusion', source: 'viseras', paint: { 'fill-extrusion-color': '#E9ECF1', 'fill-extrusion-height': 4.2, 'fill-extrusion-base': 3.7, 'fill-extrusion-opacity': 0.6 } })
      map.addLayer({ id: 'mamparas', type: 'line', source: 'mamparas', minzoom: 17.5, paint: { 'line-color': '#6E9CC4', 'line-width': ['interpolate', ['linear'], ['zoom'], 17.5, 1, 21, 3] } })
      // borde del lugar bajo el cursor (o señalado en una lista) y del destino
      map.addLayer({ id: 'ambientes-borde', type: 'line', source: 'ambientes', layout: { 'line-join': 'round' }, paint: {
        'line-color': AZUL, 'line-width': ['case', ['boolean', ['feature-state', 'destino'], false], 3, ['boolean', ['feature-state', 'hover'], false], 2.5, 0] } })
      // ruta: una línea continua con borde blanco sobre todo el plano: es lo que más se ve. Sin caminar va entera en azul;
      // al caminar, lo que falta queda claro y lo andado se pinta azul con la flecha. En el tótem es un poco más gruesa.
      // Los dobleces van en ángulo (inglete), como la línea: tramos rectos a 0°, 45° y 90°, sin curvas
      const escala = LIGERO ? 1.25 : 1
      const linea = (id, fuente, color, mas = 0) => map.addLayer({ id, type: 'line', source: fuente, layout: { 'line-cap': 'round', 'line-join': 'miter', 'line-miter-limit': 2 }, paint: {
        'line-color': color, 'line-width': ['interpolate', ['linear'], ['zoom'], 17, 5 * escala + mas, 20, 9 * escala + mas, 22, 14 * escala + mas],
      } })
      linea('ruta-borde', 'ruta', RUTA_2D.borde, 5)
      linea('ruta-pasos', 'ruta', AZUL)
      linea('ruta-hecha', 'ruta-hecha', AZUL)
      // caminante del recorrido, dibujado en el piso (no flota sobre los muros): halo y flecha de la dirección
      map.addLayer({ id: 'caminante-halo', type: 'circle', source: 'caminante', filter: ['==', ['get', 'tipo'], 'punto'], paint: {
        'circle-color': AZUL, 'circle-opacity': 0.22, 'circle-pitch-alignment': 'map', 'circle-pitch-scale': 'map',
        'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 17, 6, 19, 10, 21, 16], 'circle-stroke-color': AZUL, 'circle-stroke-width': 1.5, 'circle-stroke-opacity': 0.6,
      } })
      map.addLayer({ id: 'caminante-dir', type: 'fill', source: 'caminante', filter: ['==', ['get', 'tipo'], 'dir'], paint: { 'fill-color': AZUL, 'fill-opacity': 0.9 } })
      // vista Plano: el dibujo del DWG sobre los pisos de color y bajo la ruta
      const fino = (a, b) => ['interpolate', ['linear'], ['zoom'], 17, a, 21, b]
      map.addLayer({ id: 'plano-muebles', type: 'fill', source: 'muebles', minzoom: 17.5, paint: { 'fill-color': '#FFFFFF', 'fill-opacity': 0.75 } }, 'ventanas-2d')
      map.addLayer({ id: 'plano-muebles-borde', type: 'line', source: 'muebles', minzoom: 17.5, paint: { 'line-color': '#97A3B4', 'line-width': fino(0.3, 1) } }, 'ventanas-2d')
      map.addLayer({ id: 'plano-trazos', type: 'line', source: 'trazos', minzoom: 18, paint: { 'line-color': '#A3AEBD', 'line-width': fino(0.3, 0.9) } }, 'ventanas-2d')
      map.addLayer({ id: 'plano-arcos', type: 'line', source: 'arcos', minzoom: 17.5, paint: { 'line-color': '#4B5563', 'line-width': fino(0.4, 1.2) } }, 'ventanas-2d')
      map.addLayer({ id: 'plano-ventanas', type: 'fill', source: 'ventanas', paint: { 'fill-color': '#A9C4DA' } }, 'ventanas-2d')
      map.addLayer({ id: 'plano-muros', type: 'fill', source: 'muros', paint: { 'fill-color': '#1F2630' } }, 'ventanas-2d')
      aplicarModo(map, cb.current.plano)
      // trazo del administrador mientras dibuja un paso (abrir, cerrar o línea de recorrido)
      map.addLayer({ id: 'trazo-linea', type: 'line', source: 'trazo', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: {
        'line-color': ['match', ['get', 'tipo'], 'cerrar', '#C0392B', 'abrir', '#2E9D5B', '#1B95BD'], 'line-width': 4, 'line-dasharray': [2, 1] } })
      map.addLayer({ id: 'trazo-puntos', type: 'circle', source: 'trazo', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-width': 2, 'circle-stroke-color': '#1E2A4A' } })
      map.addSource('rotulos', { type: 'geojson', data: vacio })
      if (fuente) {
        // el de menos importancia primero (queda abajo): la última capa es la primera en tomar sitio
        for (const z of ZOOMS_ROTULO) {
          const t = (a, b, c) => ['match', ['get', 'tipo'], 0, a * ESCALA, 2, c * ESCALA, b * ESCALA]
          map.addLayer({ id: `rotulos-${z}`, type: 'symbol', source: 'rotulos', minzoom: z, filter: ['==', ['get', 'z'], z], layout: {
            'text-field': ['get', 'texto'], 'text-font': fuente, 'text-size': ['interpolate', ['linear'], ['zoom'], 17, t(12.5, 11, 10.5), 20, t(16, 13, 11.5), 22, t(19, 16, 14)],
            // el texto ya viene partido en dos líneas como mucho (rotuloDe)
            'text-max-width': 60, 'text-line-height': 1.12, 'symbol-sort-key': ['get', 'orden'], 'text-padding': 4, 'text-rotation-alignment': 'viewport',
          }, paint: { 'text-color': ['get', 'tinta'], 'text-halo-color': '#FFFFFF', 'text-halo-width': 1.6 } })
        }
      }
      // íconos con su nombre debajo: una capa por tramo de zoom (de lejos, los iguales van juntos). Encima de los rótulos:
      // toman sitio primero. El nombre se deja si no cabe; el ícono, no
      map.addSource('iconos', { type: 'geojson', data: vacio })
      TRAMOS_ICONOS.forEach((t, i) => {
        const tam = (n) => ['*', n * ESCALA, ['match', ['get', 'nivel'], 1, 1, 2, 0.84, 3, 0.84, 0.6]]
        map.addLayer({ id: `iconos-${i}`, type: 'symbol', source: 'iconos', minzoom: t.desde, maxzoom: t.hasta, filter: ['==', ['get', 'tramo'], i], layout: {
            'icon-image': ['get', 'img'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 16, tam(0.72), 18, tam(0.9), 20, tam(1.1)], 'icon-padding': 1, 'symbol-sort-key': ['get', 'orden'],
            ...(fuente ? { 'text-field': ['get', 'texto'], 'text-font': fuente, 'text-size': ['interpolate', ['linear'], ['zoom'], 17, ['match', ['get', 'nivel'], 1, 12.5 * ESCALA, 11 * ESCALA], 20, ['match', ['get', 'nivel'], 1, 15.5 * ESCALA, 12.5 * ESCALA]],
              'text-max-width': 60, 'text-line-height': 1.12, 'text-padding': 3, 'text-optional': true, 'text-variable-anchor': ['top', 'left', 'right', 'bottom'], 'text-radial-offset': 1.15, 'text-justify': 'auto' } : {}),
          }, paint: { 'text-color': ['get', 'tinta'], 'text-halo-color': '#FFFFFF', 'text-halo-width': 1.7 } })
      })
      // los destinos que todavía no tienen ícono ganan el sitio a los íconos (Emergencias junto a las puertas)
      if (map.getLayer('rotulos-16.5')) map.moveLayer('rotulos-16.5')
      // la línea de la ruta no pisa ningún letrero: a lo largo de ella va un texto invisible (una «O» cada medio metro,
      // un poco más ancha que la línea en cada zoom) que toma el sitio antes que todos los nombres e íconos. Lo que
      // chocaría con la línea se aparta (el nombre de un ícono prueba otro lado) o se deja mientras haya ruta. Origen y
      // destino llevan sus propias marcas
      map.addSource('reserva-linea', { type: 'geojson', data: vacio })
      if (fuente) map.addLayer({ id: 'reserva-linea', type: 'symbol', source: 'reserva-linea', layout: { 'text-field': 'O', 'text-font': fuente,
        'text-size': ['interpolate', ['linear'], ['zoom'], 17, 9 * ESCALA, 20, 17 * ESCALA, 22, 24 * ESCALA], 'text-allow-overlap': true, 'text-padding': 0 }, paint: { 'text-opacity': 0 } })
      // sitio de las marcas de la ruta («Usted está aquí» y el destino, que son de la página): un texto invisible que
      // aparta los nombres e íconos que quedarían tapados
      map.addSource('reserva', { type: 'geojson', data: vacio })
      if (fuente) map.addLayer({ id: 'reserva', type: 'symbol', source: 'reserva', layout: { 'text-field': ['get', 'texto'], 'text-font': fuente, 'text-size': 15 * ESCALA, 'text-max-width': 60,
        'text-anchor': ['get', 'ancla'], 'text-offset': ['get', 'corre'], 'text-allow-overlap': true, 'text-padding': 8 }, paint: { 'text-opacity': 0 } })
      // la flecha del caminante va encima de todo: siempre se ve hacia dónde avanza
      for (const id of ['caminante-halo', 'caminante-dir']) map.moveLayer(id)
      // interacción: resaltar al pasar el cursor y elegir con clic
      let hoverId = null
      // con el mapa inclinado, lo que se ve bajo el cursor es el techo del bloque (no su piso, que queda un poco más
      // abajo en pantalla): primero los bloques (MapLibre los ordena por cercanía a la cámara) y si no, los pisos planos
      const ambienteEn = (punto) => {
        if (!cb.current.plano) {
          const b = map.queryRenderedFeatures(punto, { layers: ['ambientes-3d'] })
          if (b.length) return b[0]
          return map.queryRenderedFeatures(punto, { layers: ['ambientes'], filter: ['==', ['get', 'alto'], 0] })[0] || null
        }
        return map.queryRenderedFeatures(punto, { layers: ['ambientes'] })[0] || null
      }
      const iconoEn = (punto) => map.queryRenderedFeatures([[punto.x - 4, punto.y - 4], [punto.x + 4, punto.y + 4]], { layers: CAPAS_ICONO })[0] || null
      const soltar = () => {
        if (hoverId !== null) map.setFeatureState({ source: 'ambientes', id: hoverId }, { hover: false })
        hoverId = null
        map.getCanvas().style.cursor = cb.current.pick ? 'crosshair' : ''
        cb.current.onHover?.(null)
      }
      map.on('mousemove', (e) => {
        // (con el pin libre del tótem el cursor es el pin: no se toca)
        const f = ambienteEn(e.point)
        if (!f) { if (hoverId !== null) soltar(); return }
        if (hoverId !== f.id) {
          if (hoverId !== null) map.setFeatureState({ source: 'ambientes', id: hoverId }, { hover: false })
          hoverId = f.id
          map.setFeatureState({ source: 'ambientes', id: hoverId }, { hover: true })
          cb.current.onHover?.(f.properties.id)
        }
        if (!cb.current.pick) map.getCanvas().style.cursor = 'pointer'
      })
      map.on('mouseout', soltar)
      map.on('click', (e) => {
        if (cb.current.pick) return
        // un ícono bajo el dedo gana al cuarto donde está. Si junta varios (baños de lejos), acerca hasta separarlos
        const p = iconoEn(e.point)
        if (p) {
          if (p.properties.n > 1) map.easeTo({ center: p.geometry.coordinates, zoom: Math.min(20.2, Math.max(19, map.getZoom() + 1.2)), duration: REDUCIR ? 0 : 400 })
          else cb.current.onElegir?.(p.properties.id, null)
          return
        }
        // ubicación libre (elegir el lugar del tótem): vale cualquier punto del plano, no solo un lugar con nombre
        if (cb.current.libre) { const [x, y] = dePlano(e.lngLat.lng, e.lngLat.lat); cb.current.onLibre?.(x, y); return }
        const f = ambienteEn(e.point); if (f) cb.current.onElegir?.(f.properties.id, e.point)
      })
      map.on('click', (e) => { if (cb.current.pick) { const [x, y] = dePlano(e.lngLat.lng, e.lngLat.lat); cb.current.onPick?.(x, y) } })
      setListo(true)
      // con un lugar marcado o buscado, la vista llega a él: si no, el mapa se encuadra en el edificio entero (al volver
      // del 3D o de otra vista, el mapa se recrea y antes perdía el lugar)
      const sitio = cb.current.foco || cb.current.pin
      if (sitio) map.jumpTo({ center: aLonLat(sitio.x, sitio.y), zoom: Math.max(map.getZoom(), 19.4), bearing: rumbo() })
      else encuadrar()
    }
    map.on('style.load', preparar)
    if (map.isStyleLoaded()) preparar()
    return () => { ro.disconnect(); sinControles(); cancelAnimationFrame(anim.current); map.remove(); mapa.current = null; dPintado.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pisoMapa])

  // ---------- datos nuevos del mismo piso (nombre, categoría, pasos del administrador; configuración publicada nueva):
  // se cambian los datos de cada fuente; la cámara, el zoom y el piso quedan donde estaban
  useEffect(() => {
    const map = mapa.current
    if (!map || !listo || !map.getSource('huella') || dPintado.current === d) return
    dPintado.current = d
    for (const [k, v] of Object.entries(capas(d))) map.getSource(k)?.setData(v)
  }, [d, listo])

  // ---------- nombres e íconos de lugares (baños, ascensores, farmacia, entradas…), por importancia (estilo2d.js)
  const ocultos = [ruta && destino?.id, ruta && origen?.id, aqui?.id].filter(Boolean).join()   // ya llevan su marca con nombre
  useEffect(() => {
    const map = mapa.current
    if (!map || !listo || !map.getSource('iconos')) return
    const piso = d.piso?.nombre, sin = new Set(ocultos.split(','))
    const punto = (x, y) => ({ type: 'Point', coordinates: aLonLat(x, y) })
    map.getSource('rotulos').setData(FC(rotulosDe(d.ambientes, { piso, conIcono: new Set([...lugaresIcono.map((l) => l.id), ...sin]), lat: map.getCenter().lat, escala: ESCALA })
      .map(({ a, texto, z, tipo, orden }) => ({ type: 'Feature', properties: { id: a.id, texto, z: zoomRotulo(z), tipo, orden, interno: grupo2d(a) === 'interno' ? 1 : 0, tinta: tinta2d(a) }, geometry: punto(a.lbl[0], a.lbl[1]) }))))
    let vivo = true
    imagenesPines(map, lugaresIcono, () => vivo).then(() => {
      if (!vivo || !map.getSource('iconos')) return
      const visibles = lugaresIcono.filter((l) => !sin.has(l.id))
      map.getSource('iconos').setData(FC(TRAMOS_ICONOS.flatMap((t, i) => juntarIconos(visibles.filter((l) => t.desde >= (l.privado ? 20 : nivelIcono(l) === 4 ? 18 : 0)), t.juntar).map((l) => {
        const nivel = nivelIcono(l)
        // de lejos solo llevan nombre los destinos y las puertas principales; los accesos y los baños, al acercar
        const nombre = nivel === 1 || t.desde >= (nivel === 4 ? 19 : 20) ? (l.entrada ? l.etiqueta || l.nombre : l.nombre) : ''
        return { type: 'Feature', properties: { id: l.id, img: imagenIcono(l), nivel, orden: ordenIcono(l), tramo: i, n: l.n, privado: l.privado ? 1 : 0, texto: nombre ? rotuloDe(nombre, piso) : '',
          tinta: l.entrada ? (nivel === 4 ? TINTA_2D.circulacion : DISCO_2D.entrada) : TINTA_2D[l.cat === 'circulacion' ? 'administracion' : l.cat] || TINTA_2D.normal }, geometry: punto(l.x, l.y) }
      }))))
    }).catch(() => { /* el mapa se eliminó mientras se preparaban los íconos */ })
    return () => { vivo = false }
  }, [listo, lugaresIcono, d, ocultos])

  // pasos del editor en verde mientras se edita
  useEffect(() => {
    const map = mapa.current
    if (map && listo && map.getLayer('pasos')) map.setPaintProperty('pasos', 'line-color', editor ? '#2E9D5B' : FONDO_2D.circulacion)
  }, [editor, listo])

  // ---------- con una ruta a la vista, lo demás se atenúa
  useEffect(() => {
    const map = mapa.current
    if (map && listo && map.getSource('iconos')) atenuar(map, !!ruta)
  }, [!!ruta, listo])

  // ---------- buscador: la vista llega al lugar elegido (si no hay ruta, que la ruta ya encuadra) y lo marca con un aro
  useEffect(() => {
    const map = mapa.current
    if (!map || !listo || !map.getSource('ambientes') || !foco) return
    if (!ruta) map.easeTo({ center: aLonLat(foco.x, foco.y), zoom: Math.max(map.getZoom(), 19.4), bearing: rumbo(), duration: 600 })
    const el = document.createElement('div')
    el.className = 'marca-foco'
    el.innerHTML = '<i></i>'
    const m = new maplibregl.Marker({ element: el }).setLngLat(aLonLat(foco.x, foco.y)).addTo(map)
    const t = setTimeout(() => m.remove(), 2100)
    return () => { clearTimeout(t); m.remove() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foco, listo])

  useEffect(() => { const c = mapa.current?.getCanvas(); if (c) c.style.cursor = pick ? 'crosshair' : '' }, [pick])

  // ---------- 2D ↔ Plano sin recrear el mapa
  useEffect(() => {
    const map = mapa.current
    if (map && listo && map.getSource('ambientes')) aplicarModo(map, plano)
  }, [plano, listo])

  // ---------- trazo en curso del administrador
  useEffect(() => {
    const map = mapa.current
    if (!map || !listo || !map.getSource('ambientes') || !map.getSource('trazo')) return
    const pts = (trazo?.puntos || []).map(([x, y]) => aLonLat(x, y))
    const f = pts.map((c) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: c } }))
    if (pts.length > 1) f.push({ type: 'Feature', properties: { tipo: trazo.tipo }, geometry: { type: 'LineString', coordinates: pts } })
    map.getSource('trazo').setData(FC(f))
  }, [trazo, listo])

  // ---------- destino resaltado
  useEffect(() => {
    const map = mapa.current
    if (!map || !listo || !map.getSource('ambientes')) return
    for (const a of d.ambientes) map.setFeatureState({ source: 'ambientes', id: Number(a.id.slice(1)) }, { destino: !!destino && destino.id === a.id })
  }, [listo, destino, d])

  // ---------- pin «Tótem» (modos elegir y ver): el lugar marcado, con su nombre encima. En elegir (libre) cae con un
  // rebote al fijarlo y se puede arrastrar a otro punto; en ver no se puede tocar
  useEffect(() => {
    const map = mapa.current
    if (!map || !listo || !map.getSource('ambientes') || !pin) return
    const el = document.createElement('div')
    el.className = `pb-marca-totem${libre ? ' libre cae' : ''}`
    el.innerHTML = `<span class="pb-marca-totem-t"></span><span class="pb-pin-gota">${PIN_SVG}</span><span class="pb-pin-sombra" aria-hidden="true"></span>`
    el.firstChild.textContent = pin.texto
    if (libre) {
      el.title = 'Arrastre el pin o toque otro punto del plano'
      el.addEventListener('animationend', (e) => { if (e.target === el.querySelector('.pb-pin-gota')) el.classList.remove('cae') })
    }
    const mk = new maplibregl.Marker({ element: el, anchor: 'bottom', draggable: libre }).setLngLat(aLonLat(pin.x, pin.y)).addTo(map)
    if (libre) {
      mk.on('dragstart', () => el.classList.add('arrastrando'))
      mk.on('dragend', () => {
        el.classList.remove('arrastrando')
        const ll = mk.getLngLat()
        const [x, y] = dePlano(ll.lng, ll.lat)
        cb.current.onLibre?.(x, y)
      })
    }
    return () => { mk.remove() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo, pin?.id, pin?.x, pin?.y, pin?.texto, libre])

  // ---------- pin que sigue al cursor (elegir, ubicación libre): rebota sobre su sombra hasta que se toca el plano
  useEffect(() => {
    const map = mapa.current
    if (!map || !listo || !libre) return
    const el = document.createElement('div')
    el.className = 'pb-pin-cursor'
    el.setAttribute('aria-hidden', 'true')
    el.innerHTML = `<span class="pb-pin-gota">${PIN_SVG}</span><span class="pb-pin-sombra"></span>`
    const mk = new maplibregl.Marker({ element: el, anchor: 'bottom' })
    let puesto = false
    const canvas = map.getCanvas()
    const mover = (e) => {
      // sobre el pin fijo o mientras se arrastra el mapa o el pin, no se muestra
      const arrastra = map.isMoving() && e.originalEvent?.buttons
      if (arrastra) { el.classList.add('oculto'); return }
      el.classList.remove('oculto')
      mk.setLngLat(e.lngLat)
      if (!puesto) { mk.addTo(map); puesto = true }
      canvas.style.cursor = 'none'
    }
    const salir = () => { el.classList.add('oculto'); canvas.style.cursor = '' }
    map.on('mousemove', mover)
    map.on('mouseout', salir)
    return () => { map.off('mousemove', mover); map.off('mouseout', salir); mk.remove(); canvas.style.cursor = '' }
  }, [listo, libre])

  // ---------- ruta (línea quieta) y marcas de inicio / fin
  useEffect(() => {
    const map = mapa.current
    if (!map || !listo || !map.getSource('ambientes')) return
    marcasRuta.current.forEach((m) => m.remove())
    marcasRuta.current = []
    refrescarRuta.current = null
    if (!ruta) { for (const k of ['ruta', 'ruta-hecha', 'reserva', 'reserva-linea']) map.getSource(k).setData(vacio); return }
    const coords = ruta.pts.map(([x, y]) => aLonLat(x, y))
    const src = map.getSource('ruta-hecha')
    map.getSource('ruta').setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } })
    // lo ya caminado por el personaje: la línea azul desde el origen hasta donde va la flecha (ver el recorrido)
    refrescarRuta.current = () => {
      if (mapa.current !== map) return
      const a = andado.current
      if (a === null || a < 0.5) { src.setData(vacio); return }
      // la punta va medio paso por delante de la flecha (en el tótem se repinta cada 150 ms): así queda siempre bajo
      // la flecha y no se ven los saltos entre un repintado y otro
      const adelanto = LIGERO ? VELOCIDAD_FLECHA * 0.075 : 0
      src.setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: tramoHecho(ruta.pts, a + adelanto) } })
    }
    refrescarRuta.current()
    // los nombres van del lado contrario a la línea, para no taparla (el plano se ve con su eje y hacia arriba)
    const P = ruta.pts
    const lado = (a, lista) => { const b = lista.find((q) => Math.hypot(q[0] - a[0], q[1] - a[1]) > 2) || a; return (b[1] - a[1]) > Math.abs(b[0] - a[0]) * 0.4 ? 'sube' : 'baja' }
    const iniArriba = lado(P[0], P) === 'baja' && P.length > 1, finAbajo = lado(P[P.length - 1], [...P].reverse()) === 'sube'
    const ini = document.createElement('div')
    ini.className = 'marca-origen'
    ini.innerHTML = `<i></i><b></b>${origen ? `<span class="marca-nombre${iniArriba ? ' arriba' : ''}">Usted está aquí</span>` : ''}`
    // fin del tramo: el destino o, si la ruta sigue en otro piso, el ascensor o la escalera con el piso al que se va
    // (un toque muestra ese piso)
    const fin = document.createElement(sigue ? 'button' : 'div')
    if (sigue) {
      fin.className = 'marca-sigue'
      fin.type = 'button'
      fin.setAttribute('aria-label', `${sigue.texto}: ver el piso ${sigue.piso}`)
      fin.innerHTML = `${renderToStaticMarkup(<Icono nombre={sigue.tipo === 'escalera' ? 'escalera' : 'ascensor'} size={18} color="#fff" grosor={2.2} />)}<span>${sigue.texto}</span>`
      fin.addEventListener('click', (e) => { e.stopPropagation(); cb.current.onSeguir?.() })
    } else {
      fin.className = 'marca-destino'
      fin.innerHTML = `<svg width="36" height="48" viewBox="0 0 30 40"><path d="M15 39C15 39 28 23.5 28 14A13 13 0 0 0 2 14C2 23.5 15 39 15 39Z" fill="#D92D3A" stroke="#fff" stroke-width="2"/><circle cx="15" cy="14" r="5.2" fill="#fff"/></svg><span class="marca-nombre${finAbajo ? ' abajo' : ''}"></span>`
      fin.lastChild.textContent = destino ? (destino.etiqueta || destino.nombre) : ''
    }
    const guarda = (c, texto, ancla, corre) => ({ type: 'Feature', properties: { texto, ancla, corre }, geometry: { type: 'Point', coordinates: c } })
    map.getSource('reserva').setData(FC([guarda(coords[0], origen ? 'Usted está aquí' : 'OO', iniArriba ? 'bottom' : 'top', [0, origen ? (iniArriba ? -1.2 : 1.2) : 0]), guarda(coords[0], 'OO', 'center', [0, 0]),
      ...(sigue ? [guarda(coords[coords.length - 1], `OO${sigue.texto}`, 'left', [-1, 0])] : finAbajo ? [guarda(coords[coords.length - 1], 'OO\nOO\nOO', 'bottom', [0, 0]), guarda(coords[coords.length - 1], fin.textContent, 'top', [0, 0.6])] : [guarda(coords[coords.length - 1], `${fin.textContent}\nOO\nOO\nOO`, 'bottom', [0, 0])])]))
    // y ningún nombre ni ícono va sobre la línea
    map.getSource('reserva-linea').setData({ type: 'Feature', properties: {}, geometry: { type: 'MultiPoint', coordinates: [...cadaTantos(P, 0.5), P[P.length - 1]].map(([x, y]) => aLonLat(x, y)) } })
    marcasRuta.current.push(new maplibregl.Marker({ element: ini }).setLngLat(coords[0]).addTo(map))
    marcasRuta.current.push(new maplibregl.Marker({ element: fin, anchor: sigue ? 'left' : 'bottom', offset: sigue ? [-14, 0] : [0, 0] }).setLngLat(coords[coords.length - 1]).addTo(map))
    encuadrar(ruta.pts)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo, ruta, sigue?.texto, destino?.id, origen?.id])

  // ---------- «Usted está aquí» sin ruta: el lugar del tótem o del QR
  useEffect(() => {
    const map = mapa.current
    if (!map || !listo || !map.getSource('ambientes') || ruta || !aqui) return
    const el = document.createElement('div')
    el.className = 'marca-origen'
    el.innerHTML = '<i></i><b></b><span class="marca-nombre">Usted está aquí</span>'
    const mk = new maplibregl.Marker({ element: el }).setLngLat(aLonLat(aqui.x, aqui.y)).addTo(map)
    return () => { mk.remove() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo, !!ruta, aqui?.id, aqui?.x, aqui?.y])

  // ---------- recorrido: un personaje camina la ruta a 1,3 m/s y la cámara lo sigue; lo caminado queda en gris
  useEffect(() => {
    const map = mapa.current
    if (!map || !listo || !map.getSource('ambientes') || !ruta || !recorrer) { andado.current = null; return }
    const P = ruta.pts
    const acum = [0]
    for (let i = 1; i < P.length; i++) acum.push(acum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
    const L = acum[acum.length - 1]
    const en = (s) => {
      let k = 1
      while (k < acum.length - 1 && acum[k] < s) k++
      const t = (s - acum[k - 1]) / ((acum[k] - acum[k - 1]) || 1)
      return { x: P[k - 1][0] + (P[k][0] - P[k - 1][0]) * t, y: P[k - 1][1] + (P[k][1] - P[k - 1][1]) * t, dx: P[k][0] - P[k - 1][0], dy: P[k][1] - P[k - 1][1] }
    }
    // hacia dónde mira la flecha: del punto 1 m antes al punto 1 m después. Con el tramo exacto giraba de golpe en las
    // esquinas y temblaba en los pasillos en diagonal, que la ruta sube en escalones de menos de 1 m
    const MIRA = 1
    const enMirando = (s) => {
      const q = en(s), a = en(Math.max(0, s - MIRA)), b = en(Math.min(L, s + MIRA))
      const dx = b.x - a.x, dy = b.y - a.y
      return Math.hypot(dx, dy) > 0.05 ? { ...q, dx, dy } : q
    }
    // el recorrido sigue donde iba (al volver del 3D o si la ruta se recalcula mientras se camina)
    const s0 = Math.max(0, Math.min(L, cb.current.desde?.() ?? 0))
    const fuente = map.getSource('caminante')
    // figura del caminante en el plano: halo, flecha hacia donde camina, cuerpo y cabeza (polígonos en metros)
    // tamaño: de cerca, el de una persona (1,8 m); de lejos crece para que siempre se vea (unos 14 px de ancho)
    const escala = () => {
      const mpp = (40075016.686 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom())
      return Math.min(3, Math.max(1, (7 * mpp) / 0.26))
    }
    // modo ligero (tótem): la flecha es un ícono que solo se mueve y gira en pantalla; dibujarla en el mapa obligaba a
    // recalcular sus datos en cada cuadro
    // (subpixelPositioning: sin él se redondea a píxeles enteros y, con el centro del mapa en medio píxel —ancho o alto
    // impar—, saltaba 1 px de ida y vuelta en cada cuadro)
    let flechaLigera = null
    if (LIGERO) {
      const el = document.createElement('div')
      el.className = 'pb-flecha-ligera'
      el.innerHTML = '<svg width="38" height="38" viewBox="-19 -19 38 38"><circle r="17" fill="#2355E6" fill-opacity=".22" stroke="#2355E6" stroke-opacity=".6" stroke-width="1.5"/><path d="M0 -13 L9 9 L0 4 L-9 9 Z" fill="#2355E6" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>'
      flechaLigera = new maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map', subpixelPositioning: true }).setLngLat(aLonLat(P[0][0], P[0][1])).addTo(map)
    }
    const dibujar = (q) => {
      if (flechaLigera) { flechaLigera.setLngLat(aLonLat(q.x, q.y)).setRotation(rumboHacia(q.dx, q.dy)); return }
      const e = escala()
      const L2 = Math.hypot(q.dx, q.dy) || 1, ux = q.dx / L2, uy = q.dy / L2
      const f = (a, b) => [q.x + (ux * a - uy * b) * e, q.y + (uy * a + ux * b) * e]
      // flecha hacia donde camina (sin personaje): punta adelante y una muesca atrás
      const flecha = [f(1.5, 0), f(-0.7, 0.85), f(-0.25, 0), f(-0.7, -0.85)]
      fuente.setData(FC([
        { type: 'Feature', properties: { tipo: 'punto' }, geometry: { type: 'Point', coordinates: aLonLat(q.x, q.y) } },
        { type: 'Feature', properties: { tipo: 'dir' }, geometry: { type: 'Polygon', coordinates: [[...flecha, flecha[0]].map(([x, y]) => aLonLat(x, y))] } },
      ]))
    }
    const p0 = enMirando(s0)
    dibujar(p0)
    andado.current = s0
    // al caminar, lo que falta se aclara y lo andado queda en azul
    map.setPaintProperty('ruta-pasos', 'line-color', RUTA_2D.pendiente)
    // al empezar, la cámara se acerca al personaje en 0,6 s (calculado cuadro a cuadro: no depende de que el equipo
    // dibuje rápido); al continuar (venía del 3D), solo se centra y respeta el giro y la inclinación elegidos
    const espera = s0 > 0 || REDUCIR ? 0 : 600
    const z0 = map.getZoom(), i0 = map.getPitch(), c0 = map.getCenter(), b0 = map.getBearing()
    const zoomMeta = Math.max(z0, 20.2), inclMeta = cb.current.plano ? 0 : Math.max(i0, 38)
    // vista Plano, como un navegador: el plano gira para que la marcha vaya hacia arriba y la flecha queda en el tercio
    // de abajo de la pantalla (se ve más de lo que viene)
    const adelante = () => (cb.current.plano ? { top: Math.round((ref.current?.clientHeight || 600) * 0.38), bottom: 0, left: 0, right: 0 } : { top: 0, bottom: 0, left: 0, right: 0 })
    let t0 = null
    let ultAv = 0
    let ultRuta = 0
    let ultCuadro = 0
    let ultT = null
    let sAvz = s0
    // ¿ya se llegó al zoom y la inclinación del recorrido? Si el equipo dibuja pocos cuadros (tótem, pestaña en segundo
    // plano) el acercamiento de 0,6 s podía terminar a medias o saltarse, y el recorrido seguía con el mapa de lejos
    // (pasaba sobre todo al seguir en otro piso después del ascensor)
    let acercado = espera === 0
    // cámara libre durante el recorrido: mientras la persona toca el mapa (arrastra, gira, inclina o pellizca), usa
    // la rueda o los botones + y −, la cámara no se recentra; al soltar, si movió el mapa, se espera un momento y
    // vuelve al caminante con suavidad. Se detecta desde el primer toque (pointerdown): si se esperara al aviso de
    // maplibre, el seguimiento cuadro a cuadro (jumpTo) cancelaba el gesto antes de empezar y el mapa no se dejaba
    // mover ni acercar. Acercar con la rueda o el pellizco se hace sobre el caminante, no sobre el cursor.
    let libreHasta = 0
    soltarCamara.current = () => { libreHasta = 0 }
    const dedos = new Set()
    let movio = false
    const lienzo = map.getCanvasContainer()
    const abajo = (e) => { dedos.add(e.pointerId); movio = false; libreHasta = Infinity }
    const arriba = (e) => {
      if (!dedos.delete(e.pointerId) || dedos.size) return
      libreHasta = performance.now() + (movio ? 2500 : 200)
    }
    const rueda = () => { if (!dedos.size) libreHasta = Math.max(libreHasta, performance.now() + 900) }
    const alEmpezar = (e) => { if (e.originalEvent) { movio = true; if (!dedos.size) libreHasta = Infinity } }
    const alSoltar = (e) => { if (!dedos.size && (e.originalEvent || libreHasta === Infinity)) libreHasta = performance.now() + (e.type === 'dragend' ? 2500 : 600) }
    const eventos = [['dragstart', alEmpezar], ['rotatestart', alEmpezar], ['pitchstart', alEmpezar], ['zoomstart', alEmpezar],
      ['dragend', alSoltar], ['rotateend', alSoltar], ['pitchend', alSoltar], ['zoomend', alSoltar]]
    for (const [ev, fn] of eventos) map.on(ev, fn)
    lienzo.addEventListener('pointerdown', abajo, true)
    lienzo.addEventListener('wheel', rueda, { capture: true, passive: true })
    window.addEventListener('pointerup', arriba, true)
    window.addEventListener('pointercancel', arriba, true)
    map.scrollZoom.disable(); map.scrollZoom.enable({ around: 'center' })
    map.touchZoomRotate.disable(); map.touchZoomRotate.enable({ around: 'center' })
    const paso = (now) => {
      // tótem con el mapa oculto (mapa-pausa): no se piden más cuadros hasta mapa-seguir (reanudarCam)
      if (cb.current.dormido) { animCam.current = 0; ultT = null; return }
      if (t0 === null) t0 = now + espera
      // modo ligero: 30 cuadros por segundo bastan para seguir la ruta (30 ms y no 33: a 60 Hz dos cuadros son 33,3 ms y
      // por milésimas se esperaba a veces un tercero, con lo que la marcha iba a tirones)
      if (LIGERO && now - ultCuadro < 30) { animCam.current = requestAnimationFrame(paso); return }
      // avance a VELOCIDAD_FLECHA; en pausa (p. ej. esperando el ascensor) la flecha se queda quieta y la cámara queda libre
      const dt = ultT === null ? 0 : Math.min(0.25, (now - ultT) / 1000)
      ultT = now
      if (now >= t0 && !cb.current.pausa) sAvz = Math.min(L, sAvz + dt * VELOCIDAD_FLECHA)
      ultCuadro = now
      const sAct = Math.max(0, sAvz)
      // avance para la barra de navegación (paso actual y metros que faltan), unas 4 veces por segundo
      if (now - ultAv > 250 || sAct >= L) { ultAv = now; cb.current.onAvance?.(sAct, L) }
      andado.current = sAct
      // lo caminado se repinta seguido (cada 150 ms en el tótem, 50 ms en otros equipos: pasos de 0,2 a 0,5 m, se ve
      // continuo); rehacerlo en cada cuadro recalcula el mapa y baja la fluidez
      if (now - ultRuta > (LIGERO ? 150 : 50) || sAct >= L) { ultRuta = now; refrescarRuta.current?.() }
      const q = enMirando(sAct)
      posFlecha.current = q
      dibujar(q)
      const libre = map.isMoving() || now < libreHasta || (cb.current.pausa && now >= t0)
      if (libre) { /* la persona maneja la cámara */ }
      else if (now >= t0) {
        // vuelve al caminante con suavidad si la persona había movido el mapa; si no, lo sigue cuadro a cuadro
        const c = map.getCenter(), [lo, la] = aLonLat(q.x, q.y)
        const lejos = Math.hypot((lo - c.lng) * 111320, (la - c.lat) * 110574) > 1.5
        // (al volver al 2D en pleno recorrido, la flecha regresa al centro de la pantalla)
        const giro = cb.current.plano ? { bearing: girarHacia(map.getBearing(), rumboHacia(q.dx, q.dy), 1 - Math.exp(-dt * 3)), padding: adelante() } : { padding: adelante() }
        const zoom = acercado ? {} : { zoom: zoomMeta, pitch: inclMeta }
        acercado = true
        map.jumpTo({ center: lejos && !zoom.zoom ? [c.lng + (lo - c.lng) * 0.12, c.lat + (la - c.lat) * 0.12] : [lo, la], ...zoom, ...giro })
      } else {
        const k = 1 - Math.pow(1 - Math.min(1, (now - (t0 - espera)) / espera), 3)
        const [lo, la] = aLonLat(q.x, q.y)
        const giro = cb.current.plano ? { bearing: girarHacia(b0, rumboHacia(q.dx, q.dy), k), padding: adelante() } : { padding: adelante() }
        map.jumpTo({ center: [c0.lng + (lo - c0.lng) * k, c0.lat + (la - c0.lat) * k], zoom: z0 + (zoomMeta - z0) * k, pitch: i0 + (inclMeta - i0) * k, ...giro })
        if (k >= 0.999) acercado = true
      }
      if (sAct >= L) { cb.current.onFinRecorrer?.(); return }
      animCam.current = requestAnimationFrame(paso)
    }
    animCam.current = requestAnimationFrame(paso)
    reanudarCam.current = () => { if (!animCam.current) animCam.current = requestAnimationFrame(paso) }
    return () => {
      reanudarCam.current = null
      cancelAnimationFrame(animCam.current); animCam.current = 0; fuente.setData(vacio); andado.current = null
      refrescarRuta.current?.()   // sin recorrido, la ruta vuelve a verse entera en azul
      flechaLigera?.remove()
      if (mapa.current === map && map.getLayer('ruta-pasos')) map.setPaintProperty('ruta-pasos', 'line-color', AZUL)
      // la flecha ya no va abajo: el centro vuelve al medio. Solo si el mapa sigue vivo: al pasar al 3D el mapa ya se
      // eliminó (su limpieza corre antes) y moverlo rompía la página (quedaba en blanco)
      if (mapa.current === map) map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 })
      for (const [ev, fn] of eventos) map.off(ev, fn)
      lienzo.removeEventListener('pointerdown', abajo, true)
      lienzo.removeEventListener('wheel', rueda, true)
      window.removeEventListener('pointerup', arriba, true)
      window.removeEventListener('pointercancel', arriba, true)
      map.scrollZoom.disable(); map.scrollZoom.enable()
      map.touchZoomRotate.disable(); map.touchZoomRotate.enable()
    }
  }, [listo, ruta, recorrer])

  // tótem: OM3 volvió a mostrar el mapa (mapa-seguir). Se ajusta al tamaño, se repinta una vez y el recorrido vuelve a
  // dibujar cuadros (sigue en pausa hasta que el paciente toque ▶)
  const estuvoDormido = useRef(false)
  useEffect(() => {
    if (dormido) { estuvoDormido.current = true; return }
    const map = mapa.current
    if (!estuvoDormido.current || !map) return
    estuvoDormido.current = false
    map.resize(); map.triggerRepaint()
    reanudarCam.current?.()
  }, [dormido])

  // ---------- resaltar desde la lista (hover externo)
  useEffect(() => {
    const map = mapa.current
    if (!map || !listo || !map.getSource('ambientes')) return
    for (const a of d.ambientes) map.setFeatureState({ source: 'ambientes', id: Number(a.id.slice(1)) }, { hover: hover === a.id })
  }, [hover, listo, d])

  return <div ref={ref} className="pb-mapa" aria-label="Mapa de la planta baja del Hospital SOLCA" />
})
