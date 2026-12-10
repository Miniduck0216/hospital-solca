// Cajas · Zona 1 de la planta baja (node --test). El cuarto (a19) es el mostrador curvo de las cajas: sus ventanillas
// dan al Hall de Cajas (lado oeste). El plano no le dibuja puerta y la que abre puertasAuto queda en la esquina junto
// al Acceso 5, hacia la Espera Quimioterapia Patología: la ruta del público llegaba por ahí. Ahora el plano trae el punto frente al
// mostrador (config.json → frentes) y la ruta termina ahí, en el hall, sin entrar al cuarto.
import './fetchPublic.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cargarDatos, compilarConfig, dentro, usarGeo } from '../src/pb/datos.js'
import { buscarRuta } from '../src/pb/ruta.js'
import { revisar } from '../scripts/medir_rutas.mjs'

const d = await cargarDatos()
usarGeo(d.geo)
const amb = (id) => d.ambientes.find((a) => a.id === id)
const cajas = amb('a19')
const mostrador = cajas.pg[0]
const hallCajas = amb('a6')
const puerta1 = d.entradas.find((e) => e.id === 'entrada-puerta-1')
const acceso5 = d.entradas.find((e) => e.id === 'entrada-acceso-5')
const minX = Math.min(...mostrador.map((p) => p[0]))

test('Cajas · Zona 1 se atiende por el mostrador: el punto de llegada está en el Hall de Cajas, frente a las ventanillas', () => {
  assert.equal(cajas.nombre, 'Cajas · Zona 1')
  assert.equal(cajas.ventanilla, true)
  assert.ok(!dentro(cajas.dest, mostrador), 'el punto no está dentro del mostrador')
  assert.ok(dentro(cajas.dest, hallCajas.pg[0]), 'el punto está en el Hall de Cajas')
  // del lado oeste (las ventanillas), a menos de 2,5 m del mostrador y a la altura de su tramo recto
  assert.ok(cajas.dest[0] < minX && minX - cajas.dest[0] < 2.5, `x = ${cajas.dest[0]}`)
  assert.ok(cajas.dest[1] > 32 && cajas.dest[1] < 39, `y = ${cajas.dest[1]}`)
})

test('Puerta 1 y la sala de espera del Bloque A → Cajas · Zona 1: termina frente al mostrador, no junto al Acceso 5', () => {
  for (const [oid, o] of [['entrada-puerta-1', [puerta1.x, puerta1.y]], ['a1', amb('a1').dest]]) {
    const r = buscarRuta(d, o, cajas.dest, [oid, cajas.id])
    assert.ok(r, `${oid} → Cajas sin ruta`)
    const fin = r.pts.at(-1)
    assert.ok(Math.hypot(fin[0] - cajas.dest[0], fin[1] - cajas.dest[1]) < 0.05, `${oid}: no termina en el punto`)
    assert.ok(fin[0] < minX, `${oid}: termina del lado este (${fin})`)
    assert.ok(Math.hypot(fin[0] - acceso5.x, fin[1] - acceso5.y) > 4, `${oid}: termina junto al Acceso 5`)
    // no pasa por el lado este del mostrador (la franja entre Cajas y la Espera Quimioterapia Patología)
    assert.ok(!r.pts.some((p) => p[0] > 80.3 && p[1] < 39.5 && p[1] > 30), `${oid}: rodea el mostrador por el este`)
    // no cruza el mostrador
    assert.ok(!r.pts.some((p) => dentro(p, mostrador)), `${oid}: pisa el mostrador`)
    assert.deepEqual(revisar(d, r.pts, oid, cajas.id), [], `${oid} → Cajas · Zona 1`)
  }
})

test('frentes del config.json: sin ellos no cambia nada; OM3 puede cambiarlos después', async () => {
  assert.deepEqual(compilarConfig({}).frentes, {})
  assert.deepEqual(compilarConfig({ frentes: null }).frentes, {})
  // OM3 puede quitar la ventanilla (el administrador decide otra cosa): se vuelve a la puerta del cuarto
  const d2 = await cargarDatos({ pisos: { PB: { ambientes: { a19: { ventanilla: false } } } } })
  const c2 = d2.ambientes.find((a) => a.id === 'a19')
  assert.equal(c2.ventanilla, false)
})
