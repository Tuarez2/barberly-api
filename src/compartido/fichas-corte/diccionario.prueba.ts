// Diccionario de cortes (D-130): que se cargue el real y que cada regla rechace lo que no cumple.
// Sin base de datos ni red.
import { existsSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { buscarEstilos, ESTILOS_CORTE, ESTILOS_POPULARES, FAMILIAS_CORTE } from '../contrato';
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

describe('D-130, D-131: diccionario de cortes', () => {
  it('es la version 2.6, con 111 cortes y ficha solo para los 96 recomendables', () => {
    expect(DICCIONARIO.version).toBe('2.6');
    expect(DICCIONARIO.cortes).toHaveLength(111);
    expect(CORTES_RECOMENDABLES).toHaveLength(96);
    expect(Object.keys(FICHAS_CORTE).sort()).toEqual(
      CORTES_RECOMENDABLES.map((c) => c.codigo).sort(),
    );
  });

  // La copia del equipo vive fuera del repositorio (carpeta de trabajo): en el CI no esta.
  const DEL_EQUIPO = new URL('../../../../diccionario-cortes.json', import.meta.url);
  it.skipIf(!existsSync(DEL_EQUIPO))('D-133: es identico al archivo del equipo', () => {
    const delRepositorio = readFileSync(new URL('./diccionario-cortes.json', import.meta.url));
    expect(readFileSync(DEL_EQUIPO).equals(delRepositorio)).toBe(true);
  });

  it('D-131: el contrato y el diccionario dicen lo mismo de cada corte, en el mismo orden', () => {
    expect(ESTILOS_CORTE.map((estilo) => ({ ...estilo }))).toEqual(
      DICCIONARIO.cortes.map((c) => ({
        codigo: c.codigo,
        nombre: c.nombre,
        descripcion: c.debeVerse,
        otrosNombres: c.otrosNombres,
        familia: c.familia,
        vista: c.vistaSimulacion,
        recomendable: c.usoAsesor === 'recomendar',
        popular: DICCIONARIO.populares.includes(c.codigo),
      })),
    );
    expect(ESTILOS_POPULARES).toEqual(DICCIONARIO.populares);
    expect(FAMILIAS_CORTE).toEqual([...new Set(DICCIONARIO.cortes.map((c) => c.familia))]);
  });

  it('D-131: el buscador ignora tildes y mayusculas y mira los otros nombres', () => {
    const codigos = (texto: string) => buscarEstilos(texto).map((estilo) => estilo.codigo);
    expect(buscarEstilos('  ')).toHaveLength(111);
    expect(codigos('CESAR')).toContain('cesar');
    expect(codigos('césar')).toContain('cesar');
    for (const corte of DICCIONARIO.cortes) {
      for (const otro of corte.otrosNombres) expect(codigos(otro)).toContain(corte.codigo);
    }
    expect(codigos('no existe este corte')).toEqual([]);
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
    ['un corte que no esta en el contrato', (d) => (corte(d, 'edgar').codigo = 'edgar-dos')],
    ['uno recomendable sin semanas', (d) => (corte(d, 'fade').mantenimientoSemanas = null)],
    ['una vista inventada', (d) => (corte(d, 'fade').vistaSimulacion = 'nuca' as never)],
    ['un popular de catalogo', (d) => d.populares.push('waves')],
    ['un popular repetido', (d) => d.populares.push('fade')],
    ['una prueba inicial con catalogo', (d) => d.pruebaInicial.largo.push('waves')],
    ['un hueco desconocido en la plantilla', (d) => (d.plantillaImagen.instruccion += ' {precio}')],
    ['la plantilla sin nuca', (d) => (d.plantillaImagen.instruccion = 'Corte {nombre}')],
  ];

  it.each(casos)('rechaza %s', (_caso, alterar) => {
    expect(validar(alterar)).toBe(false);
  });
});
