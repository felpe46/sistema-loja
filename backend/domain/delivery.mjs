import { check } from './validation.mjs';

export const defaultDispatchMessage = 'Olá, {cliente}! Seu pedido #{pedido} já foi despachado e está a caminho. Obrigado pela preferência!';

export function dispatchTemplate(value) {
  check(typeof value === 'string' && value.trim().length > 0 && value.length <= 1000,
    'Informe uma mensagem de despacho com até 1000 caracteres.');
  return value.trim();
}

export function dispatchMessage(order, message) {
  const digits = String(order.delivery_phone || '').replace(/\D/g, '');
  const phone = /^\d{10,11}$/.test(digits) ? '55' + digits : digits;
  check(/^55\d{10,11}$/.test(phone), 'O telefone do delivery precisa ter um DDD válido.');
  check(message.length <= 4096, 'A mensagem ficou muito longa. Reduza o texto em Configurações.');
  return { message, whatsapp_url: 'https://wa.me/' + phone + '?text=' + encodeURIComponent(message) };
}

export function dispatchNotification(order, template) {
  const values = {
    cliente: order.customer,
    pedido: String(order.order_number ?? order.id),
    valor: (order.total / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
    endereco: [order.delivery_address, order.delivery_number, order.delivery_complement, order.delivery_neighborhood].filter(Boolean).join(', '),
  };
  const message = template.replace(/\{(cliente|pedido|valor|endereco)\}/g, (_, key) => values[key]);
  return dispatchMessage(order, message);
}
