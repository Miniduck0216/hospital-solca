// Diseño del mapa 2D (node --test): prioridades, nombres en dos líneas, íconos agrupados, contraste y encuadre.
import './fetchPublic.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cargarDatos, cargarEdificio } from '../src/pb/datos.js'
import { BLOQUE_2D, DISCO_2D, FONDO_2D, TINTA_2D, TRAMOS_ICONOS, cuerdas, encuadre, esDestacado, grupo2d, juntarIconos, nivelIcono, rotuloDe, rotulosDe, tinta2d, zoomBase } from '../src/pb/estilo2d.js'

const edificio = await cargarEdificio()
const pisos = {}
for (const p of edificio.pisos.filter((x) => x.disponible)) pisos[p.id] = await cargarDatos(null, { pisoId: p.id })

const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
const contraste = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

test('los nombres tienen contraste AA (4,5) sobre el fondo de su ambiente y sobre el halo blanco', () => {
  const grupos = { circulacion: 'circulacion', espera: 'espera', consulta: 'consulta', administracion: 'administracion', farmacia: 'farmacia', interno: 'interno', publico: 'normal', banos: 'normal', escaleras: 'normal' }
  for (const [g, t] of Object.entries(grupos)) for (const fondo of [FONDO_2D[g], BLOQUE_2D[g], '#FFFFFF']) {
    const c = contraste(TINTA_2D[t], fondo)
    assert.ok(c >= 4.5, `${g}: ${TINTA_2D[t]} sobre ${fondo} = ${c.toFixed(2)}`)
  }
  // el dibujo blanco de los íconos: 3 o más (parte gráfica)
  for (const [k, c] of Object.entries(DISCO_2D)) assert.ok(contraste(c, '#FFFFFF') >= 3, `${k} ${contraste(c, '#FFFFFF').toFixed(2)}`)
})

test('un nombre nunca pasa de dos líneas ni pierde palabras, y la coletilla del piso no se repite', () => {
  assert.equal(rotuloDe('Farmacia'), 'Farmacia')
  assert.equal(rotuloDe('Consultorio 4 · Subsuelo', 'Subsuelo 1'), 'Consultorio 4')
  assert.equal(rotuloDe('Cajas 1 · Planta Baja', 'Planta baja'), 'Cajas 1')
  assert.equal(rotuloDe('Sala de Espera Bloque A'), 'Sala de Espera\nBloque A')
  assert.equal(rotuloDe(''), '')
  const palabras = (s) => s.replace(/[·–-]/g, ' ').split(/\s+/).filter(Boolean).join(' ')
  for (const d of Object.values(pisos)) for (const a of d.ambientes.filter((x) => x.nombre)) {
    const r = rotuloDe(a.nombre)
    assert.ok(r.split('\n').length <= 2, r)
    assert.equal(palabras(r), palabras(a.nombre))
  }
})

test('los destinos de pacientes se ven de lejos; lo del personal, solo de cerca y en gris', () => {
  const pb = pisos.PB, r = rotulosDe(pb.ambientes, { piso: pb.piso.nombre })
  const z = (id) => r.find((x) => x.a.id === id)
  for (const id of ['a4', 'a124', 'a110', 'L-pb-informacion', 'L-pb-emergencias']) assert.ok(z(id).z <= 16.5, `${id} ${z(id)?.z}`)
  for (const x of r.filter((q) => q.a.personal)) { assert.ok(x.z >= 19.5, x.a.nombre); assert.equal(tinta2d(x.a), TINTA_2D.interno) }
  assert.ok(Object.values(pisos).flatMap((d) => d.ambientes).filter((a) => a.personal).every((a) => !esDestacado(a)))
  // nombres que se repiten (Pasillo) no llenan el mapa
  assert.equal(zoomBase({ nombre: 'Pasillo', cat: 'circulacion', area: 200 }, 8), 19.5)
})

test('un ambiente nuevo del editor (sin cuarto) también lleva su nombre', () => {
  const r = rotulosDe([{ id: 'L-x', nombre: 'Módulo 9', cat: 'administracion', area: 0, pg: [], lbl: [1, 1], nuevo: true, dest: [1, 1] }])
  assert.equal(r.length, 1)
})

test('los íconos iguales se juntan de lejos y se separan de cerca, sin perder ninguno', () => {
  const ls = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 3, y: 0 }, { id: 'c', x: 6, y: 0 }, { id: 'd', x: 60, y: 0 }].map((l) => ({ ...l, icono: 'bano', cat: 'banos', nombre: 'SS.HH.' }))
  const g = juntarIconos(ls, TRAMOS_ICONOS[0].juntar)
  assert.deepEqual(g.map((x) => [x.id, x.n]), [['b', 3], ['d', 1]])
  assert.deepEqual(g.flatMap((x) => x.ids).sort(), ['a', 'b', 'c', 'd'])
  assert.equal(juntarIconos(ls, TRAMOS_ICONOS.at(-1).juntar).length, 4)
  // las entradas y los baños privados no se juntan con otros
  assert.equal(juntarIconos([{ ...ls[0], privado: true }, ls[1]], 15).length, 2)
  assert.equal(juntarIconos([{ ...ls[0], entrada: true }, { ...ls[1], entrada: true }], 15).length, 2)
})

test('puertas principales arriba de ascensores, baños y accesos secundarios', () => {
  assert.deepEqual([{ entrada: true, nombre: 'Puerta 5' }, { cat: 'ascensores' }, { cat: 'banos' }, { entrada: true, etiqueta: 'Acceso 3' }].map(nivelIcono), [1, 2, 3, 4])
})

test('cuerdas: ancho y alto libres del cuarto por el punto del nombre', () => {
  assert.deepEqual(cuerdas([[[0, 0], [10, 0], [10, 4], [0, 4], [0, 0]]], [5, 2]), [10, 4])
  assert.equal(grupo2d({ cat: 'otro', nombre: '', area: 4 }), 'interno')
})

test('el encuadre deja el plano en la zona libre: al lado del panel o debajo, donde se vea más grande', () => {
  const caja = [0, 0, 100, 100], m = { top: 20, right: 20, bottom: 20, left: 20 }
  const ancho = encuadre(caja, { ancho: 1400, alto: 800 }, m, { right: 420, bottom: 460 })
  assert.ok(ancho.offset[0] > 150, 'a la derecha del panel')
  const alto = encuadre(caja, { ancho: 1080, alto: 1920 }, m, { right: 420, bottom: 460 })
  assert.ok(alto.offset[1] > 150 && alto.offset[0] === 0, 'debajo del panel')
  assert.deepEqual(encuadre(caja, { ancho: 1080, alto: 1920 }, m).centro, [50, 50])
})
