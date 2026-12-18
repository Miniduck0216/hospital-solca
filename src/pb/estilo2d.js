// Diseño del mapa 2D: qué se destaca, desde qué zoom se ve cada nombre, cómo se parte en dos líneas, qué íconos se
// juntan y los colores. Sin React ni maplibre: lo usan Mapa.jsx y las pruebas (tests/estilo2d.test.js).
// Los nombres, íconos y categorías salen siempre de los datos publicados; aquí solo se decide cómo se muestran.

// ---------- colores: una paleta corta, con un tono por tipo de lugar y todo lo interno en gris
export const FONDO_2D = {
  circulacion: '#FCFBF8', espera: '#E4F1E6', consulta: '#DCE7F8', administracion: '#FBE8CB', farmacia: '#E5DBF7',
  banos: '#D2EBF1', escaleras: '#CFD6E1', ascensores: '#CFD6E1', publico: '#EBEFF6', interno: '#E1E5EB',
}
// techo de los cuartos en relieve (bloques bajos): el mismo tono de FONDO_2D, un paso más intenso para que cada tipo
// de lugar se distinga también con el edificio entero a la vista. Pasillos y salas de espera no tienen bloque
export const BLOQUE_2D = {
  consulta: '#C6D8F6', administracion: '#F6DAAE', farmacia: '#D6C7F3', banos: '#BCE1EA', escaleras: '#C2CBD9',
  ascensores: '#C2CBD9', publico: '#D9E1EE', interno: '#DADEE5', espera: '#D3E8D7', circulacion: '#EEEDE8',
}
// muros en relieve: claros por encima (separan los techos de color) y su pie, una línea oscura, marca el contorno
export const MURO_TECHO_2D = '#FAFBFD'
export const MURO_2D = '#8792A5'
export const FACHADA_2D = '#4D5B73'
// tinta de los nombres (contraste de 4,5 o más sobre su fondo, ver la prueba)
export const TINTA_2D = {
  normal: '#22304D', circulacion: '#5E6B80', espera: '#2F6145', consulta: '#2C4C8A', administracion: '#7A4B0B',
  farmacia: '#553F8C', interno: '#576273',
}
// disco de los íconos (dibujo blanco encima)
export const DISCO_2D = {
  banos: '#1F7A93', farmacia: '#6E4FB0', administracion: '#B0620A', espera: '#3B7A57', consulta: '#3A62AE',
  escaleras: '#4B5A73', ascensores: '#4B5A73', apoyo: '#1C7F76', otro: '#4B5A73', circulacion: '#B0620A',
  entrada: '#14213D', acceso: '#78859A',
}
export const RUTA_2D = { linea: '#2355E6', borde: '#FFFFFF', pendiente: '#8FAEF5', destino: '#BCD0FF' }

/** Grupo de color de un ambiente. */
export function grupo2d(a) {
  if (a.cat === 'circulacion' || (!a.nombre && a.area >= 30 && a.cat !== 'apoyo')) return 'circulacion'
  if (['banos', 'escaleras', 'ascensores'].includes(a.cat)) return a.cat
  if (a.personal || !a.nombre) return 'interno'
  if (a.cat === 'apoyo') return a.icono ? 'publico' : 'interno'
  return FONDO_2D[a.cat] ? a.cat : 'publico'
}
export const tinta2d = (a) => (a.personal ? TINTA_2D.interno : esDestacado(a) && grupo2d(a) === 'circulacion' ? TINTA_2D.normal : TINTA_2D[grupo2d(a)] || TINTA_2D.normal)

// ---------- importancia
const sinTildes = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
// íconos publicados que marcan un destino de pacientes
const ICONOS_DESTINO = ['farmacia', 'caja', 'informacion', 'laboratorio', 'capilla']
// respaldo para los servicios que todavía no tienen ícono en OM3: se reconocen por su nombre publicado. Solo sube la
// prioridad de su rótulo; con un ícono puesto desde el editor ya no hace falta
const SERVICIOS = /^(emergencias?|imagen|imagenologia|laboratorio clinico|farmacia|informacion|cafeteria|admision)$/

/** ¿Es un destino principal para el paciente? (a: ambiente publicado; sin punto de llegada no es destino) */
export const esDestacado = (a) => !a.personal && !!a.nombre && !!a.dest
  && (a.cat === 'farmacia' || ICONOS_DESTINO.includes(a.icono) || SERVICIOS.test(sinTildes(a.nombre).trim()))

/** Zoom desde el que tiene sentido ver el nombre, según su importancia (repetido: cuántos se llaman igual en el piso). */
export function zoomBase(a, repetido = 1) {
  if (a.personal || (a.cat === 'apoyo' && !a.icono)) return 19.5
  if (esDestacado(a)) return 16.5
  if (a.cat === 'circulacion') return repetido >= 3 ? 19.5 : a.area >= 150 ? 17.5 : 18.5
  if (a.cat === 'espera') return a.area >= 60 ? 17.5 : 18.5
  if (a.cat === 'banos') return 19.5
  if (a.area >= 100) return 18
  return a.area >= 30 ? 18.5 : 19
}

// ---------- nombres
/**
 * Nombre como va en el mapa: sin la coletilla del piso (en el mapa ya se sabe en qué piso se está) y en dos líneas como
 * máximo, partido donde quedan más parejas. El «·» que cae en el corte no se dibuja. Nunca se recorta el texto.
 */
export function rotuloDe(nombre, piso = null) {
  let partes = String(nombre || '').split(' · ').map((s) => s.trim()).filter(Boolean)
  if (partes.length > 1 && piso) {
    const u = sinTildes(partes[partes.length - 1]), p = sinTildes(piso)
    if (u.length > 3 && (u === p || p.startsWith(`${u} `))) partes = partes.slice(0, -1)
  }
  const t = partes.join(' · ')
  if (t.length <= 13) return t
  let mejor = t, largo = t.length
  for (let i = t.indexOf(' '); i > 0; i = t.indexOf(' ', i + 1)) {
    const a = t.slice(0, i).replace(/\s*[·–-]$/, '').trim(), b = t.slice(i + 1).replace(/^[·–-]\s*/, '').trim()
    if (!a || !b) continue
    // preferir el corte en el «·» si no deja una línea mucho más larga
    const corte = /[·–-]$/.test(t.slice(0, i)) || /^[·–-]/.test(t.slice(i + 1))
    const l = Math.max(a.length, b.length) - (corte ? 3 : 0)
    if (l < largo) { largo = l; mejor = `${a}\n${b}` }
  }
  return mejor
}

const METROS_PX = 78271.517   // metros por pixel en el ecuador con zoom 0 (teselas de 512)
export const metrosPorPixel = (zoom, lat = 0) => (METROS_PX * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom

/** Ancho y alto libres del cuarto por el punto del rótulo (cuerdas horizontal y vertical), en metros. */
export function cuerdas(pg, [x, y]) {
  const cuerda = (i, j, p, q) => {
    const c = []
    for (const r of pg) for (let k = 1; k < r.length; k++) {
      const a = r[k - 1], b = r[k]
      if ((a[j] > q) !== (b[j] > q)) c.push(a[i] + ((b[i] - a[i]) * (q - a[j])) / (b[j] - a[j]))
    }
    const antes = c.filter((v) => v <= p), despues = c.filter((v) => v >= p)
    return antes.length && despues.length ? Math.min(...despues) - Math.max(...antes) : 0
  }
  return [cuerda(0, 1, x, y), cuerda(1, 0, y, x)]
}

export const ZOOM_MAX_ROTULO = 20.5
/** Zoom desde el que el texto cabe (más o menos) en su cuarto: así no invade a los vecinos. De medio en medio. */
export function zoomQueCabe(texto, [ancho, alto], px = 12, lat = 0) {
  if (!(ancho > 0) || !(alto > 0)) return 0
  const lineas = texto.split('\n')
  const w = Math.max(...lineas.map((l) => l.length)) * px * 0.56, h = lineas.length * px * 1.15
  const mpp = Math.min((ancho * 1.12) / w, (alto * 1.12) / h)
  const z = Math.log2((METROS_PX * Math.cos((lat * Math.PI) / 180)) / mpp)
  return Math.min(ZOOM_MAX_ROTULO, Math.ceil(z * 2) / 2)
}

/**
 * Rótulos de un piso: [{ a, texto, z, orden, tipo }]. z: zoom desde el que se ve (de medio en medio); orden: el menor
 * gana el sitio; tipo: 0 destacado, 1 normal, 2 secundario (pasillos y lo interno).
 * @param ambientes de datos.js  @param conIcono ids que ya llevan ícono (su nombre va con él)
 */
export function rotulosDe(ambientes, { piso = null, conIcono = new Set(), lat = 0, escala = 1 } = {}) {
  const veces = new Map()
  for (const a of ambientes) if (a.nombre) veces.set(a.nombre, (veces.get(a.nombre) || 0) + 1)
  const lista = ambientes.filter((a) => a.nombre && !conIcono.has(a.id) && (a.area >= 1.2 || a.nuevo) && Array.isArray(a.lbl)).map((a) => {
    const texto = rotuloDe(a.nombre, piso)
    const base = zoomBase(a, veces.get(a.nombre)), destacado = esDestacado(a)
    const cabe = a.pg?.length ? zoomQueCabe(texto, cuerdas(a.pg, a.lbl), (destacado ? 13 : 11.5) * escala, lat) : base
    // un destino principal se ve aunque no quepa del todo en su cuarto
    const z = destacado ? base : Math.max(base, cabe)
    const tipo = destacado ? 0 : a.personal || a.cat === 'circulacion' || grupo2d(a) === 'interno' ? 2 : 1
    return { a, texto, z, tipo, orden: tipo * 1e5 - Math.min(99999, a.area || 0) }
  })
  // las series (Hab. 101, Hab. 102…; Consultorio 1, 2…) aparecen todas al mismo tiempo, no una que otra suelta
  const series = new Map()
  for (const r of lista) if (r.tipo === 1 && /\d/.test(r.a.nombre)) {
    const k = sinTildes(r.a.nombre).replace(/[\d\s.]+/g, ' ').trim()
    series.set(k, [...(series.get(k) || []), r])
  }
  for (const rs of series.values()) if (rs.length >= 4) {
    const z = rs.map((r) => r.z).sort((a, b) => a - b)[rs.length >> 1]
    for (const r of rs) r.z = z
  }
  return lista
}

// ---------- íconos
/** Importancia de un ícono: 1 destinos y puertas principales, 2 ascensores y escaleras, 3 baños, 4 accesos secundarios. */
export function nivelIcono(l) {
  if (l.entrada) return /^acceso/i.test(l.etiqueta || l.nombre || '') ? 4 : 1
  if (l.cat === 'banos') return 3
  return l.cat === 'ascensores' || l.cat === 'escaleras' ? 2 : 1
}

// entre los de la misma importancia, quién gana el sitio cuando no caben todos
const ORDEN_ICONOS = ['farmacia', 'info', 'caja', 'salida', 'diagnostico', 'capilla', 'ascensor', 'escalera']
export function ordenIcono(l) {
  const k = ORDEN_ICONOS.indexOf(l.icono)
  return nivelIcono(l) * 100 + (/principal/i.test(l.nombre || '') ? 0 : k < 0 ? 50 : k + 1)
}

// tramos de zoom de los íconos y a cuántos metros se juntan los iguales en cada uno (cerca, ninguno)
export const TRAMOS_ICONOS = [{ desde: 15, hasta: 18, juntar: 15 }, { desde: 18, hasta: 19, juntar: 8 }, { desde: 19, hasta: 20, juntar: 3.6 }, { desde: 20, hasta: 24, juntar: 0 }]

/**
 * Junta los íconos iguales que están a menos de `metros`: queda el del lugar más centrado, con cuántos son (n) y sus
 * ids. Los baños privados no se juntan con los de pacientes.
 * @param lugares [{ id, x, y, icono, cat, nombre, entrada, privado }]
 */
export function juntarIconos(lugares, metros) {
  const grupos = []
  for (const l of lugares) {
    const k = l.entrada ? null : `${l.icono}|${l.cat}|${l.privado ? 1 : 0}`
    const g = k && metros > 0 ? grupos.find((q) => q.k === k && q.ls.some((o) => Math.hypot(o.x - l.x, o.y - l.y) <= metros)
      && Math.hypot(q.ls[0].x - l.x, q.ls[0].y - l.y) <= metros * 1.6) : null
    if (g) g.ls.push(l); else grupos.push({ k, ls: [l] })
  }
  return grupos.map(({ ls }) => {
    if (ls.length === 1) return { ...ls[0], n: 1, ids: [ls[0].id] }
    const cx = ls.reduce((s, l) => s + l.x, 0) / ls.length, cy = ls.reduce((s, l) => s + l.y, 0) / ls.length
    const c = ls.reduce((m, l) => (Math.hypot(l.x - cx, l.y - cy) < Math.hypot(m.x - cx, m.y - cy) ? l : m))
    const iguales = ls.every((l) => l.nombre === c.nombre)
    return { ...c, nombre: iguales ? c.nombre : '', n: ls.length, ids: ls.map((l) => l.id) }
  })
}

// ---------- encuadre
/**
 * Cámara que encuadra un recuadro del plano (metros, con el plano derecho en pantalla) en la zona libre: la pantalla
 * menos el panel. El panel puede dejar el sitio a su derecha o debajo: se usa donde el recuadro se ve más grande.
 * @param caja [x0, y0, x1, y1]  @param pantalla { ancho, alto }
 * @param margen { top, right, bottom, left }  @param panel { right, bottom } borde del panel de la izquierda (o null)
 * @returns { centro: [x, y], zoom, offset: [px, px] }
 */
export function encuadre(caja, pantalla, margen, panel = null, { lat = 0, inclinacion = 0, zoomMax = 20 } = {}) {
  const w = Math.max(1, caja[2] - caja[0]), h = Math.max(1, caja[3] - caja[1]) * Math.cos((inclinacion * Math.PI) / 180)
  const zona = (m) => {
    const aw = Math.max(60, pantalla.ancho - m.left - m.right), ah = Math.max(60, pantalla.alto - m.top - m.bottom)
    const mpp = Math.max(w / aw, h / ah) * (1 + inclinacion / 200)   // la inclinación agranda lo de abajo
    const zoom = Math.min(zoomMax, Math.log2((METROS_PX * Math.cos((lat * Math.PI) / 180)) / mpp))
    return { zoom, offset: [(m.left - m.right) / 2, (m.top - m.bottom) / 2] }
  }
  const ops = panel ? [{ ...margen, left: Math.max(margen.left, panel.right + 24) }, { ...margen, top: Math.max(margen.top, panel.bottom + 24) }] : [margen]
  const mejor = ops.map(zona).reduce((a, b) => (b.zoom > a.zoom ? b : a))
  return { centro: [(caja[0] + caja[2]) / 2, (caja[1] + caja[3]) / 2], ...mejor }
}
