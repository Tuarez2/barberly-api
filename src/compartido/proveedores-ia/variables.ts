// Variables de entorno del asesor de estilo (asesor.md, Modelo; RN-29, D-23, D-39). Se agregan al
// esquema de src/compartido/configuracion.ts con ...variablesAsesorEstilo y
// .superRefine(exigirClaveGemini). Solo importa zod: configuracion.ts no puede depender de nada mas.
import { z } from 'zod';

// La unica regla de «modelo de imagen» (configuracion y evaluar:cortes): "-image" (tambien
// "-image-preview") o un gemini-nano-banana (D-133). Los demas generan texto.
export const MODELO_DE_IMAGEN = /-image(?:-|$)|^gemini-nano-banana-/i;

const esquemaModeloAnalisis = (nombre: string) =>
  z
    .string()
    .trim()
    .min(1)
    .max(80)
    .refine(
      (modelo) => !MODELO_DE_IMAGEN.test(modelo),
      `${nombre} no puede ser un modelo de imagen; usa GEMINI_MODELO_IMAGEN para Pruébatelo`,
    );

export const variablesAsesorEstilo = {
  // simulado: ProveedorSimulado (pruebas y desarrollo); gemini: ProveedorGemini (D-39).
  // D-23: en produccion debe venir explicita (simulado sigue permitido); fuera de ella, simulado.
  // Si falta en produccion, el error solo nombra la variable.
  IA_PROVEEDOR: z.preprocess(
    (valor) => valor ?? (process.env.NODE_ENV === 'production' ? undefined : 'simulado'),
    z.enum(['simulado', 'gemini']),
  ),
  // RN-29, D-102: tope antiabuso de analisis terminados por usuario y dia calendario de
  // America/Guayaquil (una consulta con 1 a 3 fotos cuenta 1). El cliente no ve este limite.
  IA_LIMITE_ANALISIS_DIARIO: z.coerce.number().int().min(1).max(100).default(5),
  // IA-10, D-36, D-76, D-102: simulaciones de "Pruebatelo" (manuales o automaticas) terminadas por
  // usuario y mes calendario de America/Guayaquil, aparte del tope de analisis.
  IA_LIMITE_PRUEBATELO_MENSUAL: z.coerce.number().int().min(1).max(100).default(6),
  // RN-28, D-102: un consentimiento dado antes de esta fecha no vale (el aviso cambio y hay que
  // volver a aceptarlo). Se lee en cada solicitud.
  IA_CONSENTIMIENTO_VIGENTE_DESDE: z.coerce.date().default(new Date('2026-12-17T00:00:00-05:00')),
  // CU-16 A4: tiempo maximo de respuesta del proveedor.
  IA_TIEMPO_MAXIMO_MS: z.coerce.number().int().min(1000).max(60_000).default(40_000),
  // D-129: demora del ProveedorSimulado, para ver en el telefono la espera y «Cancelar». Con gemini
  // no hace nada.
  IA_SIMULADO_DEMORA_MS: z.coerce.number().int().min(0).max(60_000).default(0),
  // D-77: limite mensual de sugerencias de IA asistida por barberia (mes calendario America/Guayaquil).
  IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL: z.coerce.number().int().min(1).max(10_000).default(100),
  // D-77: tiempo maximo de respuesta para sugerencias de IA asistida (portafolio y panel).
  IA_SUGERENCIA_TIEMPO_MAXIMO_MS: z.coerce.number().int().min(1000).max(30_000).default(8_000),
  GEMINI_API_KEY: z.string().min(1).optional(),
  // Modelo estable fijo para analisis de texto/JSON: un alias "latest" cambia de version sin aviso
  // y un modelo de imagen es solo para generacion de imagenes (GEMINI_MODELO_IMAGEN).
  GEMINI_MODELO: esquemaModeloAnalisis('GEMINI_MODELO').default('gemini-3.8-flash'),
  // Modelo opcional de respaldo para analisis: se usa en un unico reintento ante 503 o 429.
  GEMINI_MODELO_RESPALDO: z.preprocess(
    (valor) => (typeof valor === 'string' && valor.trim() === '' ? undefined : valor),
    esquemaModeloAnalisis('GEMINI_MODELO_RESPALDO').optional(),
  ),
  // D-77: modelo ligero opcional para sugerencias de portafolio y panel (nunca "-image"). Si no se
  // define, usa GEMINI_MODELO_RESPALDO y si tampoco existe, GEMINI_MODELO.
  GEMINI_MODELO_LIGERO: z.preprocess(
    (valor) => (typeof valor === 'string' && valor.trim() === '' ? undefined : valor),
    esquemaModeloAnalisis('GEMINI_MODELO_LIGERO').optional(),
  ),
  // IA-10, D-23, D-36: modelo de edicion de imagenes de Google para "Pruebatelo"; tambien fijo.
  GEMINI_MODELO_IMAGEN: z.string().min(1).max(80).default('gemini-nano-banana-2.1'),
};

export interface ResumenConfiguracionIa {
  modulo: 'asesor';
  proveedor: 'simulado' | 'gemini';
  GEMINI_MODELO: string;
  GEMINI_MODELO_RESPALDO: string;
  GEMINI_MODELO_LIGERO: string;
  GEMINI_MODELO_IMAGEN: string;
  IA_TIEMPO_MAXIMO_MS: number;
  IA_SUGERENCIA_TIEMPO_MAXIMO_MS: number;
  IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL: number;
  banderasActivas: readonly string[];
}

// Resumen seguro para registrar al arrancar la API: nunca incluye GEMINI_API_KEY ni parte de ella.
export function resumenConfiguracionIa(config: {
  IA_PROVEEDOR: 'simulado' | 'gemini';
  GEMINI_MODELO: string;
  GEMINI_MODELO_RESPALDO?: string | undefined;
  GEMINI_MODELO_LIGERO?: string | undefined;
  GEMINI_MODELO_IMAGEN: string;
  IA_TIEMPO_MAXIMO_MS: number;
  IA_SUGERENCIA_TIEMPO_MAXIMO_MS: number;
  IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL: number;
  BANDERAS_ACTIVAS: readonly string[];
}): ResumenConfiguracionIa {
  return {
    modulo: 'asesor',
    proveedor: config.IA_PROVEEDOR,
    GEMINI_MODELO: config.GEMINI_MODELO,
    GEMINI_MODELO_RESPALDO: config.GEMINI_MODELO_RESPALDO ?? 'sin respaldo',
    GEMINI_MODELO_LIGERO:
      config.GEMINI_MODELO_LIGERO ?? config.GEMINI_MODELO_RESPALDO ?? config.GEMINI_MODELO,
    GEMINI_MODELO_IMAGEN: config.GEMINI_MODELO_IMAGEN,
    IA_TIEMPO_MAXIMO_MS: config.IA_TIEMPO_MAXIMO_MS,
    IA_SUGERENCIA_TIEMPO_MAXIMO_MS: config.IA_SUGERENCIA_TIEMPO_MAXIMO_MS,
    IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL: config.IA_LIMITE_SUGERENCIAS_BARBERIA_MENSUAL,
    banderasActivas: [...config.BANDERAS_ACTIVAS],
  };
}

// Con IA_PROVEEDOR=gemini la clave es obligatoria: la API no arranca sin ella.
export function exigirClaveGemini(
  valores: { IA_PROVEEDOR: 'simulado' | 'gemini'; GEMINI_API_KEY?: string | undefined },
  contexto: z.RefinementCtx,
): void {
  if (valores.IA_PROVEEDOR === 'gemini' && !valores.GEMINI_API_KEY) {
    contexto.addIssue({
      code: 'custom',
      path: ['GEMINI_API_KEY'],
      message: 'GEMINI_API_KEY es obligatoria con IA_PROVEEDOR=gemini',
    });
  }
}
