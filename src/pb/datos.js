// Datos de la planta baja real (exportados desde el plano del hospital) y georreferencia sobre el mapa.
// El plano (public/sedes/<sede>/<edificio>/pisos/<piso>/datos.json y config.json) solo trae geometría e ids: los nombres, categorías, íconos, solo
// personal, ventanillas, lugares, nombres de las entradas y letreros vienen de OM3 (ver CONFIG_OM3_URL).
// (en las pruebas con node no hay import.meta.env: se usa la raíz)
export const BASE = import.meta.env?.BASE_URL ?? "/"
import { crearProveedor, CaidaOm3, SinPlano } from './geometria.js'
import { CARPETA_DEFECTO } from './sedes.js'

// Configuración publicada en OM3 (GET /mapa/publicado, desde OMN_DBA.OMN_ADM_PLANO_*). El tótem, el celular y el
// editor la pasan en ?config=; sin parámetro (sitio público) se usa esta. VITE_CONFIG_OM3_URL la cambia al compilar.
export const CONFIG_OM3_URL = import.meta.env?.VITE_CONFIG_OM3_URL
  ?? 'https://dev-omniumportal.solcaquito.org.ec/api/v1/administracion/mapa/publicado'

const pedirJson = (url) => fetch(url).then((x) => (x.ok ? x.json() : null)).catch(() => null)
// la configuración de OM3 es la misma para todos los pisos: al cargarlos juntos se pide una sola vez (dura un minuto,
// como la caché del servidor); si no llegó, se vuelve a pedir en la siguiente carga
const configsPedidas = new Map()
const pedirConfig = (url) => {
  const previa = configsPedidas.get(url)
  if (previa && Date.now() - previa.t < 60000) return previa.p
  // si OM3 no contesta en 8 s, el mapa sigue sin la información (no se queda cargando)
  const ctl = typeof AbortController === 'undefined' ? null : new AbortController()
  const plazo = ctl && setTimeout(() => ctl.abort(), 8000)
  const p = fetch(url, ctl ? { signal: ctl.signal } : undefined).then((x) => (x.ok ? x.json() : null)).catch(() => null)
    .then((c) => { clearTimeout(plazo); if (!c) configsPedidas.delete(url); return c })
  configsPedidas.set(url, { t: Date.now(), p })
  return p
}

// Edificio de Quito, edificio principal, si public/ no entrega edificio.json (solo para quito/principal)
const EDIFICIO_RESPALDO = {
  pisoInicial: 'PB',
  pisos: [{ id: 'PB', nombre: 'Planta baja', corto: 'PB', nivel: 0, disponible: true, datos: 'pisos/pb/datos.json', config: 'pisos/pb/config.json', glb: 'pisos/pb/solca_pb.glb' }],
  conectores: [],
  tiempos: { velocidadMs: 1.2, ascensorEsperaS: 45, ascensorPorPisoS: 5, escaleraPorPisoS: 15 },
}
// origen del dibujo (ver geometria.js): un proveedor por origen y carpeta de respaldo; sin `geo`, public/
// `respaldo`: carpeta del respaldo local (carpetaRespaldo de sedes.js, sedes/<sede>/<edificio>/)
const proveedores = new Map()
export function proveedorGeo(geo = null, respaldo = CARPETA_DEFECTO) {
  const k = `${geo?.url || ''}|${respaldo}`
  if (!proveedores.has(k)) proveedores.set(k, crearProveedor({ geo, base: BASE, carpeta: respaldo, version: __VERSION__ }))
  return proveedores.get(k)
}
/** @param geo origen del dibujo ({ url, vista } de origenGeoDeUrl); sin él, public/ */
export async function cargarEdificio(geo = null, respaldo = CARPETA_DEFECTO) {
  const prov = proveedorGeo(geo, respaldo)
  const e = await prov.edificio()
  if (e) return e
  // Quito, edificio principal: si public/ no entrega edificio.json, el edificio de siempre (una planta baja)
  if (respaldo === CARPETA_DEFECTO) return EDIFICIO_RESPALDO
  // las demás sedes no caen a ningún plano ni a un edificio supuesto: el mapa avisa que no tienen plano publicado
  throw new SinPlano(geo ? 'OM3 no tiene un plano publicado o no responde' : 'sin ?geo= ni respaldo propio')
}

// Reglas propias de cada piso. En pisos/<piso>/config.json quedan solo las geométricas: pasos (muros y pasos
// trazados), puertasAuto (ids de los cuartos cuya puerta el plano no dibuja) y frentes (cuartos que se atienden por
// un mostrador: { id: [x, y] }, el punto frente a él donde se para el público). Las demás (soloPersonal, ventanillas,
// renombres, ajustes, lugares, letreros) ya no vienen en el plano: esa información llega de OM3; se siguen leyendo
// si alguna vez se ponen en el config.json de un piso.
export function compilarConfig(c = {}) {
  const patrones = (c.soloPersonal || []).map((p) => new RegExp(p))
  return {
    esPersonal: (nombre) => patrones.some((r) => r.test(nombre || '')),
    ventanillas: c.ventanillas || {},
    puertasAuto: c.puertasAuto || [],
    frentes: c.frentes && typeof c.frentes === 'object' ? c.frentes : {},
    renombres: (c.renombres || []).map((r) => ({ ...r, re: new RegExp(r.patron) })),
    letreros: c.letreros || [],
    // ajustes por ambiente (ver planta_real/pisos/ajustes.py): se aplican solo si el ambiente conserva el nombre «si»
    ajustes: c.ajustes || {},
    // lugares sin cuarto propio (mostradores, zonas de un hall): un punto con nombre, como los del administrador
    lugares: c.lugares || [],
    pasos: c.pasos || [],
  }
}

/**
 * Une las reglas geométricas de un piso: las del paquete de OM3 mandan y las del respaldo local completan lo que les
 * falta (frentes que OM3 no trae, pasos que no están ya, puertasAuto sin repetir). Lo demás: lo de OM3, si lo trae.
 */
export function unirConfig(om3 = {}, local = {}) {
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {})
  const lista = (x) => (Array.isArray(x) ? x : [])
  const c = { ...obj(local), ...obj(om3) }
  const frentes = { ...obj(local?.frentes), ...obj(om3?.frentes) }
  if (Object.keys(frentes).length) c.frentes = frentes
  const ya = new Set(lista(om3?.pasos).map((p) => JSON.stringify(p)))
  c.pasos = [...lista(om3?.pasos), ...lista(local?.pasos).filter((p) => !ya.has(JSON.stringify(p)))]
  c.puertasAuto = [...new Set([...lista(om3?.puertasAuto), ...lista(local?.puertasAuto)])]
  return c
}

// huella (sha256) de cada datos.json del respaldo local, por ruta dentro de public/ (la pone Vite al compilar, ver
// scripts/huellas.mjs; en las pruebas, tests/fetchPublic.js)
const huellasRespaldo = () => (typeof __HUELLAS_RESPALDO__ !== 'undefined' ? __HUELLAS_RESPALDO__ : globalThis.__HUELLAS_RESPALDO__) || {}

/**
 * El dibujo llega de OM3, pero el config.json del paquete publicado puede ser anterior al del mapa: el paquete se sube
 * a mano y las reglas que se agregan después en hospital-solca (frentes, pasos del personal) no llegan al tótem hasta
 * que se vuelve a subir. Si el datos.json del piso en OM3 es idéntico al del respaldo local (misma huella sha256), las
 * reglas del respaldo valen para ese dibujo y completan las del paquete (unirConfig). Si el dibujo es otro (otra
 * versión, otra sede, sin respaldo o sin huella), no se toca: los ids de los cuartos podrían no coincidir.
 */
async function configConRespaldo(prov, piso, cfg, carpeta) {
  const o = prov.origen
  if (o?.tipo !== 'om3' || !carpeta) return cfg
  const enOm3 = o.huellas?.[piso.datos]
  if (!enOm3) return cfg
  const local = (await prov.edificioRespaldo())?.pisos?.find((p) => p.id === piso.id)
  if (!local?.datos || !local.config || huellasRespaldo()[`${carpeta}${local.datos}`] !== enOm3) return cfg
  const reglas = await prov.jsonRespaldo(local.config)
  return reglas ? unirConfig(cfg, reglas) : cfg
}

/**
 * Carga un piso: su plano, sus reglas y los cambios del administrador.
 * @param cambiosLocales cambios en borrador (vista previa del administrador) que se suman a los publicados
 * @param opciones.pisoId piso a cargar (por defecto el inicial del edificio)
 * @param opciones.cambiosUrl de dónde leer la configuración publicada en OM3 (?config=); si no, CONFIG_OM3_URL
 * @param opciones.sinPublicados no leer la publicada (editor de OM3: el borrador ya es el estado completo)
 * @param opciones.geo origen del dibujo (OM3 o public/, ver geometria.js); solo cambia de dónde salen los archivos
 * @param opciones.respaldo carpeta del respaldo local (sedes/<sede>/<edificio>/); por defecto quito/principal
 * Si la configuración no llega (o no trae nada del piso), el piso se dibuja y traza rutas igual, sin nombres:
 * d.sinInformacion = true (la app lo avisa).
 */
export async function cargarDatos(cambiosLocales = null, opciones = {}) {
  try {
    return await cargarDatosDe(cambiosLocales, opciones)
  } catch (e) {
    // OM3 falló a mitad de carga: el proveedor ya pasó a public/ y el piso se vuelve a leer de ahí
    if (e instanceof CaidaOm3) return cargarDatosDe(cambiosLocales, opciones)
    throw e
  }
}

async function cargarDatosDe(cambiosLocales, opciones) {
  const prov = proveedorGeo(opciones.geo, opciones.respaldo)
  const edificio = await cargarEdificio(opciones.geo, opciones.respaldo)
  const piso = edificio.pisos.find((p) => p.id === (opciones.pisoId || edificio.pisoInicial) && p.disponible)
  if (!piso) throw new Error('Ese piso todavía no tiene plano')
  const d = await prov.json(piso.datos, { obligatorio: true })
  if (!d) throw new Error('No se pudo cargar el plano')
  d.edificio = edificio
  d.piso = piso
  // (la configuración tal cual queda en d.cfgCruda para rearmar d.cfg si el piso se preparó en otro hilo)
  d.cfgCruda = (piso.config && (await prov.json(piso.config))) || {}
  d.cfgCruda = await configConRespaldo(prov, piso, d.cfgCruda, opciones.respaldo === undefined ? CARPETA_DEFECTO : opciones.respaldo)
  d.cfg = compilarConfig(d.cfgCruda)
  // pisos altos: el perfil del hospital (contorno de la planta baja) se dibuja debajo, como en el plano de cada piso
  // (perfil.json: del paquete de OM3 o del respaldo local; ninguno = sin perfil)
  d.perfil = piso.nivel > 0 ? ((await prov.opcional('perfil.json'))?.huella || []) : []
  // alrededores tomados de la foto satelital (parqueaderos, canchas y zonas de árboles): ver planta_real/pisos/exterior.py
  if (piso.nivel === 0) {
    const ext = await prov.json('exterior.json')
    if (ext?.parqueos?.length) d.parqueos = ext.parqueos
    d.canchas = ext?.canchas || []
    d.zonasArboles = ext?.arboles || []
    d.calles = ext?.calles || []
    d.veredasExt = ext?.veredas || []
    // sedes cuyo edificio no cabe en la manzana real (exterior_sede.py): las calles de OSM que quedaron en otro lugar se
    // tapan en el mapa base y el mapa dibuja encima las calles abiertas, sus veredas y sus nombres
    d.tapa = ext?.tapa || []
    d.nombresCalles = ext?.nombresCalles || []
  }
  // información de los ambientes publicada en OM3 (?config= o CONFIG_OM3_URL)
  // (en el editor de OM3 el borrador ya es el estado completo: no se suman los publicados)
  const publicados = opciones.sinPublicados ? null : await pedirConfig(opciones.cambiosUrl || CONFIG_OM3_URL)
  const delPiso = cambiosDelPiso(publicados, piso.id)
  const locales = cambiosDelPiso(cambiosLocales, piso.id)
  d.sinInformacion = !tieneInformacion(delPiso) && !tieneInformacion(locales)
  // ambientes que se atienden por ventanilla: el paciente llega al punto frente a ella y no entra al cuarto
  for (const a of d.ambientes) if (d.cfg.ventanillas[a.nombre]) { a.dest = d.cfg.ventanillas[a.nombre].slice(); a.ventanilla = true }
  // mostradores del plano (config.json → frentes, por id): el público llega al punto frente al mostrador y no entra
  // por la puerta del personal (Cajas · Zona 1 se atiende desde el Hall de Cajas). OM3 puede cambiarlo después
  for (const a of d.ambientes) {
    const f = d.cfg.frentes[a.id]
    if (esPunto(f)) { a.dest = f.slice(); a.ventanilla = true }
  }
  // nombres corregidos (p. ej. el lado del personal de los módulos de Gestión Privados no es un lugar aparte)
  for (const a of d.ambientes) {
    const rn = d.cfg.renombres.find((x) => x.re.test(a.nombre || '') && (x.areaMax == null || a.area < x.areaMax))
    if (!rn) continue
    if ('nombre' in rn) a.nombre = rn.nombre
    else if (rn.sufijo) a.nombre = `${a.nombre}${rn.sufijo}`
  }
  d.cambiosPasos = []
  d.letreros = []
  const ajustes = Object.fromEntries(Object.entries(d.cfg.ajustes)
    .filter(([id, c]) => d.ambientes.find((x) => x.id === id)?.nombre === c.si))
  aplicarCambios(d, { ambientes: ajustes, lugares: d.cfg.lugares, letreros: d.cfg.letreros, pasos: d.cfg.pasos })
  aplicarCambios(d, delPiso)
  aplicarCambios(d, locales)
  // solo personal: marcado en OM3 (o por una regla del piso, si el config.json la trae)
  for (const a of d.ambientes) a.personal = a.personal ?? d.cfg.esPersonal(a.nombre)
  // entrada sin nombre (OM3 no respondió): un rótulo neutro, para que se pueda elegir como origen igual
  for (const e of d.entradas || []) if (!e.nombre) e.nombre = 'Entrada'
  const bin = atob(d.nav.celdas)
  const celdas = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) celdas[i] = bin.charCodeAt(i)
  d.nav.celdas = celdas
  const bin2 = atob(d.nav.cuarto)
  const bytes2 = new Uint8Array(bin2.length)
  for (let i = 0; i < bin2.length; i++) bytes2[i] = bin2.charCodeAt(i)
  // con más de 255 ambientes el índice del cuarto va en 2 bytes (little-endian): nav.cuartoBits = 16
  d.nav.cuarto = d.nav.cuartoBits === 16 ? new Uint16Array(bytes2.buffer) : bytes2
  // espacios que la franja de paso puede cruzar: pasillos, halls, salas de espera y accesos verticales
  const ABIERTOS = ['circulacion', 'espera', 'escaleras', 'ascensores']
  d.nav.paso = new Uint8Array(d.ambientes.length + 1)
  d.nav.paso[0] = 1
  // a.paso: vestíbulo o recepción que reparte a varios cuartos (marcado al importar el plano por su número de puertas)
  d.ambientes.forEach((a, k) => { d.nav.paso[k + 1] = ((ABIERTOS.includes(a.cat) || a.paso) && !a.personal) || (!a.nombre && !a.eliminado && a.area >= 30) ? 1 : 0 })
  // red de pasillos para pacientes (trazada sobre el plano): 1 = pasillo de la red
  const bin3 = atob(d.nav.red)
  d.nav.red = new Uint8Array(bin3.length)
  for (let i = 0; i < bin3.length; i++) d.nav.red[i] = bin3.charCodeAt(i)
  // vereda exterior (franja alrededor del edificio): también es paso para llegar a las puertas exteriores
  const bin4 = atob(d.nav.vereda)
  d.nav.vereda = new Uint8Array(bin4.length)
  for (let i = 0; i < bin4.length; i++) d.nav.vereda[i] = bin4.charCodeAt(i)
  // baños dentro de un consultorio, una habitación o un área del personal: se ven en el mapa pero no son destino
  marcarBanosPrivados(d)
  // pasos del administrador: muros nuevos, pasos abiertos y líneas de recorrido de pacientes
  aplicarPasos(d)
  // escalones (gradas de escaleras y desniveles): la ruta accesible no pasa por ellos
  d.nav.escalon = marcarEscalones(d)
  // vanos y vestíbulos chicos sin nombre que unen dos espacios abiertos: también son paso (ver marcarVanos)
  marcarVanos(d)
  // franja de paso (ver bandaDeRed)
  d.nav.banda = bandaDeRed(d)
  // el interior de un cuarto cerrado no es paso: la ruta solo llega a su puerta (ver buscarRuta, meta)
  // (salvo los ganchos trazados en verde o rojo que entran a un consultorio: son su acceso)
  for (let i = 0; i < d.nav.banda.length; i++) if (d.nav.cuarto[i] && !d.nav.paso[d.nav.cuarto[i]] && !d.nav.red[i]) d.nav.banda[i] = 0
  unirPorDentro(d, d.nav.banda)
  abrirPuertas(d, d.nav.banda)
  // pasos solo del personal (ver aplicarPasos): fuera de la franja del público; la del personal los recupera más abajo
  for (const i of d.nav.soloPersonal) d.nav.banda[i] = 0
  // distancia (en celdas) a la red de pasillos: al estirar la ruta, la línea no se aleja de la red (no corta los
  // halls en diagonal ni pasa por el medio de las salas)
  d.nav.dRed = distanciaARed(d.nav)
  // holgura de cada celda: distancia (en cm) al muro o al borde de la franja de paso más cercano. La ruta busca el
  // centro de los pasillos con ella y no se acerca a las paredes (ver buscarRuta)
  d.nav.muroDibujado = murosDibujados(d)
  d.nav.dMuro = distanciaAMuro(d.nav)
  // ancho de cada pasillo en cada celda y costo de caminar fuera de su eje (ver anchoLocal y costoCentro)
  d.nav.pesoPared = costoCentro(d.nav)
  d.nav.indice = Object.fromEntries(d.ambientes.map((a, k) => [a.id, k + 1]))
  d.nav.ventanilla = new Set(d.ambientes.flatMap((a, k) => (a.ventanilla ? [k + 1] : [])))
  d.nav.alcanzable = alcanzables(d)
  // administración: la franja más los pasillos de personal (sin cuartos cerrados)
  d.nav.bandaAdmin = Uint8Array.from(d.nav.banda)
  for (let i = 0; i < d.nav.bandaAdmin.length; i++) {
    const c = d.nav.cuarto[i]
    if (!d.nav.bandaAdmin[i] && d.nav.celdas[i] && c && d.ambientes[c - 1].personal) d.nav.bandaAdmin[i] = 1
  }
  for (const i of d.nav.soloPersonal) if (d.nav.celdas[i]) d.nav.bandaAdmin[i] = 1
  // ascensores: la ruta llega y sale frente al centro de su puerta (ver frenteAscensor)
  d.ambientes.forEach((a, k) => {
    if (a.cat !== 'ascensores') return
    const f = frenteAscensor(d, k + 1) || frenteAscensor(d, k + 1, d.nav.bandaAdmin)
    if (f) a.frente = f
    else delete a.frente
  })
  return d
}

// distancia de cada celda libre a la celda más cercana de la red (8 vecinos, en celdas, hasta 255)
function distanciaARed(nav) {
  const { w, h, celdas, red } = nav
  const N = w * h
  const dist = new Uint8Array(N).fill(255)
  const cola = new Int32Array(N)
  let ini = 0, fin = 0
  for (let i = 0; i < N; i++) if (red[i] && celdas[i]) { dist[i] = 0; cola[fin++] = i }
  while (ini < fin) {
    const i = cola[ini++]
    const x = i % w, y = (i / w) | 0, nd = dist[i] + 1
    if (nd > 254) continue
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy
      if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      const j = ny * w + nx
      if (celdas[j] && dist[j] > nd) { dist[j] = nd; cola[fin++] = j }
    }
  }
  return dist
}

// celdas que pisa un muro del dibujo (d.muros): sus bordes y las celdas con el centro dentro. La rejilla viene del
// plano a 25 cm y a veces pierde un muro delgado (10 cm) o lo corre una celda; la ruta los evita igual (ver dMuro y
// el costo en ruta.js). No cambia por dónde se puede pasar: solo cuánto cuesta y la holgura.
export function murosDibujados(d) {
  const { w, h, x0, y0, res } = d.nav
  const out = new Uint8Array(w * h)
  const marcar = (x, y) => {
    const cx = Math.round((x - x0) / res), cy = Math.round((y - y0) / res)
    if (cx >= 0 && cy >= 0 && cx < w && cy < h) out[cy * w + cx] = 1
  }
  for (const mu of d.muros || []) {
    let ax = Infinity, bx = -Infinity, ay = Infinity, by = -Infinity
    for (const ring of mu) for (let i = 1; i < ring.length; i++) {
      const [px, py] = ring[i - 1], [qx, qy] = ring[i]
      const n = Math.max(1, Math.ceil(Math.hypot(qx - px, qy - py) / (res / 4)))
      for (let k = 0; k <= n; k++) marcar(px + ((qx - px) * k) / n, py + ((qy - py) * k) / n)
      ax = Math.min(ax, px); bx = Math.max(bx, px); ay = Math.min(ay, py); by = Math.max(by, py)
    }
    if (!isFinite(ax)) continue
    for (let cy = Math.max(0, Math.ceil((ay - y0) / res)); cy <= Math.min(h - 1, Math.floor((by - y0) / res)); cy++) {
      for (let cx = Math.max(0, Math.ceil((ax - x0) / res)); cx <= Math.min(w - 1, Math.floor((bx - x0) / res)); cx++) {
        const p = [x0 + cx * res, y0 + cy * res]
        let c = false
        for (const ring of mu) if (dentro(p, ring)) c = !c
        if (c) out[cy * w + cx] = 1
      }
    }
  }
  return out
}

// distancia euclidiana exacta (en cm, hasta 655 m) de cada celda al obstáculo más cercano: un muro o una celda fuera
// de la franja de paso (cuartos cerrados, exterior). Transformada de distancia en dos pasadas (Felzenszwalb).
export function distanciaAMuro(nav) {
  const { w, h, celdas, banda, res } = nav
  const INF = 1e12
  const f = new Float64Array(w * h)
  const dib = nav.muroDibujado
  for (let i = 0; i < w * h; i++) f[i] = !celdas[i] || !banda[i] || (dib && dib[i]) ? 0 : INF
  const n = Math.max(w, h)
  const v = new Int32Array(n), z = new Float64Array(n + 1), g = new Float64Array(n), out = new Float64Array(n)
  const pasada = (largo, leer, escribir) => {
    for (let q = 0; q < largo; q++) g[q] = leer(q)
    let k = 0
    v[0] = 0; z[0] = -Infinity; z[1] = Infinity
    for (let q = 1; q < largo; q++) {
      let s = (g[q] + q * q - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
      while (s <= z[k]) { k--; s = (g[q] + q * q - (g[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]) }
      k++; v[k] = q; z[k] = s; z[k + 1] = Infinity
    }
    k = 0
    for (let q = 0; q < largo; q++) {
      while (z[k + 1] < q) k++
      const p = v[k]
      out[q] = (q - p) * (q - p) + g[p]
    }
    for (let q = 0; q < largo; q++) escribir(q, out[q])
  }
  for (let x = 0; x < w; x++) pasada(h, (y) => f[y * w + x], (y, val) => { f[y * w + x] = val })
  for (let y = 0; y < h; y++) pasada(w, (x) => f[y * w + x], (x, val) => { f[y * w + x] = val })
  const dist = new Uint16Array(w * h)
  for (let i = 0; i < w * h; i++) dist[i] = Math.min(65535, Math.round(Math.sqrt(f[i]) * res * 100))
  return dist
}

// Medio ancho del pasillo en cada celda (cm), hasta TOPE_ANCHO: el radio del círculo libre más grande que la contiene
// («espesor local»). Cada celda del eje del espacio libre (su holgura no es menor que la de sus 4 vecinas) estampa un
// círculo de su holgura con ese valor; las celdas con holgura de TOPE_ANCHO o más valen TOPE_ANCHO. Los círculos
// quedan dentro del piso libre: un pasillo angosto junto a un hall no toma el ancho del hall a través del muro.
export const TOPE_ANCHO = 175
export function anchoLocal(nav) {
  const { w, h, dMuro, res } = nav
  const N = w * h
  const R = new Uint16Array(N)
  const tope = TOPE_ANCHO
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, d = dMuro[i]
    if (!d) continue
    const dc = Math.min(d, tope)
    if (dc > R[i]) R[i] = dc
    // eje: no hay vecina con más holgura. En la meseta (holgura ≥ tope) solo estampa su borde
    let eje = true, borde = false
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      const dj = j < 0 ? 0 : dMuro[j]
      if (dj > d) eje = false
      if (dj < tope) borde = true
    }
    if (d >= tope ? !borde : !eje) continue
    const r = Math.floor(dc / (res * 100))
    if (r < 1) continue
    const r2 = (dc / (res * 100)) ** 2
    for (let dy = -r; dy <= r; dy++) {
      const yy = y + dy
      if (yy < 0 || yy >= h) continue
      for (let dx = -r; dx <= r; dx++) {
        const xx = x + dx
        if (xx < 0 || xx >= w || dx * dx + dy * dy > r2) continue
        const j = yy * w + xx
        if (dMuro[j] && R[j] < dc) R[j] = dc
      }
    }
  }
  return R
}

// Centro de los pasillos: multiplicador del costo de cada celda. Dos partes, vale la mayor:
// - eje: según qué tan lejos queda la celda del eje de su pasillo, en proporción a su ancho (holgura / medio ancho).
//   En el eje vale 1 en un pasillo de cualquier ancho; junto al muro, 1 + PESO_EJE. Así el camino más barato va por la
//   mitad del pasillo, en uno angosto y en uno de 3,5 m (hasta 2·TOPE_ANCHO: en un hall más ancho basta con quedar a
//   TOPE_ANCHO de las paredes). Antes solo contaba la cercanía al muro (lo de abajo): en un pasillo de más de 2,4 m
//   todo lo que quedaba a 1,2 m de las paredes costaba lo mismo y la ruta iba por cualquier lado.
// - pared: cerca de un muro (a menos de ANCHO_PARED) cuesta más aunque sea el eje de un paso angosto. Así un paso
//   angosto no vale lo mismo que un pasillo ancho y la ruta no se mete por él para ahorrar unos metros.
// Las celdas sobre un muro del dibujo cuestan además COSTO_MURO_DIBUJADO (ver murosDibujados).
export const PESO_EJE = 3
export const ANCHO_PARED = 1.2
export const PESO_PARED = 2.5
export const COSTO_MURO_DIBUJADO = 4
export function costoCentro(nav) {
  const { w, h, dMuro } = nav
  const R = anchoLocal(nav)
  const dib = nav.muroDibujado
  const out = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) {
    const d = dMuro[i] / 100, r = R[i] / 100
    const fp = (ANCHO_PARED - d) / ANCHO_PARED
    let m = fp > 0 ? 1 + PESO_PARED * fp * fp : 1
    if (r > 0) {
      const f = (r - Math.min(d, r)) / r
      m = Math.max(m, 1 + PESO_EJE * f * f)
    }
    out[i] = dib && dib[i] ? m * COSTO_MURO_DIBUJADO : m
  }
  return out
}

// Un tramo trazado (verde o rojo) que solo se une al resto por la vereda exterior se conecta también por dentro:
// el paciente entra por donde se trazó, sin salir del hospital. Se busca el paso más corto (hasta 6 m) por pasillos,
// halls o pasillos de bloque, nunca por un cuarto cerrado.
function unirPorDentro(d, banda) {
  const { w, h, celdas, cuarto, red, paso, vereda } = d.nav
  const N = w * h
  const staff = new Uint8Array(d.ambientes.length + 1)
  d.ambientes.forEach((a, k) => { staff[k + 1] = a.personal ? 1 : 0 })
  const dentro = (j) => banda[j] && !vereda[j]
  // un muro que el trazo cruza (una puerta que el modelo no tiene) también se puede abrir: solo junto al trazo
  const cerca = new Uint8Array(N)
  for (let i = 0; i < N; i++) {
    if (!red[i]) continue
    const x = i % w, y = (i / w) | 0
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const nx = x + dx, ny = y + dy
      if (nx >= 0 && ny >= 0 && nx < w && ny < h) cerca[ny * w + nx] = 1
    }
  }
  const cruzable = (j) => !vereda[j] && (celdas[j] ? (cuarto[j] === 0 || !!paso[cuarto[j]] || !!staff[cuarto[j]]) : cerca[j] === 1)
  const V8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
  const comp = new Int32Array(N).fill(-1)
  const tam = [0]
  for (let i = 0; i < N; i++) {
    if (!dentro(i) || comp[i] >= 0) continue
    const c = tam.length; tam.push(0)
    const pila = [i]; comp[i] = c
    while (pila.length) {
      const p = pila.pop(); tam[c]++
      const x = p % w, y = (p / w) | 0
      for (const [dx, dy] of V8.slice(0, 4)) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const j = ny * w + nx
        if (dentro(j) && comp[j] < 0) { comp[j] = c; pila.push(j) }
      }
    }
  }
  let main = 1
  for (let c = 1; c < tam.length; c++) if (tam[c] > tam[main]) main = c
  const conRed = new Uint8Array(tam.length)
  for (let i = 0; i < N; i++) if (comp[i] > 0 && red[i]) conRed[comp[i]] = 1
  const LIM = Math.round(6 / d.nav.res)
  const dist = new Int32Array(N)
  const prev = new Int32Array(N)
  for (let c = 1; c < tam.length; c++) {
    if (c === main || !conRed[c]) continue
    dist.fill(-1)
    const cola = []
    for (let i = 0; i < N; i++) if (comp[i] === c) { dist[i] = 0; prev[i] = -1; cola.push(i) }
    let fin = -1
    for (let q = 0; q < cola.length && fin < 0; q++) {
      const p = cola[q]
      if (dist[p] >= LIM) continue
      const x = p % w, y = (p / w) | 0
      for (const [dx, dy] of V8) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        if (dx && dy && (!cruzable(y * w + nx) || !cruzable(ny * w + x))) continue
        const j = ny * w + nx
        if (dist[j] >= 0) continue
        if (comp[j] === main) { prev[j] = p; fin = j; break }
        if (!cruzable(j)) continue
        dist[j] = dist[p] + 1; prev[j] = p; cola.push(j)
      }
    }
    if (fin < 0) continue
    for (let i = prev[fin]; i >= 0 && comp[i] !== c; i = prev[i]) {
      // un poco de ancho para que el trazo suavizado no roce los muros
      for (const j of [i, i - 1, i + 1, i - w, i + w]) {
        if (!cruzable(j)) continue
        if (!celdas[j]) celdas[j] = 3
        banda[j] = 1
      }
    }
  }
}

// ---------- información de OM3 y cambios del administrador ----------
// Formato 2 (OM3, ver OMNIUM_MS_GESTION_HOSPITALARIA services/mapaConfig.service.ts):
//   { version: 2, pisos: { PB: { ambientes: { a47: { nombre, cat, icono, dest, ventanilla, oculto, personal, eliminado } },
//                                lugares: [{ id, nombre, cat, icono, x, y, personal }],
//                                entradas: { 'entrada-puerta-1': { nombre } },
//                                letreros: [{ id, nombre, x, y, zona, cat }],
//                                pasos: [{ tipo: 'cerrar' | 'abrir' | 'linea' | 'personal', puntos: [[x, y], ...] }] } } }
// El formato 1 ({ ambientes }) del primer administrador vale para la planta baja.
export function cambiosDelPiso(cambios, pisoId) {
  if (!cambios || typeof cambios !== 'object') return null
  if (cambios.pisos) return cambios.pisos[pisoId] || null
  return cambios.ambientes && pisoId === 'PB' ? cambios : null
}

// ¿la configuración de un piso trae información de sus ambientes? (si no, el mapa avisa que no la pudo cargar)
export const tieneInformacion = (c) => !!c && ['ambientes', 'lugares', 'entradas', 'letreros']
  .some((k) => c[k] && (Array.isArray(c[k]) ? c[k].length : Object.keys(c[k]).length))

const ID_LUGAR = /^L-[A-Za-z0-9_-]{1,40}$/
const esPunto = (p) => Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v))
const textoOk = (v) => typeof v === 'string' && !!v.trim()

export function aplicarCambios(d, cambios) {
  if (!cambios) return
  for (const [id, c] of Object.entries(cambios.ambientes || {})) {
    const a = d.ambientes.find((x) => x.id === id)
    if (!a || !c) continue
    // eliminado: el ambiente dejó de existir. El cuarto es del plano y queda dibujado, pero sin nombre ni letrero, no es
    // destino ni aparece en búsquedas, en el tótem ni en el celular (ver eliminarAmbiente en editor.js)
    if (c.eliminado === true) { a.nombre = null; a.oculto = true; a.eliminado = true; continue }
    if (typeof c.nombre === 'string' && c.nombre.trim()) a.nombre = c.nombre.trim().slice(0, 80)
    if (c.cat && CATS[c.cat]) a.cat = c.cat
    // ícono propio (caja, información, capilla…); sin ícono, el mapa usa el de la categoría
    if (c.icono && ICONO_LUGAR[c.icono]) a.icono = c.icono
    if (esPunto(c.dest)) a.dest = c.dest.slice()
    // ventanilla: el paciente llega al punto (dest) y no entra; false la quita
    if (typeof c.ventanilla === 'boolean') a.ventanilla = c.ventanilla && !!a.dest
    if (typeof c.personal === 'boolean') a.personal = c.personal
    // oculto: deja de ser lugar (sin nombre, sin letrero, no es destino)
    if (c.oculto === true) { a.nombre = null; a.oculto = true }
  }
  // lugares nuevos: un punto con nombre (un módulo nuevo, una ventanilla, un servicio sin cuarto propio)
  for (const l of cambios.lugares || []) {
    if (!l || !ID_LUGAR.test(l.id) || !esPunto([l.x, l.y]) || typeof l.nombre !== 'string' || !l.nombre.trim()) continue
    const previo = d.ambientes.find((x) => x.id === l.id)
    const nuevo = { id: l.id, nombre: l.nombre.trim().slice(0, 80), cat: CATS[l.cat] ? l.cat : 'otro', area: 0, pg: [],
      lbl: [l.x, l.y], dest: [l.x, l.y], ventanilla: true, nuevo: true, personal: !!l.personal,
      ...(l.icono && ICONO_LUGAR[l.icono] ? { icono: l.icono } : {}) }
    if (previo) Object.assign(previo, nuevo)
    else d.ambientes.push(nuevo)
  }
  // nombre de cada entrada del edificio (la puerta y su ubicación son del plano)
  for (const e of d.entradas || []) {
    const c = cambios.entradas?.[e.id]
    if (c && textoOk(c.nombre)) e.nombre = c.nombre.trim().slice(0, 80)
  }
  // letreros sueltos del piso (Zona 1, una sala de espera dentro de un pasillo): se dibujan en el 3D
  d.letreros ??= []
  for (const l of cambios.letreros || []) {
    if (!l || !textoOk(l.nombre) || !esPunto([l.x, l.y])) continue
    const nuevo = { id: l.id || null, nombre: l.nombre.trim().slice(0, 80), x: l.x, y: l.y, zona: l.zona === true, ...(CATS[l.cat] ? { cat: l.cat } : {}) }
    const k = nuevo.id ? d.letreros.findIndex((x) => x.id === nuevo.id) : -1
    if (k >= 0) d.letreros[k] = nuevo
    else d.letreros.push(nuevo)
  }
  for (const p of cambios.pasos || []) {
    if (!p || !['cerrar', 'abrir', 'linea', 'personal'].includes(p.tipo) || !Array.isArray(p.puntos) || p.puntos.length < 2 || !p.puntos.every(esPunto)) continue
    d.cambiosPasos.push({ tipo: p.tipo, puntos: p.puntos.slice(0, 50) })
  }
}

// Pasos sobre la rejilla de navegación (y su dibujo en 2D y 3D):
// - cerrar: muro nuevo de 15 cm (la ruta ya no pasa); se dibuja como muro en 2D y 3D
// - abrir: vano de 1 m en un muro (puerta que el plano no tiene); se marca como paso
// - linea: recorrido de pacientes, igual que una línea verde del plano
// - personal: paso que el plano deja abierto pero que solo usa el personal (la entrada interna de un servicio): la
//   ruta del público no lo cruza y la del personal sí. No se dibuja
function aplicarPasos(d) {
  const { w, h, x0, y0, res, celdas, red } = d.nav
  d.murosExtra = []
  d.pasosAbiertos = []
  d.nav.soloPersonal = []
  const marcar = (a, b, ancho, fn) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1])
    const n = Math.max(1, Math.ceil(L / (res / 2)))
    const r = Math.ceil(ancho / 2 / res)
    for (let k = 0; k <= n; k++) {
      const x = a[0] + ((b[0] - a[0]) * k) / n, y = a[1] + ((b[1] - a[1]) * k) / n
      const cx = Math.round((x - x0) / res), cy = Math.round((y - y0) / res)
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const nx = cx + dx, ny = cy + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || Math.hypot(dx, dy) * res > ancho / 2 + 1e-6) continue
        fn(ny * w + nx)
      }
    }
  }
  const rect = (a, b, g) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const nx = (-(b[1] - a[1]) / L) * g / 2, ny = ((b[0] - a[0]) / L) * g / 2
    return [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny], [a[0] + nx, a[1] + ny]]
  }
  for (const p of d.cambiosPasos) {
    for (let k = 0; k < p.puntos.length - 1; k++) {
      const a = p.puntos[k], b = p.puntos[k + 1]
      if (p.tipo === 'cerrar') {
        marcar(a, b, 0.3, (i) => { celdas[i] = 0; red[i] = 0 })
        d.murosExtra.push([rect(a, b, 0.15)])
      } else if (p.tipo === 'abrir') {
        marcar(a, b, 1.0, (i) => { if (!celdas[i]) celdas[i] = 3; red[i] = 1 })
        d.pasosAbiertos.push([a, b])
      } else if (p.tipo === 'personal') {
        // 3 celdas de grueso: la ruta no se cuela en diagonal entre dos celdas cerradas
        marcar(a, b, 0.6, (i) => d.nav.soloPersonal.push(i))
      } else {
        marcar(a, b, 0.6, (i) => { if (celdas[i]) red[i] = 1 })
      }
    }
  }
  if (d.murosExtra.length) d.muros = [...d.muros, ...d.murosExtra]
}

// celdas con escalones: cada línea de grada del plano (30 cm de ancho) y el interior de las escaleras
function marcarEscalones(d) {
  const { w, h, x0, y0, res, cuarto } = d.nav
  const m = new Uint8Array(w * h)
  for (const l of d.gradas || []) {
    for (let k = 0; k < l.length - 1; k++) {
      const a = l[k], b = l[k + 1]
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (res / 2)))
      for (let t = 0; t <= n; t++) {
        const cx = Math.round((a[0] + ((b[0] - a[0]) * t) / n - x0) / res), cy = Math.round((a[1] + ((b[1] - a[1]) * t) / n - y0) / res)
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx, ny = cy + dy
          if (nx >= 0 && ny >= 0 && nx < w && ny < h) m[ny * w + nx] = 1
        }
      }
    }
  }
  const esc = new Uint8Array(d.ambientes.length + 1)
  d.ambientes.forEach((a, k) => { esc[k + 1] = a.cat === 'escaleras' ? 1 : 0 })
  for (let i = 0; i < m.length; i++) if (esc[cuarto[i]]) m[i] = 1
  return m
}

// Vanos de puerta y vestíbulos chicos sin nombre (menos de 30 m², los grandes ya son paso) que unen dos espacios abiertos
// distintos (un pasillo con una sala de espera, dos halls): el plano los dibuja como un cuarto aparte y, sin esto, la
// franja de paso se cortaba ahí y la ruta daba la vuelta por otra entrada (p. ej. de la Puerta 1 a Espera · Secretaría ·
// Información: 120 m por el Pasillo Central en vez de entrar por su puerta del pasillo). Un vestíbulo que da a un solo
// espacio abierto (la entrada de un consultorio o de un área del personal) no cambia.
function marcarVanos(d) {
  const { w, h, celdas, cuarto, paso } = d.nav
  const abierto = (c) => c === 0 || (!!paso[c] && !d.ambientes[c - 1].personal)
  const toca = new Map()   // cuarto candidato → espacios abiertos vecinos
  for (let i = 0; i < w * h; i++) {
    const q = cuarto[i]
    if (!q || !celdas[i] || paso[q]) continue
    const a = d.ambientes[q - 1]
    if (a.nombre || a.eliminado || a.personal || a.area >= 30) continue
    const x = i % w, y = (i / w) | 0
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j < 0 || !celdas[j] || cuarto[j] === q || !abierto(cuarto[j])) continue
      if (!toca.has(q)) toca.set(q, new Set())
      toca.get(q).add(cuarto[j])
    }
  }
  for (const [q, vecinos] of toca) if (vecinos.size >= 2) paso[q] = 1
}

// franja de paso: la red verde y los pasillos y halls abiertos conectados a ella. Los pasillos internos de los bloques
// son solo del personal y no entran. Un cuarto cerrado (consultorio, farmacia, oficina) aporta solo su puerta: la franja
// no sigue hacia adentro. Si un cuarto queda sin camino por pasillos públicos, se traza un acceso hasta la franja.
function bandaDeRed(d) {
  const { w, h, celdas, cuarto, red, paso, vereda } = d.nav
  const N = w * h
  const staff = new Uint8Array(d.ambientes.length + 1)
  d.ambientes.forEach((a, k) => { staff[k + 1] = a.personal ? 1 : 0 })
  // el pasillo de bloque solo es de personal, salvo donde se trazó verde o rojo (eso es un recorrido de paciente)
  const libre = (j) => !!celdas[j] && (!staff[cuarto[j]] || red[j] === 1)
  const publico = (j) => libre(j) && (cuarto[j] === 0 || !!paso[cuarto[j]])
  const orto = (i) => {
    const x = i % w, y = (i / w) | 0, r = []
    if (x > 0) r.push(i - 1)
    if (x < w - 1) r.push(i + 1)
    if (y > 0) r.push(i - w)
    if (y < h - 1) r.push(i + w)
    return r
  }
  const vecinos = (i) => {
    const x = i % w, y = (i / w) | 0, r = []
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = x + dx, ny = y + dy
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      if (dx && dy && (!celdas[y * w + nx] || !celdas[ny * w + x])) continue
      r.push(ny * w + nx)
    }
    return r
  }
  // 1) la franja desde la red, por espacios públicos
  const banda = new Uint8Array(N)
  const cola = []
  for (let i = 0; i < N; i++) if ((red[i] || vereda[i]) && libre(i)) { banda[i] = 1; cola.push(i) }
  for (let k = 0; k < cola.length; k++) {
    const i = cola[k]
    if (cuarto[i] && !paso[cuarto[i]]) continue   // cuarto cerrado: la franja no sigue hacia adentro
    for (const j of vecinos(i)) {
      if (banda[j] || !libre(j)) continue
      banda[j] = 1; cola.push(j)
    }
  }
  // 2) componentes de la franja (4 vecinos): la principal es la de más celdas
  const comp = new Int32Array(N).fill(-1)
  const tam = [0]
  for (let i = 0; i < N; i++) {
    if (!banda[i] || comp[i] >= 0) continue
    const c = tam.length; tam.push(0)
    const pila = [i]; comp[i] = c
    while (pila.length) {
      const p = pila.pop(); tam[c]++
      for (const j of orto(p)) if (banda[j] && comp[j] < 0) { comp[j] = c; pila.push(j) }
    }
  }
  let main = 1
  for (let c = 1; c < tam.length; c++) if (tam[c] > tam[main]) main = c
  // 3) cuartos que no tocan la componente principal: acceso desde su puerta por espacios públicos
  const porCuarto = d.ambientes.map(() => [])
  for (let i = 0; i < N; i++) if (cuarto[i]) porCuarto[cuarto[i] - 1].push(i)
  const enMain = (j) => banda[j] && comp[j] === main
  const alcanza = (cells) => cells.some((i) => enMain(i) || orto(i).some(enMain))
  const vis = new Int32Array(N)
  const prev = new Int32Array(N)
  let stamp = 0
  d.ambientes.forEach((a, k) => {
    const cells = porCuarto[k]
    if (!a.nombre || staff[k + 1] || !cells.length || alcanza(cells)) return
    stamp++
    const frente = []
    for (const i of cells) for (const n of orto(i)) {
      if (cuarto[n] !== k + 1 && publico(n) && vis[n] !== stamp) { vis[n] = stamp; prev[n] = -1; frente.push(n) }
    }
    let fin = -1
    for (let q = 0; q < frente.length && fin < 0; q++) {
      const p = frente[q]
      if (enMain(p)) { fin = p; break }
      for (const j of vecinos(p)) {
        if (vis[j] === stamp || !publico(j)) continue
        vis[j] = stamp; prev[j] = p; frente.push(j)
      }
    }
    if (fin < 0) return
    for (let p = fin; p !== -1; p = prev[p]) { banda[p] = 1; comp[p] = main }
  })
  return banda
}

// cuartos cuya puerta no se ve en el plano: se abre un vano a través del muro hasta el pasillo público más cercano.
// Solo atraviesa muro: no pasa por otros cuartos ni por pasillos de bloque.

function abrirPuertas(d, banda) {
  const { w, h, celdas, cuarto, paso, vereda } = d.nav
  const N = w * h
  const orto = (i) => {
    const x = i % w, y = (i / w) | 0, r = []
    if (x > 0) r.push(i - 1)
    if (x < w - 1) r.push(i + 1)
    if (y > 0) r.push(i - w)
    if (y < h - 1) r.push(i + w)
    return r
  }
  const personal = (c) => c > 0 && !!d.ambientes[c - 1].personal
  // muro que se puede abrir: cualquier celda sin paso (muro); el interior de los cuartos no se toca
  const muro = (j) => celdas[j] === 0 && !personal(cuarto[j])
  d.ambientes.forEach((a, k) => {
    if (!d.cfg.puertasAuto.includes(a.id)) return
    const q = k + 1
    // espacio libre que se puede cruzar sin romper nada: vestíbulos sin nombre y espacios abiertos (no otros cuartos)
    // (y otros baños: el cubículo de Minusválidos puede estar dentro de un SS.HH. y se llega cruzándolo)
    const libre = (j) => celdas[j] > 0 && cuarto[j] !== q && !personal(cuarto[j]) &&
      (cuarto[j] === 0 || !!paso[cuarto[j]] || (a.cat === 'banos' && d.ambientes[cuarto[j] - 1].cat === 'banos'))
    // llegada: la franja de paso interior (no la vereda de afuera)
    const llega = (j) => banda[j] === 1 && !vereda[j] && !personal(cuarto[j]) && cuarto[j] !== q
    // la búsqueda parte del piso libre del cuarto (no de sus muros: un muro junto a la franja no es una puerta)
    const costo = new Int32Array(N).fill(-1)
    const prev = new Int32Array(N).fill(-1)
    const cola = []
    for (let i = 0; i < N; i++) {
      if (cuarto[i] !== q || !celdas[i]) continue
      if (orto(i).some(llega)) return   // ya tiene puerta a la franja
      costo[i] = 0; cola.push(i)
    }
    // 0-1: cruzar espacio libre no cuesta, cada celda de muro cuesta 1. Así se usa el vano real (p. ej. el
    // vestíbulo compartido de dos baños) y, si hay que abrir, se rompe el muro más delgado.
    let fin = -1, final = -1
    const deque = cola.slice()
    let cab = 0
    while (cab < deque.length) {
      const p = deque[cab++]
      let hecho = false
      for (const j of orto(p)) {
        if (llega(j)) { fin = p; final = j; hecho = true; break }
        const c = libre(j) ? 0 : muro(j) ? 1 : -1
        if (c < 0) continue
        const nc = costo[p] + c
        if (nc > 12 || (costo[j] >= 0 && costo[j] <= nc)) continue
        costo[j] = nc; prev[j] = p
        if (c === 0) deque.splice(cab, 0, j); else deque.push(j)
      }
      if (hecho) break
    }
    if (fin < 0) return
    const camino = []
    for (let p = fin; p !== -1 && cuarto[p] !== q; p = prev[p]) camino.push(p)
    for (const c of camino) {
      if (!muro(c)) { banda[c] = 1; continue }   // vestíbulo: pasa a ser paso
      // vano de ~0,75 m: 3 celdas de ancho alrededor de cada celda del muro
      const x = c % w, y = (c / w) | 0
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const j = ny * w + nx
        if (muro(j)) { celdas[j] = 3; banda[j] = 1 }
      }
    }
    banda[final] = 1
  })
}

// ambientes a los que se llega: su puerta da a la franja de paso. Lo que no, la app lo avisa al elegirlo.
function alcanzables(d) {
  const { w, h, celdas, cuarto, banda } = d.nav
  const reach = new Set()
  for (let i = 0; i < w * h; i++) {
    if (!cuarto[i] || !celdas[i] || banda[i]) continue
    const x = i % w, y = (i / w) | 0
    if ((x > 0 && banda[i - 1]) || (x < w - 1 && banda[i + 1]) || (y > 0 && banda[i - w]) || (y < h - 1 && banda[i + w])) reach.add(cuarto[i])
  }
  return reach
}

// Punto frente a la puerta de un ascensor: en el eje de la puerta y a unos 0,7 m de su pared (entre 0,6 y 0,9), sobre el piso de paso.
// La ruta llega y sale de ahí (ver rutaEdificio): sin él terminaba en la primera celda del ascensor que tocaba, a un
// costado de la puerta. Puerta = celdas del ascensor que tocan la franja de paso de otro ambiente que no sea otro
// ascensor (un paso abierto entre dos ascensores no es su puerta); si hay varias, la más ancha.
// null si el ascensor no tiene puerta a un espacio común o no cabe el punto.
export function frenteAscensor(d, q, banda = d.nav.banda) {
  const { w, h, x0, y0, res, celdas, cuarto } = d.nav
  const otroAscensor = (c) => c && d.ambientes[c - 1]?.cat === 'ascensores'
  const puerta = new Map()   // celda -> vector hacia afuera
  for (let i = 0; i < w * h; i++) {
    if (cuarto[i] !== q || !celdas[i]) continue
    const x = i % w, y = (i / w) | 0
    let sx = 0, sy = 0
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      const j = ny * w + nx
      if (celdas[j] && banda[j] && cuarto[j] !== q && !otroAscensor(cuarto[j])) { sx += dx; sy += dy }
    }
    if (sx || sy) puerta.set(i, [sx, sy])
  }
  if (!puerta.size) return null
  // grupos de celdas vecinas (8 vecinos): cada grupo es una puerta
  const visto = new Set()
  let mejor = null
  for (const i0 of puerta.keys()) {
    if (visto.has(i0)) continue
    const grupo = [], pila = [i0]
    visto.add(i0)
    while (pila.length) {
      const i = pila.pop()
      grupo.push(i)
      const x = i % w, y = (i / w) | 0
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = (y + dy) * w + (x + dx)
        if (puerta.has(j) && !visto.has(j)) { visto.add(j); pila.push(j) }
      }
    }
    if (!mejor || grupo.length > mejor.length) mejor = grupo
  }
  // centro de la puerta y normal hacia afuera (perpendicular al eje de la puerta, del lado del paso)
  let cx = 0, cy = 0, nx = 0, ny = 0
  for (const i of mejor) { cx += i % w; cy += (i / w) | 0; const [a, b] = puerta.get(i); nx += a; ny += b }
  cx /= mejor.length; cy /= mejor.length
  if (mejor.length > 1) {
    let sxx = 0, syy = 0, sxy = 0
    for (const i of mejor) { const u = (i % w) - cx, v = ((i / w) | 0) - cy; sxx += u * u; syy += v * v; sxy += u * v }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy)   // eje de la puerta
    const px = -Math.sin(ang), py = Math.cos(ang)
    const s = px * nx + py * ny >= 0 ? 1 : -1
    nx = px * s; ny = py * s
  }
  const L = Math.hypot(nx, ny)
  if (!L) return null
  nx /= L; ny /= L
  const centro = [x0 + cx * res, y0 + cy * res]
  const libre = (p, propio) => {
    const ix = Math.round((p[0] - x0) / res), iy = Math.round((p[1] - y0) / res)
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return false
    const j = iy * w + ix
    return !!celdas[j] && (banda[j] === 1 || (propio && cuarto[j] === q))
  }
  // distancia a la pared del ascensor (su polígono): se busca la más cercana a 0,7 m, entre 0,6 y 0,9 m (sin
  // polígono, la distancia se cuenta desde el centro de la puerta en la rejilla)
  const pg = d.ambientes[q - 1]?.pg
  const aPared = (p) => (pg?.length ? Math.min(...pg.flatMap((r) => r.slice(1).map((b, k) => distSeg(p, r[k], b)))) : Math.hypot(p[0] - centro[0], p[1] - centro[1]))
  const opciones = []
  for (let D = 0.2; D <= 1.4 + 1e-9; D += 0.05) {
    const p = [centro[0] + nx * D, centro[1] + ny * D]
    const m = aPared(p)
    if (m >= 0.6 - 1e-6 && m <= 0.9 + 1e-6) opciones.push([Math.abs(m - 0.7), D, p])
  }
  opciones.sort((a, b) => a[0] - b[0])
  for (const [, D, p] of opciones) {
    let ok = libre(p, false)
    for (let t = 0.1; ok && t < D; t += 0.1) ok = libre([centro[0] + nx * t, centro[1] + ny * t], true)
    if (ok) return [+p[0].toFixed(2), +p[1].toFixed(2)]
  }
  return null
}

function distSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L))
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}

// --- georreferencia (misma fórmula que planta_real/web/exportar_datos.py)
let G = null
const M_LAT = 110574
export function usarGeo(geo) { G = { ...geo, mLon: 111320 * Math.cos((geo.lat0 * Math.PI) / 180), t: (geo.ang * Math.PI) / 180 } }
export function aLonLat(x, y) {
  const dx = x - G.cx, dy = y - G.cy
  const e = Math.cos(G.t) * dx - Math.sin(G.t) * dy + G.ox
  const n = Math.sin(G.t) * dx + Math.cos(G.t) * dy + G.oy
  return [G.lon0 + e / G.mLon, G.lat0 + n / M_LAT]
}
export function dePlano(lon, lat) {
  const e = (lon - G.lon0) * G.mLon - G.ox, n = (lat - G.lat0) * M_LAT - G.oy
  const t = -G.t
  return [Math.cos(t) * e - Math.sin(t) * n + G.cx, Math.sin(t) * e + Math.cos(t) * n + G.cy]
}
// rumbo del mapa para que el plano quede derecho (su eje y hacia arriba)
export const rumbo = () => -G.ang

// --- categorías (colores suaves para los ambientes y color de acento para íconos y rutas). Paleta sobria: rellenos
// casi neutros (los mismos tonos del piso en el 3D y de los bloques del 2D) y acentos de poca saturación
export const CATS = {
  consulta: { nombre: 'Consultorios', relleno: '#DCE5F0', acento: '#3F5F9E', icono: 'consulta' },
  espera: { nombre: 'Salas de espera', relleno: '#E3EBE2', acento: '#4F7F63', icono: 'silla' },
  banos: { nombre: 'Baños', relleno: '#D9E6EA', acento: '#3F7F93', icono: 'bano' },
  farmacia: { nombre: 'Farmacia', relleno: '#E3DFEC', acento: '#6E5A9A', icono: 'farmacia' },
  administracion: { nombre: 'Atención y trámites', relleno: '#ECE4D8', acento: '#A8732E', icono: 'administracion' },
  circulacion: { nombre: 'Halls y pasillos', relleno: '#F5F4F1', acento: '#6A7684', icono: 'piso' },
  apoyo: { nombre: 'Servicios de apoyo', relleno: '#E4E7EB', acento: '#7D8896', icono: 'servicios' },
  escaleras: { nombre: 'Escaleras', relleno: '#D5D9DF', acento: '#4B5563', icono: 'escalera' },
  ascensores: { nombre: 'Ascensores', relleno: '#D5D9DF', acento: '#4B5563', icono: 'ascensor' },
  otro: { nombre: 'Otros', relleno: '#E9EBEE', acento: '#8A94A3', icono: 'servicios' },
}
export const ICONO_LUGAR = {
  bano: 'bano', ascensor: 'ascensor', escalera: 'escalera', farmacia: 'farmacia', caja: 'caja', informacion: 'info',
  espera: 'silla', capilla: 'capilla', laboratorio: 'diagnostico', consulta: 'consulta', administracion: 'administracion',
}

// --- búsqueda sin tildes
export const plano = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// punto dentro de polígono (anillo exterior) y ambiente en un punto
export function dentro([x, y], anillo) {
  let c = false
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i], [xj, yj] = anillo[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}
export function ambienteEn(d, p) {
  let mejor = null
  for (const a of d.ambientes) {
    if (!a.pg.length || !dentro(p, a.pg[0])) continue
    if (!mejor || a.area < mejor.area) mejor = a
  }
  return mejor
}

/**
 * Baños generales y privados. Desde las celdas del baño se avanza por las celdas libres (la puerta) hasta tocar otro
 * ambiente: si la puerta da a un pasillo, una sala de espera, un hall o la red de pasillos, el baño es general (para
 * pacientes); si solo da a un consultorio, una habitación o un área del personal, es privado de ese cuarto.
 * Marca a.enCuarto = true y a.dentroDe = nombre del cuarto al que pertenece.
 */
export function marcarBanosPrivados(d) {
  const { w, h, celdas, cuarto, red, vereda, paso } = d.nav
  const N = w * h
  const PROF = 8   // hasta 2 m desde el baño (celdas de 25 cm): el vano de la puerta y un poco más
  const porCuarto = new Map()
  d.ambientes.forEach((a, k) => { if (a.cat === 'banos') porCuarto.set(k + 1, []) })
  if (!porCuarto.size) return
  for (let i = 0; i < N; i++) { const l = porCuarto.get(cuarto[i]); if (l) l.push(i) }
  const visto = new Int32Array(N)
  let marca = 0
  const soloBanos = []   // baños que solo dan a otro baño (antesala compartida): se deciden al final
  for (const [q, celdasBano] of porCuarto) {
    const a = d.ambientes[q - 1]
    // baños del personal por su nombre (el plano los rotula «SS.HH. Personal», «Baño Residentes»…)
    if (/personal|residente/i.test(a.nombre || '')) { a.enCuarto = true; a.dentroDe = null; continue }
    marca++
    let frente = []
    for (const i of celdasBano) { visto[i] = marca; frente.push(i) }
    const toca = new Map()
    let abierto = false
    for (let prof = 0; prof < PROF && frente.length && !abierto; prof++) {
      const sig = []
      for (const i of frente) {
        const x = i % w, y = (i - x) / w
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const j = ny * w + nx
          if (visto[j] === marca || !celdas[j]) continue
          visto[j] = marca
          const c = cuarto[j]
          if (c && c !== q) { toca.set(c, (toca.get(c) || 0) + 1); if (paso[c]) abierto = true; continue }
          if ((red && red[j]) || (vereda && vereda[j])) { abierto = true; continue }
          sig.push(j)
        }
      }
      frente = sig
    }
    if (abierto || !toca.size) { a.enCuarto = false; continue }
    // el cuarto que más toca la puerta (sin contar otros baños)
    const [c] = [...toca.entries()].filter(([k]) => d.ambientes[k - 1]?.cat !== 'banos').sort((x, y) => y[1] - x[1])[0] || []
    if (!c) { soloBanos.push([a, [...toca.keys()]]); continue }
    a.enCuarto = true
    a.dentroDe = d.ambientes[c - 1]?.nombre || null
  }
  // un baño al que se entra por otro (p. ej. el de minusválidos dentro de la batería de baños) es general si aquel lo es
  for (const [a, vecinos] of soloBanos) {
    const general = vecinos.some((k) => d.ambientes[k - 1]?.enCuarto === false)
    a.enCuarto = !general
    if (!general) a.dentroDe = vecinos.map((k) => d.ambientes[k - 1]?.dentroDe).find(Boolean) || null
  }
}
