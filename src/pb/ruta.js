// Rutas para pacientes sobre la rejilla de navegación del plano real (celdas de 25 cm).
// Los pacientes caminan solo por la red de pasillos trazada en el plano (líneas verdes) y su franja cercana.
// La ruta termina en la puerta del destino: no entra a consultorios, farmacia, baños ni oficinas.
// Sale de su propio cuarto (origen) por la puerta. Línea: A* sobre la rejilla con un costo que crece al alejarse del
// eje de cada pasillo (en proporción a su ancho: ver costoCentro en datos.js); luego, cerca de ese camino, la línea
// ortogonal: solo tramos rectos a 0°, 45°, 90° o 135° con dobleces en ángulo, sin curvas (ver ANCHO_FRANJA).
import { ambienteEn } from './datos.js'

// Costo por metro según dónde se camina. La red de líneas verdes (y el pasillo por donde va, hasta RADIO_RED celdas de
// ella) cuesta 1; el resto de la franja (halls, salas de espera, pasillos abiertos sin línea trazada) apenas un poco
// más, para que la ruta siga los pasillos cuando el largo es parecido pero corte por el hall cuando eso ahorra camino.
// (Antes era 2,5: una ruta podía dar una vuelta de más del doble por la red antes que cruzar un hall.)
// La vereda exterior es el último recurso. La línea verde marca el pasillo, no el lado: a menudo va pegada a una pared,
// y con solo la línea abaratada la ruta se iba a ese lado en vez de ir por la mitad.
export const COSTO_FRANJA = 1.15
export const COSTO_VEREDA = 6
export const RADIO_RED = 8
// La línea ortogonal no se aleja del eje más que el camino de la rejilla: en cada punto conserva la holgura de ese camino
// salvo TOLERANCIA_EJE (o la fracción FRACCION_EJE de esa holgura en un paso angosto, como una puerta), y no se le pide
// más de HOLGURA_MAX (en un hall basta con no acercarse a las paredes). Nunca menos que HOLGURA_MIN (o el 85 % de la
// holgura del camino, si es más angosto): no roza las esquinas.
export const TOLERANCIA_EJE = 0.3
export const FRACCION_EJE = 0.3
export const HOLGURA_MAX = 1.5
export const HOLGURA_MIN = 0.75
const holguraPedida = (hc) => Math.max(Math.min(HOLGURA_MIN, 0.85 * hc), Math.min(HOLGURA_MAX, hc - Math.min(TOLERANCIA_EJE, FRACCION_EJE * hc)))

// multiplicador de costo por la distancia al eje del pasillo (ver costoCentro en datos.js). Datos sin él: por la
// cercanía a las paredes como antes (dMuro en cm) o, sin dMuro, por el valor de la celda
const porPared = (nav, j) => {
  if (nav.pesoPared) return nav.pesoPared[j]
  if (nav.dMuro) { const f = (1.2 - nav.dMuro[j] / 100) / 1.2; return (f > 0 ? 1 + 2.5 * f * f : 1) * (nav.muroDibujado && nav.muroDibujado[j] ? 4 : 1) }
  return 1 + (nav.celdas[j] - 1) * 0.45
}
// la red de pasillos y su pasillo (ver RADIO_RED)
const enRed = (nav, j) => !!nav.red[j] || (!!nav.dRed && nav.dRed[j] <= RADIO_RED)

class Monticulo {
  constructor() { this.k = []; this.p = [] }
  push(k, p) {
    const K = this.k, P = this.p
    let i = K.length
    K.push(k); P.push(p)
    while (i > 0) {
      const j = (i - 1) >> 1
      if (P[j] <= p) break
      K[i] = K[j]; P[i] = P[j]; i = j
    }
    K[i] = k; P[i] = p
  }
  pop() {
    const K = this.k, P = this.p
    const top = K[0]
    const k = K.pop(), p = P.pop()
    if (K.length) {
      let i = 0
      const n = K.length
      for (;;) {
        let c = 2 * i + 1
        if (c >= n) break
        if (c + 1 < n && P[c + 1] < P[c]) c++
        if (P[c] >= p) break
        K[i] = K[c]; P[i] = P[c]; i = c
      }
      K[i] = k; P[i] = p
    }
    return top
  }
  get size() { return this.k.length }
}

function celda(nav, x, y) {
  return [Math.round((x - nav.x0) / nav.res), Math.round((y - nav.y0) / nav.res)]
}
// celda de paso más cercana a un punto. Primero se camina por el piso libre desde el punto (sin cruzar muros, hasta
// 10 m): así un punto de acceso dentro de un cuarto encuentra la salida de su propio cuarto y no la celda del pasillo
// del otro lado del muro. Si el punto cae en un muro o no hay salida, la más cercana en línea recta.
function libreMasCercana(nav, cx, cy, pasa) {
  const { w, h, celdas } = nav
  if (cx >= 0 && cy >= 0 && cx < w && cy < h && celdas[cy * w + cx]) {
    const i0 = cy * w + cx
    const visto = new Map([[i0, 0]])
    const cola = [i0]
    for (let k = 0; k < cola.length; k++) {
      const i = cola[k]
      if (pasa(i)) return [i % w, (i / w) | 0]
      const x = i % w, y = (i / w) | 0, n = visto.get(i)
      if (n >= 40) continue
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const j = ny * w + nx
        if (!celdas[j] || visto.has(j)) continue
        visto.set(j, n + 1); cola.push(j)
      }
    }
  }
  for (let r = 0; r < 40; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
      const x = cx + dx, y = cy + dy
      if (x >= 0 && y >= 0 && x < w && y < h && pasa(y * w + x)) return [x, y]
    }
  }
  return null
}

// Línea ortogonal: solo tramos rectos en las ocho direcciones de la rejilla (0°, 45°, 90°, 135°…), que va alineada con
// los muros del edificio, y dobleces en ángulo, sin curvas. Se busca de nuevo sobre la rejilla, en una franja de
// ANCHO_FRANJA celdas alrededor del camino de la primera búsqueda, con el mismo costo por celda (que lleva al eje del
// pasillo) más un costo por cada giro (GIRO_FIJO y GIRO_45 por cada 45°, en celdas): la línea queda en la mitad del
// pasillo con pocos dobleces. En un hall abierto sale una L o un tramo a 45°. Antes la línea estirada iba en cualquier
// ángulo y cada giro llevaba una curva: con giros seguidos se veía ondulada.
export const ANCHO_FRANJA = 8
export const GIRO_45 = 2
export const GIRO_FIJO = 6
const DIRS = [[1, 0, 1], [1, 1, 1.4142], [0, 1, 1], [-1, 1, 1.4142], [-1, 0, 1], [-1, -1, 1.4142], [0, -1, 1], [1, -1, 1.4142]]

// arreglos de trabajo por rejilla (se reutilizan entre búsquedas)
function trabajo(nav) {
  const N = nav.w * nav.h
  if (!nav._orto || nav._orto.N !== N) nav._orto = { N, idx: new Int32Array(N).fill(-1) }
  return nav._orto
}

// une a→b (metros) con tramos ortogonales: directo si ya va en una de las ocho direcciones (o es muy corto); si no, un
// tramo a 45° y uno recto (o al revés), el primero que no pise muro. Sin salida, directo.
function unirOrto(nav, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy)
  if (L < 0.5) return [b]
  const ang = Math.atan2(dy, dx), k = Math.round(ang / (Math.PI / 4))
  if (Math.abs(ang - (k * Math.PI) / 4) < (1 * Math.PI) / 180) return [b]
  const ax = Math.abs(dx), ay = Math.abs(dy), m = Math.min(ax, ay)
  const diag = [Math.sign(dx) * m, Math.sign(dy) * m]
  const resto = [dx - diag[0], dy - diag[1]]
  for (const pri of [diag, resto]) {
    const X = [a[0] + pri[0], a[1] + pri[1]]
    if (sinMuro(nav, a, X) && sinMuro(nav, X, b)) return [X, b]
  }
  return [b]
}

// Centro fino: la rejilla es de 25 cm y el eje de un pasillo angosto suele caer entre dos filas de celdas, así que el
// tramo queda hasta 12,5 cm corrido. Cada tramo recto (horizontal o vertical) de un pasillo de menos de ANCHO_CENTRADO
// se corre de lado, hasta media celda, según la holgura de las celdas de cada lado (con muros a ambos lados, la
// holgura crece hacia el eje y la diferencia entre los dos lados da el corrimiento). Sus esquinas se mueven sobre los
// tramos vecinos: siguen en ángulo recto o a 45°. No se corre si un tramo cambiaría de sentido o pisaría un muro.
const ANCHO_CENTRADO = 300   // cm de ancho de pasillo (holgura de 150 cm en el eje)
function centrarTramos(nav, E, libre) {
  const { w, h, res, x0, y0, dMuro, celdas } = nav
  const n = E.length
  if (n < 2) return
  const cel = (p) => [Math.round((p[0] - x0) / res), Math.round((p[1] - y0) / res)]
  const enLinea = (a, b) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.ceil(L / (res / 2)))
    for (let k = 0; k <= m; k++) {
      const [x, y] = cel([a[0] + ((b[0] - a[0]) * k) / m, a[1] + ((b[1] - a[1]) * k) / m])
      if (x < 0 || y < 0 || x >= w || y >= h || !celdas[y * w + x] || !libre(y * w + x)) return false
    }
    return true
  }
  // intersección de la recta por P con dirección u y la recta por Q con dirección v
  const cruce = (P, u, Q, v) => {
    const den = u[0] * v[1] - u[1] * v[0]
    if (Math.abs(den) < 1e-9) return null
    const s = ((Q[0] - P[0]) * v[1] - (Q[1] - P[1]) * v[0]) / den
    return [P[0] + u[0] * s, P[1] + u[1] * s]
  }
  const dir = (a, b) => [b[0] - a[0], b[1] - a[1]]
  for (let i = 0; i < n - 1; i++) {
    const A = E[i], B = E[i + 1], u = dir(A, B)
    const L = Math.hypot(u[0], u[1])
    if (L < 0.75 || (Math.abs(u[0]) > 1e-6 && Math.abs(u[1]) > 1e-6)) continue
    const nx = Math.abs(u[0]) > 1e-6 ? 0 : 1, ny = 1 - nx   // normal: hacia +y en un tramo horizontal, +x en uno vertical
    // solo cuenta lo más angosto del tramo (una puerta, un paso entre tabiques): ahí importa quedar al medio. Las
    // celdas sin holgura (el vano de la puerta del destino, dentro del muro) no cuentan
    const mu = []
    const m = Math.round(L / res)
    for (let k = 0; k <= m; k++) {
      const [x, y] = cel([A[0] + (u[0] * k) / m, A[1] + (u[1] * k) / m])
      const xa = x + nx, ya = y + ny, xb = x - nx, yb = y - ny
      if (xb < 0 || yb < 0 || xa >= w || ya >= h || !dMuro[y * w + x]) continue
      mu.push([dMuro[y * w + x], dMuro[ya * w + xa] - dMuro[yb * w + xb]])
    }
    if (!mu.length) continue
    const dMin = Math.min(...mu.map((s) => s[0]))
    if (2 * dMin >= ANCHO_CENTRADO) continue
    let suma = 0, cuenta = 0
    for (const [dc, df] of mu) if (dc <= dMin + res * 50) { suma += df; cuenta++ }
    const c = Math.max(-0.5, Math.min(0.5, suma / cuenta / (2 * res * 100)))   // celdas
    const delta = c * res
    if (Math.abs(delta) < 0.02) continue
    const A2 = [A[0] + nx * delta, A[1] + ny * delta], B2 = [B[0] + nx * delta, B[1] + ny * delta]
    const nA = i > 0 ? cruce(A2, u, E[i - 1], dir(E[i - 1], A)) : A2
    const nB = i < n - 2 ? cruce(B2, u, E[i + 2], dir(B, E[i + 2])) : B2
    if (!nA || !nB) continue
    // los tramos vecinos y este conservan su sentido y no pisan muros
    const igual = (p, q, r, s) => (q[0] - p[0]) * (s[0] - r[0]) + (q[1] - p[1]) * (s[1] - r[1]) > 0
    if (!igual(nA, nB, A, B)) continue
    if (i > 0 && !(igual(E[i - 1], nA, E[i - 1], A) && enLinea(E[i - 1], nA))) continue
    if (i < n - 2 && !(igual(nB, E[i + 2], B, E[i + 2]) && enLinea(nB, E[i + 2]))) continue
    if (!enLinea(nA, nB)) continue
    E[i] = nA; E[i + 1] = nB
  }
}

// punta del tramo A→B (A es la punta) movida sobre su recta hasta quedar frente al punto p, si p está a menos de 0,6 m
// de esa recta, el corrimiento es de menos de 0,6 m sin pasar de B y el piso está libre: la línea llega a p con un
// tramo corto en ángulo recto en vez de torcer el tramo. Si no, null.
function puntaRecta(nav, A, B, p) {
  if (!B) return null
  const ux = B[0] - A[0], uy = B[1] - A[1], L2 = ux * ux + uy * uy
  if (L2 < 1e-9) return null
  const t = ((p[0] - A[0]) * ux + (p[1] - A[1]) * uy) / L2
  const P = [A[0] + ux * t, A[1] + uy * t]
  if (t > 0.9 || Math.abs(t) * Math.sqrt(L2) > 0.6 || Math.hypot(p[0] - P[0], p[1] - P[1]) > 0.6) return null
  const cx = Math.round((P[0] - nav.x0) / nav.res), cy = Math.round((P[1] - nav.y0) / nav.res)
  if (cx < 0 || cy < 0 || cx >= nav.w || cy >= nav.h || !nav.celdas[cy * nav.w + cx]) return null
  return sinMuro(nav, P, p) && sinMuro(nav, p, P) ? P : null
}

// ¿el tramo recto a→b (en metros) no pisa muros? Los últimos 30 cm no cuentan: el punto puede estar en el borde del
// mostrador o del muro
function sinMuro(nav, a, b) {
  const { w, h, celdas, res, x0, y0 } = nav
  const L = Math.hypot(b[0] - a[0], b[1] - a[1])
  const n = Math.max(1, Math.ceil(L / (res / 2)))
  for (let k = 0; k <= n; k++) {
    if (L * (1 - k / n) < 0.3) break
    const x = Math.round((a[0] + ((b[0] - a[0]) * k) / n - x0) / res), y = Math.round((a[1] + ((b[1] - a[1]) * k) / n - y0) / res)
    if (x < 0 || y < 0 || x >= w || y >= h || !celdas[y * w + x]) return false
  }
  return true
}

// puerta de un cuarto de origen: sus celdas libres que tocan la franja de paso. Se sale desde ahí y no desde el
// punto de acceso, que puede quedar en un rincón del cuarto separado de la puerta por el mobiliario.
function puertasDe(nav, q, banda) {
  const { w, h, celdas, cuarto } = nav
  const out = []
  if (!q) return out
  for (let i = 0; i < w * h; i++) {
    if (cuarto[i] !== q || !celdas[i]) continue
    const x = i % w, y = (i / w) | 0
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j >= 0 && banda[j] === 1 && cuarto[j] !== q) { out.push(i); break }
    }
  }
  return out
}

// ids = [origen, destino]. Si el destino es un ambiente, la ruta termina en su puerta.
export function buscarRuta(d, desde, hasta, ids = [], opts = {}) {
  const nav = d.nav
  const { w, h, celdas, res, cuarto, red, vereda, dMuro } = nav
  const banda = opts.admin && nav.bandaAdmin ? nav.bandaAdmin : nav.banda
  // un ambiente con ventanilla (Farmacia) no se cruza ni se entra: la ruta empieza o termina en el punto frente a ella
  const vent = (q) => (nav.ventanilla && nav.ventanilla.has(q) ? 0 : q)
  const qO = vent(nav.indice[ids[0]] || 0)      // cuarto de origen: se sale de él
  const qD = vent(nav.indice[ids[1]] || 0)      // cuarto de destino: solo se llega hasta su puerta
  // ruta accesible: sin escalones (gradas y escaleras); el destino puede ser la propia escalera
  const esc = opts.accesible && nav.escalon ? nav.escalon : null
  const pasa = (j) => !!celdas[j] && (banda[j] === 1 || (qO !== 0 && cuarto[j] === qO)) && !(esc && esc[j] && cuarto[j] !== qD)
  const meta = (j) => qD !== 0 && !!celdas[j] && cuarto[j] === qD
  const ini = libreMasCercana(nav, ...celda(nav, desde[0], desde[1]), pasa)
  const fin = qD ? null : libreMasCercana(nav, ...celda(nav, hasta[0], hasta[1]), pasa)
  if (!ini || (!qD && !fin)) return null
  const N = w * h
  const g = new Float32Array(N).fill(Infinity)
  const de = new Int32Array(N).fill(-1)
  const cerrado = new Uint8Array(N)
  const s = ini[1] * w + ini[0]
  const t = fin ? fin[1] * w + fin[0] : -1
  const hx = (i) => {
    if (!fin) return 0
    const x = i % w, y = (i / w) | 0
    const ax = Math.abs(x - fin[0]), ay = Math.abs(y - fin[1])
    return Math.max(ax, ay) + 0.4142 * Math.min(ax, ay)
  }
  const V = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]]
  const aEstrella = (semillas) => {
    g.fill(Infinity); de.fill(-1); cerrado.fill(0)
    const mo = new Monticulo()
    for (const k of semillas) { g[k] = 0; mo.push(k, hx(k)) }
    while (mo.size) {
      const i = mo.pop()
      if (cerrado[i]) continue
      if (qD ? meta(i) : i === t) return i
      cerrado[i] = 1
      const x = i % w, y = (i / w) | 0
      for (const [ddx, ddy, c] of V) {
        const nx = x + ddx, ny = y + ddy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const j = ny * w + nx
        if (cerrado[j] || !(pasa(j) || meta(j))) continue
        if (ddx && ddy && (!celdas[y * w + nx] || !celdas[ny * w + x])) continue
        // la red de las líneas verdes cuesta menos: la ruta la sigue; la franja, apenas más (ver COSTO_FRANJA)
        // la vereda exterior es el último recurso: solo se usa para salir/entrar por fuera si por dentro no hay camino razonable
        const ng = g[i] + c * porPared(nav, j) * (vereda && vereda[j] ? COSTO_VEREDA : enRed(nav, j) || meta(j) ? 1 : COSTO_FRANJA)
        if (ng < g[j]) { g[j] = ng; de[j] = i; mo.push(j, ng + hx(j)) }
      }
    }
    return -1
  }
  // origen en un cuarto cerrado: se sale caminando por dentro del cuarto hasta su puerta; si el punto de acceso quedó
  // encerrado por el mobiliario, se parte de todas sus puertas a la vez
  let porPuertas = false
  let final = aEstrella([s])
  if (final === -1 && qO && !nav.paso[qO]) {
    const puertas = puertasDe(nav, qO, banda)
    if (puertas.length) { porPuertas = true; final = aEstrella(puertas) }
  }
  if (final === -1) return null
  const camino = []
  for (let i = final; i !== -1; i = de[i]) camino.push([i % w, (i / w) | 0])
  camino.reverse()

  // holgura (m) de una celda; sin dMuro (datos viejos) no se exige
  const holgura = (j) => (dMuro ? dMuro[j] / 100 : Infinity)

  // holgura pedida en cada punto del camino: la del camino de la rejilla en ese lugar (la menor de las celdas vecinas
  // del camino), salvo la tolerancia (ver holguraPedida). El camino de la rejilla va por el eje de los pasillos
  const hc = camino.map(([x, y]) => holgura(y * w + x))
  const VENT = 3   // celdas del camino a cada lado que cuentan para la holgura local
  const hl = new Float64Array(camino.length)
  for (let q = 0; q < camino.length; q++) {
    let m = Infinity
    for (let i = Math.max(0, q - VENT); i <= Math.min(camino.length - 1, q + VENT); i++) m = Math.min(m, hc[i])
    hl[q] = holguraPedida(m)
  }

  // 1) franja: celdas a menos de ANCHO_FRANJA pasos del camino, con la holgura pedida en el punto del camino del que
  // se llega (en una puerta, la de la puerta). Las celdas del cuarto de destino solo valen si son la última del camino:
  // la línea no corta por dentro del destino.
  const idx = trabajo(nav).idx
  const celdasF = [], distF = [], srcF = []
  const ultima = camino[camino.length - 1][1] * w + camino[camino.length - 1][0]
  const valeEn = (j) => pasa(j) || j === ultima
  for (let q = 0; q < camino.length; q++) {
    const j = camino[q][1] * w + camino[q][0]
    if (idx[j] === -1) { idx[j] = celdasF.length; celdasF.push(j); distF.push(0); srcF.push(q) }
  }
  for (let k = 0; k < celdasF.length; k++) {
    const i = celdasF[k], dd = distF[k]
    if (dd >= ANCHO_FRANJA) continue
    const x = i % w, y = (i / w) | 0
    for (const [ddx, ddy] of DIRS) {
      const nx = x + ddx, ny = y + ddy
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      const j = ny * w + nx
      if (idx[j] !== -1 || !valeEn(j)) continue
      idx[j] = celdasF.length; celdasF.push(j); distF.push(dd + 1); srcF.push(srcF[k])
    }
  }
  const nF = celdasF.length
  const permitida = new Uint8Array(nF)
  for (let k = 0; k < nF; k++) permitida[k] = distF[k] === 0 || holgura(celdasF[k]) >= hl[srcF[k]] - 1e-6 ? 1 : 0

  // 2) búsqueda con giros: estado = (celda de la franja, dirección de llegada). Cada paso cuesta lo mismo que en la
  // primera búsqueda y cada giro suma GIRO_FIJO más GIRO_45 por cada 45° (un giro de 90° cuesta menos que dos de 45°
  // seguidos: las esquinas quedan en ángulo recto y no recortadas). Vecinos, costo y distancia a la meta de cada celda
  // de la franja se calculan una sola vez
  const vec = new Int32Array(nF * 8).fill(-1)
  const costoF = new Float32Array(nF), hF = new Float32Array(nF)
  const fx = ultima % w, fy = (ultima / w) | 0
  for (let k = 0; k < nF; k++) {
    const i = celdasF[k], x = i % w, y = (i / w) | 0
    costoF[k] = porPared(nav, i) * (vereda && vereda[i] ? COSTO_VEREDA : enRed(nav, i) || meta(i) ? 1 : COSTO_FRANJA)
    const ax = Math.abs(x - fx), ay = Math.abs(y - fy)
    hF[k] = Math.max(ax, ay) + 0.4142 * Math.min(ax, ay)
    for (let nd = 0; nd < 8; nd++) {
      const ddx = DIRS[nd][0], ddy = DIRS[nd][1]
      const nx = x + ddx, ny = y + ddy
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      const kj = idx[ny * w + nx]
      if (kj === -1 || !permitida[kj]) continue
      if (ddx && ddy && (!celdas[y * w + nx] || !celdas[ny * w + x])) continue
      vec[k * 8 + nd] = kj
    }
  }
  const PASO = DIRS.map((d) => d[2])
  const NE = nF * 9   // dirección 8: el inicio, sin dirección
  const gE = new Float32Array(NE).fill(Infinity)
  const deE = new Int32Array(NE).fill(-1)
  const cerradoE = new Uint8Array(NE)
  const kIni = idx[camino[0][1] * w + camino[0][0]]
  const kFin = idx[ultima]
  const mo = new Monticulo()
  gE[kIni * 9 + 8] = 0
  mo.push(kIni * 9 + 8, hF[kIni])
  let finE = -1
  while (mo.size) {
    const e = mo.pop()
    if (cerradoE[e]) continue
    cerradoE[e] = 1
    const k = (e / 9) | 0, dir = e - k * 9
    if (k === kFin) { finE = e; break }
    const ge = gE[e]
    for (let nd = 0; nd < 8; nd++) {
      const kj = vec[k * 8 + nd]
      if (kj === -1) continue
      let giro = 0
      if (dir !== 8) { const g = nd > dir ? nd - dir : dir - nd; giro = g > 4 ? 8 - g : g }
      if (giro > 2) continue   // nada de vueltas cerradas (más de 90°) dentro de la línea
      const ej = kj * 9 + nd
      if (cerradoE[ej]) continue
      const ng = ge + PASO[nd] * costoF[kj] + (giro ? GIRO_FIJO + GIRO_45 * giro : 0)
      if (ng < gE[ej]) { gE[ej] = ng; deE[ej] = e; mo.push(ej, ng + hF[kj]) }
    }
  }
  // camino ortogonal (o el de la rejilla, si la búsqueda no llega: no debería pasar, el camino entero está en la franja)
  let celdasO
  if (finE !== -1) {
    celdasO = []
    for (let e = finE; e !== -1; e = deE[e]) celdasO.push(celdasF[(e / 9) | 0])
    celdasO.reverse()
  } else celdasO = camino.map(([x, y]) => y * w + x)
  for (const j of celdasF) idx[j] = -1
  // vértices: donde cambia la dirección
  const aMetros = (j) => [nav.x0 + (j % w) * res, nav.y0 + ((j / w) | 0) * res]
  const esquinas = [aMetros(celdasO[0])]
  for (let q = 1; q < celdasO.length - 1; q++) {
    const a = celdasO[q - 1], b = celdasO[q], c = celdasO[q + 1]
    if (b - a !== c - b) esquinas.push(aMetros(b))
  }
  if (celdasO.length > 1) esquinas.push(aMetros(celdasO[celdasO.length - 1]))
  if (dMuro) centrarTramos(nav, esquinas, (j) => pasa(j) || meta(j))

  // la línea empieza en el origen: si la rejilla arrancó lejos de él (en la puerta o en la celda libre más cercana), se
  // agrega ese tramo (en ángulo, ver unirOrto) en vez de mover la primera esquina, que torcía el primer tramo. Si ese
  // tramo atravesaría un muro (punto de acceso en un rincón del cuarto o sobre el mostrador), la línea empieza en la
  // puerta o en el piso libre junto al punto
  // Si el punto queda a un paso del primer tramo, ese tramo se alarga o acorta hasta quedar frente al punto y se entra
  // en ángulo recto (ver puntaRecta).
  const [ex, ey] = esquinas[0]
  const dIni = Math.hypot(ex - desde[0], ey - desde[1])
  if (dIni > 0.01) {
    const P = puntaRecta(nav, esquinas[0], esquinas[1], desde)
    if (P) {
      esquinas[0] = P
      if (Math.hypot(P[0] - desde[0], P[1] - desde[1]) > 0.01) esquinas.unshift([desde[0], desde[1]])
    } else if (dIni <= 0.3 || sinMuro(nav, esquinas[0], desde)) {
      const ida = unirOrto(nav, desde, esquinas[0])
      esquinas.unshift([desde[0], desde[1]], ...ida.slice(0, -1))
    }
  }
  // el destino suelto (un lugar, una ventanilla) se une solo si no atraviesa un muro: un punto marcado sobre el
  // mostrador o la pared queda del otro lado, y la ruta termina en el piso frente a él
  if (!qD) {
    const n = esquinas.length
    const u = esquinas[n - 1]
    const dFin = Math.hypot(hasta[0] - u[0], hasta[1] - u[1])
    if (dFin > 0.01) {
      const P = puntaRecta(nav, esquinas[n - 1], esquinas[n - 2], hasta)
      if (P) {
        esquinas[n - 1] = P
        if (Math.hypot(P[0] - hasta[0], P[1] - hasta[1]) > 0.01) esquinas.push([hasta[0], hasta[1]])
      } else if (dFin <= 0.3 || sinMuro(nav, u, hasta)) esquinas.push(...unirOrto(nav, u, [hasta[0], hasta[1]]))
    }
  }
  // sin curvas: la línea dibujada es la de las esquinas
  const pts = esquinas.map((p) => [p[0], p[1]])

  let metros = 0
  for (let i = 1; i < pts.length; i++) metros += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  return { pts, esquinas, metros }
}

// indicaciones paso a paso: giros reales (sobre las esquinas de la línea) y ambientes por donde se pasa
export function indicaciones(d, ruta, origen, destino) {
  const P = ruta.esquinas || ruta.pts
  // cada paso lleva «en»: metros desde el inicio del tramo hasta donde ocurre (el giro o la llegada); con eso la
  // barra de navegación muestra la próxima indicación y cuánto falta para ella
  // un punto libre del plano (el tótem puesto en cualquier sitio) se llama «Junto a …»: sale «desde aquí, junto a …»
  const desde = origen.libre ? `aquí, ${origen.nombre.charAt(0).toLowerCase()}${origen.nombre.slice(1)}` : origen.nombre
  const pasos = [{ tipo: 'inicio', texto: `Sal desde ${desde}`, en: 0 }]
  let acum = 0
  let tot = 0
  let zona = null
  for (let i = 1; i < P.length; i++) {
    const [ax, ay] = P[i - 1], [bx, by] = P[i]
    const l = Math.hypot(bx - ax, by - ay)
    acum += l
    tot += l
    const amb = ambienteEn(d, [(ax + bx) / 2, (ay + by) / 2])
    if (amb && amb.nombre && (amb.cat === 'circulacion' || amb.cat === 'espera')) zona = amb.nombre
    if (i < P.length - 1) {
      const [cx, cy] = P[i + 1]
      const a1 = Math.atan2(by - ay, bx - ax), a2 = Math.atan2(cy - by, cx - bx)
      let da = ((a2 - a1) * 180) / Math.PI
      while (da > 180) da -= 360
      while (da < -180) da += 360
      if (Math.abs(da) > 35 && acum > 1.5) {
        const lado = da > 0 ? 'izquierda' : 'derecha'
        const donde = ambienteEn(d, [bx, by])
        const en = donde && donde.nombre && donde.id !== destino.id ? ` en ${donde.nombre}` : ''
        pasos.push({ tipo: 'camina', texto: `Camina ${Math.max(1, Math.round(acum))} m${zona ? ` por ${zona}` : ''}`, en: tot })
        pasos.push({ tipo: lado, texto: `Gira a la ${lado}${en}`, en: tot })
        acum = 0
      }
    }
  }
  if (acum > 0.5) pasos.push({ tipo: 'camina', texto: `Camina ${Math.max(1, Math.round(acum))} m${zona ? ` por ${zona}` : ''}`, en: tot })
  pasos.push({ tipo: 'fin', texto: `Llegaste a la puerta de ${destino.nombre}`, en: tot })
  // juntar "camina" seguidos
  const out = []
  for (const p of pasos) {
    const u = out[out.length - 1]
    if (u && u.tipo === 'camina' && p.tipo === 'camina') { u.texto = p.texto; u.en = p.en }
    else out.push(p)
  }
  return out
}

/**
 * Próxima indicación del recorrido: la primera maniobra (giro, cambio de piso o llegada) que todavía no se alcanza.
 * @param pasos pasos del tramo (con «en», en metros de las esquinas de la ruta)
 * @param s metros caminados según el personaje; L largo de la ruta dibujada (algo distinto al de las esquinas)
 * @returns { k, paso, faltan } índice del paso, el paso y los metros que faltan para llegar a él
 */
export function proximoPaso(pasos, s, L) {
  if (!pasos?.length) return null
  const largo = pasos[pasos.length - 1].en || 0
  const k = largo > 0 && L > 0 ? L / largo : 1
  for (let i = 0; i < pasos.length; i++) {
    const p = pasos[i]
    if (p.tipo === 'inicio' || p.tipo === 'camina') continue
    const faltan = (p.en ?? 0) * k - s
    if (faltan > 0.8 || i === pasos.length - 1) return { k: i, paso: p, faltan: Math.max(0, faltan) }
  }
  return null
}

/**
 * Metros caminando desde un punto hasta la puerta de varios ambientes a la vez (una sola búsqueda, Dijkstra).
 * Sirve para elegir el ascensor o la escalera: se mide la distancia a todas sus paradas del piso en una pasada.
 * @param objetivos ids de ambientes (paradas de ascensores o escaleras)
 * @returns { [id]: metros } solo de los que se alcanzan
 */
export function metrosHasta(d, desde, idOrigen, objetivos, opts = {}) {
  const nav = d.nav
  const { w, h, celdas, res, cuarto, red, vereda, dMuro } = nav
  const banda = opts.admin && nav.bandaAdmin ? nav.bandaAdmin : nav.banda
  const vent = (q) => (nav.ventanilla && nav.ventanilla.has(q) ? 0 : q)
  const qO = vent(nav.indice[idOrigen] || 0)
  const metaDe = new Map()
  for (const id of objetivos) { const q = nav.indice[id]; if (q) metaDe.set(q, id) }
  const esc = opts.accesible && nav.escalon ? nav.escalon : null
  const pasa = (j) => !!celdas[j] && (banda[j] === 1 || (qO !== 0 && cuarto[j] === qO)) && !(esc && esc[j])
  const ini = libreMasCercana(nav, ...celda(nav, desde[0], desde[1]), pasa)
  const out = {}
  if (!ini) return out
  const N = w * h
  const g = new Float32Array(N).fill(Infinity)
  const m = new Float32Array(N)
  const cerrado = new Uint8Array(N)
  const s = ini[1] * w + ini[0]
  const mo = new Monticulo()
  const semillas = qO && !nav.paso[qO] ? puertasDe(nav, qO, banda) : []
  for (const k of semillas.length ? semillas : [s]) { g[k] = 0; mo.push(k, 0) }
  const V = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]]
  let faltan = metaDe.size
  while (mo.size && faltan > 0) {
    const i = mo.pop()
    if (cerrado[i]) continue
    cerrado[i] = 1
    const q = cuarto[i]
    if (metaDe.has(q) && !(metaDe.get(q) in out)) { out[metaDe.get(q)] = m[i]; faltan--; continue }
    const x = i % w, y = (i / w) | 0
    for (const [ddx, ddy, c] of V) {
      const nx = x + ddx, ny = y + ddy
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      const j = ny * w + nx
      const esMeta = metaDe.has(cuarto[j]) && !!celdas[j]
      if (cerrado[j] || !(pasa(j) || esMeta)) continue
      if (ddx && ddy && (!celdas[y * w + nx] || !celdas[ny * w + x])) continue
      const ng = g[i] + c * porPared(nav, j) * (vereda && vereda[j] ? COSTO_VEREDA : enRed(nav, j) || esMeta ? 1 : COSTO_FRANJA)
      if (ng < g[j]) { g[j] = ng; m[j] = m[i] + c * res; mo.push(j, ng) }
    }
  }
  return out
}
