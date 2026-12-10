// Emergencias de la planta baja (node --test). El ambiente a291 «Emergencias» es el mueble en U del escritorio: no se
// pisa y no tiene punto de llegada, así que la ruta a Emergencias no se trazaba. El destino es un lugar propio
// (L-pb-emergencias) frente al lado norte del escritorio, y el público entra por arriba: desde la Puerta 5 y la Espera
// Familiares, bajando por el pasillo entre Cuarto Crítico y Aislamiento. Los dos vanos entre la sala de cubículos y la
// franja de procedimientos (lado de la U.C.I.) son pasos solo del personal.
import './fetchPublic.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cargarDatos, dentro, usarGeo } from '../src/pb/datos.js'
import { buscarRuta } from '../src/pb/ruta.js'
import { lugarDestino } from '../src/pb/elegir.js'
import { revisar } from '../scripts/medir_rutas.mjs'

const d = await cargarDatos()
usarGeo(d.geo)
const amb = (id) => d.ambientes.find((a) => a.id === id)
const emerg = amb('L-pb-emergencias')
const escritorio = amb('a291').pg[0]
const puerta1 = d.entradas.find((e) => e.id === 'entrada-puerta-1')

const distSeg = ([x, y], [ax, ay], [bx, by]) => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy
  const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0
  return Math.hypot(x - ax - t * dx, y - ay - t * dy)
}
const distEscritorio = (p) => (dentro(p, escritorio) ? 0 : Math.min(...escritorio.slice(1).map((q, i) => distSeg(p, escritorio[i], q))))
// la ruta cruza la recta horizontal y = y0 entre x0 y x1
const cruzaY = (pts, y0, x0, x1) => pts.slice(1).some((b, i) => {
  const a = pts[i]
  if ((a[1] - y0) * (b[1] - y0) > 0 || a[1] === b[1]) return false
  const x = a[0] + ((b[0] - a[0]) * (y0 - a[1])) / (b[1] - a[1])
  return x >= x0 && x <= x1
})

test('Emergencias es un lugar propio frente al escritorio, fuera del mueble', () => {
  assert.ok(emerg, 'falta L-pb-emergencias')
  assert.equal(emerg.nombre, 'Emergencias')
  assert.equal(emerg.personal, false)
  assert.equal(amb('a291').dest, null, 'a291 es el mueble: no tiene punto de llegada')
  assert.ok(!dentro(emerg.dest, escritorio))
  assert.ok(distEscritorio(emerg.dest) <= 1.0, `${distEscritorio(emerg.dest).toFixed(2)} m del escritorio`)
  // del lado norte, por donde llega el público
  assert.ok(emerg.dest[1] > Math.max(...escritorio.map((p) => p[1])))
})

test('Puerta 1 y la sala de espera del Bloque A → Emergencias: entra por arriba (Puerta 5) y termina en el escritorio', () => {
  for (const [oid, o] of [['entrada-puerta-1', [puerta1.x, puerta1.y]], ['a1', amb('a1').dest]]) {
    const r = buscarRuta(d, o, emerg.dest, [oid, emerg.id])
    assert.ok(r, `${oid} → Emergencias sin ruta`)
    const fin = r.pts.at(-1)
    assert.ok(Math.hypot(fin[0] - emerg.dest[0], fin[1] - emerg.dest[1]) < 0.05, `${oid}: no termina en el punto`)
    assert.ok(distEscritorio(fin) <= 1.0, `${oid}: termina a ${distEscritorio(fin).toFixed(2)} m del escritorio`)
    // pasa por la Espera Familiares (junto a la Puerta 5) y baja por el pasillo entre Cuarto Crítico y Aislamiento
    assert.ok(r.pts.some((p) => p[1] > 104.5 && p[0] > 117 && p[0] < 126), `${oid}: no pasa por la Espera Familiares`)
    assert.ok(cruzaY(r.pts, 101, 122.5, 124.5), `${oid}: no baja por el pasillo de la Puerta 5`)
    // no entra por los vanos del lado de la U.C.I.
    assert.ok(!cruzaY(r.pts, 88.25, 122.3, 124.2) && !cruzaY(r.pts, 88.25, 132.8, 134.7), `${oid}: entra por el lado de la U.C.I.`)
    // tramos a 0, 45 o 90°
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, ay] = r.pts[i - 1], [bx, by] = r.pts[i]
      if (Math.hypot(bx - ax, by - ay) < 0.05) continue
      const ang = ((Math.atan2(by - ay, bx - ax) * 180) / Math.PI + 360) % 45
      assert.ok(Math.min(ang, 45 - ang) < 1, `${oid}: tramo de ${ang.toFixed(1)}°`)
    }
    assert.deepEqual(revisar(d, r.pts, oid, emerg.id), [], `${oid} → Emergencias`)
  }
})

test('los vanos de emergencia del lado de la U.C.I. son solo del personal: la ruta del personal sí los usa', () => {
  const r = buscarRuta(d, amb('a1').dest, emerg.dest, ['a1', emerg.id], { admin: true })
  assert.ok(r)
  assert.ok(cruzaY(r.pts, 88.25, 122.3, 124.2) || cruzaY(r.pts, 88.25, 132.8, 134.7), 'el personal rodea por la Puerta 5')
})

test('el destino a291 (Emergencias, como lo pide OM3) va al escritorio', () => {
  const porId = { a291: { id: 'a291' }, 'L-pb-emergencias': { id: 'L-pb-emergencias' } }
  assert.equal(lugarDestino(porId, 'a291').id, 'L-pb-emergencias')
  assert.equal(lugarDestino(porId, 'PB:a291').id, 'L-pb-emergencias')
  // sin el lugar en la configuración, a291 queda como estaba
  assert.equal(lugarDestino({ a291: { id: 'a291' } }, 'a291').id, 'a291')
})

// lugares de un piso por id global, como los arma App.jsx (solo lo que usa lugarDestino)
const lugaresDe = (dd, piso, sin = []) => Object.fromEntries(dd.ambientes.filter((a) => a.nombre && a.dest && !a.personal && !sin.includes(a.id))
  .map((a) => { const id = piso === 'PB' ? a.id : `${piso}:${a.id}`; return [id, { id, local: a.id, piso, nombre: a.nombre, x: a.dest[0], y: a.dest[1] }] }))

test('en OM3 el lugar nuevo «Emergencias» tiene id propio (L-…): a291 lo encuentra por nombre y traza la ruta hasta él', async () => {
  // el administrador lo ubica frente al escritorio; el id lo pone el editor, no es L-pb-emergencias
  const [x, y] = emerg.dest
  const d2 = await cargarDatos({ pisos: { PB: { lugares: [{ id: 'L-abc123', nombre: ' emergencias ', cat: 'otro', x, y }] } } })
  const porId = lugaresDe(d2, 'PB', ['L-pb-emergencias'])
  const extra = { a291: { id: 'a291', lbl: amb('a291').lbl } }
  const l = lugarDestino(porId, 'a291', extra)
  assert.equal(l?.id, 'L-abc123')
  assert.equal(lugarDestino(porId, 'PB:a291', extra)?.id, 'L-abc123')
  const r = buscarRuta(d2, [puerta1.x, puerta1.y], [l.x, l.y], ['entrada-puerta-1', l.local])
  assert.ok(r, 'Puerta 1 → Emergencias (L-abc123) sin ruta')
  const fin = r.pts.at(-1)
  assert.ok(Math.hypot(fin[0] - x, fin[1] - y) < 0.05, 'no termina en el lugar nuevo')
  assert.ok(distEscritorio(fin) <= 1.0, `termina a ${distEscritorio(fin).toFixed(2)} m del escritorio`)
})

test('alias de a291: el id exacto gana; por nombre solo en el mismo piso, el más cercano y sin tildes ni mayúsculas', () => {
  const ref = amb('a291').lbl
  const lejos = { id: 'L-lejos', local: 'L-lejos', piso: 'PB', nombre: 'EMERGENCIAS', x: ref[0] + 40, y: ref[1] }
  const cerca = { id: 'L-cerca', local: 'L-cerca', piso: 'PB', nombre: 'Emergencias', x: ref[0] + 2, y: ref[1] }
  const exacto = { id: 'L-pb-emergencias', local: 'L-pb-emergencias', piso: 'PB', nombre: 'Emergencias', x: ref[0] + 30, y: ref[1] }
  const extra = { a291: { id: 'a291', lbl: ref } }
  // con id exacto sigue siendo ese
  assert.equal(lugarDestino({ 'L-lejos': lejos, 'L-cerca': cerca, 'L-pb-emergencias': exacto }, 'a291', extra).id, 'L-pb-emergencias')
  // sin él, el más cercano al escritorio
  assert.equal(lugarDestino({ 'L-lejos': lejos, 'L-cerca': cerca }, 'a291', extra).id, 'L-cerca')
  // un «Emergencias» de otro piso no cuenta: a291 queda como estaba (o sin lugar)
  const otroPiso = { id: 'P1:L-xyz', local: 'L-xyz', piso: 'P1', nombre: 'Emergencias', x: ref[0], y: ref[1] }
  assert.equal(lugarDestino({ 'P1:L-xyz': otroPiso }, 'a291', extra), null)
  assert.equal(lugarDestino({ 'P1:L-xyz': otroPiso, a291: { id: 'a291', piso: 'PB' } }, 'a291', extra).id, 'a291')
  // un ambiente del plano con el mismo nombre (no es un lugar nuevo) tampoco
  assert.equal(lugarDestino({ a77: { id: 'a77', local: 'a77', piso: 'PB', nombre: 'Emergencias', x: 0, y: 0 } }, 'a291', extra), null)
})
