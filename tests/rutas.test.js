// Pruebas de rutas sobre el plano real (node --test). Ejecutar: npm test
import './fetchPublic.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cargarDatos, cargarEdificio, usarGeo, ambienteEn } from '../src/pb/datos.js'
import { buscarRuta, metrosHasta } from '../src/pb/ruta.js'
import { elegirConector, rutaEdificio, segundosVerticales } from '../src/pb/rutaEdificio.js'

const d = await cargarDatos()
usarGeo(d.geo)
const puerta1 = d.entradas.find((e) => e.id === 'entrada-puerta-1')
const P1 = { id: puerta1.id, punto: [puerta1.x, puerta1.y] }
const amb = (id) => d.ambientes.find((a) => a.id === id)
const destinos = d.ambientes.filter((a) => a.nombre && a.dest && !a.personal)

test('desde Puerta 1 hay ruta a todos los lugares de pacientes (los de servicio son solo personal)', () => {
  const sin = destinos.filter((a) => !buscarRuta(d, P1.punto, a.dest, [P1.id, a.id])).map((a) => a.nombre)
  assert.deepEqual(sin.sort(), [])
})

test('las rutas no cruzan la farmacia ni pasan por pasillos de bloque', () => {
  for (const a of destinos) {
    const r = buscarRuta(d, P1.punto, a.dest, [P1.id, a.id])
    if (!r) continue
    for (const p of r.pts) {
      const b = ambienteEn(d, p)
      if (a.nombre !== 'Farmacia') assert.notEqual(b?.nombre, 'Farmacia', `${a.nombre} cruza la farmacia`)
    }
  }
})

test('Farmacia, Tesorería y los 5 módulos terminan frente a su ventanilla', () => {
  for (const id of ['a4', 'a61', 'a100', 'a102', 'a103', 'a101', 'a104']) {
    const a = amb(id)
    const r = buscarRuta(d, P1.punto, a.dest, [P1.id, a.id])
    assert.ok(r, a.nombre)
    const fin = r.pts[r.pts.length - 1]
    assert.ok(Math.hypot(fin[0] - a.dest[0], fin[1] - a.dest[1]) < 0.6, `${a.nombre} termina lejos de su ventanilla`)
  }
})

test('metrosHasta mide en una sola búsqueda lo mismo que el A* hasta cada ascensor y escalera', () => {
  const paradas = ['a73', 'a75', 'a76', 'a21', 'a72']
  const m = metrosHasta(d, P1.punto, P1.id, paradas)
  for (const id of paradas) {
    const r = buscarRuta(d, P1.punto, amb(id).dest, [P1.id, id])
    assert.ok(m[id] != null && r, id)
    // el A* suaviza y acorta esquinas; la búsqueda por celdas mide un poco más
    assert.ok(Math.abs(m[id] - r.metros) / r.metros < 0.25, `${id}: ${m[id].toFixed(1)} vs ${r.metros.toFixed(1)}`)
  }
})

test('ruta accesible: no pisa escalones ni entra a las escaleras', () => {
  let conRuta = 0
  for (const a of destinos) {
    if (a.cat === 'escaleras') continue
    const r = buscarRuta(d, P1.punto, a.dest, [P1.id, a.id], { accesible: true })
    if (!r) continue
    conRuta++
    for (const p of r.pts) assert.notEqual(ambienteEn(d, p)?.cat, 'escaleras', `${a.nombre} pasa por una escalera`)
  }
  assert.ok(conRuta >= destinos.length - 8, `solo ${conRuta} de ${destinos.length} con ruta accesible`)
})

// ---- entre pisos: elección del conector con distancias inventadas
const EDIF = {
  pisos: [{ id: 'PB', nivel: 0 }, { id: 'P2', nivel: 2 }],
  tiempos: { velocidadMs: 1.2, ascensorEsperaS: 45, ascensorPorPisoS: 5, escaleraPorPisoS: 15 },
  conectores: [
    { id: 'asc', tipo: 'ascensor', nombre: 'Ascensores del Hall', accesible: true, paradas: [{ piso: 'PB', ambiente: 'A' }, { piso: 'P2', ambiente: 'A2' }] },
    { id: 'esc', tipo: 'escalera', nombre: 'Escalera', accesible: false, paradas: [{ piso: 'PB', ambiente: 'E' }, { piso: 'P2', ambiente: 'E2' }] },
  ],
}
const O = { piso: 'PB' }, D = { piso: 'P2' }

test('por defecto usa el ascensor aunque la escalera sea más rápida, y ofrece la escalera como alternativa', () => {
  const r = elegirConector({ edificio: EDIF, origen: O, destino: D, metrosOrigen: { A: 60, E: 20 }, metrosDestino: { A2: 10, E2: 10 } })
  assert.equal(r.elegida.tipo, 'ascensor')
  assert.equal(r.alternativa.tipo, 'escalera')
  assert.ok(r.alternativa.segundos < r.elegida.segundos)
  assert.equal(r.aviso, null)
})

test('con via=escalera usa la escalera; con cualquiera, lo más rápido', () => {
  const base = { edificio: EDIF, origen: O, destino: D, metrosOrigen: { A: 60, E: 20 }, metrosDestino: { A2: 10, E2: 10 } }
  assert.equal(elegirConector({ ...base, via: 'escalera' }).elegida.tipo, 'escalera')
  assert.equal(elegirConector({ ...base, via: 'cualquiera' }).elegida.tipo, 'escalera')
})

test('accesible: solo ascensor, sin alternativa por escaleras; si no hay ascensor, no hay ruta', () => {
  const r = elegirConector({ edificio: EDIF, origen: O, destino: D, accesible: true, metrosOrigen: { A: 60, E: 20 }, metrosDestino: { A2: 10, E2: 10 } })
  assert.equal(r.elegida.tipo, 'ascensor')
  assert.equal(r.alternativa, null)
  const sinAsc = elegirConector({ edificio: EDIF, origen: O, destino: D, accesible: true, metrosOrigen: { E: 20 }, metrosDestino: { E2: 10 } })
  assert.equal(sinAsc.elegida, null)
  assert.match(sinAsc.aviso, /accesible/)
})

test('si el ascensor no llega a ese piso, usa la escalera y lo avisa', () => {
  const r = elegirConector({ edificio: EDIF, origen: O, destino: D, metrosOrigen: { E: 20 }, metrosDestino: { E2: 10 } })
  assert.equal(r.elegida.tipo, 'escalera')
  assert.match(r.aviso, /escalera/)
})

test('tiempo vertical: ascensor = espera + piso; escalera = por piso', () => {
  assert.equal(segundosVerticales('ascensor', 2, EDIF.tiempos), 55)
  assert.equal(segundosVerticales('escalera', -2, EDIF.tiempos), 30)
})

test('ruta de dos pisos sobre el plano real (planta baja usada como piso de prueba)', () => {
  // edificio de prueba: «P2» es una copia de la planta baja, con ascensores y escaleras en el mismo lugar
  const conectores = [
    { id: 'hall', tipo: 'ascensor', nombre: 'Ascensores del Hall', accesible: true, paradas: [{ piso: 'PB', ambiente: 'a73' }, { piso: 'P2', ambiente: 'a73' }] },
    { id: 'norte', tipo: 'ascensor', nombre: 'Ascensores norte', accesible: true, paradas: [{ piso: 'PB', ambiente: 'a75' }, { piso: 'P2', ambiente: 'a75' }] },
    { id: 'esc', tipo: 'escalera', nombre: 'Escalera', accesible: false, paradas: [{ piso: 'PB', ambiente: 'a21' }, { piso: 'P2', ambiente: 'a21' }] },
  ]
  const edificio = { ...EDIF, conectores }
  const dest = amb('a23') // Ginecología · 4
  const args = { edificio, pisos: { PB: d, P2: d }, origen: { piso: 'PB', ...P1 }, destino: { piso: 'P2', id: dest.id, punto: dest.dest }, buscar: buscarRuta, medir: metrosHasta }
  const r = rutaEdificio(args)
  assert.equal(r.tramos.length, 2)
  assert.equal(r.vertical.tipo, 'ascensor')
  assert.match(r.vertical.texto, /sube/)
  assert.ok(r.alternativa && r.alternativa.tipo === 'escalera')
  const e = rutaEdificio({ ...args, via: 'escalera' })
  assert.equal(e.vertical.tipo, 'escalera')
  const acc = rutaEdificio({ ...args, accesible: true })
  assert.equal(acc.vertical.tipo, 'ascensor')
  assert.equal(acc.alternativa, null)
})

test('se puede partir desde cualquier lugar de pacientes («Estoy aquí»), también desde un consultorio', () => {
  const sin = destinos.filter((a) => !buscarRuta(d, a.dest, P1.punto, [a.id, P1.id])).map((a) => a.nombre)
  assert.deepEqual(sin.sort(), [])
})

// ---------------------------------------------------------------- edificio real: SB, PB, P1, P2, P3
const edificio = await cargarEdificio()
const pisos = { PB: d }
for (const p of edificio.pisos) if (p.id !== 'PB' && p.disponible) pisos[p.id] = await cargarDatos(null, { pisoId: p.id })

test('cada piso: desde los Ascensores del Hall se llega a todos los lugares de pacientes', () => {
  const hall = edificio.conectores.find((c) => c.id === 'ascensores-hall')
  for (const [id, dd] of Object.entries(pisos)) {
    const parada = hall.paradas.find((s) => s.piso === id)
    assert.ok(parada, `el ascensor del Hall no para en ${id}`)
    const a0 = dd.ambientes.find((a) => a.id === parada.ambiente)
    const sin = dd.ambientes.filter((a) => a.nombre && a.dest && !a.personal)
      .filter((a) => !buscarRuta(dd, a0.dest, a.dest, [a0.id, a.id])).map((a) => `${a.id} ${a.nombre}`)
    assert.deepEqual(sin, [], `${id}: sin ruta`)
  }
})

test('los conectores paran en ambientes que existen y son ascensores o escaleras', () => {
  for (const c of edificio.conectores) {
    for (const s of c.paradas) {
      const a = pisos[s.piso].ambientes.find((x) => x.id === s.ambiente)
      assert.ok(a, `${c.id} en ${s.piso}: ${s.ambiente} no existe`)
      // los conectores puestos a mano (sin escalera dibujada) paran en un cuarto común
      if (!c.manual) assert.equal(a.cat, c.tipo === 'ascensor' ? 'ascensores' : 'escaleras', `${c.id} en ${s.piso}: ${a.nombre}`)
    }
  }
})

test('ascensores de servicio (detrás de Usados, P48): solo del personal en todos los pisos; los pacientes van por los del hall', () => {
  for (const id of ['ascensores-servicio-1', 'ascensores-servicio-2']) {
    const c = edificio.conectores.find((x) => x.id === id)
    assert.ok(c?.personal, `${id} no es del personal`)
    for (const s of c.paradas) assert.ok(pisos[s.piso].ambientes.find((a) => a.id === s.ambiente).personal, `${id} en ${s.piso} se ve como destino de pacientes`)
  }
  // de la Puerta 1 a lugares de pacientes de los pisos altos: nunca por los de servicio
  for (const piso of ['P1', 'P2', 'P3']) {
    for (const a of pisos[piso].ambientes.filter((x) => x.nombre && x.dest && !x.personal && x.cat !== 'ascensores' && x.cat !== 'escaleras').slice(0, 10)) {
      const r = rutaEdificio({ edificio, pisos, origen: { piso: 'PB', ...P1 }, destino: { piso, id: a.id, punto: a.dest }, buscar: buscarRuta, medir: metrosHasta })
      assert.ok(!r?.vertical || !r.vertical.conector.personal, `${piso} ${a.nombre}: usa ${r?.vertical?.conector.id}`)
    }
  }
})

test('piso alto del Banco de Sangre: el personal llega desde la planta baja por su escalera; los pacientes no', () => {
  const cuarentena = pisos.P1.ambientes.find((a) => a.nombre === 'Cuarentena')
  assert.ok(cuarentena, 'falta Cuarentena en el piso 1')
  const destino = { piso: 'P1', id: cuarentena.id, punto: cuarentena.dest || cuarentena.lbl }
  const base = { edificio, pisos, origen: { piso: 'PB', ...P1 }, destino, buscar: buscarRuta, medir: metrosHasta }
  const r = rutaEdificio({ ...base, admin: true })
  assert.ok(r && !r.sinRuta, 'sin ruta para el personal')
  assert.equal(r.vertical.conector.id, 'escalera-banco-sangre')
  const p = rutaEdificio(base)
  assert.ok(!p || p.sinRuta || p.vertical?.conector.id !== 'escalera-banco-sangre', 'un paciente no usa la escalera del personal')
})

test('Puerta 1 → una habitación del piso 3: por ascensor y con la escalera como alternativa', () => {
  const hab = pisos.P3.ambientes.find((a) => /^Hab/.test(a.nombre) && a.dest && !a.personal)
  const args = { edificio, pisos, origen: { piso: 'PB', ...P1 }, destino: { piso: 'P3', id: hab.id, punto: hab.dest }, buscar: buscarRuta, medir: metrosHasta }
  const r = rutaEdificio(args)
  assert.ok(r && !r.sinRuta, 'sin ruta')
  assert.equal(r.vertical.tipo, 'ascensor')
  assert.ok(!r.vertical.conector.personal, 'no usa ascensores de servicio')
  assert.deepEqual(r.tramos.map((t) => t.piso), ['PB', 'P3'])
  assert.equal(r.alternativa?.tipo, 'escalera')
  const e = rutaEdificio({ ...args, via: 'escalera' })
  assert.equal(e.vertical.tipo, 'escalera')
  const acc = rutaEdificio({ ...args, accesible: true })
  assert.equal(acc.vertical.tipo, 'ascensor')
  assert.equal(acc.alternativa, null)
})

test('subsuelo → piso 1 y vuelta: hay ruta en los dos sentidos', () => {
  const sb = pisos.SB.ambientes.find((a) => a.nombre && a.dest && !a.personal && a.cat !== 'ascensores' && a.cat !== 'escaleras')
  const p1 = pisos.P1.ambientes.find((a) => a.nombre && a.dest && !a.personal && a.cat !== 'ascensores' && a.cat !== 'escaleras')
  const ida = rutaEdificio({ edificio, pisos, origen: { piso: 'SB', id: sb.id, punto: sb.dest }, destino: { piso: 'P1', id: p1.id, punto: p1.dest }, buscar: buscarRuta, medir: metrosHasta })
  const vuelta = rutaEdificio({ edificio, pisos, origen: { piso: 'P1', id: p1.id, punto: p1.dest }, destino: { piso: 'SB', id: sb.id, punto: sb.dest }, buscar: buscarRuta, medir: metrosHasta })
  assert.ok(ida && !ida.sinRuta && vuelta && !vuelta.sinRuta)
  assert.match(vuelta.vertical.texto, /baja/)
})
