// Ubicación libre del tótem (node --test): el pin se pone en cualquier punto del plano, como en Google Maps. El id lleva
// el piso y las coordenadas («PB@12.35,-4.1»), sirve de origen (?origen=, mapa-ir) y la ruta sale de ese punto.
import './fetchPublic.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cargarDatos, usarGeo } from '../src/pb/datos.js'
import { buscarRuta, indicaciones } from '../src/pb/ruta.js'
import { coordDe, idCoord, idValido, leerModo, lugarLibre, mensajeElegido, pinDe, pisoDeId } from '../src/pb/elegir.js'

const OM3 = 'https://dev-omniumportal.solcaquito.org.ec'

test('id de un punto libre: piso y coordenadas al centímetro', () => {
  assert.equal(idCoord('PB', 12.3456, -4.1), 'PB@12.35,-4.1')
  assert.equal(idCoord('P1', 3, 20.5), 'P1@3,20.5')
  assert.deepEqual(coordDe('PB@12.35,-4.1'), { piso: 'PB', x: 12.35, y: -4.1 })
  assert.deepEqual(coordDe('SB@-3,7'), { piso: 'SB', x: -3, y: 7 })
  for (const malo of ['a12', 'P1:a12', 'PB@', 'PB@1', 'PB@a,b', 'PB@1,2,3', 'pb@1,2', 'PB@1e3,2', null, 5]) assert.equal(coordDe(malo), null, String(malo))
})

test('el punto libre vale en ?marcar=, mapa-marcar y ?origen= (y los ids de siempre siguen igual)', () => {
  assert.equal(idValido('P2@10.5,-3.25'), 'P2@10.5,-3.25')
  assert.equal(idValido('entrada-puerta-1'), 'entrada-puerta-1')
  assert.equal(idValido('P1:a12'), 'P1:a12')
  assert.equal(idValido('PB@1,2<script>'), null)
  assert.equal(pisoDeId('P1@3,4'), 'P1')
  assert.equal(pisoDeId('SB:a4'), 'SB')
  assert.equal(pisoDeId('a12'), 'PB')
  assert.equal(leerModo(`?modo=admin&elegir=1&padre=${OM3}&marcar=P1@3,4.5`).marcar, 'P1@3,4.5')
})

const d = await cargarDatos()
usarGeo(d.geo)
const puerta1 = d.entradas.find((e) => e.id === 'entrada-puerta-1')
// lugares con nombre para «Junto a …»: la Puerta 1 (con su piso en el nombre de la guía) y los ambientes destino
const cercanos = [
  { id: puerta1.id, local: puerta1.id, nombre: 'Puerta 1 · Entrada principal (PB)', etiqueta: 'Puerta 1 · Entrada principal', x: puerta1.x, y: puerta1.y, entrada: true },
  ...d.ambientes.filter((a) => a.nombre && a.dest && !a.personal).map((a) => ({ id: a.id, local: a.id, nombre: a.nombre, x: a.dest[0], y: a.dest[1], lbl: a.lbl })),
]

test('un punto junto a la Puerta 1 se llama «Junto a Puerta 1 · Entrada principal»', () => {
  const l = lugarLibre(d, puerta1.x + 1, puerta1.y + 0.5, cercanos)
  assert.equal(l.nombre, 'Junto a Puerta 1 · Entrada principal')
  assert.equal(l.id, idCoord('PB', puerta1.x + 1, puerta1.y + 0.5))
  assert.equal(l.libre, true)
  assert.equal(l.piso, 'PB')
  assert.equal(l.cerca, 'entrada-puerta-1')
})

test('mapa-elegido de un punto libre lleva el id de coordenadas, x, y y el piso', () => {
  const l = lugarLibre(d, puerta1.x + 1, puerta1.y + 0.5, cercanos)
  const m = mensajeElegido(l, 0)
  assert.equal(m.tipo, 'mapa-elegido')
  assert.equal(m.id, l.id)
  assert.equal(m.piso, 0)
  assert.equal(m.pisoId, 'PB')
  assert.equal(m.x, l.x)
  assert.equal(m.y, l.y)
  assert.equal(m.nombre, 'Junto a Puerta 1 · Entrada principal')
  // el pin va en el punto exacto (no en el rótulo del cuarto)
  const p = pinDe(l)
  assert.deepEqual([p.x, p.y], [l.x, l.y])
})

test('dentro de un cuarto, el punto toma ese cuarto (la ruta sale por su puerta)', () => {
  // un consultorio con destino y alcanzable: su rótulo cae dentro
  const a = d.ambientes.find((x) => x.nombre && x.dest && !x.personal && x.cat === 'consulta' && x.area > 9 && d.nav.alcanzable.has(d.nav.indice[x.id]))
  assert.ok(a)
  const l = lugarLibre(d, a.lbl[0], a.lbl[1], cercanos)
  assert.equal(l.local, a.id)
  assert.equal(l.ambiente, a.id)
  assert.match(l.nombre, /^(Junto a|En) /)
})

test('la ruta sale de un punto libre en el hall (celda libre más cercana) y el primer paso dice «desde aquí»', () => {
  const l = lugarLibre(d, puerta1.x + 1, puerta1.y + 0.5, cercanos)
  const destino = d.ambientes.find((a) => a.id === 'a4')   // Farmacia
  const r = buscarRuta(d, [l.x, l.y], destino.dest, [l.local, destino.id])
  assert.ok(r && r.pts.length > 1, 'hay ruta')
  // la línea empieza a menos de 1,5 m del punto elegido
  const [x0, y0] = r.pts[0]
  assert.ok(Math.hypot(x0 - l.x, y0 - l.y) < 1.5, `empieza en ${x0},${y0}`)
  const pasos = indicaciones(d, r, l, { id: destino.id, nombre: destino.nombre })
  assert.match(pasos[0].texto, /^Sal desde aquí, junto a Puerta 1/)
})
