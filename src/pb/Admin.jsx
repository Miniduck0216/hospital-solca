// Administración del plano: entrar con clave y cambiar nombre, categoría y punto de acceso de cada ambiente.
// La clave se compara como huella SHA-256 (no queda en claro en el código). Es un control del lado del cliente:
// no sustituye una autenticación real en un servidor.
import { useEffect, useMemo, useRef, useState } from 'react'
import { CATS, ICONO_LUGAR } from './datos.js'
import { Icono, Insignia } from '../ui/mapa2d/Iconos.jsx'
import { cambiosPendientes, listaPanel, partesBusqueda } from './editor.js'
import { tinta2d } from './estilo2d.js'

// íconos que se pueden elegir para un ambiente (los mismos que acepta OM3); sin ícono, va el de su categoría
const NOMBRE_ICONO = {
  bano: 'Baño', ascensor: 'Ascensor', escalera: 'Escalera', farmacia: 'Farmacia', caja: 'Caja', informacion: 'Información',
  espera: 'Sala de espera', capilla: 'Capilla', laboratorio: 'Laboratorio', consulta: 'Consulta', administracion: 'Atención y trámites',
}

const HUELLA_CLAVE = 'e04fd055801526b806fea980412adb229ec73b48d499963f49c42fb21d40dba6'

async function huella(texto) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto))
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function Clave({ onOk, onCerrar }) {
  const [v, setV] = useState('')
  const [error, setError] = useState(false)
  const entrar = async (e) => {
    e.preventDefault()
    let ok = false
    try { ok = (await huella(v)) === HUELLA_CLAVE } catch { ok = false }
    if (ok) onOk(); else setError(true)
  }
  return (
    <div className="qr-fondo" onClick={onCerrar}>
      <form className="qr-tarjeta admin-clave" onSubmit={entrar} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Entrar como administrador">
        <small>Administración</small>
        <h3>Entrar para editar el plano</h3>
        <input type="password" autoFocus value={v} onChange={(e) => { setV(e.target.value); setError(false) }} aria-label="Clave de administración" />
        {error && <p className="ficha-aviso">Clave incorrecta.</p>}
        <div className="ficha-btns">
          <button type="button" className="btn-claro" onClick={onCerrar}>Cancelar</button>
          <button type="submit" className="btn-negro">Entrar</button>
        </div>
      </form>
    </div>
  )
}

// confirmación propia del mapa (dentro del iframe de OM3 no está el modal de OM3): Escape o el fondo cancelan.
// peligro: el botón va en rojo (borrar, descartar); si no, es una confirmación común
function Confirmar({ titulo, texto, boton, onSi, onNo, peligro = true }) {
  return (
    <div className="qr-fondo admin-confirmar" onClick={onNo} onKeyDown={(e) => e.key === 'Escape' && onNo()}>
      <div className="qr-tarjeta admin-clave" role="alertdialog" aria-modal="true" aria-labelledby="admin-confirmar-titulo"
        aria-describedby="admin-confirmar-texto" onClick={(e) => e.stopPropagation()}>
        <small>Editar mapa</small>
        <h3 id="admin-confirmar-titulo">{titulo}</h3>
        <p id="admin-confirmar-texto">{texto}</p>
        <div className="ficha-btns">
          <button type="button" className="btn-claro" autoFocus onClick={onNo}>Cancelar</button>
          <button type="button" className={peligro ? 'btn-peligro' : 'btn-negro'} onClick={() => { onSi(); onNo() }}>{boton}</button>
        </div>
      </div>
    </div>
  )
}

const TIPOS_PASO = {
  abrir: { nombre: 'Abrir paso', corta: 'Una puerta que el plano no tiene.', ayuda: 'Toque dos puntos a uno y otro lado del muro: se abre un vano de 1 m.' },
  cerrar: { nombre: 'Cerrar paso', corta: 'Un muro nuevo: la ruta ya no pasa por ahí.', ayuda: 'Toque los puntos del muro nuevo, uno tras otro. Se dibuja en el mapa.' },
  linea: { nombre: 'Línea de recorrido', corta: 'Por dónde deben ir los pacientes.', ayuda: 'Toque los puntos del recorrido de pacientes, como una línea verde del plano.' },
}

// pestañas: el nombre dice la tarea
const PESTANAS = [['ambientes', 'Editar lugares'], ['lugares', 'Agregar lugar'], ['pasos', 'Pasos y muros']]
const FILTROS = [['todos', 'Todos'], ['cambios', 'Con cambios'], ['ocultos', 'Ocultos'], ['sinNombre', 'Sin nombre']]

// ícono y color reales de un lugar: los del mapa (el ícono elegido o el de su categoría)
const iconoDe = (cat, icono) => ICONO_LUGAR[icono] || (CATS[cat] || CATS.otro).icono
const colorCat = (cat) => (CATS[cat] || CATS.otro).acento
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`

function Resaltado({ texto, q }) {
  return partesBusqueda(texto, q).map((p, i) => (p.si ? <mark key={i}>{p.t}</mark> : <span key={i}>{p.t}</span>))
}

/**
 * Panel «Editar mapa» (un piso a la vez). Lo usa personal no técnico: buscar o tocar un lugar en el mapa, cambiarlo y
 * ver el cambio al momento. Edita:
 * - cada ambiente: nombre, categoría, ícono, punto de acceso, ventanilla, solo personal, oculto; eliminarlo o restaurarlo
 * - lugares nuevos (un punto con nombre: un módulo, una ventanilla, un servicio sin cuarto propio)
 * - pasos: abrir un vano, cerrar un paso con un muro, trazar una línea de recorrido de pacientes
 * Dentro de OM3 (enOm3) cada cambio se manda a OM3, que lo guarda en el servidor al pulsar «Guardar cambios»; fuera,
 * solo en este navegador. `base` es la configuración del piso tal como llegó (de OM3 o de este navegador): lo que difiere
 * de ella son los cambios de esta sesión.
 */
export function PanelAdmin({
  d, cambios, base = null, totalCambios = 0, onCambiar, onEliminar, onRestaurar, onRevertir, onQuitarLugar, onPaso, onQuitarPaso,
  onRestablecer, pick, onPick, onSalir, enOm3 = false, sel = null, onSel, hover = null, onHover, onIr, pisos = [], onPiso,
}) {
  const [pestana, setPestana] = useState('ambientes')
  const [q, setQ] = useState('')
  const [filtro, setFiltro] = useState('todos')
  const [abiertos, setAbiertos] = useState(() => new Set())
  const [nuevo, setNuevo] = useState({ nombre: '', cat: 'administracion' })
  const [confirmar, setConfirmar] = useState(null)   // { titulo, texto, boton, onSi, peligro? }
  const [plegado, setPlegado] = useState(false)
  const fichaRef = useRef(null)
  const listaRef = useRef(null)
  const buscarRef = useRef(null)

  const pend = useMemo(() => cambiosPendientes(base, cambios), [base, cambios])
  const { grupos, cuenta } = useMemo(() => listaPanel(d.ambientes, cambios, { q, filtro, cambiados: pend.ambientes, cats: CATS }), [d, cambios, q, filtro, pend])
  const filtrando = !!q.trim() || filtro !== 'todos'
  const abierto = (cat) => filtrando || abiertos.has(cat)
  const alternar = (cat) => setAbiertos((s) => { const n = new Set(s); if (n.has(cat)) n.delete(cat); else n.add(cat); return n })

  const a = sel ? d.ambientes.find((x) => x.id === sel && !x.nuevo) || null : null
  const ov = (id) => cambios?.ambientes?.[id] || {}
  const nombreDe = (x) => ov(x.id).nombre || x.nombre || x.id
  const enDonde = enOm3 ? 'Queda pendiente hasta que se pulse «Guardar cambios» en OM3; antes se puede descartar.' : 'Se guarda en este navegador.'
  const lugares = cambios?.lugares || []
  const pasos = cambios?.pasos || []
  const trazando = pick?.tipo === 'trazo'

  // un lugar tocado en el mapa (o elegido en la lista) abre su ficha: el panel se despliega en la pestaña que va
  useEffect(() => {
    if (!sel) return
    const x = d.ambientes.find((y) => y.id === sel)
    if (!x) return
    setPlegado(false)
    setPestana(x.nuevo ? 'lugares' : 'ambientes')
    if (!x.nuevo) requestAnimationFrame(() => fichaRef.current?.focus({ preventScroll: true }))
  }, [sel, d])
  // lo que se señala en el mapa se marca en la lista (si está a la vista)
  useEffect(() => {
    if (!hover || !listaRef.current) return
    listaRef.current.querySelector(`[data-id="${hover}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [hover])

  const centrar = (x) => { const p = x?.lbl || x?.dest; if (p) onIr?.(p[0], p[1]) }
  const elegir = (id) => {
    onPick(null)
    onSel?.(id)
    centrar(d.ambientes.find((x) => x.id === id))
  }
  const volver = () => { onSel?.(null); onPick(null); onHover?.(null); requestAnimationFrame(() => buscarRef.current?.focus()) }
  const cambiarPestana = (k) => { setPestana(k); onPick(null); if (k !== 'ambientes') onSel?.(null) }
  const teclaPestanas = (e) => {
    const i = PESTANAS.findIndex(([k]) => k === pestana)
    const j = e.key === 'ArrowRight' ? (i + 1) % PESTANAS.length : e.key === 'ArrowLeft' ? (i + PESTANAS.length - 1) % PESTANAS.length : -1
    if (j < 0) return
    e.preventDefault()
    cambiarPestana(PESTANAS[j][0])
    e.currentTarget.querySelectorAll('[role="tab"]')[j]?.focus()
  }

  const pedirEliminar = (x) => setConfirmar({
    titulo: `¿Eliminar «${nombreDe(x)}»?`,
    texto: `Deja de aparecer en el mapa, en las búsquedas, en el tótem y en el celular. El cuarto sigue dibujado en el plano, sin nombre, y se puede restaurar. ${enDonde}`,
    boton: 'Eliminar', onSi: () => onEliminar(x.id),
  })
  const pedirEliminarLugar = (l) => setConfirmar({
    titulo: `¿Eliminar «${l.nombre}»?`,
    texto: `El lugar sale del mapa, de las búsquedas, del tótem y del celular. Para volver a tenerlo hay que ubicarlo de nuevo. ${enDonde}`,
    boton: 'Eliminar', onSi: () => onQuitarLugar(l.id),
  })
  const pedirQuitarPaso = (p, i) => setConfirmar({
    titulo: `¿Quitar este ${p.tipo === 'cerrar' ? 'muro' : p.tipo === 'abrir' ? 'paso' : 'recorrido'}?`,
    texto: `${p.tipo === 'cerrar' ? 'La ruta vuelve a pasar por ahí.' : p.tipo === 'abrir' ? 'El muro vuelve a quedar cerrado.' : 'La línea de recorrido deja de guiar la ruta.'} ${enDonde}`,
    boton: 'Quitar', onSi: () => onQuitarPaso(i),
  })
  const pedirDescartar = () => setConfirmar(enOm3 ? {
    titulo: '¿Descartar todos los cambios?',
    texto: 'Se pierden los cambios que aún no se guardaron en OM3, en todos los pisos, y el mapa vuelve a lo último guardado. No se puede deshacer.',
    boton: 'Descartar todo', onSi: onRestablecer,
  } : {
    titulo: '¿Borrar los cambios de este navegador?',
    texto: 'Se borran todos los cambios hechos aquí, en todos los pisos, y el mapa vuelve a lo publicado. No se puede deshacer.',
    boton: 'Borrar todo', onSi: onRestablecer,
  })
  const pedirSalir = () => {
    if (!enOm3 || !totalCambios) { onSalir(); return }
    setConfirmar({
      titulo: '¿Cerrar la edición?',
      texto: `Hay ${plural(totalCambios, 'cambio', 'cambios')} de esta sesión. No se pierden al cerrar: siguen en OM3 hasta que se pulse «Guardar cambios» o se descarten.`,
      boton: 'Cerrar edición', peligro: false, onSi: onSalir,
    })
  }
  const descargar = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(cambios || {}, null, 2)], { type: 'application/json' }))
    const el = document.createElement('a')
    el.href = url
    el.download = 'cambios.json'
    el.click()
    URL.revokeObjectURL(url)
  }
  const casilla = (id, campo, texto, valor, ayuda) => (
    <label className="admin-check">
      <input type="checkbox" checked={!!valor} onChange={(e) => onCambiar(id, { [campo]: e.target.checked })} />
      <span>{texto}{ayuda && <small>{ayuda}</small>}</span>
    </label>
  )
  const pisoActual = d.piso?.nombre || 'Planta baja'
  const estado = totalCambios ? plural(totalCambios, 'cambio en esta sesión', 'cambios en esta sesión') : 'Sin cambios en esta sesión'

  if (plegado) {
    return (
      <div className="tarjeta admin-plegado" role="region" aria-label="Editar mapa">
        <span><b>Editar mapa</b><small>{pisoActual}{totalCambios ? ` · ${estado}` : ''}</small></span>
        <button className="btn-negro" onClick={() => setPlegado(false)} aria-expanded="false">Mostrar panel</button>
      </div>
    )
  }

  // ---------- ficha de un ambiente
  const ficha = a && (() => {
    const o = ov(a.id)
    const cat = o.cat ?? a.cat ?? 'otro'
    const nombre = o.nombre ?? a.nombre ?? ''
    const icono = o.icono ?? a.icono
    const personal = !!(o.personal ?? a.personal)
    const dest = o.dest ?? a.dest
    const cambiado = pend.ambientes.includes(a.id)
    const cabecera = (
      <>
        <button className="btn-claro admin-volver" onClick={volver}><Icono nombre="volver" size={16} grosor={2.4} /> Todos los lugares</button>
        <div className="admin-ficha-cab">
          <Insignia icono={iconoDe(cat, icono)} color={colorCat(cat)} size={36} />
          <div>
            <h2 ref={fichaRef} tabIndex={-1}>{nombre || 'Sin nombre'}</h2>
            <small>{CATS[cat]?.nombre || 'Otros'} · {pisoActual}</small>
          </div>
          <button className="btn-claro" onClick={() => centrar(a)}>Ver en el mapa</button>
        </div>
      </>
    )
    if (a.eliminado) {
      return (
        <div className="admin-edit">
          {cabecera}
          <p className="admin-aviso admin-eliminado">Eliminado: no aparece en el mapa, en las búsquedas, en el tótem ni en el celular. El cuarto sigue en el plano, sin nombre.</p>
          <div className="admin-pie">
            <button className="btn-negro" onClick={() => onRestaurar(a.id)}>Restaurar</button>
          </div>
        </div>
      )
    }
    return (
      <div className="admin-edit">
        {cabecera}
        {cambiado && (
          <div className="admin-aviso admin-aviso-cambio">
            <span>Este lugar tiene cambios de esta sesión.</span>
            <button className="btn-claro" onClick={() => onRevertir?.(a.id)}>Deshacer los cambios de este lugar</button>
          </div>
        )}
        <label>Nombre que ve el paciente
          <input value={o.nombre ?? a.nombre ?? ''} maxLength={80} placeholder="Escriba el nombre" onChange={(e) => onCambiar(a.id, { nombre: e.target.value })} />
        </label>
        <div className="admin-dos">
          <label>Categoría
            <select value={cat} onChange={(e) => onCambiar(a.id, { cat: e.target.value })}>
              {Object.entries(CATS).map(([k, c]) => <option key={k} value={k}>{c.nombre}</option>)}
            </select>
          </label>
          <label>Ícono
            <select value={o.icono ?? a.icono ?? ''} onChange={(e) => onCambiar(a.id, { icono: e.target.value || undefined })}>
              <option value="">Según la categoría</option>
              {Object.keys(ICONO_LUGAR).map((k) => <option key={k} value={k}>{NOMBRE_ICONO[k] || k}</option>)}
            </select>
          </label>
        </div>
        <fieldset className="admin-grupo-campos">
          <legend>Quién lo ve</legend>
          <label className="admin-check">
            <input type="checkbox" checked={!o.oculto} onChange={(e) => onCambiar(a.id, { oculto: !e.target.checked })} />
            <span>Visible para el paciente<small>Desmarcado, queda sin nombre ni letrero en el mapa.</small></span>
          </label>
          {casilla(a.id, 'personal', 'Solo personal', personal, 'No es destino de pacientes: se ve en gris.')}
          {casilla(a.id, 'ventanilla', 'Atiende por ventanilla', o.ventanilla ?? a.ventanilla, 'La ruta llega al punto de acceso y no entra.')}
        </fieldset>
        <div className="admin-previa" aria-label="Vista previa">
          <small>Así se ve en el mapa</small>
          {o.oculto
            ? <p>No se ve: queda sin nombre ni letrero.</p>
            : (
              <div className="admin-previa-mapa">
                <Insignia icono={iconoDe(cat, icono)} color={personal ? '#7D8896' : colorCat(cat)} size={30} />
                <b style={{ color: tinta2d({ ...a, ...o, cat, nombre, personal, dest }) }}>{nombre || 'Sin nombre'}</b>
              </div>
            )}
        </div>
        <div className="admin-punto">
          <span>Punto de llegada de la ruta: {dest ? dest.map((v) => v.toFixed(1)).join(', ') : 'sin punto'}</span>
          <button className={pick?.id === a.id ? 'btn-negro' : 'btn-claro'} aria-pressed={pick?.id === a.id} onClick={() => onPick(pick?.id === a.id ? null : { tipo: 'dest', id: a.id })}>
            {pick?.id === a.id ? 'Toque el mapa en la puerta… (cancelar)' : 'Marcar en el mapa'}
          </button>
        </div>
        <div className="admin-zona-peligro">
          <button className="btn-peligro" onClick={() => pedirEliminar(a)}>Eliminar lugar</button>
          <small>Solo si el lugar dejó de existir. Se puede restaurar.</small>
        </div>
      </div>
    )
  })()

  return (
    <div className="tarjeta admin-panel" role="dialog" aria-label={`Editar mapa · ${pisoActual}`}>
      <div className="admin-cab">
        <div className="admin-titulo">
          <h1>Editar mapa</h1>
          {pisos.length > 1
            ? (
              <label className="admin-piso">Piso
                <select value={d.piso?.id || ''} onChange={(e) => { onSel?.(null); onPick(null); onPiso?.(e.target.value) }}>
                  {pisos.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                </select>
              </label>
            )
            : <small>{pisoActual}</small>}
        </div>
        <div className="admin-cab-btns">
          <button className="btn-claro" onClick={() => setPlegado(true)} aria-expanded="true">Ocultar</button>
          {/* sin onSalir (editor fijo de OM3) el editor no se cierra */}
          {onSalir && <button className="btn-claro" onClick={pedirSalir}>Cerrar edición</button>}
        </div>
      </div>
      <div className={`admin-estado${totalCambios ? ' con' : ''}`} role="status">
        <b>{estado}</b>
        <span>{enOm3 ? 'Los pacientes los ven cuando se pulsa «Guardar cambios» en OM3, fuera de este panel.' : 'Se guardan solo en este navegador.'}</span>
      </div>
      <div className="admin-pestanas" role="tablist" aria-label="Qué quiere hacer" onKeyDown={teclaPestanas}>
        {PESTANAS.map(([k, t]) => (
          <button key={k} id={`admin-tab-${k}`} role="tab" aria-selected={pestana === k} aria-controls="admin-cuerpo" tabIndex={pestana === k ? 0 : -1}
            onClick={() => cambiarPestana(k)}>{t}</button>
        ))}
      </div>

      <div id="admin-cuerpo" className="admin-cuerpo" role="tabpanel" aria-labelledby={`admin-tab-${pestana}`}>
        {pestana === 'ambientes' && !a && (
          <>
            <p className="admin-ayuda">Busque un lugar o tóquelo en el mapa para editarlo. Los cambios se ven en el mapa al momento.</p>
            <input ref={buscarRef} type="search" className="admin-buscar" placeholder="Buscar lugar…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar lugar" />
            <div className="admin-filtros" role="group" aria-label="Mostrar">
              {FILTROS.map(([k, t]) => (
                <button key={k} className={filtro === k ? 'on' : ''} aria-pressed={filtro === k} onClick={() => setFiltro(k)}>
                  {t}{k !== 'todos' && <span className="admin-cuenta">{cuenta[k]}</span>}
                </button>
              ))}
            </div>
            <div className="admin-grupos" ref={listaRef}>
              {grupos.map((g) => (
                <section key={g.cat} className="admin-grupo">
                  <button className="admin-grupo-cab" aria-expanded={abierto(g.cat)} onClick={() => alternar(g.cat)} disabled={filtrando}>
                    <Insignia icono={(CATS[g.cat] || CATS.otro).icono} color={colorCat(g.cat)} size={26} />
                    <span className="admin-grupo-nombre">{CATS[g.cat]?.nombre || 'Otros'}</span>
                    <span className="admin-cuenta">{g.items.length}</span>
                    {!filtrando && <Icono nombre={abierto(g.cat) ? 'bajar' : 'flecha'} size={16} grosor={2.4} />}
                  </button>
                  {abierto(g.cat) && (
                    <ul className="admin-lista">
                      {g.items.map((x) => (
                        <li key={x.id}>
                          <button data-id={x.id} className={`admin-item${hover === x.id ? ' resaltado' : ''}`} onClick={() => elegir(x.id)}
                            onMouseEnter={() => onHover?.(x.id)} onMouseLeave={() => onHover?.(null)} onFocus={() => onHover?.(x.id)} onBlur={() => onHover?.(null)}>
                            <Insignia icono={iconoDe(x.cat, x.icono)} color={x.personal ? '#7D8896' : colorCat(x.cat)} size={28} />
                            <span className="admin-item-txt">
                              <b>{x.sinNombre ? <i>Sin nombre · {x.id}</i> : <Resaltado texto={x.nombre} q={q} />}</b>
                              {(x.eliminado || x.oculto || x.personal || x.cambiado) && (
                                <span className="admin-marcas">
                                  {x.cambiado && <em className="m-cambio">Con cambios</em>}
                                  {x.eliminado && <em className="m-rojo">Eliminado</em>}
                                  {x.oculto && <em>Oculto</em>}
                                  {x.personal && <em>Solo personal</em>}
                                </span>
                              )}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
              {!grupos.length && (
                <div className="admin-vacio">
                  <b>{q.trim() ? `Ningún lugar coincide con «${q.trim()}».` : filtro === 'cambios' ? 'Aún no hay cambios en este piso.' : filtro === 'ocultos' ? 'No hay lugares ocultos en este piso.' : filtro === 'sinNombre' ? 'Todos los lugares de este piso tienen nombre.' : 'Este piso no tiene lugares con nombre.'}</b>
                  {filtrando && <span>{q.trim() ? 'Revise cómo está escrito o pruebe con otra palabra.' : 'Vuelva a «Todos» para ver la lista completa.'}</span>}
                  {filtrando && <button className="btn-claro" onClick={() => { setQ(''); setFiltro('todos') }}>Ver todos los lugares</button>}
                </div>
              )}
            </div>
          </>
        )}
        {pestana === 'ambientes' && ficha}

        {pestana === 'lugares' && (
          <div className="admin-edit">
            <p className="admin-ayuda">Para un servicio sin cuarto propio, como un módulo o una ventanilla: escriba el nombre, elija la categoría y tóquelo en el mapa.</p>
            <label>Nombre del lugar
              <input value={nuevo.nombre} maxLength={80} placeholder="Ej.: Módulo 06 · Gestión Privados" onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
            </label>
            <label>Categoría
              <span className="admin-con-icono">
                <Insignia icono={iconoDe(nuevo.cat)} color={colorCat(nuevo.cat)} size={30} />
                <select value={nuevo.cat} onChange={(e) => setNuevo({ ...nuevo, cat: e.target.value })}>
                  {Object.entries(CATS).map(([k, c]) => <option key={k} value={k}>{c.nombre}</option>)}
                </select>
              </span>
            </label>
            <button className={pick?.tipo === 'lugar' ? 'btn-negro' : 'btn-claro admin-principal'} disabled={!nuevo.nombre.trim()} aria-pressed={pick?.tipo === 'lugar'}
              onClick={() => onPick(pick?.tipo === 'lugar' ? null : { tipo: 'lugar', datos: { ...nuevo, nombre: nuevo.nombre.trim() } })}>
              {pick?.tipo === 'lugar' ? 'Toque el mapa donde se atiende… (cancelar)' : 'Ubicar en el mapa'}
            </button>
            {!nuevo.nombre.trim() && <small className="admin-nota">Escriba el nombre para poder ubicarlo.</small>}
            <h3 className="admin-sub">Lugares nuevos de este piso <span className="admin-cuenta">{lugares.length}</span></h3>
            {lugares.length
              ? (
                <ul className="admin-lista">
                  {lugares.map((l) => (
                    <li key={l.id} className="admin-fila">
                      <Insignia icono={iconoDe(l.cat)} color={colorCat(l.cat)} size={28} />
                      <span className="admin-fila-txt"><b>{l.nombre}</b><small>{CATS[l.cat]?.nombre}{pend.lugares.includes(l.id) ? ' · con cambios' : ''}</small></span>
                      <button className="btn-claro" onClick={() => onIr?.(l.x, l.y)} aria-label={`Ver ${l.nombre} en el mapa`}>Ver</button>
                      <button className="btn-peligro" onClick={() => pedirEliminarLugar(l)} aria-label={`Eliminar ${l.nombre}`}>Eliminar</button>
                    </li>
                  ))}
                </ul>
              )
              : <div className="admin-vacio"><span>Aún no hay lugares nuevos en este piso.</span></div>}
          </div>
        )}

        {pestana === 'pasos' && (
          <div className="admin-edit">
            <p className="admin-ayuda">Corrija por dónde pasa la ruta. Elija qué hacer y toque los puntos en el mapa.</p>
            <div className="admin-tipos">
              {Object.entries(TIPOS_PASO).map(([k, t]) => (
                <button key={k} className={trazando && pick.paso === k ? 'on' : ''} aria-pressed={trazando && pick.paso === k}
                  onClick={() => onPick(trazando && pick.paso === k ? null : { tipo: 'trazo', paso: k, puntos: [] })}>
                  <b>{t.nombre}</b><small>{t.corta}</small>
                </button>
              ))}
            </div>
            {trazando && (
              <div className="admin-trazo" role="status">
                <p>{TIPOS_PASO[pick.paso].ayuda} <b>{plural(pick.puntos.length, 'punto', 'puntos')}.</b></p>
                <div className="admin-pie">
                  <button className="btn-negro" disabled={pick.puntos.length < 2} onClick={() => { onPaso({ tipo: pick.paso, puntos: pick.puntos }); onPick(null) }}>Guardar</button>
                  <button className="btn-claro" disabled={!pick.puntos.length} onClick={() => onPick({ ...pick, puntos: pick.puntos.slice(0, -1) })}>Deshacer punto</button>
                  <button className="btn-claro" onClick={() => onPick(null)}>Cancelar</button>
                </div>
              </div>
            )}
            <h3 className="admin-sub">Pasos y muros de este piso <span className="admin-cuenta">{pasos.length}</span></h3>
            {pasos.length
              ? (
                <ul className="admin-lista">
                  {pasos.map((p, i) => (
                    <li key={i} className="admin-fila">
                      <span className="admin-fila-txt"><b>{TIPOS_PASO[p.tipo]?.nombre}</b><small>{plural(p.puntos.length, 'punto', 'puntos')}</small></span>
                      <button className="btn-claro" onClick={() => onIr?.(p.puntos[0][0], p.puntos[0][1])} aria-label={`Ver ${TIPOS_PASO[p.tipo]?.nombre} en el mapa`}>Ver</button>
                      <button className="btn-peligro" onClick={() => pedirQuitarPaso(p, i)}>Quitar</button>
                    </li>
                  ))}
                </ul>
              )
              : <div className="admin-vacio"><span>Aún no hay pasos ni muros agregados en este piso.</span></div>}
          </div>
        )}
      </div>

      <div className="admin-pie admin-pie-final">
        {!enOm3 && <button className="btn-claro" onClick={descargar}>Descargar cambios.json</button>}
        <button className="btn-peligro" onClick={pedirDescartar}>{enOm3 ? 'Descartar todos los cambios' : 'Borrar los cambios de este navegador'}</button>
      </div>
      {confirmar && <Confirmar {...confirmar} onNo={() => setConfirmar(null)} />}
    </div>
  )
}
