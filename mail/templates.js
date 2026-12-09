// Correos de El Cobrador del Waaagh: HTML con el estilo de la aplicación y texto plano de respaldo.
// Los enlaces apuntan a la página de la aplicación (APP_URL).

const linkFor = (token) => `${process.env.APP_URL}/#set-password=${token}`;

const accessLine = (username) =>
  `Tu usuario es: ${username}. Para entrar puedes usar tu usuario o tu email.`;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const BUTTON = 'display:inline-block;background:#c42a32;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:14px 26px;border-radius:10px;border-bottom:4px solid #7d1a1f;';

// Maquetación común: cabecera con logo, cuerpo y pie
function layout({ preheader, body }) {
  const logo = `${process.env.APP_URL}/img/logo.png`;
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4efe4;font-family:Arial,Helvetica,sans-serif;color:#17151a;">
<div style="display:none;max-height:0;overflow:hidden;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4efe4;padding:28px 12px;">
<tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border:1px solid #d9d0bd;border-radius:14px;">
<tr><td style="padding:22px 28px;border-bottom:1px solid #d9d0bd;">
  <table role="presentation" cellpadding="0" cellspacing="0"><tr>
  <td style="vertical-align:middle;"><img src="${esc(logo)}" width="40" height="40" alt="" style="display:block;border-radius:8px;"></td>
  <td style="padding-left:12px;font-size:16px;font-weight:700;letter-spacing:.02em;">El Cobrador del Waaagh</td>
  </tr></table>
</td></tr>
${body}
<tr><td style="padding:18px 28px;border-top:1px solid #d9d0bd;color:#6b6258;font-size:12px;line-height:1.5;">
  Este correo lo envía El Cobrador del Waaagh. No respondas a este mensaje.
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

// Bloque de texto y botón del cuerpo
const para = (html) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">${html}</p>`;
const small = (html) => `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#4a433c;">${html}</p>`;
const button = (href, label) => `<tr><td style="padding:12px 28px 8px;" align="left"><a href="${esc(href)}" style="${BUTTON}">${esc(label)}</a></td></tr>`;
const fallback = (href) => `<tr><td style="padding:12px 28px 24px;"><p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:#6b6258;word-break:break-all;">Si el botón no funciona, copia este enlace en tu navegador:<br>${esc(href)}</p></td></tr>`;

function inviteEmail({ name, username, token }) {
  const href = linkFor(token);
  const text = `Hola ${name},\n\nTe han dado acceso a El Cobrador del Waaagh. ${accessLine(username)}\n\nPara entrar, primero elige tu contraseña en este enlace:\n\n${href}\n\nEl enlace caduca en 7 días y solo se puede usar una vez.\n\nSi no esperabas este correo, puedes ignorarlo.`;
  const body = `
<tr><td style="padding:28px 28px 8px;">
  <p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#6b6258;">Nueva cuenta</p>
  <h1 style="margin:0 0 14px;font-family:Arial Black,Arial,sans-serif;font-size:24px;line-height:1.2;">Te han invitado</h1>
  ${para(`Hola <strong>${esc(name)}</strong>,`)}
  ${para(`Te han dado acceso a El Cobrador del Waaagh. ${esc(accessLine(username))}`)}
  ${small('Para entrar, primero elige tu contraseña con el botón de abajo.')}
</td></tr>
${button(href, 'Elegir mi contraseña')}
<tr><td style="padding:12px 28px 0;">${small('El enlace caduca en <strong>7 días</strong> y solo se puede usar una vez. Si no esperabas este correo, puedes ignorarlo.')}</td></tr>
${fallback(href)}`;
  return {
    subject: 'Te han invitado a El Cobrador del Waaagh',
    text,
    html: layout({ preheader: 'Elige tu contraseña para entrar en El Cobrador del Waaagh.', body }),
  };
}

function resetEmail({ name, username, token }) {
  const href = linkFor(token);
  const text = `Hola ${name},\n\nHemos recibido una petición para restablecer tu contraseña. ${accessLine(username)}\n\nPuedes elegir una nueva en este enlace:\n\n${href}\n\nEl enlace caduca en 1 hora y solo se puede usar una vez. Si no lo pediste tú, ignora este correo: tu contraseña no cambiará.`;
  const body = `
<tr><td style="padding:28px 28px 8px;">
  <p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#6b6258;">Contraseña</p>
  <h1 style="margin:0 0 14px;font-family:Arial Black,Arial,sans-serif;font-size:24px;line-height:1.2;">Restablece tu contraseña</h1>
  ${para(`Hola <strong>${esc(name)}</strong>,`)}
  ${para(`Hemos recibido una petición para restablecer tu contraseña. ${esc(accessLine(username))}`)}
</td></tr>
${button(href, 'Elegir nueva contraseña')}
<tr><td style="padding:12px 28px 0;">${small('El enlace caduca en <strong>1 hora</strong> y solo se puede usar una vez.')}${small('Si no lo pediste tú, ignora este correo: tu contraseña no cambiará.')}</td></tr>
${fallback(href)}`;
  return {
    subject: 'Restablece tu contraseña de El Cobrador del Waaagh',
    text,
    html: layout({ preheader: 'Elige una nueva contraseña. El enlace caduca en 1 hora.', body }),
  };
}

module.exports = { inviteEmail, resetEmail };
