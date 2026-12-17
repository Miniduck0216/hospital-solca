// Pruebas de los controles del celular del modo guía (página del QR): columna sin 3D ni brújula (node --test)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { altoHojas, columnaGuia, vistaPermitida, vistasPara } from '../src/pb/controlesGuia.js'
import { VISTA_3D } from '../src/pb/opciones.js'

const dock = ['mas', 'menos', 'centrar', 'norte', 'piso', 'admin'].map((id) => ({ id, titulo: id, onClick: () => {} }))

test('en el celular del modo guía solo hay 2D y Plano; en lo demás, también 3D', { skip: !VISTA_3D && 'el 3D está apagado (src/pb/opciones.js)' }, () => {
  assert.deepEqual(vistasPara(true), ['2d', 'plano'])
  assert.deepEqual(vistasPara(false), ['2d', 'plano', '3d'])
  assert.equal(vistaPermitida('3d', true), '2d')
  assert.equal(vistaPermitida('plano', true), 'plano')
  assert.equal(vistaPermitida('3d', false), '3d')
  assert.equal(vistaPermitida('aerea', false), '2d')
})

test('con el 3D apagado no se ofrece y quien lo pida abre en 2D; encendido, vuelve', () => {
  for (const guia of [true, false]) {
    assert.deepEqual(vistasPara(guia, false), ['2d', 'plano'])
    assert.equal(vistaPermitida('3d', guia, false), '2d')
    assert.equal(vistaPermitida('plano', guia, false), 'plano')
  }
  assert.deepEqual(vistasPara(false, true), ['2d', 'plano', '3d'])
  assert.equal(vistaPermitida('3d', false, true), '3d')
})

test('la columna lleva 2D, Plano, una raya, acercar, alejar, centrar y el piso; sin brújula ni administración', () => {
  const c = columnaGuia(dock, 'plano', () => {})
  assert.deepEqual(c.map((it) => it.id), ['2d', 'plano', 'raya', 'mas', 'menos', 'centrar', 'piso'])
  assert.equal(c.find((it) => it.id === 'plano').on, true)
  assert.equal(c.find((it) => it.id === '2d').on, false)
  assert.ok(!c.some((it) => it.id === 'norte' || it.id === '3d'))
})

test('los botones 2D y Plano cambian la vista', () => {
  const pedidas = []
  const c = columnaGuia(dock, '2d', (v) => pedidas.push(v))
  c.find((it) => it.id === 'plano').onClick()
  c.find((it) => it.id === '2d').onClick()
  assert.deepEqual(pedidas, ['plano', '2d'])
})

test('el alto que tapan las hojas se cuenta desde abajo y toma la más alta', () => {
  assert.equal(altoHojas([], 667), 0)
  assert.equal(altoHojas([{ top: 374, height: 293 }], 667), 293)
  assert.equal(altoHojas([{ top: 374, height: 293 }, { top: 500, height: 150 }], 667), 293)
  assert.equal(altoHojas([{ top: 0, height: 0 }], 667), 0)   // oculta: no cuenta
})
