// Controles de la vista en el celular del modo guía (la página que se abre con el QR, ?modo=guia).
// En una pantalla angosta los controles van en una sola columna pegada a la derecha, entre la barra de arriba y la
// hoja de la ruta: solo 2D y Plano (sin 3D), acercar, alejar, centrar y el piso. La brújula no va.

export const MEDIA_CELULAR = '(max-width: 700px)'

export const esCelular = () => typeof window !== 'undefined' && !!window.matchMedia?.(MEDIA_CELULAR).matches

/** Vistas que se ofrecen: en el celular del modo guía no hay 3D. */
export function vistasPara(guiaCel) {
  return guiaCel ? ['2d', 'plano'] : ['2d', 'plano', '3d']
}

/** Vista con la que se queda la página: si la pedida no se ofrece, la 2D. */
export function vistaPermitida(vista, guiaCel) {
  return vistasPara(guiaCel).includes(vista) ? vista : '2d'
}

const DOCK_GUIA = ['mas', 'menos', 'centrar', 'piso']

/**
 * Botones de la columna del celular del modo guía: 2D y Plano arriba, una raya, y del dock solo acercar, alejar,
 * centrar y el piso (en ese orden).
 */
export function columnaGuia(dock, modo, setModo) {
  const vistas = [
    { id: '2d', texto: '2D', titulo: 'Vista 2D', clase: 'vista', on: modo === '2d', onClick: () => setModo('2d') },
    { id: 'plano', texto: 'Plano', titulo: 'Vista Plano', clase: 'vista', on: modo === 'plano', onClick: () => setModo('plano') },
  ]
  const resto = DOCK_GUIA.map((id) => dock.find((it) => it.id === id)).filter(Boolean)
  return [...vistas, { id: 'raya', raya: true }, ...resto]
}

/**
 * Alto que tapan las hojas de abajo (ruta o ficha) contando desde el borde inferior de la ventana: la columna de
 * controles queda encima. Sin hojas, 0.
 */
export function altoHojas(rects, altoVentana) {
  return rects.reduce((m, r) => (r && r.height > 0 ? Math.max(m, Math.round(altoVentana - r.top)) : m), 0)
}
