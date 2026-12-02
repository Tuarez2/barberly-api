-- D-49: etiquetasEstilo pasa de texto libre a arreglo de codigos. El texto previo no mapea a la lista fija: queda en arreglo vacio.
ALTER TABLE "servicios" DROP COLUMN "etiquetasEstilo";
ALTER TABLE "servicios" ADD COLUMN "etiquetasEstilo" TEXT[] DEFAULT ARRAY[]::TEXT[];
