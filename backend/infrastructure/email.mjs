import nodemailer from 'nodemailer';
import { Problem } from '../domain/validation.mjs';

export function createEmailSender(env = process.env) {
  const configured = Boolean(env.COMANDA_SMTP_HOST && env.COMANDA_SMTP_USER &&
    env.COMANDA_SMTP_PASSWORD && env.COMANDA_EMAIL_FROM);
  const port = Number(env.COMANDA_SMTP_PORT || 465);
  const transport = configured ? nodemailer.createTransport({
    host: env.COMANDA_SMTP_HOST, port, secure: port === 465, requireTLS: true,
    auth: { user: env.COMANDA_SMTP_USER, pass: env.COMANDA_SMTP_PASSWORD },
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000,
    disableFileAccess: true, disableUrlAccess: true,
  }) : null;
  return async ({ email, code, resetUrl }) => {
    if (!transport) throw new Problem('O envio de email ainda precisa ser configurado no computador da loja.', 503);
    try {
      const result = await transport.sendMail({
        from: env.COMANDA_EMAIL_FROM, to: email,
        subject: resetUrl ? 'Redefina sua senha do Comanda' : 'Seu código de acesso ao Comanda',
        text: resetUrl
          ? `Para redefinir sua senha do Comanda, abra este link:\n\n${resetUrl}\n\nO link vale por cinco minutos e pode ser usado uma única vez.\nSe você não solicitou esta alteração, ignore esta mensagem.`
          : `Seu código de confirmação é ${code}.\n\nEle vale por cinco minutos e pode ser usado uma única vez.\nSe você não solicitou este acesso, ignore esta mensagem.`,
      });
      if (!result.accepted?.length) throw Error('Mensagem recusada');
    } catch {
      throw new Problem('Não foi possível enviar o código por email. Tente novamente em alguns instantes.', 503);
    }
  };
}
