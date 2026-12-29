// Un servidor de correo de verdad, en este ordenador, para probar que los mensajes llegan. No sale nada fuera.
import type { AddressInfo } from 'node:net';
import { SMTPServer } from 'smtp-server';

/** Acepta «avisos@estudio.example» con «clave-ficticia» y guarda lo que recibe. */
export async function mailServer() {
  const received: Array<{ from: string; to: string[]; raw: string }> = [];
  const server = new SMTPServer({
    logger: false, allowInsecureAuth: true, disabledCommands: ['STARTTLS'],
    onAuth: (a, _s, done) => (a.username === 'avisos@estudio.example' && a.password === 'clave-ficticia' ? done(null, { user: a.username }) : done(new Error('Usuario o contraseña incorrectos'))),
    onData: (stream, session, done) => {
      let raw = '';
      stream.on('data', (d: Buffer) => { raw += d.toString(); }).on('end', () => {
        received.push({ from: session.envelope.mailFrom ? session.envelope.mailFrom.address : '', to: session.envelope.rcptTo.map((r) => r.address), raw });
        done();
      });
    },
  });
  server.on('error', () => {});
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.server.address() as AddressInfo;
  return { received, port, close: () => new Promise<void>((resolve) => { server.close(resolve); }) };
}
