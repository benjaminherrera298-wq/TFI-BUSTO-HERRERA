import { emailAddress } from '../../src/services/validation.js';

export function createBrevoMailer({
  apiKey = process.env.BREVO_API_KEY,
  senderEmail = process.env.BREVO_SENDER_EMAIL,
  senderName = process.env.BREVO_SENDER_NAME || 'TFI Veterinaria',
  fetchImpl = globalThis.fetch
} = {}) {
  if (!apiKey?.trim() || !senderEmail || typeof fetchImpl !== 'function') {
    throw new Error('Falta configurar el correo del servidor.');
  }
  const sender = { email: emailAddress(senderEmail), name: senderName };

  return async function sendCode({ email, code }) {
    const recipient = emailAddress(email);
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new Error('Código de correo inválido.');
    try {
      const response = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        headers: { 'api-key': apiKey, accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({
          sender,
          to: [{ email: recipient }],
          subject: 'Código de verificación — TFI Veterinaria',
          textContent: `Tu código de verificación es ${code}. Vence a los 10 minutos y sirve una sola vez. Comunicalo únicamente al administrador con quien iniciaste el trámite. Si no solicitaste esta operación, ignorá este mensaje.`
        })
      });
      // No leer ni registrar el cuerpo: Brevo puede incluir datos del envío en sus errores.
      await response.body?.cancel();
      if (response.status !== 201) throw new Error('Envío rechazado.');
    } catch {
      throw new Error('No se pudo enviar el código por correo. Reintentá más tarde.');
    }
  };
}
