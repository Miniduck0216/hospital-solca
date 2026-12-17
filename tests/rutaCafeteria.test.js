// Cafetería del subsuelo (node --test): el muro que la separa del Comedor Personal llega entero hasta el muro sur (lo
// cierra MUROS_EXTRA en planta_real/pisos/exportar_piso.py) y la ruta va por los pasillos hasta su puerta del lado
// este, sin cruzar el comedor, desde los ascensores, la escalera y la Puerta 1.
import './fetchPublic.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cargarDatos, cargarEdificio, usarGeo } from '../src/pb/datos.js'
import { buscarRuta, metrosHasta } from '../src/pb/ruta.js'
import { rutaEdificio } from '../src/pb/rutaEdificio.js'
import { revisar } from '../scripts/medir_rutas.mjs'

await cargarEdificio()
const pisos = { PB: await cargarDatos(null, { pisoId: 'PB' }), SB: await cargarDatos(null, { pisoId: 'SB' }) }
usarGeo(pisos.PB.geo)
const sb = pisos.SB
const amb = (id) => sb.ambientes.find((a) => a.id === id)
const CAFETERIA = amb('a28'), COMEDOR = amb('a6')
const cuartoEn = ([x, y]) => {
  const n = sb.nav
  return n.cuarto[Math.round((y - n.y0) / n.res) * n.w + Math.round((x - n.x0) / n.res)]
}
// puntos cada 10 cm de la línea
const densa = (pts) => pts.slice(1).flatMap((b, i) => {
  const a = pts[i], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1))
  return Array.from({ length: k + 1 }, (_, j) => [a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k])
})
const dentro = ([x, y], pg) => pg.reduce((si, r) => {
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) si = !si
  }
  return si
}, false)

test('el muro entre el Comedor Personal y la Cafetería es continuo de norte a sur', () => {
  for (let y = 27.5; y < 42.8; y += 0.1) {
    assert.ok(sb.muros.some((m) => dentro([96.4, y], m)), `hueco en y ${y.toFixed(1)}`)
  }
  const xs = (a) => a.pg.flat().map((p) => p[0])
  assert.ok(Math.max(...xs(COMEDOR)) <= 96.23, 'el comedor pasa al otro lado del muro')
  assert.ok(Math.min(...xs(CAFETERIA)) >= 96.58, 'la cafetería se mete en el muro')
})

const p1 = pisos.PB.entradas.find((e) => e.id === 'entrada-puerta-1')
const desde = (piso, punto, id) => ({ piso, punto, id })
const ORIGENES = {
  'Ascensores del Hall': desde('SB', amb('a116').dest, 'a116'),
  'Ascensores norte': desde('SB', amb('a117').dest, 'a117'),
  'Escalera del Hall': desde('SB', amb('a54').dest, 'a54'),
  'Puerta 1 (por ascensor)': desde('PB', [p1.x, p1.y], p1.id),
  'Puerta 1 (por escalera)': desde('PB', [p1.x, p1.y], p1.id),
}
for (const [nombre, origen] of Object.entries(ORIGENES)) {
  test(`${nombre} → Cafetería: por el pasillo y la puerta este, sin cruzar el comedor`, () => {
    const r = rutaEdificio({
      edificio: pisos.PB.edificio, pisos, origen, destino: desde('SB', CAFETERIA.dest, 'a28'),
      via: nombre.includes('escalera') ? 'escalera' : 'ascensor', buscar: buscarRuta, medir: metrosHasta,
    })
    assert.ok(r && !r.sinRuta, 'sin ruta')
    const { pts } = r.tramos.at(-1)
    const linea = densa(pts)
    assert.ok(linea.every((p) => cuartoEn(p) !== sb.nav.indice.a6), 'cruza el Comedor Personal')
    // pasillo entre Lactancia · Call Center y los comedores, y pasillo este de la cafetería
    assert.ok(linea.some(([x, y]) => x > 93 && x < 97 && y > 42.8 && y < 44.3), 'no va por el pasillo de Lactancia')
    assert.ok(linea.some(([x, y]) => x > 99.8 && x < 102.8 && y > 33 && y < 42), 'no baja por el pasillo este')
    // entra por la puerta del lado este (x 99,6; y 33,5 a 34,9) o termina frente a ella
    const u = pts.at(-1)
    assert.ok(Math.abs(u[0] - 99.6) < 2.5 && u[1] > 33 && u[1] < 36 || cuartoEn(u) === sb.nav.indice.a28, `termina en ${u}`)
    const cruces = linea.filter((p, i) => i && (p[0] - 99.6) * (linea[i - 1][0] - 99.6) < 0 && p[1] < 42.6)
    assert.ok(cruces.every(([, y]) => y > 33.4 && y < 35), `entra por y ${cruces.map((c) => c[1])}`)
    assert.deepEqual(revisar(sb, pts, origen.piso === 'SB' ? origen.id : r.vertical.conector.paradas.find((p) => p.piso === 'SB').ambiente, 'a28'), [])
    console.log(`${nombre}: ${r.metros.toFixed(1)} m · ${pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}`)
  })
}
