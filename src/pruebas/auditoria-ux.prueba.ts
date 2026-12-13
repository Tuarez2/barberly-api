import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const RUTA_SCRIPT = resolve(process.cwd(), 'espacio-trabajo/.claude/scripts/auditoria-ux.mjs');

interface Hallazgo {
  nivel: 'error' | 'revisar';
  regla: string;
  plataforma: 'app' | 'panel';
  pantalla: string;
  archivo: string;
  linea: number;
  mensaje: string;
  fragmento: string;
}

interface ResultadoAuditoria {
  alcance: string;
  archivosAnalizados: number;
  resumen: {
    total: number;
    errores: number;
    revisar: number;
    omitidosPorExcepcion: number;
    porPlataforma: { app: number; panel: number };
    porRegla: Record<string, number>;
  };
  hallazgos: Hallazgo[];
}

interface ModuloAuditoria {
  analizarArchivo: (entrada: {
    archivo: string;
    contenido: string;
    plataforma: 'app' | 'panel';
  }) => Hallazgo[];
  auditarRaiz: (entrada: {
    raiz: string;
    alcance?: 'app' | 'panel' | 'todo';
    rutaExcepciones?: string | null;
  }) => ResultadoAuditoria;
  formatearMarkdown: (resultado: ResultadoAuditoria) => string;
  debeExcluirArchivo: (ruta: string) => boolean;
}

async function cargarModulo(): Promise<ModuloAuditoria> {
  return (await import(pathToFileURL(RUTA_SCRIPT).href)) as ModuloAuditoria;
}

function escribirArchivo(raiz: string, rutaRel: string, contenido: string): void {
  const destino = join(raiz, rutaRel);
  mkdirSync(resolve(destino, '..'), { recursive: true });
  writeFileSync(destino, contenido, 'utf8');
}

const temporales: string[] = [];

function crearTemp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'barlis-auditoria-ux-'));
  temporales.push(dir);
  return dir;
}

afterEach(() => {
  while (temporales.length > 0) {
    const dir = temporales.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('auditoria-ux.mjs (E4B.R, T8.72)', () => {
  it('detecta las reglas seguras con nivel error y número de línea exacto', async () => {
    const mod = await cargarModulo();
    const codigoApp = [
      "import { ActivityIndicator, Pressable, View } from 'react-native';",
      "import { Icono } from '@/componentes/icono';",
      'export function Demo() {',
      '  const color = "#9E2A2B";',
      '  return (',
      '    <View>',
      '      <ActivityIndicator />',
      '      <Pressable onPress={() => {}}><Icono nombre="X" /></Pressable>',
      '    </View>',
      '  );',
      '}',
    ].join('\n');

    const hallazgos = mod.analizarArchivo({
      archivo: 'frontend/app/(cliente)/demo.tsx',
      contenido: codigoApp,
      plataforma: 'app',
    });

    const hex = hallazgos.find((h) => h.regla === 'hex-fuera-tema');
    expect(hex).toMatchObject({ nivel: 'error', linea: 4 });

    const spinner = hallazgos.filter((h) => h.regla === 'activity-indicator');
    expect(spinner.length).toBeGreaterThanOrEqual(2);
    expect(spinner[0]).toMatchObject({ nivel: 'error', linea: 1 });

    const icono = hallazgos.find((h) => h.regla === 'icono-sin-etiqueta');
    expect(icono).toMatchObject({ nivel: 'error', linea: 8 });
  });

  it('detecta las reglas heurísticas con nivel revisar en app y panel', async () => {
    const mod = await cargarModulo();
    const codigoApp = [
      "import { StyleSheet, Text, View } from 'react-native';",
      "import { Boton } from '@/componentes/boton';",
      'export function Pantalla() {',
      '  return (',
      '    <View>',
      '      <Text>Hola cliente</Text>',
      '      <Boton etiqueta="Uno" alPresionar={() => {}} />',
      '      <Boton tipo="primario" etiqueta="Dos" alPresionar={() => {}} />',
      '    </View>',
      '  );',
      '}',
      'const estilos = StyleSheet.create({',
      '  caja: { paddingHorizontal: 14 },',
      '  botonChico: { minHeight: 36 },',
      '});',
    ].join('\n');

    const hallazgosApp = mod.analizarArchivo({
      archivo: 'frontend/app/(cliente)/pantalla.tsx',
      contenido: codigoApp,
      plataforma: 'app',
    });

    expect(hallazgosApp.find((h) => h.regla === 'numero-suelto-estilo')).toMatchObject({
      nivel: 'revisar',
      linea: 13,
    });
    expect(hallazgosApp.find((h) => h.regla === 'area-tactil-pequena')).toMatchObject({
      nivel: 'revisar',
      linea: 14,
    });
    expect(hallazgosApp.find((h) => h.regla === 'multiples-primarios')).toMatchObject({
      nivel: 'revisar',
      linea: 7,
    });
    expect(
      hallazgosApp.some((h) => h.regla === 'texto-fuera-de-textos' && h.nivel === 'revisar'),
    ).toBe(true);

    const codigoPanel = [
      "import { Trash2 } from 'lucide-react';",
      "import { Button } from '@/componentes/ui/button';",
      'export function PantallaPanel() {',
      '  return (',
      '    <div className="text-[13px] bg-[#123456]">',
      '      <Button size="icon"><Trash2 /></Button>',
      '      <Button className="h-9">Guardar</Button>',
      '      <Button>Confirmar</Button>',
      '    </div>',
      '  );',
      '}',
    ].join('\n');

    const hallazgosPanel = mod.analizarArchivo({
      archivo: 'web/src/pantallas/demo.tsx',
      contenido: codigoPanel,
      plataforma: 'panel',
    });

    expect(hallazgosPanel.find((h) => h.regla === 'tailwind-arbitrario')).toMatchObject({
      nivel: 'revisar',
      linea: 5,
    });
    expect(hallazgosPanel.find((h) => h.regla === 'icono-sin-etiqueta')).toMatchObject({
      nivel: 'error',
      linea: 6,
    });
    expect(hallazgosPanel.find((h) => h.regla === 'area-tactil-pequena')).toMatchObject({
      nivel: 'revisar',
      linea: 7,
    });
    expect(hallazgosPanel.find((h) => h.regla === 'multiples-primarios')).toMatchObject({
      nivel: 'revisar',
      linea: 6,
    });
  });

  it('evita falsos positivos en botones con texto dinámico, variantes Tailwind v4, genéricos TS y comentarios', async () => {
    const mod = await cargarModulo();
    const codigoPanel = [
      '// Comentario con #FF0000 y ActivityIndicator',
      "import { RotateCw } from 'lucide-react';",
      "import { Button } from '@/componentes/ui/button';",
      'export function Limpio<T>(a: Record<string, T>): Promise<void> {',
      '  void a;',
      '  return Promise.resolve();',
      '}',
      'export function Vista({ texto }: { texto: string }) {',
      '  return (',
      '    <div className="duration-(--duracion-rapida) [&_svg]:size-4 data-[state=open]:opacity-100">',
      '      <Button variant="outline"><RotateCw />{texto}</Button>',
      '      <button aria-label={texto}><RotateCw /></button>',
      '    </div>',
      '  );',
      '}',
    ].join('\n');

    const hallazgos = mod.analizarArchivo({
      archivo: 'web/src/componentes/limpio.tsx',
      contenido: codigoPanel,
      plataforma: 'panel',
    });

    expect(hallazgos).toEqual([]);
  });

  it('excluye pruebas, mocks, src/tema, src/textos y generados', async () => {
    const mod = await cargarModulo();
    expect(mod.debeExcluirArchivo('frontend/src/tema/colores.ts')).toBe(true);
    expect(mod.debeExcluirArchivo('frontend/src/textos/index.ts')).toBe(true);
    expect(mod.debeExcluirArchivo('web/src/pantallas/agenda.prueba.tsx')).toBe(true);
    expect(mod.debeExcluirArchivo('web/src/pruebas/firebase-falso.ts')).toBe(true);
    expect(mod.debeExcluirArchivo('frontend/pruebas/explorar.prueba.tsx')).toBe(true);
    expect(mod.debeExcluirArchivo('frontend/dist/index.js')).toBe(true);
    expect(mod.debeExcluirArchivo('frontend/app/(cliente)/explorar.tsx')).toBe(false);
  });

  it('aplica excepciones versionadas y ordena Markdown con errores primero agrupados por pantalla y regla', async () => {
    const raiz = crearTemp();
    escribirArchivo(raiz, 'frontend/src/tema/colores.ts', 'export const color = "#9E2A2B";\n');
    escribirArchivo(
      raiz,
      'frontend/src/componentes/logo-externo.tsx',
      'export const colorMarca = "#4285F4";\n',
    );
    escribirArchivo(
      raiz,
      'frontend/app/(cliente)/inicio.tsx',
      [
        "import { StyleSheet, View } from 'react-native';",
        'export const fondo = "#112233";',
        'const s = StyleSheet.create({ caja: { padding: 13 } });',
        'export function Inicio() { return <View style={s.caja} />; }',
      ].join('\n'),
    );
    const rutaExcepciones = join(raiz, 'excepciones.json');
    writeFileSync(
      rutaExcepciones,
      JSON.stringify({
        excepciones: [
          {
            archivo: 'frontend/src/componentes/logo-externo.tsx',
            regla: 'hex-fuera-tema',
            motivo: 'Marca de terceros',
          },
        ],
      }),
      'utf8',
    );

    const salidaJson = execFileSync(
      'node',
      [
        RUTA_SCRIPT,
        '--raiz',
        raiz,
        '--alcance',
        'todo',
        '--formato',
        'json',
        '--excepciones',
        rutaExcepciones,
      ],
      { encoding: 'utf8' },
    );
    const datos = JSON.parse(salidaJson) as ResultadoAuditoria;

    expect(datos.resumen.errores).toBe(1);
    expect(datos.resumen.revisar).toBe(1);
    expect(datos.resumen.omitidosPorExcepcion).toBe(1);
    expect(datos.hallazgos[0]).toMatchObject({
      nivel: 'error',
      regla: 'hex-fuera-tema',
      archivo: 'frontend/app/(cliente)/inicio.tsx',
      linea: 2,
    });

    const salidaMd = execFileSync(
      'node',
      [
        RUTA_SCRIPT,
        '--raiz',
        raiz,
        '--alcance',
        'todo',
        '--formato',
        'markdown',
        '--excepciones',
        rutaExcepciones,
      ],
      { encoding: 'utf8' },
    );
    const idxErrores = salidaMd.indexOf('## Errores (reglas seguras)');
    const idxRevisar = salidaMd.indexOf('## A revisar (heurísticas)');
    expect(idxErrores).toBeGreaterThan(-1);
    expect(idxRevisar).toBeGreaterThan(idxErrores);
    expect(salidaMd).toContain('### `app:(cliente)/inicio`');
    expect(salidaMd).toContain('`frontend/app/(cliente)/inicio.tsx:2`');
  });
});
