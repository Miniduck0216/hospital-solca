// Mapa 2D: calles, parqueaderos y manzanas reales de OpenStreetMap (OpenFreeMap) con la planta baja real del
// hospital encima, con aspecto sobrio de plano: cuartos como bloques bajos de tonos casi neutros con muros blancos,
// pasillos planos y claros, íconos redondos por categoría, nombres y la ruta como una línea en el piso que se completa al caminar.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { renderToStaticMarkup } from 'react-dom/server'
import { aLonLat, dePlano, rumbo, CATS, ICONO_LUGAR } from './datos.js'
import { Icono } from '../ui/mapa2d/Iconos.jsx'
import { LIGERO, REDUCIR } from './rendimiento.js'

const ESTILO = 'https://tiles.openfreemap.org/styles/positron'
const FONDO = { version: 8, sources: {}, layers: [{ id: 'fondo', type: 'background', paint: { 'background-color': '#ECEFF3' } }] }
const FC = (features) => ({ type: 'FeatureCollection', features })
// colores del 2D: bloques de color sólido, más marcados que CATS.relleno (que usa el 3D). La vista Plano sigue con
// CATS. Pasillos y salas de espera quedan planos. Los bloques son bajos (0,9 m): dan relieve sin tapar la ruta
const RELLENO_2D = { consulta: '#9DB8E0', administracion: '#E0C79E', apoyo: '#B7C1CE', otro: '#C3CAD4', farmacia: '#BDAEE0', banos: '#97CBD6', escaleras: '#9FA8B6', ascensores: '#9FA8B6', circulacion: '#F1EFEA', espera: '#BFD8BE' }
const relleno = (k) => (CATS[k] || CATS.otro).relleno
const BLOQUE = Object.fromEntries(['consulta', 'administracion', 'apoyo', 'otro', 'farmacia', 'banos', 'escaleras', 'ascensores'].map((k) => [k, relleno(k)]))
const PLANO = { circulacion: relleno('circulacion'), espera: relleno('espera') }
// rótulos: en 2D, tinta oscura con halo blanco; en Plano, los de siempre (ver aplicarModo)
const ROTULO_2D = { color: '#1E2A4A', halo: '#FFFFFF', ancho: 1.5 }
const ROTULO_PLANO = { color: ['case', ['==', ['get', 'pasillo'], 1], '#7487A3', '#2B3443'], halo: 'rgba(255,255,255,0.92)', ancho: 1.2 }
const ALTO = 0.9
// el único color fuerte del mapa: destino, ruta y flecha del recorrido
const AZUL = '#2F5BEA'
// velocidad de la flecha del recorrido en metros por segundo (antes 1,3 y 2,6: se veía lenta)
const VELOCIDAD_FLECHA = 3.6
// línea de la ruta: la parte por recorrer (clara) y la ya caminada (azul), como el trayecto de Uber
const RUTA_PENDIENTE = '#9DB8EE'
const esPlano = (a) => !!PLANO[a.cat] || (!a.nombre && a.area >= 30)
const TINTA_RUTA = '#1E2A4A'
// pin del tótem (elegir y ver, dentro de OM3): con los colores de OM3, naranja con el punto azul marino
const PIN_SVG = '<svg width="34" height="46" viewBox="0 0 30 40" aria-hidden="true"><path d="M15 39C15 39 28 23.5 28 14A13 13 0 0 0 2 14C2 23.5 15 39 15 39Z" fill="#F89A42" stroke="#fff" stroke-width="2"/><circle cx="15" cy="14" r="5.2" fill="#003057"/></svg>'

// Con el mapa inclinado, un punto a h metros de altura se ve h·sen(inclinación)/(metros por píxel) más arriba que su
// pie. Los rótulos y los íconos de los bloques se suben eso para quedar sobre el techo (y no por debajo, en el piso).
function alzarSobreTechos(map, marcas = [], forzar = false) {
  const lat = map.getCenter().lat
  const mpp = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom())
  const px = Math.round(((ALTO + 0.12) * Math.sin((map.getPitch() * Math.PI) / 180)) / mpp)
  // solo si cambió: al seguir el recorrido el mapa se mueve en cada cuadro y rehacer el estilo y los íconos cada vez
  // trababa los equipos lentos (el tótem)
  if (!forzar && map._alzado === px) return
  map._alzado = px
  if (map.getLayer('rotulos-techo')) map.setPaintProperty('rotulos-techo', 'text-translate', [0, -px])
  if (map.getLayer('pines-techo')) map.setPaintProperty('pines-techo', 'icon-translate', [0, -px])
  for (const m of marcas) if (m._sobreTecho) m.setOffset([0, -px])
}
// ambientes que llevan ícono en el mapa (los mismos que arma App.jsx): su nombre va justo debajo del ícono
// ícono en el mapa: los baños solo si dan a la circulación (el de cada habitación se busca, pero no se marca: serían decenas)
const conPin = (a) => (a.cat === 'banos' ? !a.personal && !a.ventanilla
  : ['escaleras', 'ascensores', 'farmacia'].includes(a.cat) || ['caja', 'informacion', 'capilla'].includes(a.icono))
const anillos = (pg) => pg.map((r) => r.map(([x, y]) => aLonLat(x, y)))
const polis = (lista, props = () => ({})) => FC(lista.map((pg, i) => ({ type: 'Feature', properties: props(pg, i), geometry: { type: 'Polygon', coordinates: anillos(pg) } })))
const polisLL = (lista) => FC(lista.map((pg) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: pg } })))
const lineas = (lista) => FC(lista.map((l) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: l.map(([x, y]) => aLonLat(x, y)) } })))

function capas(d) {
  const amb = FC(d.ambientes.filter((a) => a.pg.length).map((a) => ({
    type: 'Feature', id: Number(a.id.slice(1)),
    properties: { id: a.id, color: esPlano(a) ? (PLANO[a.cat] || PLANO.circulacion) : (BLOQUE[a.cat] || BLOQUE.otro), color2d: RELLENO_2D[a.cat] || RELLENO_2D[esPlano(a) ? 'circulacion' : 'otro'], alto: esPlano(a) ? 0 : ALTO, pasillo: a.cat === 'circulacion' ? 1 : 0 },
    geometry: { type: 'Polygon', coordinates: anillos(a.pg) },
  })))
  const rotulos = FC(d.ambientes.filter((a) => a.nombre && (a.area >= 1.2 || a.nuevo)).map((a) => ({
    type: 'Feature', properties: { nombre: a.nombre, area: a.area, orden: -a.area, personal: a.personal ? 1 : 0, pasillo: a.cat === 'circulacion' ? 1 : 0, pin: conPin(a) ? 1 : 0, techo: esPlano(a) ? 0 : 1 },
    geometry: { type: 'Point', coordinates: aLonLat(a.lbl[0], a.lbl[1]) },
  })))
  // parqueaderos: solo una señal «P» en el centro de cada uno (el área ya se ve en el mapa base)
  const centro = (ll) => [ll.reduce((s, p) => s + p[0], 0) / ll.length, ll.reduce((s, p) => s + p[1], 0) / ll.length]
  const parqueos = FC(d.parqueos.map((p) => ({ type: 'Feature', properties: { nombre: p.nombre }, geometry: { type: 'Point', coordinates: centro(p.ll) } })))
  return {
    huella: polis(d.huella),
    perfil: polis(d.perfil || []),
    ambientes: amb,
    rotulos,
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
const CAPAS_2D = ['ambientes-3d', 'muros', 'muros-borde', 'puertas', 'barandas', 'viseras-3d']
const CAPAS_PLANO = ['plano-muebles', 'plano-muebles-borde', 'plano-trazos', 'plano-arcos', 'plano-ventanas', 'plano-muros']
function aplicarModo(map, plano) {
  const ver = (ids, si) => { for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', si ? 'visible' : 'none') }
  ver(CAPAS_2D, !plano)
  ver(CAPAS_PLANO, plano)
  // mismos pisos, dos paletas: el plano conserva los colores de CATS y los rótulos de siempre
  if (map.getLayer('ambientes')) map.setPaintProperty('ambientes', 'fill-color', ['case', ['boolean', ['feature-state', 'destino'], false], AZUL, ['get', plano ? 'color' : 'color2d']])
  for (const id of ['rotulos', 'rotulos-techo']) if (map.getLayer(id)) {
    const r = plano ? ROTULO_PLANO : ROTULO_2D
    map.setPaintProperty(id, 'text-color', r.color)
    map.setPaintProperty(id, 'text-halo-color', r.halo)
    map.setPaintProperty(id, 'text-halo-width', r.ancho)
  }
  if (plano) {
    map.touchPitch.disable()
    // se endereza con suavidad y recién entonces se fija sin inclinación
    if (map.getPitch() > 0.5) { map.easeTo({ pitch: 0, duration: 300 }); map.once('moveend', () => { if (map._plano) map.setMaxPitch(0) }) }
    else map.setMaxPitch(0)
  } else {
    map.setMaxPitch(70)
    map.touchPitch.enable()
    if (map.getPitch() < 1) map.easeTo({ pitch: 40, duration: 300 })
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

// modo ligero (tótem): los íconos de lugares se dibujan dentro del mapa (en la tarjeta gráfica) y no como elementos de
// la página, que el mapa debía reubicar uno por uno en cada cuadro: con decenas en pantalla, el recorrido iba a saltos.
// Cada ícono es un disco blanco con el borde y el dibujo del color de su categoría (las entradas, disco oscuro con el
// dibujo en blanco), hecho una vez como imagen
async function imagenesPines(map, lista, vivo) {
  const hechas = []
  for (const l of lista) {
    const k = l.img
    // si el mapa ya se eliminó (cambio de piso o de vista), no se sigue
    if (!vivo() || map.hasImage(k) || hechas.includes(k)) continue
    hechas.push(k)
    // el dibujo (24 × 24) se corre al centro con un grupo: el svg del ícono ya trae su ancho y alto
    const icono = renderToStaticMarkup(<Icono nombre={l.icono} size={24} color={l.entrada ? '#fff' : l.color} grosor={2.2} />)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="52" height="52" viewBox="0 0 52 52"><circle cx="26" cy="26" r="23" fill="${l.entrada ? l.color : '#fff'}" stroke="${l.entrada ? '#fff' : l.color}" stroke-width="${l.entrada ? 4 : 3}"/><g transform="translate(14 14)">${icono}</g></svg>`
    const img = new Image(52, 52)
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    try { await img.decode() } catch { continue }
    if (!vivo()) return
    if (!map.hasImage(k)) map.addImage(k, img, { pixelRatio: 2 })
  }
}

export const Mapa = forwardRef(function Mapa({ d, ruta, sigue = null, onSeguir, origen, destino, pin = null, foco, hover, onElegir, onHover, lugaresIcono, pick = false, onPick, recorrer = false, pausa = false, onFinRecorrer, onAvance, desde, trazo = null, plano = false, libre = false, onLibre }, fwd) {
  const ref = useRef(null)
  const mapa = useRef(null)
  const [listo, setListo] = useState(false)
  // ¿ya cargó el estilo y se encuadró la ruta? (lo consulta el «paso a paso» antes de mover la vista a un paso)
  const listoRef = useRef(false)
  useEffect(() => { listoRef.current = listo }, [listo])
  const cb = useRef({})
  cb.current = { onElegir, onHover, onPick, pick, onFinRecorrer, onAvance, desde, pausa, plano, onSeguir, foco, pin, libre, onLibre }
  const marcas = useRef([])
  const marcasRuta = useRef([])
  const marcaPin = useRef(null)   // pin «Tótem» de los modos elegir y ver
  const anim = useRef(0)
  const andado = useRef(null)   // metros recorridos por el personaje (null: sin recorrido)
  const animCam = useRef(0)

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
    const esq = [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.min(...ys)], [Math.min(...xs), Math.max(...ys)], [Math.max(...xs), Math.max(...ys)]].map(([x, y]) => aLonLat(x, y))
    const lo = esq.map((p) => p[0]), la = esq.map((p) => p[1])
    const ancho = ref.current?.clientWidth || 800
    const alto = ref.current?.clientHeight || 800
    const pad = ancho < 700 ? { top: 150, bottom: pts ? Math.round(alto * 0.55) : 40, left: 24, right: 24 } : { top: 60, bottom: 60, left: ancho > 1100 ? 450 : 410, right: 90 }
    map.fitBounds([[Math.min(...lo), Math.min(...la)], [Math.max(...lo), Math.max(...la)]], { padding: pad, bearing: rumbo(), duration: 500, maxZoom: 20 })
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
      container: ref.current, style: ESTILO, center: c, zoom: 17.6, minZoom: 15, maxZoom: 21.5, bearing: rumbo(), pitch: plano ? 0 : 40, maxPitch: plano ? 0 : 70,
      // cámara libre como en el 3D: clic derecho (o Ctrl + arrastrar) gira e inclina; con dos dedos, girar e inclinar
      pitchWithRotate: true, touchPitch: true, dragRotate: true, attributionControl: { compact: true }, fadeDuration: 0,
      ...(LIGERO ? { pixelRatio: 1, antialias: false } : {}),
    })
    mapa.current = map
    // rueda del ratón más rápida (por defecto 1/450: había que girar mucho para acercarse)
    map.scrollZoom.setWheelZoomRate(1 / 200)
    window.__mapa2d = map   // para revisar desde la consola o pruebas automáticas (como window.__vista3d)
    const ro = new ResizeObserver(() => map.resize())
    ro.observe(ref.current)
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
      map.setLight({ anchor: 'map', color: '#FFFFFF', intensity: 0.2, position: [1.4, 200, 35] })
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
      map.addLayer({ id: 'parqueos', type: 'circle', source: 'parqueos', minzoom: 16, paint: { 'circle-color': '#5B6880', 'circle-radius': ['interpolate', ['linear'], ['zoom'], 16, 7, 20, 13], 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 2 } })
      if (fuente) map.addLayer({ id: 'parqueos-txt', type: 'symbol', source: 'parqueos', minzoom: 16, layout: { 'text-field': 'P', 'text-font': fuente, 'text-size': ['interpolate', ['linear'], ['zoom'], 16, 10, 20, 17], 'text-allow-overlap': true }, paint: { 'text-color': '#FFFFFF' } })
      // edificio: losa clara con sombra suave
      map.addLayer({ id: 'viseras', type: 'fill', source: 'viseras', paint: { 'fill-color': '#E9ECF1', 'fill-opacity': 0.8 } })
      // perfil del hospital (planta baja) bajo los pisos altos: losa gris clara con su borde
      map.addLayer({ id: 'perfil', type: 'fill', source: 'perfil', paint: { 'fill-color': '#E3E7ED', 'fill-opacity': 0.9 } })
      map.addLayer({ id: 'perfil-borde', type: 'line', source: 'perfil', paint: { 'line-color': '#9AA6B6', 'line-width': 1.2 } })
      map.addLayer({ id: 'huella-sombra', type: 'line', source: 'huella', paint: { 'line-color': '#4A5D78', 'line-width': 14, 'line-opacity': 0.14, 'line-blur': 10, 'line-translate': [0, 4] } })
      map.addLayer({ id: 'huella', type: 'fill', source: 'huella', paint: { 'fill-color': '#F6F8FB' } })
      // piso de cada ambiente (plano): pasillos y salas de espera se ven aquí; es también la capa que recibe el clic
      map.addLayer({ id: 'ambientes', type: 'fill', source: 'ambientes', paint: {
        'fill-color': ['case', ['boolean', ['feature-state', 'destino'], false], AZUL, ['get', 'color2d']],
        'fill-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.8, 1],
      } })
      map.addLayer({ id: 'pasos', type: 'line', source: 'pasos', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#2E9D5B', 'line-width': ['interpolate', ['linear'], ['zoom'], 17, 2, 20, 6], 'line-dasharray': [1, 1.5] } })
      map.addLayer({ id: 'gradas', type: 'line', source: 'gradas', minzoom: LIGERO ? 19 : 17.5, paint: { 'line-color': '#9AA8BA', 'line-width': 0.8 } })
      // caminante del recorrido, dibujado en el piso (no flota sobre los muros): halo y flecha de la dirección
      map.addLayer({ id: 'caminante-halo', type: 'circle', source: 'caminante', filter: ['==', ['get', 'tipo'], 'punto'], paint: {
        'circle-color': AZUL, 'circle-opacity': 0.22, 'circle-pitch-alignment': 'map', 'circle-pitch-scale': 'map',
        'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 17, 6, 19, 10, 21, 16], 'circle-stroke-color': AZUL, 'circle-stroke-width': 1.5, 'circle-stroke-opacity': 0.6,
      } })
      map.addLayer({ id: 'caminante-dir', type: 'fill', source: 'caminante', filter: ['==', ['get', 'tipo'], 'dir'], paint: { 'fill-color': AZUL, 'fill-opacity': 0.9 } })
      // cuartos como bloques bajos: el destino se pinta de azul, el que está bajo el cursor un poco más intenso
      map.addLayer({ id: 'ambientes-3d', type: 'fill-extrusion', source: 'ambientes', filter: ['>', ['get', 'alto'], 0], paint: {
        'fill-extrusion-color': ['case', ['boolean', ['feature-state', 'destino'], false], AZUL, ['boolean', ['feature-state', 'hover'], false], '#86A6DA', ['get', 'color2d']],
        'fill-extrusion-height': ['get', 'alto'], 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': false,
      } })
      // muros blancos un poco más altos que los bloques, con un contorno gris fino: el borde de cada cuarto
      map.addLayer({ id: 'muros', type: 'fill-extrusion', source: 'muros', paint: { 'fill-extrusion-color': '#EEF1F5', 'fill-extrusion-height': ALTO + 0.12, 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': false } })
      // contorno de muros y de cada cuarto: gris oscuro para que se lea el borde de cada bloque
      map.addLayer({ id: 'muros-borde', type: 'line', source: 'muros', minzoom: 17, paint: { 'line-color': '#6B7686', 'line-width': ['interpolate', ['linear'], ['zoom'], 17, 0.8, 21, 1.2], 'line-opacity': 1 } })
      // puertas: una raya oscura en el vano, solo de cerca
      map.addLayer({ id: 'puertas', type: 'line', source: 'puertas', minzoom: 18.5, paint: { 'line-color': '#4B5563', 'line-width': ['interpolate', ['linear'], ['zoom'], 18.5, 1, 21, 2.5] } })
      // mamparas de vidrio: el vano abierto con su línea de vidrio (en 2D y en Plano)
      map.addLayer({ id: 'mamparas', type: 'line', source: 'mamparas', minzoom: 17.5, paint: { 'line-color': '#6E9CC4', 'line-width': ['interpolate', ['linear'], ['zoom'], 17.5, 1, 21, 3] } })
      map.addLayer({ id: 'barandas', type: 'fill-extrusion', source: 'barandas', paint: { 'fill-extrusion-color': '#B8C2D0', 'fill-extrusion-height': 1.0, 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 1 } })
      map.addLayer({ id: 'viseras-3d', type: 'fill-extrusion', source: 'viseras', paint: { 'fill-extrusion-color': '#E9ECF1', 'fill-extrusion-height': 4.2, 'fill-extrusion-base': 3.7, 'fill-extrusion-opacity': 0.6 } })
      // ruta: una línea continua en el piso, como el trayecto de Uber. La parte por recorrer va clara y lo ya caminado
      // se pinta azul encima, avanzando con la flecha. En el tótem es un poco más gruesa (pantalla grande). Los dobleces
      // van en ángulo (inglete), como la línea: tramos rectos a 0°, 45° y 90°, sin curvas
      const escala = LIGERO ? 1.1 : 1
      const linea = (id, fuente, color) => map.addLayer({ id, type: 'line', source: fuente, layout: { 'line-cap': 'round', 'line-join': 'miter', 'line-miter-limit': 2 }, paint: {
        'line-color': color, 'line-width': ['interpolate', ['linear'], ['zoom'], 17, 4 * escala, 21, 9 * escala, 22, 13 * escala],
      } })
      linea('ruta-pasos', 'ruta', RUTA_PENDIENTE)
      linea('ruta-hecha', 'ruta-hecha', AZUL)
      // la ruta va en el piso, debajo de los bloques: las paredes de delante la tapan (perspectiva correcta)
      for (const id of ['ruta-pasos', 'ruta-hecha']) map.moveLayer(id, 'ambientes-3d')
      // vista Plano: el dibujo del DWG sobre los pisos de color y bajo la ruta (que se ve encima de todo el plano)
      const fino = (a, b) => ['interpolate', ['linear'], ['zoom'], 17, a, 21, b]
      map.addLayer({ id: 'plano-muebles', type: 'fill', source: 'muebles', minzoom: 17.5, paint: { 'fill-color': '#FFFFFF', 'fill-opacity': 0.75 } }, 'ruta-pasos')
      map.addLayer({ id: 'plano-muebles-borde', type: 'line', source: 'muebles', minzoom: 17.5, paint: { 'line-color': '#97A3B4', 'line-width': fino(0.3, 1) } }, 'ruta-pasos')
      map.addLayer({ id: 'plano-trazos', type: 'line', source: 'trazos', minzoom: 18, paint: { 'line-color': '#A3AEBD', 'line-width': fino(0.3, 0.9) } }, 'ruta-pasos')
      map.addLayer({ id: 'plano-arcos', type: 'line', source: 'arcos', minzoom: 17.5, paint: { 'line-color': '#4B5563', 'line-width': fino(0.4, 1.2) } }, 'ruta-pasos')
      map.addLayer({ id: 'plano-ventanas', type: 'fill', source: 'ventanas', paint: { 'fill-color': '#A9C4DA' } }, 'ruta-pasos')
      map.addLayer({ id: 'plano-muros', type: 'fill', source: 'muros', paint: { 'fill-color': '#1F2630' } }, 'ruta-pasos')
      aplicarModo(map, cb.current.plano)
      // la flecha del caminante va encima de todo: siempre se ve hacia dónde avanza
      for (const id of ['caminante-halo', 'caminante-dir']) map.moveLayer(id)
      // trazo del administrador mientras dibuja un paso (abrir, cerrar o línea de recorrido)
      map.addLayer({ id: 'trazo-linea', type: 'line', source: 'trazo', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: {
        'line-color': ['match', ['get', 'tipo'], 'cerrar', '#C0392B', 'abrir', '#2E9D5B', '#1B95BD'], 'line-width': 4, 'line-dasharray': [2, 1] } })
      map.addLayer({ id: 'trazo-puntos', type: 'circle', source: 'trazo', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-width': 2, 'circle-stroke-color': '#1E2A4A' } })
      if (fuente) {
        // el nombre va sobre el techo del bloque (0,9 m): con el mapa inclinado, el techo se ve más arriba que el piso,
        // así que los rótulos de los bloques se suben en pantalla (ver alzarSobreTechos); los de pasillos quedan en el piso
        const rot = (id, techo) => ({ id, type: 'symbol', source: 'rotulos', minzoom: 16.8, filter: ['all', ['==', ['get', 'techo'], techo], ['any', ['==', ['get', 'personal'], 0], ['>=', ['zoom'], 19.6]], ['any', ['>=', ['get', 'area'], 60], ['>=', ['zoom'], ['case', ['>=', ['get', 'area'], 15], 17.8, 18.8]]]], layout: {
          'text-field': ['get', 'nombre'], 'text-font': fuente,
          'text-size': ['interpolate', ['linear'], ['zoom'], 17, ['case', ['>=', ['get', 'area'], 150], 12, 10], 20, ['case', ['>=', ['get', 'area'], 60], 16, 12.5]],
          'text-max-width': 7, 'text-line-height': 1.1, 'symbol-sort-key': ['get', 'orden'], 'text-padding': 2,
          'text-rotation-alignment': 'viewport', 'text-letter-spacing': 0.01,
          'text-anchor': ['case', ['==', ['get', 'pin'], 1], 'top', 'center'], 'text-offset': ['case', ['==', ['get', 'pin'], 1], ['literal', [0, 1.1]], ['literal', [0, 0]]],
        }, paint: { 'text-color': ROTULO_2D.color, 'text-halo-color': ROTULO_2D.halo, 'text-halo-width': ROTULO_2D.ancho,
          'text-translate-anchor': 'viewport' } })
        map.addLayer(rot('rotulos', 0))
        map.addLayer(rot('rotulos-techo', 1))
        alzarSobreTechos(map, marcas.current)
        map.on('move', () => alzarSobreTechos(map, marcaPin.current ? [...marcas.current, marcaPin.current] : marcas.current))
      }
      // modo ligero: íconos de lugares dentro del mapa (ver imagenesPines); los de los bloques van sobre su techo
      if (LIGERO) {
        map.addSource('pines', { type: 'geojson', data: vacio })
        const pin = (id, techo) => ({ id, type: 'symbol', source: 'pines', filter: ['all', ['==', ['get', 'techo'], techo], ['any', ['==', ['get', 'entrada'], 1], ['>=', ['zoom'], 17.6]]], layout: {
          'icon-image': ['get', 'img'], 'icon-size': ['step', ['zoom'], 0.7, 18.6, 1], 'icon-allow-overlap': true, 'icon-ignore-placement': true,
          ...(fuente ? { 'text-field': ['step', ['zoom'], '', 18.6, ['get', 'etiqueta']], 'text-font': fuente, 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 1.3], 'text-allow-overlap': true, 'text-ignore-placement': true } : {}),
        }, paint: { 'icon-opacity': ['case', ['==', ['get', 'privado'], 1], 0.5, 1], 'text-color': '#FFFFFF', 'text-halo-color': TINTA_RUTA, 'text-halo-width': 3, 'icon-translate-anchor': 'viewport' } })
        map.addLayer(pin('pines', 0))
        map.addLayer(pin('pines-techo', 1))
      }
      // interacción: resaltar al pasar el cursor y elegir con clic
      let hoverId = null
      // con el mapa inclinado, lo que se ve bajo el cursor es el techo del bloque (no su piso, que queda más abajo en
      // pantalla): primero se buscan los bloques en 3D (MapLibre los ordena por cercanía a la cámara) y, si no hay
      // ninguno, los pisos planos (pasillos y salas de espera)
      const ambienteEn = (punto) => {
        // en la vista Plano todo es plano: basta el piso del ambiente
        if (cb.current.plano) return map.queryRenderedFeatures(punto, { layers: ['ambientes'] })[0] || null
        const b = map.queryRenderedFeatures(punto, { layers: ['ambientes-3d'] })
        if (b.length) return b[0]
        return map.queryRenderedFeatures(punto, { layers: ['ambientes'], filter: ['==', ['get', 'alto'], 0] })[0] || null
      }
      const soltar = () => {
        if (hoverId !== null) map.setFeatureState({ source: 'ambientes', id: hoverId }, { hover: false })
        hoverId = null
        map.getCanvas().style.cursor = cb.current.pick ? 'crosshair' : ''
        cb.current.onHover?.(null)
      }
      map.on('mousemove', (e) => {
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
        // ubicación libre (elegir el lugar del tótem): vale cualquier punto del plano, no solo un lugar con nombre
        if (cb.current.libre) { const [x, y] = dePlano(e.lngLat.lng, e.lngLat.lat); cb.current.onLibre?.(x, y); return }
        // modo ligero: un ícono de lugar bajo el dedo gana al cuarto donde está
        const p = LIGERO && map.queryRenderedFeatures(e.point, { layers: ['pines', 'pines-techo'] })[0]
        if (p) { cb.current.onElegir?.(p.properties.id, null); return }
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
    return () => { ro.disconnect(); cancelAnimationFrame(anim.current); map.remove(); mapa.current = null; dPintado.current = null }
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

  // ---------- íconos de lugares (baños, ascensores, farmacia, entradas…)
  useEffect(() => {
    const map = mapa.current
    if (!map || !listo || !map.getSource('ambientes')) return
    marcas.current.forEach((m) => m.remove())
    marcas.current = []
    if (LIGERO && map.getSource('pines')) {
      // modo ligero: íconos dentro del mapa (ver imagenesPines)
      const lista = lugaresIcono.map((l) => {
        const color = l.entrada ? TINTA_RUTA : (CATS[l.cat] || CATS.otro).acento
        return { ...l, color, img: `pin|${l.icono}|${color}|${l.entrada ? 1 : 0}` }
      })
      let vivo = true
      imagenesPines(map, lista, () => vivo).then(() => {
        if (!vivo || !map.getSource('pines')) return
        map.getSource('pines').setData(FC(lista.map((l) => ({ type: 'Feature', properties: {
          id: l.id, img: l.img, entrada: l.entrada ? 1 : 0, privado: l.privado ? 1 : 0, etiqueta: l.entrada ? (l.etiqueta || l.nombre) : '',
          techo: !l.entrada && !['circulacion', 'espera'].includes(l.cat) ? 1 : 0,
        }, geometry: { type: 'Point', coordinates: aLonLat(l.x, l.y) } }))))
        alzarSobreTechos(map, [], true)
      }).catch(() => { /* el mapa se eliminó mientras se preparaban los íconos */ })
      return () => { vivo = false }
    }
    for (const l of lugaresIcono) {
      const el = document.createElement('button')
      el.className = 'pb-pin' + (l.entrada ? ' entrada' : '') + (l.entrada && /^Acceso/.test(l.etiqueta || l.nombre) ? ' menor' : '') + (l.privado ? ' privado' : '')
      el.title = l.privado ? `${l.nombre} (privado${l.dentroDe ? ` de ${l.dentroDe}` : ''})` : l.nombre
      // disco blanco con el borde y el ícono del color de su categoría; las entradas, disco oscuro con el ícono en blanco
      const color = l.entrada ? TINTA_RUTA : (CATS[l.cat] || CATS.otro).acento
      el.style.setProperty('--pin', color)
      el.innerHTML = renderToStaticMarkup(<span className="pb-pin-c"><Icono nombre={l.icono} size={14} color={l.entrada ? '#fff' : color} grosor={2.2} /></span>)
        + (l.entrada ? `<span class="pb-pin-t">${l.etiqueta || l.nombre}</span>` : '')   // el nombre de los demás lo pone la capa de rótulos, debajo del ícono
      el.addEventListener('click', (ev) => { ev.stopPropagation(); cb.current.onElegir?.(l.id, null) })
      const mk = new maplibregl.Marker({ element: el }).setLngLat(aLonLat(l.x, l.y)).addTo(map)
      mk._sobreTecho = !l.entrada && !['circulacion', 'espera'].includes(l.cat)   // ícono de un bloque: va sobre su techo
      marcas.current.push(mk)
    }
    alzarSobreTechos(map, marcas.current, true)   // íconos nuevos: hay que subirlos aunque el mapa no haya cambiado
    const zoomClase = () => {
      ref.current?.classList.toggle('pb-cerca', map.getZoom() >= 18.6)
      ref.current?.classList.toggle('pb-medio', map.getZoom() >= 17.6)
    }
    zoomClase()
    map.on('zoom', zoomClase)
    return () => map.off('zoom', zoomClase)
  }, [listo, lugaresIcono])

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
    // dentro de un cuarto el pin va sobre su techo, como los íconos (en una entrada queda en el piso). El pin libre
    // queda en el piso: su punta marca el punto exacto (y al arrastrarlo no se corre)
    const amb = libre ? null : (d.ambientes || []).find((a) => a.id === (pin.amb !== undefined ? pin.amb : String(pin.id).split(':').pop()))
    mk._sobreTecho = !!amb?.pg?.length && !esPlano(amb)
    marcaPin.current = mk
    alzarSobreTechos(map, [mk], true)
    return () => { mk.remove(); if (marcaPin.current === mk) marcaPin.current = null }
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
    if (!ruta) { map.getSource('ruta').setData(vacio); map.getSource('ruta-hecha').setData(vacio); return }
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
    const ini = document.createElement('div')
    ini.className = 'marca-origen'
    ini.innerHTML = '<i></i><b></b>'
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
      fin.innerHTML = `<svg width="30" height="40" viewBox="0 0 30 40"><path d="M15 39C15 39 28 23.5 28 14A13 13 0 0 0 2 14C2 23.5 15 39 15 39Z" fill="${AZUL}" stroke="#fff" stroke-width="2"/><circle cx="15" cy="14" r="5.2" fill="#fff"/></svg>`
    }
    marcasRuta.current.push(new maplibregl.Marker({ element: ini }).setLngLat(coords[0]).addTo(map))
    marcasRuta.current.push(new maplibregl.Marker({ element: fin, anchor: sigue ? 'left' : 'bottom', offset: sigue ? [-14, 0] : [0, 0] }).setLngLat(coords[coords.length - 1]).addTo(map))
    encuadrar(ruta.pts)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo, ruta, sigue?.texto])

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
    // el recorrido sigue donde iba (al volver del 3D o si la ruta se recalcula mientras se camina)
    const s0 = Math.max(0, Math.min(L, cb.current.desde?.() ?? 0))
    const fuente = map.getSource('caminante')
    // figura del caminante en el plano: halo, flecha hacia donde camina, cuerpo y cabeza (polígonos en metros)
    // tamaño: de cerca, el de una persona (1,8 m); de lejos crece para que siempre se vea (unos 14 px de ancho) y
    // asoma por encima de los bloques (0,9 m), como un alfiler, pero siempre con los pies en el piso
    const escala = () => {
      const mpp = (40075016.686 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom())
      return Math.min(3, Math.max(1, (7 * mpp) / 0.26))
    }
    // modo ligero (tótem): la flecha es un ícono que solo se mueve y gira en pantalla; dibujarla en el mapa obligaba a
    // recalcular sus datos en cada cuadro
    let flechaLigera = null
    if (LIGERO) {
      const el = document.createElement('div')
      el.className = 'pb-flecha-ligera'
      el.innerHTML = '<svg width="38" height="38" viewBox="-19 -19 38 38"><circle r="17" fill="#2F5BEA" fill-opacity=".22" stroke="#2F5BEA" stroke-opacity=".6" stroke-width="1.5"/><path d="M0 -13 L9 9 L0 4 L-9 9 Z" fill="#2F5BEA" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>'
      flechaLigera = new maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat(aLonLat(P[0][0], P[0][1])).addTo(map)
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
    const p0 = en(s0)
    dibujar(p0)
    andado.current = s0
    // al empezar, la cámara se acerca al personaje en 0,6 s (calculado cuadro a cuadro: no depende de que el equipo
    // dibuje rápido); al continuar (venía del 3D), solo se centra y respeta el giro y la inclinación elegidos
    const espera = s0 > 0 || REDUCIR ? 0 : 600
    const z0 = map.getZoom(), i0 = map.getPitch(), c0 = map.getCenter(), b0 = map.getBearing()
    const zoomMeta = Math.max(z0, 20.2), inclMeta = cb.current.plano ? 0 : Math.max(i0, 50)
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
      if (t0 === null) t0 = now + espera
      // modo ligero: 30 cuadros por segundo bastan para seguir la ruta
      if (LIGERO && now - ultCuadro < 33) { animCam.current = requestAnimationFrame(paso); return }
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
      const q = en(sAct)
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
    return () => {
      cancelAnimationFrame(animCam.current); fuente.setData(vacio); andado.current = null
      refrescarRuta.current?.()   // sin recorrido, la ruta vuelve a verse entera en azul
      flechaLigera?.remove()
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

  // ---------- resaltar desde la lista (hover externo)
  useEffect(() => {
    const map = mapa.current
    if (!map || !listo || !map.getSource('ambientes')) return
    for (const a of d.ambientes) map.setFeatureState({ source: 'ambientes', id: Number(a.id.slice(1)) }, { hover: hover === a.id })
  }, [hover, listo, d])

  return <div ref={ref} className="pb-mapa" aria-label="Mapa de la planta baja del Hospital SOLCA" />
})
