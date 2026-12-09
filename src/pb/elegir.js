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
  return { insertado, padre, modoAdmin: !!padre && !elegir && !ver, elegir, ver, marcar, padreTotem: padreDe('totem') }
}

/** id de lugar aceptable en ?marcar= o en mapa-marcar (a12, P1:a12, entrada-puerta-1, SB:L-x1); si no, null. */
export const idValido = (id) => (typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9:_.-]{0,79}$/.test(id) ? id : null)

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
  return { id: lugar.id, piso: lugar.piso, x, y, texto }
}

// id de un lugar en todo el edificio: los de la planta baja quedan igual (a47, entrada-puerta-1: los usa OM3);
// los de otros pisos llevan el piso adelante (P1:a12). Es el mismo id que acepta ?origen= y el mensaje mapa-ir.
export const idGlobal = (piso, id) => (piso === 'PB' ? id : `${piso}:${id}`)

// ids viejos que, como destino, ahora son otro lugar. El hall de la Puerta 1 (a5) se llamaba «Hall Puerta 1 ·
// Información» y los enlaces, QR y destinos del tótem que mandan ahí buscan Información: van al escritorio
// (L-pb-informacion), si la configuración lo trae. Como origen (?origen=a5, el tótem en el hall) a5 sigue siendo el hall.
export const ALIAS_DESTINO = { a5: 'L-pb-informacion' }

/**
 * Lugar de un id pedido como destino (?destino=, ?destinos=, mapa-ir): «PB:a12» vale como «a12» y los ids de
 * ALIAS_DESTINO van a su lugar nuevo cuando existe. null si no hay lugar con ese id.
 * @param {Record<string, object>} porId lugares por id global
 * @param {string} id
 */
export function lugarDestino(porId, id) {
  if (typeof id !== 'string' || !id) return null
  const k = id.replace(/^PB:/, '')
  const alias = ALIAS_DESTINO[k]
  return (alias && porId[alias]) || porId[id] || porId[k] || null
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

/** Piso del id de un lugar: «P1:a12» → P1; sin prefijo, PB. */
export const pisoDeId = (id) => String(id || '').match(/^([A-Z0-9]{1,3}):/)?.[1] || 'PB'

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
 * recorrido; manda como mucho un aviso cada `cada` ms.
 * @param {(mensaje: { tipo: 'mapa-actividad' }) => void} enviar
 * @param {{ cada?: number, ahora?: () => number }} [opciones]
 */
export function avisadorActividad(enviar, { cada = AVISO_ACTIVIDAD_MS, ahora = Date.now } = {}) {
  let ultimo = -Infinity
  return () => {
    const t = ahora()
    if (t - ultimo < cada) return
    ultimo = t
    enviar({ tipo: 'mapa-actividad' })
  }
}
