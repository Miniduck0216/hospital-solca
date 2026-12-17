// Zonas del mapa 2D tapadas por los controles que flotan encima (node --test): ningún nombre se coloca debajo.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MARGEN_ZONA, tocaZona, zonasDe } from '../src/pb/zonasLibres.js'

const mapa = { left: 0, top: 0, width: 1080, height: 1920 }
const caja = (left, top, right, bottom) => ({ left, top, right, bottom })

test('los controles sobre el mapa se vuelven zonas con su margen, en px del mapa', () => {
  const m = MARGEN_ZONA
  // panel de la ruta arriba a la izquierda y botones de zoom a la derecha (tótem)
  const z = zonasDe(mapa, [caja(14, 80, 424, 455), caja(998, 70, 1066, 370)])
  assert.deepEqual(z, [[14 - m, 80 - m, 424 + m, 455 + m], [998 - m, 70 - m, 1066 + m, 370 + m]])
  // el mapa no empieza en el borde de la página: se cuenta desde su esquina
  assert.deepEqual(zonasDe({ left: 100, top: 50, width: 500, height: 500 }, [caja(120, 60, 220, 160)], 0), [[20, 10, 120, 110]])
})

test('lo que no cae sobre el mapa, lo vacío y lo que lo tapa entero no cuenta', () => {
  assert.deepEqual(zonasDe(mapa, [caja(1100, 0, 1200, 100), caja(10, 10, 10, 200), caja(0, 0, 1080, 1920)]), [])
  // la hoja de abajo del celular (más de la mitad de la pantalla) sí cuenta
  assert.equal(zonasDe({ left: 0, top: 0, width: 390, height: 844 }, [caja(0, 470, 390, 844)]).length, 1)
})

test('un nombre que toca una zona no cabe; uno al lado, sí', () => {
  const z = zonasDe(mapa, [caja(14, 80, 424, 455)])
  assert.equal(tocaZona(z, 400, 300, 470, 320), true)    // «consulta 9», cortado por el borde del panel
  assert.equal(tocaZona(z, 440, 300, 520, 320), false)
  assert.equal(tocaZona([], 0, 0, 10, 10), false)
})
