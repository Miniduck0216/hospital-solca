// Panel «Editar mapa» (node --test): cambios de la sesión frente a lo guardado, deshacer un solo lugar, búsqueda con
// resaltado y lista agrupada por categoría con sus filtros.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cambiarAmbiente, cambiosPendientes, listaPanel, partesBusqueda, revertirAmbiente, totalPendientes } from '../src/pb/editor.js'

const base = { ambientes: { a4: { nombre: 'Farmacia', cat: 'farmacia', personal: false }, a9: { nombre: 'Capilla', cat: 'otro' } }, lugares: [{ id: 'L-1', nombre: 'Módulo 1', x: 1, y: 2 }], pasos: [] }

test('cambios pendientes: cuenta ambientes, lugares y pasos que difieren de lo guardado', () => {
  assert.equal(cambiosPendientes(base, base).total, 0)
  let cp = cambiarAmbiente(base, 'a4', { nombre: 'Farmacia Central' })
  cp = { ...cp, lugares: [...cp.lugares, { id: 'L-2', nombre: 'Caja 3', x: 3, y: 4 }], pasos: [{ tipo: 'cerrar', puntos: [[0, 0], [1, 0]] }] }
  const p = cambiosPendientes(base, cp)
  assert.deepEqual(p.ambientes, ['a4'])
  assert.deepEqual(p.lugares, ['L-2'])
  assert.equal(p.pasos, 1)
  assert.equal(p.total, 3)
  assert.equal(totalPendientes({ version: 2, pisos: { PB: base } }, { version: 2, pisos: { PB: cp, SB: { ambientes: { a1: { oculto: true } } } } }), 4)
})

test('cambios pendientes: marcar y desmarcar una casilla, o volver a escribir el nombre, no cuenta', () => {
  const ida = cambiarAmbiente(base, 'a9', { oculto: true })
  assert.equal(cambiosPendientes(base, ida).total, 1)
  assert.equal(cambiosPendientes(base, cambiarAmbiente(ida, 'a9', { oculto: false })).total, 0)
  assert.equal(cambiosPendientes(base, cambiarAmbiente(cambiarAmbiente(base, 'a4', { nombre: 'X' }), 'a4', { nombre: 'Farmacia' })).total, 0)
})

test('deshacer un lugar vuelve solo ese a lo guardado y deja los demás cambios', () => {
  let cp = cambiarAmbiente(base, 'a4', { nombre: 'Otra', icono: 'caja' })
  cp = cambiarAmbiente(cp, 'a9', { oculto: true })
  cp = cambiarAmbiente(cp, 'a77', { nombre: 'Nuevo nombre' })
  const r = revertirAmbiente(revertirAmbiente(cp, base, 'a4'), base, 'a77')
  assert.deepEqual(r.ambientes.a4, base.ambientes.a4)
  assert.ok(!('a77' in r.ambientes), 'uno que no estaba guardado sale de la lista')
  assert.equal(r.ambientes.a9.oculto, true)
  assert.deepEqual(cambiosPendientes(base, r).ambientes, ['a9'])
})

test('búsqueda: resalta lo buscado sin distinguir tildes ni mayúsculas', () => {
  assert.deepEqual(partesBusqueda('Atención Farmacéutica', 'farmaceu'), [{ t: 'Atención ', si: false }, { t: 'Farmacéu', si: true }, { t: 'tica', si: false }])
  assert.deepEqual(partesBusqueda('Capilla', 'rx'), [{ t: 'Capilla', si: false }])
  assert.deepEqual(partesBusqueda('Capilla', ''), [{ t: 'Capilla', si: false }])
})

test('lista del panel: agrupada por categoría, con contadores y filtros', () => {
  const ambientes = [
    { id: 'a1', nombre: 'Farmacia', cat: 'farmacia' },
    { id: 'a2', nombre: 'Consultorio 3', cat: 'consulta' },
    { id: 'a3', nombre: 'Consultorio 1', cat: 'consulta' },
    { id: 'a4', nombre: '', cat: 'otro' },
    { id: 'a5', nombre: '', cat: 'otro' },
    { id: 'a6', nombre: 'Lugar nuevo', cat: 'otro', nuevo: true },
  ]
  const cats = { consulta: {}, farmacia: {}, otro: {} }
  const cp = { ambientes: { a5: { oculto: true }, a2: { nombre: 'Consultorio 2' } } }
  const { grupos, cuenta } = listaPanel(ambientes, cp, { cambiados: ['a2'], cats })
  assert.deepEqual(grupos.map((g) => g.cat), ['consulta', 'farmacia', 'otro'])
  assert.deepEqual(grupos[0].items.map((x) => x.nombre), ['Consultorio 1', 'Consultorio 2'], 'ordenados y con el nombre editado')
  assert.deepEqual(grupos[2].items.map((x) => x.id), ['a5'], 'sin nombre solo si está oculto; los lugares nuevos no van')
  assert.deepEqual(cuenta, { todos: 4, cambios: 1, ocultos: 1, sinNombre: 2 })
  assert.deepEqual(listaPanel(ambientes, cp, { filtro: 'sinNombre', cats }).grupos[0].items.map((x) => x.id), ['a4', 'a5'])
  assert.deepEqual(listaPanel(ambientes, cp, { filtro: 'cambios', cambiados: ['a2'], cats }).grupos.flatMap((g) => g.items.map((x) => x.id)), ['a2'])
  assert.deepEqual(listaPanel(ambientes, cp, { q: 'farmácia', cats }).grupos.flatMap((g) => g.items.map((x) => x.id)), ['a1'])
})
