// O systemd abre a porta privilegiada e entrega o socket ao processo sem privilégios.
export function listenerOptions(port, host, env = process.env, pid = process.pid) {
  if (env.LISTEN_PID !== String(pid)) return { port, host };
  if (env.LISTEN_FDS !== '1' || (env.LISTEN_FDNAMES && env.LISTEN_FDNAMES !== 'https'))
    throw Error('Ativação HTTPS inválida: esperado um único socket do systemd.');
  return { fd: 3 };
}
