// Rutas rectas por la mitad del pasillo (node --test): el costo crece al alejarse del eje de cada pasillo en proporción
// a su ancho (costoCentro en datos.js) y la línea estirada conserva la holgura del camino de la rejilla (ruta.js).
import './fetchPublic.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cargarDatos, cargarEdificio, usarGeo, ambienteEn, anchoLocal, TOPE_ANCHO } from '../src/pb/datos.js'
import { buscarRuta, metrosHasta } from '../src/pb/ruta.js'
import { rutaEdificio } from '../src/pb/rutaEdificio.js'

const eb = await cargarEdificio()
const pisos = {}
for (const p of eb.pisos.filter((x) => x.disponible)) pisos[p.id] = await cargarDatos(null, { pisoId: p.id })
usarGeo(pisos.PB.geo)
const d = pisos.PB
const am = (pid, id) => pisos[pid].ambientes.find((a) => a.id === id)
const pto = (pid, id) => ({ piso: pid, punto: am(pid, id).dest, id })
const ir = (o, de) => rutaEdificio({ edificio: d.edificio, pisos, origen: o, destino: de, buscar: buscarRuta, medir: metrosHasta })

// puntos de la línea cada 25 cm, con los metros desde el inicio
function muestras(pts) {
  const out = []
  let s = 0
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], l = Math.hypot(bx - ax, by - ay)
    for (let t = 0; t < l; t += 0.25) out.push({ x: ax + ((bx - ax) * t) / l, y: ay + ((by - ay) * t) / l, s: s + t })
    s += l
  }
  return { out, L: s }
}
const celda = (n, x, y) => Math.round((y - n.y0) / n.res) * n.w + Math.round((x - n.x0) / n.res)
// giros de más de 5° en la línea estirada (sin contar el primero y el último punto)
function quiebres(P) {
  let k = 0
  for (let i = 1; i < P.length - 1; i++) {
    let a = Math.atan2(P[i + 1][1] - P[i][1], P[i + 1][0] - P[i][0]) - Math.atan2(P[i][1] - P[i - 1][1], P[i][0] - P[i - 1][0])
    while (a > Math.PI) a -= 2 * Math.PI
    while (a < -Math.PI) a += 2 * Math.PI
    if (Math.abs(a) > (5 * Math.PI) / 180) k++
  }
  return k
}
// ondas: cambios de sentido de giro (izquierda ↔ derecha) en la línea dibujada
function ondas(P) {
  let k = 0, ult = 0
  for (let i = 1; i < P.length - 1; i++) {
    const c = (P[i][0] - P[i - 1][0]) * (P[i + 1][1] - P[i][1]) - (P[i][1] - P[i - 1][1]) * (P[i + 1][0] - P[i][0])
    const l = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]) * Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1])
    if (!l || Math.abs(c / l) < Math.sin(Math.PI / 180)) continue
    const sg = Math.sign(c)
    if (ult && sg !== ult) k++
    ult = sg
  }
  return k
}

test('anchoLocal: en el Pasillo Central (unos 4,5 m de ancho) el medio ancho es el tope, junto al muro también', () => {
  const n = d.nav, R = anchoLocal(n)
  // un punto del eje y uno a medio metro del muro valen lo mismo: el ancho es del pasillo, no de la celda
  const eje = celda(n, 53.6, 60)
  assert.ok(n.dMuro[eje] >= 200, `holgura del eje ${n.dMuro[eje]}`)
  assert.equal(R[eje], TOPE_ANCHO)
  const cerca = celda(n, 51.9, 60)
  assert.ok(n.dMuro[cerca] < 100 && R[cerca] === TOPE_ANCHO)
  // fuera de la franja (muros, cuartos cerrados) no hay ancho
  assert.equal(R[celda(n, 50.6, 60)] * (n.dMuro[celda(n, 50.6, 60)] ? 1 : 0), 0)
  // y el costo es mínimo en el eje y crece hacia el muro
  assert.ok(n.pesoPared[eje] < 1.01 && n.pesoPared[cerca] > 1.5)
})

test('Hall Puerta 1 · Información → Cirugía Laparoscópica: por la mitad del Pasillo Central, recta y con un giro limpio', () => {
  const r = buscarRuta(d, am('PB', 'a5').dest, am('PB', 'a41').dest, ['a5', 'a41'])
  assert.ok(r)
  const n = d.nav
  const enPasillo = muestras(r.pts).out.filter((p) => p.y > 52 && p.y < 74 && ambienteEn(d, [p.x, p.y])?.id === 'a3')
  assert.ok(enPasillo.length > 60, `${enPasillo.length} puntos en el Pasillo Central`)
  // antes iba pegada al lado oeste: a 0,75 m del muro en un pasillo de 4,5 m
  const min = Math.min(...enPasillo.map((p) => n.dMuro[celda(n, p.x, p.y)])) / 100
  assert.ok(min >= 1.3, `se acerca a ${min} m del muro`)
  // recta: en 22 m de Pasillo Central no se corre más de 50 cm de lado (antes, 1,16 m)
  const xs = enPasillo.map((p) => p.x)
  assert.ok(Math.max(...xs) - Math.min(...xs) <= 0.5, `se corre ${(Math.max(...xs) - Math.min(...xs)).toFixed(2)} m`)
  // antes: 5 quiebres y 3 ondas
  assert.ok(quiebres(r.esquinas) <= 3, `${quiebres(r.esquinas)} quiebres`)
  assert.ok(ondas(r.pts) <= 1, `${ondas(r.pts)} ondas`)
})

test('la ruta va por el eje: en los pasillos de la muestra la holgura no baja del medio ancho menos 35 cm en promedio', () => {
  const casos = [
    ['PB', pto('PB', 'a5'), pto('PB', 'a41')],
    ['PB', pto('PB', 'a5'), pto('PB', 'a51')],
    ['PB', pto('PB', 'a5'), pto('PB', 'a46')],
    ['P1', pto('P1', 'a26'), pto('PB', 'a5')],
  ]
  const Rs = {}
  for (const [pid, o, de] of casos) {
    const r = ir(o, de)
    assert.ok(r && !r.sinRuta, `${o.id} → ${de.id}`)
    const t = r.tramos.find((x) => x.piso === pid)
    const n = pisos[pid].nav
    const R = (Rs[pid] ||= anchoLocal(n))
    const { out, L } = muestras(t.pts)
    // sin los 2 m de cada punta (la salida del cuarto y la entrada por la puerta)
    const dev = out.filter((p) => p.s > 2 && p.s < L - 2).map((p) => {
      const j = celda(n, p.x, p.y)
      return (R[j] - Math.min(n.dMuro[j], R[j])) / 100
    })
    const media = dev.reduce((a, b) => a + b, 0) / dev.length
    assert.ok(media <= 0.35, `${pid} ${o.id} → ${de.id}: ${media.toFixed(2)} m del eje en promedio`)
  }
})

test('Hab 101 (Piso 1) → ascensores: rodea los SS.HH. por el norte, no cruza la puerta de emergencia cerrada, pocos quiebres', () => {
  const r = ir(pto('P1', 'a26'), pto('PB', 'a5'))
  assert.ok(r && !r.sinRuta)
  const t = r.tramos[0]
  assert.equal(t.piso, 'P1')
  // puerta doble cerrada (CERRAR en planta_real/pisos/ajustes.py): de (70,4; 52,88) a (71,7; 52,92)
  const A = [70.4, 52.88], B = [71.7, 52.92]
  const cruza = (P, Q) => {
    const o = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
    return o(P, Q, A) !== o(P, Q, B) && o(A, B, P) !== o(A, B, Q)
  }
  for (let i = 1; i < t.pts.length; i++) assert.ok(!cruza(t.pts[i - 1], t.pts[i]), 'cruza la puerta cerrada')
  // por el norte: pasa por encima del bloque de SS.HH.
  assert.ok(Math.max(...t.pts.map((p) => p[1])) > 57)
  // antes: 7 quiebres y 7 ondas. Con la línea ortogonal (solo 0°, 45° y 90°) la salida de la habitación y la llegada a
  // los ascensores llevan un tramo a 45° cada una: 6 quiebres
  assert.ok(quiebres(t.esquinas) <= 6, `${quiebres(t.esquinas)} quiebres`)
  assert.ok(ondas(t.pts) <= 4, `${ondas(t.pts)} ondas`)
})

test('ruta accesible por el eje: sin escalones y sin pisar muros', () => {
  const n = d.nav
  for (const id of ['a41', 'a51', 'a46']) {
    const r = buscarRuta(d, am('PB', 'a5').dest, am('PB', id).dest, ['a5', id], { accesible: true })
    assert.ok(r, id)
    for (const p of muestras(r.pts).out) {
      const j = celda(n, p.x, p.y)
      assert.ok(n.celdas[j], `${id} pisa un muro en (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`)
      assert.ok(!n.escalon || !n.escalon[j], `${id} pasa por un escalón`)
    }
  }
})
