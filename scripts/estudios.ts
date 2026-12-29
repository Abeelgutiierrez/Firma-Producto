// Alta y baja de estudios por ANAX (AF-32). Guía completa: docs/estudios.md.
//   npm run estudio -- lista
//   npm run estudio -- alta --nombre "…" --slug … --responsable "…" --correo-responsable … [--color #…] [--logo fichero.png]
//                          [--servicios tatuaje,piercing] [--artistas "A,B"] [--titular "…"] [--cif …] [--autorizacion …]
//                          [--ciudad …] [--direccion …] [--telefono …] [--correo-estudio …] [--solo-mayores]
//   npm run estudio -- invitar --slug …                       (reenvía la invitación del dueño)
//   npm run estudio -- activar --slug … --contrato-version … --aceptado-por "…" [--fecha AAAA-MM-DD] [--textos <versión aprobada>]
//   npm run estudio -- qr --slug … --salida qr.svg            (QR imprimible del formulario)
//   npm run estudio -- baja --slug …
//   npm run estudio -- exportar --slug … --carpeta …
//   npm run estudio -- borrar --slug … --confirmar …
// En el servidor (imagen Docker): node dist/scripts/estudios.js <orden> …
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { baseUrl, loadEnvFile, readConfig } from '../src/config.js';
import { mailerFor } from '../src/domain/mailer.js';
import { qrSvg } from '../src/domain/qr.js';
import { activateStudio, closeStudio, createStudio, deleteStudio, exportStudio, INVITE_DAYS, sendInvite } from '../src/domain/studios.js';
import { DbSessions } from '../src/http/sessions.js';
import { activeProfile } from '../src/profile/active.js';
import { openStore } from '../src/storage/open-store.js';

const OPTIONS = {
  nombre: { type: 'string' }, slug: { type: 'string' }, responsable: { type: 'string' }, 'correo-responsable': { type: 'string' },
  color: { type: 'string' }, logo: { type: 'string' }, servicios: { type: 'string' }, artistas: { type: 'string' },
  titular: { type: 'string' }, autorizacion: { type: 'string' },
  ciudad: { type: 'string' }, direccion: { type: 'string' }, cif: { type: 'string' }, telefono: { type: 'string' },
  'correo-estudio': { type: 'string' }, 'contrato-version': { type: 'string' }, 'aceptado-por': { type: 'string' },
  fecha: { type: 'string' }, textos: { type: 'string' }, 'solo-mayores': { type: 'boolean' }, salida: { type: 'string' }, carpeta: { type: 'string' }, confirmar: { type: 'string' },
} as const;

const list = (v: string | undefined): string[] | undefined => v?.split(',').map((x) => x.trim()).filter(Boolean);
function fail(msg: string): never {
  console.error(`✖ ${msg}`);
  process.exit(1);
}

async function main(): Promise<void> {
  const { positionals, values: v } = parseArgs({ args: process.argv.slice(2), options: OPTIONS, allowPositionals: true });
  const cmd = positionals[0];
  loadEnvFile(path.resolve(process.cwd(), '.env'));
  const config = readConfig();
  if (config.demo) fail('Con DEMO_DATA=true esto sería la demo: el alta de estudios reales se hace en el entorno de producción.');
  const { db, store, pdfs } = await openStore(config);
  const mailer = mailerFor(config);
  const profile = activeProfile(config.brandDir);
  const deps = { store, mailer, profile, baseUrl: baseUrl(config) };
  const studioOf = async () => (await store.studioBySlug(v.slug ?? '')) ?? fail(`No hay ningún estudio con la dirección «${v.slug ?? ''}».`);
  try {
    if (cmd === 'lista') {
      for (const s of await store.listStudios()) {
        console.log(`${s.slug.padEnd(28)} ${s.status.padEnd(10)} ${s.dpa ? `contrato ${s.dpa.version}` : 'sin contrato'}  ${s.name}`);
      }
    } else if (cmd === 'alta') {
      const r = await createStudio(deps, {
        name: v.nombre ?? '', slug: v.slug ?? '', ownerName: v.responsable ?? '', ownerEmail: v['correo-responsable'] ?? '',
        ...(v.color ? { color: v.color } : {}), ...(v.logo ? { logoFile: v.logo } : {}),
        ...(v.servicios ? { services: list(v.servicios) ?? [] } : {}), ...(v.artistas ? { artists: list(v.artistas) ?? [] } : {}),
        adultsOnly: v['solo-mayores'] ?? false, legalName: v.titular ?? '', authorization: v.autorizacion ?? '',
        city: v.ciudad ?? '', address: v.direccion ?? '', cif: v.cif ?? '', phone: v.telefono ?? '', email: v['correo-estudio'] ?? '',
      });
      if ('errors' in r) fail(Object.values(r.errors).join('\n  '));
      console.log(`✔ Estudio «${r.studio.name}» dado de alta (pendiente del contrato de encargado).`);
      console.log(`  Formulario: ${deps.baseUrl}/s/${r.studio.slug} (se activa con «activar»)`);
      console.log(`  Invitación a ${r.owner.email}: ${r.invite.status}.`);
      // Sin correo real, el enlace no llega a nadie: se muestra aquí para hacérselo llegar al dueño en mano.
      if (!mailer.live) console.log(`  Correo simulado. Enlace para crear la contraseña (${INVITE_DAYS} días, un solo uso): ${r.invite.url}`);
    } else if (cmd === 'invitar') {
      const studio = await studioOf();
      const owner = (await store.usersOf(studio.id)).find((u) => u.role === 'dueño' && u.active) ?? fail('El estudio no tiene ningún dueño activo.');
      const r = await sendInvite(deps, studio, owner);
      console.log(`✔ Invitación reenviada a ${owner.email}: ${r.status}. Los enlaces anteriores siguen hasta caducar o usarse uno.`);
      if (!mailer.live) console.log(`  Correo simulado. Enlace: ${r.url}`);
    } else if (cmd === 'activar') {
      const studio = await studioOf();
      const acceptedAt = v.fecha ? new Date(`${v.fecha}T12:00:00Z`) : new Date();
      if (Number.isNaN(acceptedAt.getTime())) fail('La fecha debe ser AAAA-MM-DD.');
      const s = await activateStudio(store, studio, { version: v['contrato-version'] ?? '', acceptedBy: v['aceptado-por'] ?? '', acceptedAt, ...(v.textos ? { texts: v.textos } : {}) });
      console.log(`✔ «${s.name}» activo. Contrato ${s.dpa?.version} aceptado por ${s.dpa?.acceptedBy} el ${s.dpa?.acceptedAt.slice(0, 10)}.`);
    } else if (cmd === 'qr') {
      const studio = await studioOf();
      const out = v.salida ?? `qr-${studio.slug}.svg`;
      fs.writeFileSync(out, qrSvg(`${deps.baseUrl}/s/${studio.slug}`));
      console.log(`✔ QR de ${deps.baseUrl}/s/${studio.slug} guardado en ${out}. El dueño también lo imprime desde «Código QR y tableta».`);
    } else if (cmd === 'baja') {
      const studio = await studioOf();
      const sessions = new DbSessions(db, { secure: config.production });
      const s = await closeStudio(store, studio, (userId) => sessions.endAllFor(userId));
      console.log(`✔ «${s.name}» de baja: formulario cerrado, equipo sin acceso. Siguiente paso: exportar y entregar sus datos.`);
    } else if (cmd === 'exportar') {
      const studio = await studioOf();
      if (!v.carpeta) fail('Indica la carpeta de destino con --carpeta.');
      const r = await exportStudio({ store, pdfs }, studio, v.carpeta);
      console.log(`✔ Exportados ${r.clients} clientes y ${r.consents} consentimientos (${r.files} ficheros) en ${v.carpeta}.`);
      if (r.problems.length) console.log(`⚠ ${r.problems.length} no cuadran o les falta un documento. Mira su verificacion.txt antes de entregar nada:\n  ${r.problems.join('\n  ')}`);
      console.log('  Contiene datos de salud: entrégalo por un canal seguro y borra la carpeta después.');
    } else if (cmd === 'borrar') {
      const studio = await studioOf();
      await deleteStudio(store, studio, v.confirmar ?? '');
      console.log(`✔ «${studio.name}» y todos sus datos borrados.`);
    } else {
      fail('Orden desconocida. Usa: lista, alta, invitar, activar, qr, baja, exportar o borrar (ver docs/estudios.md).');
    }
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  } finally {
    await db.close();
  }
}

void main();
