# Correo preparado para Brevo

Todavía no está conectado al frontend. El login y las cuentas actuales viven en `localStorage`: no sirven para autorizar un envío real. Los botones y formularios existentes conservan su demostración y sus validaciones de contraseña. No hay endpoints públicos, servidor HTTP ni envío automático al iniciar Vite.

- `email/brevoMailer.js`: prepara el POST a Brevo mediante `fetch` de Node, con timeout de 10 segundos y sin seguir redirecciones. Envía texto con el código; no envía contraseñas ni devuelve el cuerpo de Brevo.
- `email/emailCodeService.js`: genera códigos con `node:crypto`, guarda HMAC con un secreto privado y comprueba sesión, permisos y operación dentro de transacciones del servidor. Nunca devuelve el código al cliente ni lo registra.

## Configurar Brevo

Copiar `.env.example` a un archivo privado `.env` del servidor y cargar esas variables en su proceso. Ningún archivo se carga automáticamente desde estos módulos.

Completar `BREVO_API_KEY` con una clave API, `BREVO_SENDER_EMAIL` con un remitente verificado y `BREVO_SENDER_NAME`. Verificar el remitente y autenticar el dominio siguiendo la [guía de Brevo](https://developers.brevo.com/docs/getting-started-with-senders-and-domains). El envío usa [`POST /v3/smtp/email`](https://developers.brevo.com/docs/send-a-transactional-email), no una clave SMTP. `EMAIL_CODE_SECRET` debe contener 32 bytes aleatorios representados por 64 caracteres hexadecimales; conservarlo privado y estable entre reinicios.

No utilizar nombres `VITE_`: esas variables se publican en el cliente. Los secretos pertenecen al servidor; `server/` no se importa desde `src/` ni se copia a `public/`.

## Conexión pendiente

`createEmailCodeService({ repository, sendCode, secret })` exige un repositorio persistente. Sin él o sin configuración, falla cerrado; no tiene una alternativa en memoria para producción. `sendCode` es la función devuelta por `createBrevoMailer`.

El repositorio debe implementar `transaction(callback)`: confirmar todo al terminar, revertir al fallar y serializar operaciones concurrentes, también entre instancias. El callback recibe:

| Método | Datos privados del servidor |
| --- | --- |
| `getSession(sessionId)` | `{ userId, expiresAt }`; sesión creada por autenticación real, no por un rol enviado en JSON. |
| `getAccount(id)` | `{ id, role, email, active }`; fuente confiable de permisos y correo registrado. |
| `getOperation(id)` | `{ id, actorId, purpose, accountId?, role?, email?, status, expiresAt }`. |
| `getCode(id)`, `putCode(id, record)` | Verificación por operación, digest, intentos, estado y vencimiento. |
| `getRate(id)`, `putRate(id, record)` | Límites persistentes, compartidos entre operaciones e instancias. |

Los vencimientos son números en milisegundos. La operación se crea y valida en el servidor, con estado `pending`, administrador responsable y propósito `account` o `reset`. Para alta o cambio de correo contiene el nuevo correo y rol autorizados; para recuperación contiene `accountId` y el servicio consulta el correo registrado. No se debe copiar una operación completa desde el navegador sin validarla y autorizarla.

Las funciones disponibles son `request({ sessionId, operationId })` y `verify({ sessionId, operationId, code })`. En la futura ruta HTTP, `sessionId` debe proceder de una sesión autenticada por el servidor; no se acepta como prueba un usuario de `localStorage`. Un administrador solo gestiona propietarios y veterinarios; el superadministrador puede gestionar todos los roles. La recuperación directa del superadministrador también deberá autorizarse en el servidor.

Después de verificar, el código queda usado. Falta implementar el guardado de cuentas/contraseñas en servidor: deberá volver a comprobar permisos, asociación y vencimiento, consumir la verificación junto con el guardado en una misma transacción, reutilizar `confirmedPassword` y almacenar un hash seguro de la contraseña. La respuesta `verified` en el navegador no autoriza ese guardado. No se habilita correo real sobre el almacenamiento local actual.

## Límites y pruebas

- Vencimiento: 10 minutos desde la reserva, o antes si vence la operación.
- Máximo 5 intentos por código; reenviar reemplaza el anterior.
- Espera de 60 segundos; máximo 3 envíos por destinatario y 10 por administrador en una ventana de una hora. Nuevas operaciones no reinician estos límites. Los fallos de envío también cuentan.
- Los errores son mensajes controlados sin cuerpos de Brevo, claves, códigos ni contraseñas. La futura capa HTTP tampoco debe registrar esos datos.

Ejecutar `node --test tests/emailServer.test.js`. Las pruebas usan un repositorio transaccional ficticio y una API de correo interceptada, sin contactar a Brevo. No demuestran persistencia en una base real ni entrega a una casilla. Para probar el envío real faltan la autenticación de servidor, el repositorio persistente, las rutas protegidas y la configuración de Brevo. No se agregó MySQL, dependencias ni una segunda base de usuarios.
