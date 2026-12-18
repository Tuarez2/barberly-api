import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { defineConfig } from 'vitest/config';

const ARCHIVO_ENTORNO = '.env.prueba';

if (!existsSync(ARCHIVO_ENTORNO)) {
  throw new Error(`Falta ${ARCHIVO_ENTORNO}: copia ${ARCHIVO_ENTORNO}.example`);
}
// Sobrescribe el entorno del shell: las pruebas nunca deben tocar otra base.
Object.assign(process.env, parseEnv(readFileSync(ARCHIVO_ENTORNO, 'utf8')));
// D-102: las pruebas fijan consentimientos con fechas anteriores al corte de produccion
// (IA_CONSENTIMIENTO_VIGENTE_DESDE); las que prueban el corte lo cambian a mano.
process.env.IA_CONSENTIMIENTO_VIGENTE_DESDE = '2026-01-01T00:00:00-05:00';

export default defineConfig({
  test: {
    include: ['src/**/*.prueba.ts', 'pruebas/**/*.prueba.ts'],
    fileParallelism: false,
    globalSetup: ['src/pruebas/migrar-base.ts'],
  },
});
