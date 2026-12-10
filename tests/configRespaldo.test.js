// El dibujo llega de OM3 (tótem, celular) con un paquete subido antes de que hospital-solca agregara reglas al
// config.json del piso (frentes de PR #93, pasos «personal» de PR #91). Si el datos.json del piso en OM3 es idéntico al
// del respaldo local (misma huella sha256), el mapa completa las reglas del paquete con las del respaldo; si el dibujo
// es otro, no las toca. Caso real: la versión 31 publicada en OM3 DEV no trae frentes y la ruta a Cajas · Zona 1
// terminaba junto al Acceso 5.
import './fetchPublic.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { cargarDatos, unirConfig, usarGeo, dentro } from '../src/pb/datos.js'
import { buscarRuta } from '../src/pb/ruta.js'
import { armarPaquete } from '../scripts/plano_paquete.mjs'

const OM3 = 'https://om3-respaldo.test/api/v1/administracion/mapa'
const { archivos } = armarPaquete({ sede: 1, edificio: 'PRINCIPAL', generado: '2026-11-23T00:00:00Z' })
const paquete = new Map(archivos)
// config.json de la PB como lo tiene el paquete publicado en OM3: sin frentes ni pasos del personal
const cfgActual = JSON.parse(paquete.get('pisos/PB/config.json').toString('utf8'))
const cfgVieja = { ...cfgActual, pasos: cfgActual.pasos.filter((p) => p.tipo !== 'personal') }
delete cfgVieja.frentes
paquete.set('pisos/PB/config.json', Buffer.from(JSON.stringify(cfgVieja)))
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
const respuesta = (status, cuerpo) => ({ ok: status >= 200 && status < 300, status, json: async () => cuerpo })
const publico = globalThis.fetch

function simularOm3({ huella = (ruta, b) => sha(b) } = {}) {
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url), 'http://local/')
    if (u.origin !== new URL(OM3).origin) return publico(url, init)
    if (u.pathname.endsWith('/mapa/geo')) {
      const manifiesto = JSON.parse(paquete.get('manifest.json').toString('utf8'))
      return respuesta(200, {
        version: { id: 31, numero: 2, estado: 'PUBLICADA' }, hash: 'x', manifiesto, base: `${OM3}/geo/31/archivo`,
        archivos: [...paquete].map(([ruta, b]) => ({ ruta, hash: huella(ruta, b) })),
      })
    }
    if (/\/geo\/31\/archivo$/.test(u.pathname)) {
      const b = paquete.get(u.searchParams.get('ruta'))
      return b ? respuesta(200, JSON.parse(b.toString('utf8'))) : respuesta(404, null)
    }
    return respuesta(404, null)
  }
}

const geo = (n) => ({ url: `${OM3}/geo?sede=1&edificio=PRINCIPAL&prueba=${n}`, vista: null })

test('dibujo de OM3 igual al del respaldo: los frentes y los pasos del personal del respaldo completan el paquete viejo', async () => {
  simularOm3()
  try {
    const d = await cargarDatos(null, { geo: geo('igual') })
    assert.equal(d.edificio.origen.tipo, 'om3', 'el dibujo viene de OM3')
    assert.deepEqual(d.cfgCruda.frentes, cfgActual.frentes)
    assert.equal(d.cfgCruda.pasos.filter((p) => p.tipo === 'personal').length, 2)
    assert.equal(d.cfgCruda.pasos.length, cfgActual.pasos.length, 'sin pasos repetidos')
    usarGeo(d.geo)
    const amb = (id) => d.ambientes.find((a) => a.id === id)
    const cajas = amb('a19')
    const mostrador = cajas.pg[0]
    const minX = Math.min(...mostrador.map((p) => p[0]))
    assert.equal(cajas.ventanilla, true)
    assert.ok(dentro(cajas.dest, amb('a6').pg[0]), 'el punto de llegada está en el Hall de Cajas')
    const puerta1 = d.entradas.find((e) => e.id === 'entrada-puerta-1')
    const acceso5 = d.entradas.find((e) => e.id === 'entrada-acceso-5')
    // desde la Puerta 1 y desde la sala de espera del Bloque A (a1)
    for (const [oid, o] of [['entrada-puerta-1', [puerta1.x, puerta1.y]], ['a1', amb('a1').dest]]) {
      const r = buscarRuta(d, o, cajas.dest, [oid, cajas.id])
      assert.ok(r, `${oid} → Cajas sin ruta`)
      const fin = r.pts.at(-1)
      assert.ok(fin[0] < minX, `${oid}: termina del lado este (${fin})`)
      assert.ok(Math.hypot(fin[0] - acceso5.x, fin[1] - acceso5.y) > 4, `${oid}: termina junto al Acceso 5`)
    }
  } finally { globalThis.fetch = publico }
})

test('dibujo de OM3 distinto del respaldo: las reglas del paquete se usan tal cual', async () => {
  simularOm3({ huella: (ruta, b) => (ruta === 'pisos/PB/datos.json' ? 'otro-dibujo' : sha(b)) })
  try {
    const d = await cargarDatos(null, { geo: geo('distinto') })
    assert.equal(d.edificio.origen.tipo, 'om3')
    assert.equal(d.cfgCruda.frentes, undefined)
    assert.equal(d.cfgCruda.pasos.filter((p) => p.tipo === 'personal').length, 0)
    // así quedaba el tótem: sin el frente, la ruta a Cajas · Zona 1 llega por la puerta junto al Acceso 5
    usarGeo(d.geo)
    const cajas = d.ambientes.find((a) => a.id === 'a19')
    const acceso5 = d.entradas.find((e) => e.id === 'entrada-acceso-5')
    const r = buscarRuta(d, d.ambientes.find((a) => a.id === 'a1').dest, cajas.dest, ['a1', 'a19'])
    const fin = r.pts.at(-1)
    assert.ok(Math.hypot(fin[0] - acceso5.x, fin[1] - acceso5.y) < 6, `fin ${fin}`)
  } finally { globalThis.fetch = publico }
})

test('OM3 sin huellas en /geo (backend anterior): las reglas del paquete se usan tal cual', async () => {
  simularOm3({ huella: () => undefined })
  try {
    const d = await cargarDatos(null, { geo: geo('sin-huellas') })
    assert.equal(d.cfgCruda.frentes, undefined)
  } finally { globalThis.fetch = publico }
})

test('unirConfig: lo de OM3 manda; el respaldo completa frentes, pasos y puertasAuto sin repetir', () => {
  const om3 = { piso: 'PB', pasos: [{ tipo: 'cerrar', puntos: [[0, 0], [1, 0]] }], puertasAuto: ['a1'], frentes: { a19: [1, 1] } }
  const local = { piso: 'X', nota: 'n', pasos: [{ tipo: 'cerrar', puntos: [[0, 0], [1, 0]] }, { tipo: 'personal', puntos: [[2, 2], [3, 2]] }],
    puertasAuto: ['a1', 'a2'], frentes: { a19: [9, 9], a20: [5, 5] } }
  const c = unirConfig(om3, local)
  assert.equal(c.piso, 'PB')
  assert.equal(c.nota, 'n')
  assert.deepEqual(c.frentes, { a19: [1, 1], a20: [5, 5] })
  assert.deepEqual(c.pasos, [om3.pasos[0], local.pasos[1]])
  assert.deepEqual(c.puertasAuto, ['a1', 'a2'])
  assert.deepEqual(unirConfig({}, {}), { pasos: [], puertasAuto: [] })
})
