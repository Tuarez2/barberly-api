// Esquema fijo de la salida de ProveedorAsesorEstilo (asesor.md, Modelo): claves extra, tipos
// distintos o textos fuera de rango la rechazan y la consulta termina en IA_NO_DISPONIBLE. Los
// limites de largo impiden que un texto enorme (por ejemplo, la imagen en base64) llegue a la base.
import { z } from 'zod';

const rasgo = z.string().trim().min(1).max(80);

export const esquemaSalidaAsesorEstilo = z.strictObject({
  imagenUtil: z.boolean(),
  rasgos: z.strictObject({
    formaRostro: rasgo,
    tipoCabello: rasgo,
    largoCabello: rasgo,
    notas: z.string().trim().max(300).nullish(),
  }),
  recomendaciones: z
    .array(
      z.strictObject({
        servicioId: z.string().max(100),
        // RN-30: la API lo recorta a 200; aqui solo se descarta lo desmedido.
        motivo: z.string().trim().max(2000),
      }),
    )
    .max(50),
});

export type SalidaValidadaAsesorEstilo = z.infer<typeof esquemaSalidaAsesorEstilo>;
