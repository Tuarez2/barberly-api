// Diccionario de cortes (D-130): que se cargue el real y que cada regla rechace lo que no cumple.
// Sin base de datos ni red.
import { describe, expect, it } from 'vitest';

import { ESTILOS_CORTE } from '../contrato';
import { CORTES_RECOMENDABLES, DICCIONARIO, esquemaDiccionario } from './diccionario';
import { FICHAS_CORTE } from './fichas';

type Alterar = (copia: typeof DICCIONARIO) => void;

function validar(alterar: Alterar) {
  const copia = structuredClone(DICCIONARIO);
  alterar(copia);
  return esquemaDiccionario.safeParse(copia).success;
}

const corte = (copia: typeof DICCIONARIO, codigo: string) => {
  const encontrado = copia.cortes.find((c) => c.codigo === codigo);
  if (!encontrado) throw new Error(`Falta ${codigo}`);
  return encontrado;
};

describe('D-130: diccionario de cortes', () => {
  it('es la version 2.1, con 111 cortes y los 18 del contrato marcados en la app', () => {
    expect(DICCIONARIO.version).toBe('2.1');
    expect(DICCIONARIO.cortes).toHaveLength(111);
    expect(CORTES_RECOMENDABLES).toHaveLength(96);
    const enLaApp = DICCIONARIO.cortes.filter((c) => c.enLaApp).map((c) => c.codigo);
    expect(enLaApp.sort()).toEqual(ESTILOS_CORTE.map((e) => e.codigo).sort());
    expect(Object.keys(FICHAS_CORTE).sort()).toEqual(enLaApp.sort());
  });

  it('sin cambios se valida', () => {
    expect(validar(() => undefined)).toBe(true);
  });

  const casos: [string, Alterar][] = [
    ['un codigo repetido', (d) => d.cortes.push(structuredClone(corte(d, 'edgar')))],
    ['un corteBase inexistente', (d) => (corte(d, 'edgar').corteBase = 'no-existe')],
    ['un corte que es su propia base', (d) => (corte(d, 'edgar').corteBase = 'edgar')],
    ['un largo fuera del enum', (d) => (corte(d, 'edgar').largoNecesario = 'larguisimo' as never)],
    ['un uso fuera del enum', (d) => (corte(d, 'edgar').usoAsesor = 'otro' as never)],
    ['un tipo de cabello inventado', (d) => (corte(d, 'edgar').tiposCabello = ['seda' as never])],
    ['una indicacion de 161', (d) => (corte(d, 'edgar').indicacionBarbero = 'a'.repeat(161))],
    ['una indicacion con medidas', (d) => (corte(d, 'edgar').indicacionBarbero = 'Al dos.')],
    ['una clave extra', (d) => Object.assign(corte(d, 'edgar'), { extra: 'x' })],
    [
      'falta un corte del contrato',
      (d) => (d.cortes = d.cortes.filter((c) => c.codigo !== 'fade')),
    ],
    ['uno del contrato sin enLaApp', (d) => (corte(d, 'fade').enLaApp = false)],
    ['uno de la app como catalogo', (d) => (corte(d, 'fade').usoAsesor = 'catalogo')],
    ['uno de la app sin semanas', (d) => (corte(d, 'fade').mantenimientoSemanas = null)],
    ['una prueba inicial con catalogo', (d) => d.pruebaInicial.largo.push('waves')],
    ['un hueco desconocido en la plantilla', (d) => (d.plantillaImagen.instruccion += ' {precio}')],
    ['la plantilla sin nuca', (d) => (d.plantillaImagen.instruccion = 'Corte {nombre}')],
  ];

  it.each(casos)('rechaza %s', (_caso, alterar) => {
    expect(validar(alterar)).toBe(false);
  });
});
