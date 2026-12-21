// Modo de inserción, modo «elegir» (OM3 fija la ubicación de un tótem tocando el mapa) y modo «ver» (vista previa
// de solo lectura con el pin del tótem).
// Sin JSX ni React: lo usan App.jsx y las pruebas (node --test).

const URL_OK = (u) => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x : null } catch { return null } }

/**
 * Lee de la consulta de la página el modo de inserción y la ventana padre de OM3.
 * - modo=totem | guia | admin: insertado en OM3 (sin administración propia ni enlaces que saquen del mapa)
 * - modo=admin&padre=<origen de OM3>: editor del mapa dentro de OM3 (modoAdmin)
 * - modo=admin&padre=…&elegir=1: elegir un lugar para el tótem (elegir); no abre el editor
 * - modo=admin&ver=1: vista previa de solo lectura (ver): el mapa centrado en el pin, sin paneles; con padre acepta
 *   mapa-marcar. Si vienen ver=1 y elegir=1, gana ver
 * - marcar=<id> (solo con elegir o ver): lugar marcado con el pin al abrir (mismo formato que ?origen=)
 * - modo=admin&padre=…&fijo=1 (solo con modoAdmin): editor fijo; la página de OM3 existe solo para editar, así que el
 *   editor no se puede cerrar (sin «Cerrar edición» ni «Salir de administración»)
 * - modo=totem&padre=…: tótem con el mapa siempre cargado (padreTotem)
 * @param {string|URLSearchParams} busqueda
 */
export function leerModo(busqueda = '') {
  const p = busqueda instanceof URLSearchParams ? busqueda : new URLSearchParams(busqueda)
  const modo = p.get('modo')
  const insertado = ['totem', 'guia', 'admin'].includes(modo) ? modo : null
  const padreDe = (m) => (insertado === m ? URL_OK(p.get('padre') || '')?.origin || null : null)
  const padre = padreDe('admin')
  const ver = insertado === 'admin' && p.get('ver') === '1'
  const elegir = !ver && !!padre && p.get('elegir') === '1'
  const marcar = ver || elegir ? idValido(p.get('marcar')) : null
  const modoAdmin = !!padre && !elegir && !ver
  const fijo = modoAdmin && p.get('fijo') === '1'
  return { insertado, padre, modoAdmin, fijo, elegir, ver, marcar, padreTotem: padreDe('totem') }
}

/** id de lugar aceptable en ?marcar= o en mapa-marcar (a12, P1:a12, entrada-puerta-1, SB:L-x1); si no, null. */
// (o un punto libre del plano: PB@12.35,-4.1, ver coordDe)
export const idValido = (id) => (typeof id === 'string' && (/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,79}$/.test(id) || !!coordDe(id)) ? id : null)

/**
 * Pin del lugar marcado: { id, piso, x, y, texto }. Las entradas y los puntos van en su sitio; un ambiente, en el
 * centro de su rótulo (lbl), que cae dentro del cuarto (su punto de destino suele estar en la puerta).
 * @param {{ id: string, piso: string, x: number, y: number, lbl?: number[], entrada?: boolean }|null} lugar
 * @param {string} [texto]
 */
export function pinDe(lugar, texto = 'Tótem') {
  if (!lugar || !Number.isFinite(lugar.x) || !Number.isFinite(lugar.y)) return null
  const enRotulo = !lugar.entrada && Array.isArray(lugar.lbl) && Number.isFinite(lugar.lbl[0]) && Number.isFinite(lugar.lbl[1])
  const [x, y] = enRotulo ? lugar.lbl : [lugar.x, lugar.y]
  // un punto libre lleva aparte el ambiente donde cae (amb); en los demás es el del id
  return { id: lugar.id, piso: lugar.piso, x, y, texto, ...(lugar.libre ? { amb: lugar.ambiente || null } : {}) }
}

// id de un lugar en todo el edificio: los de la planta baja quedan igual (a47, entrada-puerta-1: los usa OM3);
// los de otros pisos llevan el piso adelante (P1:a12). Es el mismo id que acepta ?origen= y el mensaje mapa-ir.
export const idGlobal = (piso, id) => (piso === 'PB' ? id : `${piso}:${id}`)

// ids viejos que, como destino, ahora son otro lugar. El hall de la Puerta 1 (a5) se llamaba «Hall Puerta 1 ·
// Información» y los enlaces, QR y destinos del tótem que mandan ahí buscan Información: van al escritorio
// (L-pb-informacion), si la configuración lo trae. Como origen (?origen=a5, el tótem en el hall) a5 sigue siendo el hall.
// Emergencias (a291) es el mueble en U del escritorio: no tiene punto de llegada (no se pisa) y la ruta no se trazaba;
// el destino es el punto frente al escritorio (L-pb-emergencias).
// En OM3 esos lugares los crea el administrador («Lugares nuevos») y el id sale solo (L-<fecha>): si no está el id
// exacto, vale el lugar nuevo del mismo piso con el mismo nombre (sin tildes ni mayúsculas); con varios, el más
// cercano al ambiente original.
export const ALIAS_DESTINO = {
  a5: { id: 'L-pb-informacion', nombre: 'Información', piso: 'PB' },
  a291: { id: 'L-pb-emergencias', nombre: 'Emergencias', piso: 'PB' },
}

// nombre para comparar: sin tildes, en minúsculas, sin espacios de más
const nombreComparable = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

// lugar nuevo (id L-…, como los crea el editor) del piso del alias con su mismo nombre; con varios, el más cercano a
// ref (el punto del ambiente original), o el primero si no se sabe dónde queda
function lugarDeAlias(porId, alias, ref) {
  const nombre = nombreComparable(alias.nombre)
  const cands = Object.values(porId).filter((l) => l && (l.piso || pisoDeId(l.id)) === alias.piso
    && /^L-/.test(l.local ?? String(l.id).replace(/^[A-Z0-9]{1,3}:/, '')) && nombreComparable(l.nombre) === nombre)
  if (cands.length < 2 || !ref) return cands[0] || null
  const dist = (l) => (Number.isFinite(l.x) && Number.isFinite(l.y) ? Math.hypot(l.x - ref[0], l.y - ref[1]) : Infinity)
  return cands.reduce((m, l) => (dist(l) < dist(m) ? l : m))
}

/**
 * Lugar de un id pedido como destino (?destino=, ?destinos=, mapa-ir): «PB:a12» vale como «a12» y los ids de
 * ALIAS_DESTINO van a su lugar nuevo cuando existe (por id, o por nombre en el mismo piso). null si no hay lugar con
 * ese id.
 * @param {Record<string, object>} porId lugares por id global
 * @param {string} id
 * @param {Record<string, object>} [extra] otros lugares por id global (origenesSinDestino): dan el punto del ambiente
 *   original cuando no es destino (a291), para elegir el más cercano entre varios con el mismo nombre
 */
export function lugarDestino(porId, id, extra = {}) {
  if (typeof id !== 'string' || !id) return null
  const k = id.replace(/^PB:/, '')
  const alias = ALIAS_DESTINO[k]
  if (alias) {
    const orig = porId[k] || extra?.[k]
    const ref = Array.isArray(orig?.lbl) ? orig.lbl : orig && Number.isFinite(orig.x) ? [orig.x, orig.y] : null
    const l = porId[alias.id] || lugarDeAlias(porId, alias, ref)
    if (l) return l
  }
  return porId[id] || porId[k] || null
}

/**
 * Ambientes con nombre que no son destino (salas de espera, pasillos u oficinas sin punto de llegada) pero sí pueden
 * ser el lugar de un tótem. OM3 deja elegirlos como ubicación; sin esta lista, el mapa no los encontraba y la ruta
 * salía de la Puerta 1. Parten desde el centro de su rótulo (lbl), que cae dentro del ambiente.
 * Devuelve un objeto { idGlobal: lugar } con la misma forma que los lugares de la guía.
 * @param {{ piso?: { id?: string, corto?: string, nombre?: string }, ambientes?: object[] }} d datos de un piso
 */
export function origenesSinDestino(d) {
  const piso = d?.piso?.id || 'PB'
  const salida = {}
  for (const a of d?.ambientes || []) {
    if (!a || !a.nombre || a.dest || a.personal) continue
    if (!Array.isArray(a.lbl) || !Number.isFinite(a.lbl[0]) || !Number.isFinite(a.lbl[1])) continue
    const id = idGlobal(piso, a.id)
    salida[id] = {
      id, local: a.id, nombre: a.nombre, cat: a.cat, area: a.area, x: a.lbl[0], y: a.lbl[1], lbl: a.lbl,
      piso, pisoCorto: d.piso?.corto || piso, pisoNombre: d.piso?.nombre || piso, soloOrigen: true,
    }
  }
  return salida
}

/** Piso del id de un lugar: «P1:a12» → P1, «P1@3,4» → P1; sin prefijo, PB. */
export const pisoDeId = (id) => String(id || '').match(/^([A-Z0-9]{1,3})[:@]/)?.[1] || 'PB'

/**
 * Número de piso como lo usa OM3: SB -1, PB 0, P1 1, P2 2…; si el id no sigue esa forma, el nivel del edificio.
 * @param {string} pisoId
 * @param {number} [nivel] nivel del piso en edificio.json (respaldo)
 */
export function numeroPiso(pisoId, nivel) {
  if (pisoId === 'SB') return -1
  if (pisoId === 'PB') return 0
  const m = String(pisoId || '').match(/^P(\d+)$/)
  if (m) return Number(m[1])
  return Number.isFinite(nivel) ? nivel : 0
}

/**
 * Mensaje que el mapa manda a OM3 al elegir un lugar: { tipo: 'mapa-elegido', id, nombre, piso }.
 * `id` sirve tal cual como origen (?origen= o mapa-ir); `piso` es un número (ver numeroPiso).
 * @param {{ id?: string, local: string, piso: string, nombre: string, etiqueta?: string }} lugar (de armarLugares)
 * @param {number} [nivel]
 */
export function mensajeElegido(lugar, nivel) {
  // un punto libre va con su id de coordenadas («PB@12.35,-4.1»), x e y en metros del piso y el id del piso
  if (lugar.libre) return { tipo: 'mapa-elegido', id: lugar.id, nombre: lugar.nombre, piso: numeroPiso(lugar.piso, nivel), x: lugar.x, y: lugar.y, pisoId: lugar.piso, libre: true, ...(lugar.ajustado ? { ajustado: true } : {}) }
  // las entradas llevan su piso en el nombre de la guía («Acceso 2 (PB)»): a OM3 va el nombre sin él (etiqueta)
  return { tipo: 'mapa-elegido', id: idGlobal(lugar.piso, lugar.local ?? lugar.id), nombre: lugar.etiqueta || lugar.nombre, piso: numeroPiso(lugar.piso, nivel) }
}

/**
 * Mensaje que el mapa manda al tótem de OM3 cuando traza la ruta pedida con mapa-ir (con varios destinos, al más
 * cercano): { tipo: 'mapa-destino', id, nombre, piso }. `id` es el que OM3 mandó, tal cual, para que lo encuentre
 * entre sus destinos; sin él, el id global del lugar. `piso` es un número (ver numeroPiso).
 * @param {string | null} id
 * @param {{ id?: string, local: string, piso: string, nombre: string, etiqueta?: string }} lugar (de armarLugares)
 * @param {number} [nivel]
 */
export function mensajeDestino(id, lugar, nivel) {
  return { ...mensajeElegido(lugar, nivel), tipo: 'mapa-destino', ...(id ? { id } : {}) }
}

/** Cada cuánto, como mucho, el mapa del tótem avisa a OM3 que el paciente lo está usando. */
export const AVISO_ACTIVIDAD_MS = 5000

/**
 * Aviso de uso para el tótem de OM3: { tipo: 'mapa-actividad' }. Los toques dentro del mapa (un iframe) no le llegan
 * a OM3, que contaba al paciente como ausente aunque estuviera usando el mapa: a los dos minutos salía «¿Sigue ahí?»
 * y la sesión se cerraba con el mapa en pantalla. Devuelve la función que se llama con cada toque, tecla o paso del
 * recorrido; manda como mucho un aviso cada `cada` ms. Con `activo()` en falso (OM3 escondió el mapa, ver
 * pausaTotem) no manda nada.
 * @param {(mensaje: { tipo: 'mapa-actividad' }) => void} enviar
 * @param {{ cada?: number, ahora?: () => number, activo?: () => boolean }} [opciones]
 */
export function avisadorActividad(enviar, { cada = AVISO_ACTIVIDAD_MS, ahora = Date.now, activo = () => true } = {}) {
  let ultimo = -Infinity
  return () => {
    if (!activo()) return
    const t = ahora()
    if (t - ultimo < cada) return
    ultimo = t
    enviar({ tipo: 'mapa-actividad' })
  }
}

/**
 * Mensajes del tótem de OM3 que esconden o vuelven a mostrar el mapa (OM3 no lo descarga: solo lo oculta).
 * Devuelve true con { tipo: 'mapa-pausa' } (el mapa duerme: recorrido en pausa, sin animaciones ni avisos de
 * actividad), false con { tipo: 'mapa-seguir' } (vuelve a estar activo) y null con cualquier otro mensaje.
 */
export function pausaTotem(mensaje) {
  if (!mensaje || typeof mensaje !== 'object') return null
  return mensaje.tipo === 'mapa-pausa' ? true : mensaje.tipo === 'mapa-seguir' ? false : null
}

// ---------- ubicación libre (como en Google Maps): un punto cualquiera del plano, no solo un lugar con nombre
// El id lleva el piso y las coordenadas en metros del piso: «PB@12.35,-4.1», «P1@3,20.5». Sirve igual que el id de un
// lugar en ?origen=, ?marcar=, mapa-ir y mapa-marcar; la ruta sale de la celda libre más cercana al punto.
const RE_COORD = /^([A-Z0-9]{1,3})@(-?\d{1,4}(?:\.\d{1,3})?),(-?\d{1,4}(?:\.\d{1,3})?)$/

/** «PB@12.35,-4.1» → { piso: 'PB', x: 12.35, y: -4.1 }; si no es una coordenada, null. */
export function coordDe(id) {
  const m = typeof id === 'string' ? id.match(RE_COORD) : null
  return m ? { piso: m[1], x: Number(m[2]), y: Number(m[3]) } : null
}

/** id de un punto libre: el piso y las coordenadas redondeadas al centímetro («PB@12.35,-4.1»). */
export function idCoord(piso, x, y) {
  const r = (v) => String(Math.round(v * 100) / 100)
  return `${piso}@${r(x)},${r(y)}`
}

// a menos de esto (en metros) de un lugar con nombre, el punto se nombra «Junto a» ese lugar aunque caiga en un hall
const JUNTO = 3

/**
 * Lugar de un punto libre del plano, con la forma de los lugares de la guía (sirve de origen y de lugar marcado).
 * - local: el ambiente donde cae el punto, si se sale de él caminando (la ruta sale por su puerta); si no, ''.
 * - nombre: «Junto a <lugar>» (el lugar con nombre más cercano) o «En <ambiente>» si cae dentro de uno con nombre y
 *   no hay un lugar a menos de 3 m.
 * @param {object} d datos del piso (nav, ambientes, piso)
 * @param {number} x
 * @param {number} y
 * @param {{ nombre: string, x: number, y: number, lbl?: number[], entrada?: boolean, local?: string, id?: string }[]} cercanos
 *   lugares con nombre del mismo piso
 */
export function lugarLibre(d, x, y, cercanos = []) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  // al centímetro, como el id: lo que se guarda en OM3 y lo que se dibuja es el mismo punto
  x = Math.round(x * 100) / 100; y = Math.round(y * 100) / 100
  const piso = d?.piso?.id || 'PB'
  const nav = d?.nav
  // sobre un muro o dentro de un bloque sin acceso (Tragaluz, columnas, ductos, áreas del personal): el punto se
  // acerca al piso libre y caminable más cercano conectado a la red de rutas. Así la ruta nunca sale atravesando un bloque
  let ajustado = false
  if (nav?.celdas && Number.isFinite(nav.res)) {
    const j = celdaDe(nav, x, y)
    if (j < 0 || !caminable(d, j)) {
      const k = caminableMasCercana(d, x, y)
      if (k >= 0) {
        x = Math.round((nav.x0 + (k % nav.w) * nav.res) * 100) / 100
        y = Math.round((nav.y0 + Math.floor(k / nav.w) * nav.res) * 100) / 100
        ajustado = true
      }
    }
  }
  let amb = null
  if (nav?.cuarto && Number.isFinite(nav.res)) {
    const j = celdaDe(nav, x, y)
    const q = j >= 0 ? nav.cuarto[j] : 0
    if (q) amb = d.ambientes?.[q - 1] || null
  }
  const q = amb ? nav.indice?.[amb.id] : 0
  const local = amb && q && !amb.personal && (!nav.alcanzable || nav.alcanzable.has(q)) ? amb.id : ''
  // el lugar con nombre más cercano (las entradas en su punto; los ambientes en su rótulo)
  let ref = null, dRef = Infinity
  for (const l of cercanos) {
    if (!l?.nombre) continue
    const [lx, ly] = !l.entrada && Array.isArray(l.lbl) ? l.lbl : [l.x, l.y]
    const dd = Math.hypot(lx - x, ly - y)
    if (dd < dRef) { dRef = dd; ref = l }
  }
  const dentro = amb && amb.nombre && !amb.personal ? amb.nombre : null
  // (las entradas llevan el piso en su nombre de la guía: va su etiqueta, sin él)
  const nombre = ref && (dRef <= JUNTO || !dentro) ? `Junto a ${ref.etiqueta || ref.nombre}` : dentro ? `En ${dentro}` : 'Punto del plano'
  return {
    id: idCoord(piso, x, y), local, nombre, etiqueta: nombre, x, y, lbl: [x, y], piso,
    pisoCorto: d?.piso?.corto || piso, pisoNombre: d?.piso?.nombre || piso, libre: true, ambiente: amb?.id || null,
    cerca: ref ? (ref.local ?? ref.id) : null, ajustado,
  }
}

// celda de la rejilla de un punto (índice) o -1 si cae fuera
function celdaDe(nav, x, y) {
  const cx = Math.round((x - nav.x0) / nav.res), cy = Math.round((y - nav.y0) / nav.res)
  return cx >= 0 && cy >= 0 && cx < nav.w && cy < nav.h ? cy * nav.w + cx : -1
}

/**
 * ¿Se puede estar en esta celda y salir caminando por la red de rutas? Piso libre de la franja de paso del público, o el
 * interior de un ambiente que da a ella y no es del personal (la ruta sale por su puerta). Un muro, un bloque cerrado
 * (Tragaluz, columnas, ductos) o un área del personal, no.
 */
export function caminable(d, j) {
  const nav = d.nav
  if (!nav.celdas[j]) return false
  if (nav.banda?.[j] === 1) return true
  const q = nav.cuarto?.[j]
  const a = q ? d.ambientes?.[q - 1] : null
  return !!a && !a.personal && (!nav.alcanzable || nav.alcanzable.has(q))
}

/**
 * Celda de la franja de paso más cercana a un punto (en línea recta: el punto puede estar dentro de un bloque cerrado),
 * con al menos 40 cm hasta el muro si la hay a menos de 1 m más; -1 si no hay ninguna a menos de 40 m.
 */
export function caminableMasCercana(d, x, y) {
  const nav = d.nav
  const { w, h, res } = nav
  const fx = (x - nav.x0) / res, fy = (y - nav.y0) / res
  const cx = Math.round(fx), cy = Math.round(fy)
  const holgura = (j) => !nav.dMuro || nav.dMuro[j] >= 40
  let mejor = -1, dMejor = Infinity, mejorH = -1, dMejorH = Infinity
  const R = Math.ceil(40 / res)
  for (let r = 0; r <= R; r++) {
    // los anillos siguientes ya quedan más lejos que lo encontrado (con holgura, o sin ella si no hay a menos de 1 m)
    if ((r - 1) * res > Math.min(dMejorH, dMejor + 1)) break
    for (let ey = cy - r; ey <= cy + r; ey++) {
      if (ey < 0 || ey >= h) continue
      const borde = ey === cy - r || ey === cy + r
      for (let ex = cx - r; ex <= cx + r; ex += borde ? 1 : 2 * r || 1) {
        if (ex < 0 || ex >= w) continue
        const j = ey * w + ex
        if (nav.banda?.[j] !== 1 || !nav.celdas[j]) continue
        const dd = Math.hypot(ex - fx, ey - fy) * res
        if (dd < dMejor) { dMejor = dd; mejor = j }
        if (dd < dMejorH && holgura(j)) { dMejorH = dd; mejorH = j }
      }
    }
  }
  return mejorH >= 0 && dMejorH <= dMejor + 1 ? mejorH : mejor
}
