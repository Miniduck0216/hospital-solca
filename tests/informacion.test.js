// Información del hall de la Puerta 1 (node --test): el hall se llama solo «Hall Puerta 1» e «Información» es el
// escritorio curvo de su lado noreste, un lugar propio (L-pb-informacion). La ruta a Información termina frente al
// escritorio, del lado del hall, sin cruzarlo; los enlaces y destinos que mandaban al hall (a5) van al escritorio.
import './fetchPublic.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cargarDatos, dentro, usarGeo } from '../src/pb/datos.js'
import { buscarRuta } from '../src/pb/ruta.js'
import { buscarLugar } from '../src/pb/guia.js'
import { lugarDestino } from '../src/pb/elegir.js'
import { revisar } from '../scripts/medir_rutas.mjs'

const d = await cargarDatos()
usarGeo(d.geo)
const amb = (id) => d.ambientes.find((a) => a.id === id)
const puerta1 = d.entradas.find((e) => e.id === 'entrada-puerta-1')
const info = amb('L-pb-informacion')

// el escritorio: el mueble curvo del hall (de 57,6 a 62,3 en x y de 46,7 a 52,7 en y)
const escritorio = d.muebles.map((m) => m.pg[0]).find((r) => {
  const xs = r.map((p) => p[0]), ys = r.map((p) => p[1])
  return Math.abs(Math.min(...xs) - 57.63) < 0.1 && Math.abs(Math.max(...xs) - 62.28) < 0.1 && Math.abs(Math.min(...ys) - 46.66) < 0.1
})

const distSeg = ([x, y], [ax, ay], [bx, by]) => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy
  const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0
  return Math.hypot(x - ax - t * dx, y - ay - t * dy)
}
const distEscritorio = (p) => (dentro(p, escritorio) ? 0 : Math.min(...escritorio.slice(1).map((q, i) => distSeg(p, escritorio[i], q))))
const cruza = (a, b, c, e) => {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]))
  return o(a, b, c) !== o(a, b, e) && o(c, e, a) !== o(c, e, b)
}
const cruzaEscritorio = (a, b) => dentro(a, escritorio) || dentro(b, escritorio) || escritorio.slice(1).some((q, i) => cruza(a, b, escritorio[i], q))

test('el hall se llama Hall Puerta 1 e Información es un lugar propio de atención', () => {
  assert.equal(amb('a5').nombre, 'Hall Puerta 1')
  assert.equal(amb('a5').cat, 'circulacion')
  assert.ok(info, 'falta L-pb-informacion')
  assert.equal(info.nombre, 'Información')
  assert.equal(info.cat, 'administracion')
  assert.equal(info.icono, 'informacion')
  assert.equal(info.personal, false)
  assert.ok(!d.ambientes.some((a) => a.nombre === 'Hall Puerta 1 · Información'))
  // la búsqueda «información» lo encuentra primero (nombre idéntico), antes que Información · Secretaría y otros
  assert.equal(buscarLugar(d.ambientes.filter((a) => a.nombre && a.dest && !a.personal), 'informacion').id, 'L-pb-informacion')
})

test('el punto de Información queda en el hall, frente al escritorio y fuera de él', () => {
  assert.ok(escritorio, 'no se encontró el escritorio curvo')
  const k = d.nav.cuarto[Math.floor((info.dest[1] - d.nav.y0) / d.nav.res) * d.nav.w + Math.floor((info.dest[0] - d.nav.x0) / d.nav.res)]
  assert.equal(d.ambientes[k - 1].id, 'a5')
  assert.ok(!dentro(info.dest, escritorio))
  assert.ok(distEscritorio(info.dest) <= 1.5, `${distEscritorio(info.dest).toFixed(2)} m del escritorio`)
})

test('Puerta 1 y otros lugares → Información: la ruta termina a ≤ 1,5 m del escritorio, del lado del hall, sin cruzarlo', () => {
  const centroHall = amb('a5').lbl
  for (const [oid, o] of [['entrada-puerta-1', [puerta1.x, puerta1.y]], ['a6', amb('a6').dest], ['a4', amb('a4').dest], ['a41', amb('a41').dest]]) {
    const r = buscarRuta(d, o, info.dest, [oid, info.id])
    assert.ok(r, `${oid} → Información sin ruta`)
    const fin = r.pts.at(-1)
    assert.ok(distEscritorio(fin) <= 1.5, `${oid}: termina a ${distEscritorio(fin).toFixed(2)} m del escritorio`)
    // del lado del público: desde el final se ve el centro del hall sin pasar por el mueble
    assert.ok(!cruzaEscritorio(fin, centroHall), `${oid}: termina detrás del escritorio`)
    for (let i = 1; i < r.pts.length; i++) assert.ok(!cruzaEscritorio(r.pts[i - 1], r.pts[i]), `${oid}: la ruta cruza el escritorio`)
    assert.deepEqual(revisar(d, r.pts, oid, info.id), [], `${oid} → Información`)
  }
})

test('los destinos que pedían el hall (a5) van a Información; como origen, a5 sigue siendo el hall', () => {
  const porId = { a5: { id: 'a5' }, 'L-pb-informacion': { id: 'L-pb-informacion' }, a6: { id: 'a6' } }
  assert.equal(lugarDestino(porId, 'a5').id, 'L-pb-informacion')
  assert.equal(lugarDestino(porId, 'PB:a5').id, 'L-pb-informacion')
  assert.equal(lugarDestino(porId, 'PB:a6').id, 'a6')
  assert.equal(lugarDestino(porId, 'a99'), null)
  // si la configuración todavía no trae el escritorio, a5 sigue llevando al hall
  assert.equal(lugarDestino({ a5: { id: 'a5' } }, 'a5').id, 'a5')
})

test('a5 encuentra el lugar nuevo «Información» por nombre cuando OM3 le dio otro id (L-…)', () => {
  const info2 = { id: 'L-k3j9x1', local: 'L-k3j9x1', piso: 'PB', nombre: 'informacion', x: info.dest[0], y: info.dest[1] }
  const otroPiso = { id: 'P2:L-q1', local: 'L-q1', piso: 'P2', nombre: 'Información', x: 0, y: 0 }
  const hall = { id: 'a5', local: 'a5', piso: 'PB', nombre: 'Hall Puerta 1', x: amb('a5').dest[0], y: amb('a5').dest[1] }
  assert.equal(lugarDestino({ a5: hall, 'L-k3j9x1': info2, 'P2:L-q1': otroPiso }, 'a5').id, 'L-k3j9x1')
  // solo en otro piso: a5 sigue llevando al hall
  assert.equal(lugarDestino({ a5: hall, 'P2:L-q1': otroPiso }, 'a5').id, 'a5')
})
