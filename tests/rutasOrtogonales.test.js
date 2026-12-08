// Rutas ortogonales (node --test): la línea solo tiene tramos rectos a 0°, 45°, 90° o 135° respecto a los muros del
// piso, con dobleces en ángulo y sin curvas, en todos los pisos (ver buscarRuta en ruta.js).
import './fetchPublic.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cargarDatos, cargarEdificio, usarGeo } from '../src/pb/datos.js'
import { buscarRuta, metrosHasta } from '../src/pb/ruta.js'
import { rutaEdificio } from '../src/pb/rutaEdificio.js'
import { holguraMuros } from '../scripts/medir_rutas.mjs'

const eb = await cargarEdificio()
const pisos = {}
for (const p of eb.pisos.filter((x) => x.disponible)) pisos[p.id] = await cargarDatos(null, { pisoId: p.id })
usarGeo(pisos.PB.geo)
const PB = pisos.PB
const p1 = PB.entradas.find((e) => e.id === 'entrada-puerta-1')
const ORIGEN = { piso: 'PB', punto: [p1.x, p1.y], id: p1.id }
const am = (pid, id) => pisos[pid].ambientes.find((a) => a.id === id)
const pto = (pid, id) => ({ piso: pid, punto: am(pid, id).dest, id })
const ir = (o, de) => rutaEdificio({ edificio: PB.edificio, pisos, origen: o, destino: de, buscar: buscarRuta, medir: metrosHasta })
const destinos = (pid) => pisos[pid].ambientes.filter((a) => a.nombre && a.dest && !a.personal && !a.oculto && !a.eliminado && a.cat !== 'ascensores')

// marco del piso: la dirección dominante de los muros (en grados, módulo 90), pesada por el largo de cada lado
function marco(d) {
  const H = new Float64Array(180)   // medio grado
  for (const mu of d.muros || []) for (const r of mu) for (let i = 1; i < r.length; i++) {
    const dx = r[i][0] - r[i - 1][0], dy = r[i][1] - r[i - 1][1], l = Math.hypot(dx, dy)
    if (l < 0.3) continue
    H[Math.floor(((((Math.atan2(dy, dx) * 180) / Math.PI) % 90) + 90) % 90 * 2)] += l
  }
  let k = 0
  for (let i = 1; i < 180; i++) if (H[i] > H[k]) k = i
  const a = k / 2 + 0.25
  return a > 45 ? a - 90 : a
}

// error de cada tramo (grados) respecto al múltiplo de 45° más cercano en el marco; sin los tramos de entrada y
// salida de menos de 1 m (la puerta)
function errores(pts, base) {
  const out = []
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0], dy = pts[i][1] - pts[i - 1][1], l = Math.hypot(dx, dy)
    if (l < 1e-3 || ((i === 1 || i === pts.length - 1) && l < 1)) continue
    const a = (Math.atan2(dy, dx) * 180) / Math.PI - base
    out.push({ i, l, e: Math.abs(a - 45 * Math.round(a / 45)) })
  }
  return out
}

// muestra de rutas: desde la Puerta 1 a uno de cada pocos destinos de cada piso (las de otros pisos pasan por la PB)
const muestra = []
for (const pid of Object.keys(pisos)) {
  const L = destinos(pid)
  const paso = Math.max(1, Math.floor(L.length / 18))
  for (let i = 0; i < L.length; i += paso) muestra.push([pid, L[i]])
}

test('el plano de cada piso va alineado con la rejilla (marco a menos de 1° de los ejes)', () => {
  for (const [pid, d] of Object.entries(pisos)) assert.ok(Math.abs(marco(d)) < 1, `${pid}: marco ${marco(d)}°`)
})

test('en una muestra de rutas de todos los pisos, cada tramo va a 0°, 45°, 90° o 135° (±2°) y no hay curvas', () => {
  const malas = []
  let tramos = 0, rutas = 0
  for (const [pid, a] of muestra) {
    const r = ir(ORIGEN, pto(pid, a.id))
    if (!r || r.sinRuta) continue
    rutas++
    for (const t of r.tramos) {
      // sin curvas: la línea dibujada es la de las esquinas
      assert.equal(t.pts.length, t.esquinas.length, `${pid} ${a.nombre}: la línea dibujada tiene puntos de más`)
      const base = marco(pisos[t.piso])
      for (const { i, l, e } of errores(t.pts, base)) {
        tramos++
        if (e > 2) malas.push(`${t.piso} → ${a.nombre}: tramo ${i} de ${l.toFixed(2)} m a ${e.toFixed(1)}°`)
      }
    }
  }
  assert.ok(rutas > 60, `${rutas} rutas`)
  assert.ok(tramos > 300, `${tramos} tramos`)
  assert.deepEqual(malas, [])
})

test('las rutas ortogonales de la muestra no pisan muros', () => {
  const malas = []
  for (const [pid, a] of muestra) {
    const r = ir(ORIGEN, pto(pid, a.id))
    if (!r || r.sinRuta) continue
    for (const t of r.tramos) {
      const d = pisos[t.piso], n = d.nav
      // por la rejilla: cada 12,5 cm sobre piso libre (sin los últimos 30 cm, el borde de la puerta o del mostrador)
      const P = t.pts
      let L = 0
      for (let i = 1; i < P.length; i++) L += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])
      let s = 0
      for (let i = 1; i < P.length; i++) {
        const [ax, ay] = P[i - 1], [bx, by] = P[i], l = Math.hypot(bx - ax, by - ay)
        for (let u = 0; u < l; u += 0.125) {
          if (s + u < 0.3 || s + u > L - 0.3) continue
          const x = Math.round((ax + ((bx - ax) * u) / l - n.x0) / n.res), y = Math.round((ay + ((by - ay) * u) / l - n.y0) / n.res)
          if (!n.celdas[y * n.w + x]) { malas.push(`${t.piso} → ${a.nombre} en (${(ax + ((bx - ax) * u) / l).toFixed(2)}, ${(ay + ((by - ay) * u) / l).toFixed(2)})`); break }
        }
        s += l
      }
      // por los muros dibujados (salvo los baños de minusválidos de la PB, que se alcanzan por dentro de los SS.HH.)
      const h = holguraMuros(d, P)
      if (h.dentro >= 0.1 && !(t.piso === 'PB' && ['a90', 'a91', 'a219'].includes(a.id))) malas.push(`${t.piso} → ${a.nombre}: ${h.dentro.toFixed(2)} m dentro de un muro`)
    }
  }
  assert.deepEqual(malas, [])
})

test('Puerta 1 → Módulo 01 · Gestión Privados: cruza los halls con tramos rectos en ángulo, sin la S de antes', () => {
  const a = PB.ambientes.find((x) => x.nombre === 'Módulo 01 · Gestión Privados')
  const r = buscarRuta(PB, ORIGEN.punto, a.dest, [ORIGEN.id, a.id])
  assert.ok(r)
  const e = errores(r.pts, 0)
  assert.ok(e.every((x) => x.e < 1e-6), JSON.stringify(e))
  // pocos dobleces: una salida, la diagonal del Hall Puerta 1, una L hasta el módulo (antes: 5 quiebres y 3 curvas)
  assert.ok(r.esquinas.length <= 7, `${r.esquinas.length} esquinas`)
  assert.ok(holguraMuros(PB, r.pts).minima >= 0.6)
})
