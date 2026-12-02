# Verificación del sistema

Este documento reúne los resultados útiles de la reorganización y la evidencia académica conservada. La arquitectura y las decisiones de diseño están en [arquitectura.md](arquitectura.md); los informes por etapa se retiraron para evitar información repetida y pendientes que ya se resolvieron.

## Pruebas reproducibles

Desde la carpeta del proyecto:

```sh
npm test
npm run test:regression
npm run build
git diff --check
```

En PowerShell se puede utilizar `npm.cmd` si la política de Windows bloquea `npm.ps1`. No es necesario modificar esa política ni instalar otras bibliotecas.

| Control después de preparar el correo de servidor | Resultado |
| --- | --- |
| Pruebas de Node | 187 aprobadas, 0 fallos |
| Regresiones | Cuatro scripts correctos; auditoría 32 PASS, 0 FINDING, 0 HARNESS_ERROR |
| Compilación de producción | Correcta con el cargador nativo configurado en `package.json` |
| Espacios y enlaces de documentación | Sin errores |

Las pruebas se conservan en `tests/` y `scripts/`. Cubren roles, validaciones, fechas e importes, relaciones de registros, agenda por cuenta, guardado conjunto de atenciones, tickets pagados, restauración ante errores de almacenamiento, formularios, eventos y desmontaje Vue. El reloj de la regresión de agenda es fijo; también se comprobaron Buenos Aires y Kiritimati y los límites de un año bisiesto.

Las pruebas de componentes compilan los `.vue` reales y usan renderizado SSR o nodos en memoria. No reproducen por sí solas el CSS ni la validación nativa del navegador. Los títulos de algunos escenarios de auditoría describen errores antiguos: `PASS` significa que la comprobación pasó, no que el error siga presente.

La preparación de Brevo agrega 23 pruebas con API interceptada y repositorio transaccional ficticio: permisos desde sesión de servidor, códigos de un uso, vencimiento, intentos, reenvíos, concurrencia y errores sin secretos. No se contactó a Brevo ni se probó persistencia real. La conexión pendiente está descrita en [server/README.md](../server/README.md); el frontend continúa en demostración. Los módulos y variables privadas de correo no aparecen en el bundle de producción.

## Evidencia de navegador conservada

Las ejecuciones anteriores usaron Chrome headless 157, Playwright, cuentas ficticias y perfiles o contextos aislados. Estas evidencias corresponden a la migración anterior al QR real; la limpieza no repitió esas comparaciones visuales.

- [Recorridos de Chrome](evidencias/recorridos-chrome.json): resultados originales de 56 comprobaciones sobre servicios y 27 sobre las últimas correcciones, más el recorrido de navegación por los cuatro roles. Son ejecuciones distintas, no una única suite acumulativa.
- [Comparaciones de Vue](evidencias/comparaciones-vue.json): resultados de Catálogo, Avisos y Mascotas, con comparaciones de escritorio y ventana móvil. Conservan las observaciones de sus fechas: el favicon faltante y los errores fuera del modal se corrigieron después.
- [Captura de mascotas en escritorio](evidencias/mascotas-escritorio.png) y [en ventana móvil](evidencias/mascotas-movil.png): ejemplos visuales de la migración. El antes y el después eran idénticos también en SHA-256; se conserva una sola copia por tamaño y ambos hashes quedan en el JSON.
- [Auditoría actual](evidencias/auditoria.json): copia del resultado obtenido al ejecutar las regresiones después de la limpieza. Puede regenerarse con los scripts conservados; la salida habitual queda en `reports/audit-system-latest.json`, ignorada por Git.

Los JSON mantienen los resultados originales de las ejecuciones de navegador y el hash de su archivo de origen. Las rutas `source` son referencias históricas a carpetas temporales retiradas, no dependencias que deban existir para ejecutar el proyecto.

La integración de QR agrega pruebas de generación y decodificación con ZXing, descarga, lectura de imágenes, códigos anteriores, permisos y liberación de cámara. En Chrome se utilizan una cámara virtual y permisos reales del navegador; no se certifican una cámara física, otros navegadores ni impresión física. La vista de configuración inicial tiene pruebas de componentes, pero el inicio normal carga automáticamente la demostración y no se forzó otro comportamiento para recorrerla. El almacenamiento local y la ausencia de backend están explicados en la arquitectura.

El flujo de cuentas agrega pruebas de permisos, códigos ligados a la operación y al administrador, vencimiento, reenvío, contraseñas comunes, confirmación, guardado único y restauración si falla la persistencia. Chrome headless con Playwright completó 29 comprobaciones en contextos aislados: altas de propietario, veterinario y administrador, recuperación asistida y directa, estados de correo, visibilidad, navegación, acceso por rol y persistencia. Incluye la actualización inmediata de Usuarios al habilitar una cuenta pendiente. No hubo errores JavaScript ni advertencias Vue. El buzón y los códigos son simulados; no se prueba envío real de correo ni seguridad de servidor. Se conservaron los cambios pendientes del límite de teléfono y se comprobó su funcionamiento.

## Qué se conservó y qué se retiró

Se conservan las 23 vistas, los 37 componentes, todos los servicios, utilidades, recursos activos, dependencias declaradas y pruebas. La revisión de importaciones desde `src/main.js` alcanzó los 91 módulos de JavaScript, Vue y CSS; no encontró archivos de producción desconectados ni duplicados exactos. Esa comprobación no demuestra que cada función o rama sea necesaria: no se eliminó código basándose solo en búsquedas de nombres.

Se retiraron los 11 informes y resultados históricos de `reports/`, copias de versiones anteriores, archivos ZIP, registros repetidos, capturas redundantes, scripts de apoyo específicos de esta máquina y perfiles temporales de las pruebas visuales. También se retiró `.worktrees/`, que estaba vacía y no contenía ningún worktree registrado. Antes de borrar se preservaron los resultados y las capturas indicados arriba.

La separación de pantallas en Vue, los servicios con estado compartido, la fachada de atención y las correcciones de validación, persistencia y sincronización se explican en la arquitectura y quedan protegidos por pruebas. La limpieza no modificó el código de producción. Posteriormente se reemplazó el QR simulado por generación y lectura reales, conservando los identificadores y los enlaces existentes.

Los informes completos siguen en Git. Por ejemplo, se puede consultar la verificación anterior sin recuperar archivos en la carpeta de trabajo:

```sh
git show 047a795:reports/etapa-5-verificacion.md
```
