// Cambios del editor sobre la configuración de un piso ({ ambientes, lugares, pasos }), sin tocar la original.
// Los usa el panel de administración (App.jsx) y se prueban en tests/eliminar.test.js.

// cambia campos de un ambiente; un campo en undefined se quita (así «Restaurar» o «Según la categoría» no dejan
// la marca vacía en lo que se manda a OM3)
export function cambiarAmbiente(cp, id, patch) {
  const v = { ...(cp.ambientes?.[id] || {}), ...patch }
  for (const k of Object.keys(v)) if (v[k] === undefined) delete v[k]
  return { ...cp, ambientes: { ...cp.ambientes, [id]: v } }
}

// eliminar un ambiente: el cuarto es del plano y no se puede borrar; queda marcado (sin nombre, sin letrero, no es
// destino) y conserva sus datos para poder restaurarlo
export const eliminarAmbiente = (cp, id) => cambiarAmbiente(cp, id, { eliminado: true })
export const restaurarAmbiente = (cp, id) => cambiarAmbiente(cp, id, { eliminado: undefined })
export const estaEliminado = (cp, id) => cp?.ambientes?.[id]?.eliminado === true

// eliminar un lugar nuevo: sale de la lista (en OM3, la fila pasa a ESTADO_ID 4 al guardar)
export const eliminarLugar = (cp, id) => ({ ...cp, lugares: (cp.lugares || []).filter((x) => x.id !== id) })

// ---------- cambios pendientes: lo que está en pantalla comparado con lo último guardado (base)
// (una casilla desmarcada vale lo mismo que no tenerla: marcar y desmarcar «Ocultar» no cuenta como cambio)
const ordenado = (v) => (Array.isArray(v) ? v.map(ordenado) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).filter((k) => v[k] !== undefined && v[k] !== false).sort().map((k) => [k, ordenado(v[k])])) : v)
const huella = (v) => JSON.stringify(ordenado(v ?? {}))
const iguales = (a, b) => huella(a) === huella(b)

/** Qué cambió en un piso: { ambientes: [ids], lugares: [ids], pasos: n, total }. */
export function cambiosPendientes(base, actual) {
  const a = base || {}, b = actual || {}
  const ids = (x) => Object.keys(x.ambientes || {})
  const ambientes = [...new Set([...ids(a), ...ids(b)])].filter((id) => !iguales(a.ambientes?.[id], b.ambientes?.[id]))
  const porId = (x) => new Map((x.lugares || []).map((l) => [l.id, l]))
  const la = porId(a), lb = porId(b)
  const lugares = [...new Set([...la.keys(), ...lb.keys()])].filter((id) => !iguales(la.get(id), lb.get(id)))
  // pasos: los agregados más los quitados (no tienen id)
  const cuenta = new Map()
  for (const p of a.pasos || []) cuenta.set(huella(p), (cuenta.get(huella(p)) || 0) - 1)
  for (const p of b.pasos || []) cuenta.set(huella(p), (cuenta.get(huella(p)) || 0) + 1)
  const pasos = [...cuenta.values()].reduce((s, n) => s + Math.abs(n), 0)
  return { ambientes, lugares, pasos, total: ambientes.length + lugares.length + pasos }
}

/** Total de cambios pendientes de todos los pisos (formato 2: { pisos: { PB: … } }). */
export function totalPendientes(base, actual) {
  const pisos = new Set([...Object.keys(base?.pisos || {}), ...Object.keys(actual?.pisos || {})])
  return [...pisos].reduce((s, p) => s + cambiosPendientes(base?.pisos?.[p], actual?.pisos?.[p]).total, 0)
}

/** Deshace solo los cambios de un ambiente: vuelve a como estaba guardado. */
export function revertirAmbiente(cp, base, id) {
  const ambientes = { ...(cp.ambientes || {}) }
  if (base?.ambientes?.[id]) ambientes[id] = base.ambientes[id]
  else delete ambientes[id]
  return { ...cp, ambientes }
}

// ---------- lista del panel «Editar lugares»: búsqueda, filtros y grupos por categoría
const sinTildes = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Partes de un texto para resaltar lo buscado: [{ t, si }] (sin distinguir tildes ni mayúsculas). */
export function partesBusqueda(texto, q) {
  const t = texto || '', b = sinTildes(q).trim()
  const i = b ? sinTildes(t).indexOf(b) : -1
  if (i < 0) return [{ t, si: false }]
  return [{ t: t.slice(0, i), si: false }, { t: t.slice(i, i + b.length), si: true }, { t: t.slice(i + b.length), si: false }].filter((p) => p.t)
}

/**
 * Ambientes del panel agrupados por categoría (en el orden de `cats`), cada uno con su nombre, su categoría y sus marcas.
 * filtro: 'todos' (los que tienen nombre, ocultos o eliminados), 'cambios', 'ocultos', 'sinNombre'.
 * Devuelve { grupos: [{ cat, items }], cuenta: { todos, cambios, ocultos, sinNombre } }.
 */
export function listaPanel(ambientes, cp, { q = '', filtro = 'todos', cambiados = [], cats = {} } = {}) {
  const ov = (id) => cp?.ambientes?.[id] || {}
  const cambio = new Set(cambiados)
  const items = (ambientes || []).filter((a) => !a.nuevo).map((a) => {
    const o = ov(a.id)
    const nombre = o.nombre ?? a.nombre ?? ''
    return { id: a.id, nombre, cat: o.cat ?? a.cat ?? 'otro', icono: o.icono ?? a.icono, oculto: !!o.oculto, eliminado: !!a.eliminado || !!o.eliminado,
      personal: !!(o.personal ?? a.personal), cambiado: cambio.has(a.id), sinNombre: !nombre.trim() }
  })
  const pasa = {
    todos: (x) => !x.sinNombre || x.oculto || x.eliminado,
    cambios: (x) => x.cambiado,
    ocultos: (x) => x.oculto,
    sinNombre: (x) => x.sinNombre && !x.eliminado,
  }
  const cuenta = Object.fromEntries(Object.entries(pasa).map(([k, f]) => [k, items.filter(f).length]))
  const b = sinTildes(q).trim()
  const vistos = items.filter(pasa[filtro] || pasa.todos).filter((x) => !b || sinTildes(x.nombre).includes(b) || x.id === q.trim())
    .sort((x, y) => (x.nombre || '~').localeCompare(y.nombre || '~', 'es') || x.id.localeCompare(y.id, 'es', { numeric: true }))
  const orden = Object.keys(cats)
  const grupos = [...new Set(vistos.map((x) => x.cat))].sort((x, y) => (orden.indexOf(x) + 1 || 99) - (orden.indexOf(y) + 1 || 99))
    .map((cat) => ({ cat, items: vistos.filter((x) => x.cat === cat) }))
  return { grupos, cuenta }
}
