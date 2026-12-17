// Los botones y paneles que flotan sobre el mapa 2D (2D / Plano, zoom, piso, ajustes, búsqueda, ruta, editor…) tapan
// parte del mapa. maplibre no lo sabe y ponía nombres e íconos debajo de ellos, que quedaban cortados. Aquí se miden
// esos controles y se le enseña al índice de choques de maplibre (el que decide qué nombre cabe y cuál se deja) que
// esas zonas están ocupadas: el nombre que caería debajo se deja, como el que choca con otro, y su vecino toma el sitio.
// No cambia la cámara ni los datos; solo dónde caben los nombres.

// px de aire alrededor de cada control
export const MARGEN_ZONA = 6
// maplibre cuenta su índice desde 100 px antes del borde de la pantalla (viewportPadding)
const BORDE = 100

/** ¿El rectángulo [x0, y0, x1, y1] toca alguna zona? */
export const tocaZona = (zonas, x0, y0, x1, y1) => zonas.some((z) => x0 < z[2] && x1 > z[0] && y0 < z[3] && y1 > z[1])

/**
 * Zonas ocupadas, en px relativos al mapa, con su margen. Solo cuenta lo que cae sobre el mapa. Lo que lo cubre entero
 * (el buscador, un aviso a pantalla completa) no cuenta: debajo no se ve nada y al cerrarlo los nombres no se reacomodan.
 * @param mapa { left, top, width, height }  @param cajas [{ left, top, right, bottom }] de los controles (pantalla)
 */
export function zonasDe(mapa, cajas, margen = MARGEN_ZONA) {
  const zonas = []
  for (const c of cajas) {
    const x0 = Math.max(0, c.left - mapa.left), y0 = Math.max(0, c.top - mapa.top)
    const x1 = Math.min(mapa.width, c.right - mapa.left), y1 = Math.min(mapa.height, c.bottom - mapa.top)
    if (x1 - x0 < 1 || y1 - y0 < 1) continue
    if (x1 - x0 >= mapa.width * 0.9 && y1 - y0 >= mapa.height * 0.9) continue
    zonas.push([x0 - margen, y0 - margen, x1 + margen, y1 + margen].map(Math.round))
  }
  return zonas
}

// controles de la página que van encima del mapa: los hermanos del mapa; las columnas (.pb-col, .pb-der) son solo
// contenedores transparentes y cuentan sus hijos. Además, la atribución de maplibre (abajo a la derecha)
const COLUMNAS = '.pb-col, .pb-der'
function controles(contenedor) {
  const raiz = contenedor.parentElement
  if (!raiz) return []
  const lista = []
  for (const e of raiz.children) {
    if (e === contenedor || e.contains(contenedor)) continue
    if (e.matches(COLUMNAS)) lista.push(...e.children); else lista.push(e)
  }
  lista.push(...contenedor.querySelectorAll('.maplibregl-ctrl'))
  return lista
}
const seVe = (e) => {
  if (!e.getClientRects().length) return false
  const s = getComputedStyle(e)
  return s.visibility !== 'hidden' && Number(s.opacity) > 0.05
}

/** Zonas ocupadas sobre el mapa que está en `contenedor` (px relativos a él). */
export function medirZonas(contenedor) {
  const m = contenedor.getBoundingClientRect()
  return zonasDe(m, controles(contenedor).filter(seVe).map((e) => e.getBoundingClientRect()))
}

// mapas activos con su medida de zonas (normalmente uno: el 2D se recrea al cambiar de piso)
const activos = new Set()
let ensenado = false
// a cada colocación de nombres maplibre crea un índice nuevo: las zonas se miden una vez por índice (unas 4 veces por
// segundo como mucho mientras el mapa se mueve; quieto, ninguna)
const zonasIndice = new WeakMap()

function ensenar(proto) {
  if (ensenado || typeof proto?.placeCollisionBox !== 'function') return
  ensenado = true
  const original = proto.placeCollisionBox
  proto.placeCollisionBox = function (caja, solape, ...resto) {
    const r = original.call(this, caja, solape, ...resto)
    // los que se dibujan aunque choquen (marcas reservadas de la ruta) no se tocan
    if (!r.placeable || solape === 'always') return r
    let zonas = zonasIndice.get(this)
    if (!zonas) {
      const t = this.transform
      const a = [...activos].find((x) => x.map.transform?.width === t.width && x.map.transform?.height === t.height)
      zonas = a ? a.medir() : []
      zonasIndice.set(this, zonas)
    }
    const [x0, y0, x1, y1] = r.box
    return zonas.length && tocaZona(zonas, x0 - BORDE, y0 - BORDE, x1 - BORDE, y1 - BORDE) ? { ...r, placeable: false } : r
  }
}

/**
 * Hace que los nombres e íconos del mapa no caigan bajo los controles que flotan encima. Si un panel se abre, se
 * cierra o cambia de tamaño, los nombres se reacomodan aunque el mapa esté quieto. Devuelve la función que lo quita.
 */
export function respetarControles(map, contenedor) {
  const yo = { map, medir: () => medirZonas(contenedor) }
  activos.add(yo)
  // el índice de choques existe recién tras la primera colocación de nombres
  const instalar = () => {
    const indice = map.style?.placement?.collisionIndex
    if (!indice) return
    map.off('render', instalar)
    ensenar(Object.getPrototypeOf(indice))
    repintar()
  }
  map.on('render', instalar)
  // maplibre no vuelve a colocar los nombres antes de que termine su fundido (250 ms): se pide un cuadro ahora y otro
  // después, para que el cambio se vea aunque nadie toque el mapa
  let firma = '', t1 = 0, t2 = 0
  function repintar() {
    clearTimeout(t2)
    map.triggerRepaint()
    t2 = setTimeout(() => map.triggerRepaint(), 320)
  }
  const revisar = () => {
    clearTimeout(t1)
    t1 = setTimeout(() => {
      const f = JSON.stringify(medirZonas(contenedor))
      if (f !== firma) { firma = f; repintar() }
    }, 60)
  }
  const raiz = contenedor.parentElement || contenedor
  // controles que aparecen, se van o cambian de clase (la barra que se oculta, el panel que se pliega)
  const mo = new MutationObserver((cambios) => { if (cambios.some((c) => !contenedor.contains(c.target) || c.target === contenedor)) revisar() })
  mo.observe(raiz, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'open', 'hidden'] })
  raiz.addEventListener('transitionend', revisar)
  raiz.addEventListener('animationend', revisar)
  window.addEventListener('resize', revisar)
  return () => {
    activos.delete(yo)
    map.off('render', instalar)
    mo.disconnect()
    raiz.removeEventListener('transitionend', revisar)
    raiz.removeEventListener('animationend', revisar)
    window.removeEventListener('resize', revisar)
    clearTimeout(t1); clearTimeout(t2)
  }
}
