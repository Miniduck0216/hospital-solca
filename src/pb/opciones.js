// Interruptores del mapa.

// Vista 3D. Apagada por ahora (dic 2026): el mapa ofrece solo 2D y Plano.
// PARA VOLVER A ENCENDERLA: poner true aquí y publicar. No hay que tocar nada más: vuelven el botón «3D», ?vista=3d,
// la vista que pide OM3 (mapa-ir con vista: '3d') y las pruebas del 3D.
// Apagada, quien pida el 3D (un enlace, OM3 o un tótem configurado así) abre en 2D, y no se baja el código del 3D
// (Vista3D.jsx, three.js) ni los modelos (.glb) ni los techos: todo eso se carga solo al abrir esa vista.
export const VISTA_3D = false
