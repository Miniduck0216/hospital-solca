// Pruebas del modo elegir (OM3 fija la ubicación de un tótem tocando el mapa) y de la lectura del modo (node --test).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AVISO_ACTIVIDAD_MS, avisadorActividad, idGlobal, idValido, leerModo, mensajeDestino, mensajeElegido, numeroPiso, origenesSinDestino, pausaTotem, pinDe, pisoDeId } from '../src/pb/elegir.js'

const OM3 = 'https://dev-omniumportal.solcaquito.org.ec'

test('elegir=1 con modo=admin y padre activa el modo elegir, no el editor', () => {
  const m = leerModo(`?modo=admin&elegir=1&padre=${encodeURIComponent(OM3 + '/admin/mapa')}&sede=quito&edificio=principal`)
  assert.deepEqual(m, { insertado: 'admin', padre: OM3, modoAdmin: false, fijo: false, elegir: true, ver: false, marcar: null, padreTotem: null })
})

test('sin elegir, modo=admin con padre sigue siendo el editor de siempre', () => {
  assert.deepEqual(leerModo(`?modo=admin&padre=${OM3}`), { insertado: 'admin', padre: OM3, modoAdmin: true, fijo: false, elegir: false, ver: false, marcar: null, padreTotem: null })
  assert.equal(leerModo(`?modo=admin&padre=${OM3}&elegir=0`).elegir, false)
  assert.equal(leerModo(`?modo=admin&padre=${OM3}&elegir=0`).modoAdmin, true)
})

test('elegir no se activa sin padre válido ni fuera de modo=admin', () => {
  assert.deepEqual(leerModo('?modo=admin&elegir=1'), { insertado: 'admin', padre: null, modoAdmin: false, fijo: false, elegir: false, ver: false, marcar: null, padreTotem: null })
  assert.equal(leerModo('?modo=admin&elegir=1&padre=javascript:alert(1)').elegir, false)
  assert.equal(leerModo(`?modo=totem&elegir=1&padre=${OM3}`).elegir, false)
  assert.equal(leerModo(`?modo=guia&elegir=1&padre=${OM3}`).elegir, false)
  assert.equal(leerModo('?elegir=1').elegir, false)
})

test('los demás modos quedan igual que antes', () => {
  assert.deepEqual(leerModo(''), { insertado: null, padre: null, modoAdmin: false, fijo: false, elegir: false, ver: false, marcar: null, padreTotem: null })
  assert.deepEqual(leerModo('?origen=entrada-puerta-1&destino=a12'), { insertado: null, padre: null, modoAdmin: false, fijo: false, elegir: false, ver: false, marcar: null, padreTotem: null })
  assert.deepEqual(leerModo(`?modo=totem&padre=${OM3}`), { insertado: 'totem', padre: null, modoAdmin: false, fijo: false, elegir: false, ver: false, marcar: null, padreTotem: OM3 })
  assert.deepEqual(leerModo('?modo=guia'), { insertado: 'guia', padre: null, modoAdmin: false, fijo: false, elegir: false, ver: false, marcar: null, padreTotem: null })
  assert.equal(leerModo('?modo=otro').insertado, null)
  // acepta también URLSearchParams
  assert.equal(leerModo(new URLSearchParams(`modo=admin&padre=${OM3}&elegir=1`)).elegir, true)
})

test('editor fijo (?fijo=1): solo con el editor de OM3', () => {
  assert.deepEqual(leerModo(`?modo=admin&padre=${OM3}&fijo=1`), { insertado: 'admin', padre: OM3, modoAdmin: true, fijo: true, elegir: false, ver: false, marcar: null, padreTotem: null })
  assert.equal(leerModo(`?modo=admin&padre=${OM3}&fijo=0`).fijo, false)
  // sin padre, en elegir, en ver o fuera de admin no aplica
  for (const q of ['?modo=admin&fijo=1', `?modo=admin&padre=${OM3}&elegir=1&fijo=1`, `?modo=admin&padre=${OM3}&ver=1&fijo=1`, `?modo=totem&padre=${OM3}&fijo=1`, '?fijo=1']) assert.equal(leerModo(q).fijo, false, q)
})

test('id elegido: el mismo formato que el origen de OM3', () => {
  assert.equal(idGlobal('PB', 'entrada-puerta-1'), 'entrada-puerta-1')
  assert.equal(idGlobal('PB', 'a12'), 'a12')
  assert.equal(idGlobal('PB', 'L-abc'), 'L-abc')
  assert.equal(idGlobal('P1', 'a12'), 'P1:a12')
  assert.equal(idGlobal('SB', 'a3'), 'SB:a3')
  assert.equal(idGlobal('P2', 'entrada-acceso-1'), 'P2:entrada-acceso-1')
  // ida y vuelta con el piso del id (como resuelve ?origen= y como lo lee pisoDeLugar en OM3)
  for (const [p, id] of [['PB', 'a7'], ['P3', 'a8'], ['SB', 'a1'], ['PB', 'entrada-puerta-1']]) assert.equal(pisoDeId(idGlobal(p, id)), p)
  assert.equal(pisoDeId(''), 'PB')
  assert.equal(pisoDeId(null), 'PB')
})

test('piso como número: SB -1, PB 0, P1 1…', () => {
  assert.equal(numeroPiso('SB'), -1)
  assert.equal(numeroPiso('PB'), 0)
  assert.equal(numeroPiso('P1'), 1)
  assert.equal(numeroPiso('P3'), 3)
  assert.equal(numeroPiso('P12'), 12)
  // otra forma de piso: el nivel del edificio
  assert.equal(numeroPiso('M1', 2), 2)
  assert.equal(numeroPiso('M1'), 0)
})

test('mensaje mapa-elegido', () => {
  const ambienteP1 = { id: 'P1:a12', local: 'a12', piso: 'P1', nombre: 'Consultorio 12' }
  assert.deepEqual(mensajeElegido(ambienteP1, 1), { tipo: 'mapa-elegido', id: 'P1:a12', nombre: 'Consultorio 12', piso: 1 })
  const puerta = { id: 'entrada-puerta-1', local: 'entrada-puerta-1', piso: 'PB', nombre: 'Puerta 1 · Entrada principal', entrada: true }
  assert.deepEqual(mensajeElegido(puerta, 0), { tipo: 'mapa-elegido', id: 'entrada-puerta-1', nombre: 'Puerta 1 · Entrada principal', piso: 0 })
  // la entrada va con su nombre sin el piso que le agrega la guía
  const acceso = { id: 'P1:entrada-acceso-2', local: 'entrada-acceso-2', piso: 'P1', nombre: 'Acceso 2 (P1)', etiqueta: 'Acceso 2', entrada: true }
  assert.deepEqual(mensajeElegido(acceso, 1), { tipo: 'mapa-elegido', id: 'P1:entrada-acceso-2', nombre: 'Acceso 2', piso: 1 })
  const punto = { id: 'SB:L-x1', local: 'L-x1', piso: 'SB', nombre: 'Ventanilla' }
  assert.deepEqual(mensajeElegido(punto, -1), { tipo: 'mapa-elegido', id: 'SB:L-x1', nombre: 'Ventanilla', piso: -1 })
})

test('ver=1: vista previa de solo lectura, con o sin padre; gana a elegir', () => {
  assert.deepEqual(leerModo(`?modo=admin&padre=${OM3}&ver=1&marcar=P1:a12&sede=quito&edificio=principal`),
    { insertado: 'admin', padre: OM3, modoAdmin: false, fijo: false, elegir: false, ver: true, marcar: 'P1:a12', padreTotem: null })
  assert.deepEqual(leerModo('?modo=admin&ver=1&marcar=entrada-puerta-1'),
    { insertado: 'admin', padre: null, modoAdmin: false, fijo: false, elegir: false, ver: true, marcar: 'entrada-puerta-1', padreTotem: null })
  const ambos = leerModo(`?modo=admin&padre=${OM3}&ver=1&elegir=1`)
  assert.equal(ambos.ver, true)
  assert.equal(ambos.elegir, false)
  assert.equal(ambos.modoAdmin, false)
  // fuera de modo=admin no hay vista previa
  for (const q of ['?ver=1', `?modo=totem&padre=${OM3}&ver=1`, '?modo=guia&ver=1', `?modo=admin&padre=${OM3}&ver=0`]) assert.equal(leerModo(q).ver, false, q)
})

test('marcar: en elegir y en ver; ignorado en los demás modos', () => {
  assert.equal(leerModo(`?modo=admin&padre=${OM3}&elegir=1&marcar=a47`).marcar, 'a47')
  assert.equal(leerModo(`?modo=admin&padre=${OM3}&elegir=1&marcar=SB:L-x1`).marcar, 'SB:L-x1')
  assert.equal(leerModo(`?modo=admin&padre=${OM3}&elegir=1`).marcar, null)
  assert.equal(leerModo(`?modo=admin&padre=${OM3}&marcar=a47`).marcar, null)
  assert.equal(leerModo(`?modo=totem&padre=${OM3}&marcar=a47`).marcar, null)
  assert.equal(leerModo('?marcar=a47').marcar, null)
  // id con forma extraña: se descarta
  assert.equal(leerModo(`?modo=admin&ver=1&marcar=${encodeURIComponent('<b>x</b>')}`).marcar, null)
  assert.equal(leerModo('?modo=admin&ver=1&marcar=').marcar, null)
})

test('idValido', () => {
  for (const id of ['a12', 'P1:a12', 'entrada-puerta-1', 'P2:entrada-acceso-1', 'SB:L-x1', 'L-abc.1']) assert.equal(idValido(id), id)
  for (const id of ['', ' a1', 'a 1', '<x>', ':a1', 'a'.repeat(81), null, undefined, 12, {}]) assert.equal(idValido(id), null)
})

test('pinDe: entradas y puntos en su sitio, ambientes en su rótulo', () => {
  const entrada = { id: 'entrada-puerta-1', piso: 'PB', x: 10, y: 20, lbl: [1, 2], entrada: true }
  assert.deepEqual(pinDe(entrada), { id: 'entrada-puerta-1', piso: 'PB', x: 10, y: 20, texto: 'Tótem' })
  const ambiente = { id: 'P1:a12', piso: 'P1', x: 5, y: 6, lbl: [7.5, 8.5] }
  assert.deepEqual(pinDe(ambiente), { id: 'P1:a12', piso: 'P1', x: 7.5, y: 8.5, texto: 'Tótem' })
  const punto = { id: 'SB:L-x1', piso: 'SB', x: 3, y: 4 }
  assert.deepEqual(pinDe(punto), { id: 'SB:L-x1', piso: 'SB', x: 3, y: 4, texto: 'Tótem' })
  assert.equal(pinDe(ambiente, 'Aquí').texto, 'Aquí')
  // rótulo incompleto: el punto del lugar
  assert.deepEqual(pinDe({ ...ambiente, lbl: [NaN, 1] }), { id: 'P1:a12', piso: 'P1', x: 5, y: 6, texto: 'Tótem' })
  assert.equal(pinDe(null), null)
  assert.equal(pinDe({ id: 'a1', piso: 'PB' }), null)
})

test('mapa-destino: el id que mandó OM3 tal cual, el nombre y el piso como número', () => {
  const pb = { id: 'a142', local: 'a142', piso: 'PB', nombre: 'Espera · Secretaría · Información' }
  const p1 = { id: 'P1:a7', local: 'a7', piso: 'P1', nombre: 'Información' }
  assert.deepEqual(mensajeDestino('a142', pb), { tipo: 'mapa-destino', id: 'a142', nombre: 'Espera · Secretaría · Información', piso: 0 })
  assert.deepEqual(mensajeDestino('P1:a7', p1), { tipo: 'mapa-destino', id: 'P1:a7', nombre: 'Información', piso: 1 })
  // OM3 mandó «PB:a142»: vuelve igual, para que lo reconozca entre sus destinos
  assert.equal(mensajeDestino('PB:a142', pb).id, 'PB:a142')
  // sin id (destino por consulta): el id global del lugar
  assert.equal(mensajeDestino(null, p1).id, 'P1:a7')
})

test('una sala de espera sin punto de llegada sirve de origen del tótem, desde su rótulo', () => {
  const d = {
    piso: { id: 'PB', corto: 'PB', nombre: 'Planta baja' },
    ambientes: [
      { id: 'a22', nombre: 'Laboratorio · Espera', cat: 'espera', lbl: [78.89, 11.52] },
      { id: 'a12', nombre: 'Consultorio', cat: 'consultorio', lbl: [1, 2], dest: [1, 3] },
      { id: 'a10', nombre: 'Pasillo Bloque B', cat: 'circulacion', lbl: [5, 5], personal: true },
      { id: 'a88', cat: 'otro', lbl: [5, 5] },
    ],
  }
  const o = origenesSinDestino(d)
  assert.deepEqual(Object.keys(o), ['a22'])
  assert.equal(o.a22.x, 78.89)
  assert.equal(o.a22.y, 11.52)
  assert.equal(o.a22.local, 'a22')
  assert.equal(o.a22.piso, 'PB')
  const p1 = origenesSinDestino({ piso: { id: 'P1' }, ambientes: [{ id: 'a7', nombre: 'Espera', lbl: [0, 0] }] })
  assert.deepEqual(Object.keys(p1), ['P1:a7'])
})

test('tótem: el aviso de actividad sale con el primer toque y luego como mucho uno cada 5 s', () => {
  let t = 1000
  const enviados = []
  const avisar = avisadorActividad((m) => enviados.push(m), { ahora: () => t })
  avisar(); avisar()
  assert.deepEqual(enviados, [{ tipo: 'mapa-actividad' }])
  t += AVISO_ACTIVIDAD_MS - 1; avisar()
  assert.equal(enviados.length, 1)
  t += 1; avisar()
  assert.equal(enviados.length, 2)
})

test('tótem: con el mapa oculto (mapa-pausa) no sale ningún aviso de actividad; con mapa-seguir vuelve', () => {
  let t = 1000
  let activo = true
  const enviados = []
  const avisar = avisadorActividad((m) => enviados.push(m), { ahora: () => t, activo: () => activo })
  activo = false
  avisar(); t += AVISO_ACTIVIDAD_MS * 3; avisar()
  assert.equal(enviados.length, 0)
  activo = true
  avisar()
  assert.deepEqual(enviados, [{ tipo: 'mapa-actividad' }])
})

test('mensajes mapa-pausa y mapa-seguir de OM3', () => {
  assert.equal(pausaTotem({ tipo: 'mapa-pausa' }), true)
  assert.equal(pausaTotem({ tipo: 'mapa-seguir' }), false)
  assert.equal(pausaTotem({ tipo: 'mapa-ir', destino: 'a12' }), null)
  assert.equal(pausaTotem({ tipo: 'mapa-reiniciar' }), null)
  assert.equal(pausaTotem(null), null)
  assert.equal(pausaTotem('mapa-pausa'), null)
})
