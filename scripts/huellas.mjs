// Huella (sha256 de los bytes, en hexadecimal) de cada datos.json del respaldo local (public/sedes/<sede>/<edificio>/…).
// Es la misma que OM3 guarda en HASH al subir el paquete y entrega en GET /mapa/geo (archivos[].hash). Vite la pone en
// __HUELLAS_RESPALDO__ al compilar; el mapa la compara con la de OM3 para saber si el dibujo publicado es el mismo que
// trae el mapa (ver configConRespaldo en src/pb/datos.js).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

/** @returns {Record<string, string>} ruta dentro de public/ (sedes/quito/principal/pisos/pb/datos.json) → sha256 */
export function huellasRespaldo(pub) {
  const huellas = {}
  const recorrer = (dir) => {
    if (!fs.existsSync(dir)) return
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name)
      if (e.isDirectory()) recorrer(f)
      else if (e.name === 'datos.json') {
        const rel = path.relative(pub, f).split(path.sep).join('/')
        huellas[rel] = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
      }
    }
  }
  recorrer(path.join(pub, 'sedes'))
  return huellas
}
