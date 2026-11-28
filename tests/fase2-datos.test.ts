import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CONFIG_PLANILLA_DEFECTO,
  diasDelMes,
  evaluarLectura,
  horaBogota,
  jornadaSugerida,
  lecturasPendientes,
  normalizarConfigPlanilla,
  rangoMes,
  textoPendientes,
} from '../src/lib/calidad/planilla.ts'
import { csvUtilidadProductos, margenPct, parsearResumenUtilidad, rangoPreset } from '../src/lib/reportes/utilidad.ts'
import {
  fechaCelda,
  numeroCelda,
  parseInventarioCsv,
  parseInventarioRegistros,
  textoCelda,
} from '../src/lib/inventario/csv-import.ts'
import { filasPlantillaInventario } from '../src/lib/inventario/excel.ts'
import { ejecutarEnParalelo, prepararFilaImportacion } from '../src/lib/inventario/importacion.ts'

test('planilla: avisa la mañana desde las 10:00 y la tarde desde las 16:00', () => {
  const config = CONFIG_PLANILLA_DEFECTO
  assert.deepEqual(lecturasPendientes({ hora: 9, registros: [], config }), [])
  assert.deepEqual(lecturasPendientes({ hora: 10, registros: [], config }), [{ jornada: 'manana', area: 'ambiente' }])
  assert.equal(lecturasPendientes({ hora: 16, registros: [{ jornada: 'manana', area: 'ambiente' }], config }).length, 1)
  const conNevera = normalizarConfigPlanilla({ nevera: true })
  assert.equal(lecturasPendientes({ hora: 17, registros: [], config: conNevera }).length, 4)
  assert.equal(
    textoPendientes([{ jornada: 'manana', area: 'nevera' }]),
    'Falta registrar la temperatura de la mañana (nevera)'
  )
  assert.equal(
    textoPendientes([{ jornada: 'manana', area: 'ambiente' }, { jornada: 'tarde', area: 'ambiente' }]),
    'Falta registrar la temperatura de la mañana y de la tarde'
  )
})

test('planilla: rangos por sede y lecturas fuera de rango', () => {
  const config = normalizarConfigPlanilla({ temp_min: '15', temp_max: 25, hum_max: 65, nevera: 'true' })
  assert.equal(config.temp_max, 25)
  assert.equal(config.nevera, true)
  assert.equal(config.nevera_min, 2)
  assert.equal(evaluarLectura({ area: 'ambiente', temperatura: 22, humedad: 60 }, config).mensaje, null)
  assert.equal(evaluarLectura({ area: 'ambiente', temperatura: 27, humedad: 60 }, config).temperaturaFuera, true)
  assert.equal(evaluarLectura({ area: 'ambiente', temperatura: 22, humedad: 70 }, config).humedadFuera, true)
  assert.equal(evaluarLectura({ area: 'nevera', temperatura: 9, humedad: null }, config).temperaturaFuera, true)
  assert.equal(evaluarLectura({ area: 'nevera', temperatura: 5, humedad: 99 }, config).humedadFuera, false)
})

test('planilla: hora de Bogotá, jornada y días del mes', () => {
  assert.deepEqual(horaBogota(new Date('2026-11-27T15:30:00Z')), { hora: 10, minutos: 30 })
  assert.deepEqual(horaBogota(new Date('2026-11-28T04:59:00Z')), { hora: 23, minutos: 59 })
  assert.equal(jornadaSugerida(11), 'manana')
  assert.equal(jornadaSugerida(12), 'tarde')
  assert.equal(diasDelMes('2026-11', '2026-11-27').length, 27)
  assert.equal(diasDelMes('2026-02', '2026-11-27').length, 28)
  assert.deepEqual(diasDelMes('2026-12', '2026-11-27'), [])
  assert.deepEqual(rangoMes('2028-02'), { desde: '2028-02-01', hasta: '2028-02-29' })
})

test('ganancia: interpreta utilidad_resumen con claves cortas', () => {
  // Respuesta de la prueba en vivo: ventas 3.000, costo 7.500 (una devolución sin reintegro).
  const r = parsearResumenUtilidad({
    desde: '2026-11-28',
    hasta: '2026-11-28',
    totales: { ventas: 3000, costo: 7500, gastos: 0, devoluciones: 32892, lineasEstimadas: 0 },
    porDia: [{ f: '2026-11-28', v: 3000, c: 7500, g: 0 }],
    porProducto: [
      { id: 'p2', n: 'Producto Dos', q: 1, v: 3000, c: 7500, e: false },
      { id: 'p1', n: 'Producto Uno', q: 0, v: 0, c: 0, e: true },
    ],
  })
  assert.equal(r.totales.utilidad, -4500)
  assert.equal(r.totales.neta, -4500)
  assert.equal(r.totales.margen, -150)
  assert.equal(r.porDia[0].utilidad, -4500)
  assert.equal(r.porProducto[0].margen, -150)
  assert.equal(r.porProducto[1].margen, null)
  assert.equal(r.porProducto[1].estimado, true)
  assert.equal(margenPct(10000, 2537), 25.4)
  assert.equal(parsearResumenUtilidad(null).porProducto.length, 0)
})

test('ganancia: rangos de fecha por preset', () => {
  assert.deepEqual(rangoPreset('hoy', '2026-03-15'), { desde: '2026-03-15', hasta: '2026-03-15' })
  assert.deepEqual(rangoPreset('ayer', '2026-03-01'), { desde: '2026-02-28', hasta: '2026-02-28' })
  assert.deepEqual(rangoPreset('7d', '2026-03-03'), { desde: '2026-02-25', hasta: '2026-03-03' })
  assert.deepEqual(rangoPreset('mes', '2026-03-15'), { desde: '2026-03-01', hasta: '2026-03-15' })
  assert.deepEqual(rangoPreset('mes_anterior', '2026-01-10'), { desde: '2025-12-01', hasta: '2025-12-31' })
})

test('ganancia: exportación CSV con separador ; y decimales con coma', () => {
  const lineas = csvUtilidadProductos([
    { id: 'a', nombre: 'Acetaminofén "500"', cajas: 1.5, ventas: 10000, costo: 7462.5, utilidad: 2537.5, margen: 25.4, estimado: false },
  ])
  assert.equal(lineas.length, 2)
  assert.equal(lineas[1], '"Acetaminofén ""500""";1,50;10000;7463;2538;25,4;No')
})

test('importación: números con formato colombiano, fechas y celdas de Excel', () => {
  assert.equal(numeroCelda('12.000'), 12000)
  assert.equal(numeroCelda('12.000,50'), 12000.5)
  assert.equal(numeroCelda('12,5'), 12.5)
  assert.equal(numeroCelda('1,234,567'), 1234567)
  assert.equal(numeroCelda('$ 25.000'), 25000)
  assert.equal(numeroCelda('0.25'), 0.25)
  assert.equal(numeroCelda(1800), 1800)
  assert.equal(numeroCelda('doce'), null)
  assert.equal(numeroCelda(''), undefined)
  assert.equal(fechaCelda('31/12/2027'), '2027-12-31')
  assert.equal(fechaCelda('2027-8-5'), '2027-08-05')
  assert.equal(fechaCelda('31/02/2027'), null)
  assert.equal(fechaCelda(45658), '2025-01-01')
  assert.equal(fechaCelda(new Date(Date.UTC(2027, 7, 30))), '2027-08-30')
  assert.equal(fechaCelda(''), undefined)
  assert.equal(textoCelda(7702057070112), '7702057070112')
  assert.equal(textoCelda(true), 'SI')
})

test('importación: la plantilla de Excel se lee de vuelta sin errores', () => {
  const { rows, errors } = parseInventarioRegistros(filasPlantillaInventario(), 1)
  assert.deepEqual(errors, [])
  assert.equal(rows.length, 2)
  assert.equal(rows[0].codigo, '7702057070112')
  assert.equal(rows[0].precio_caja, 12000)
  assert.equal(rows[0].fecha_vencimiento, '2027-08-30')
  assert.equal(rows[1].requiere_formula, true)
})

test('importación: celdas de Excel (números, fechas, porcentajes) y errores por fila', () => {
  const filas: unknown[][] = [
    [],
    ['Código', 'Nombre', 'Cajas', 'Precio caja', 'Porcentaje ganancia', 'IVA porcentaje', 'Fecha vencimiento', 'Requiere fórmula'],
    [7702057070112, 'Acetaminofén 500', 10, 12000, 0.25, 0.19, new Date(Date.UTC(2027, 7, 30)), true],
    ['A-2', 'Producto con cajas decimales', 2.5, 1000, 20, 0, null, 'no'],
    ['A-3', 'Producto con precio texto', 'doce', 1000, 20, 0, null, 'no'],
    [7702057070112, 'Repetido', 1, 1000, 20, 0, null, 'no'],
    ['A-5', 'Margen inválido', 1, 1000, 100, 0, null, 'no'],
  ]
  const { rows, errors } = parseInventarioRegistros(filas, 1)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].porcentaje_ganancia, 25)
  assert.equal(rows[0].iva_porcentaje, 19)
  assert.equal(rows[0].fecha_vencimiento, '2027-08-30')
  assert.equal(rows[0].requiere_formula, true)
  assert.deepEqual(
    errors.map((e) => e.line),
    [4, 5, 6, 7]
  )
  assert.match(errors[0].message, /enteros/)
  assert.match(errors[1].message, /"cajas" debe ser un número/)
  assert.match(errors[2].message, /repetido.*línea 3/)
  assert.match(errors[3].message, /margen/)
})

test('importación: CSV con "sep=;" de Excel y precios con punto de miles', () => {
  const csv = ['sep=;', 'codigo;nombre;cajas;precio_caja', '111;Amoxicilina;3;25.000', '222;Loratadina;1;8.500,50'].join('\r\n')
  const { rows, errors } = parseInventarioCsv(csv)
  assert.deepEqual(errors, [])
  assert.equal(rows[0].precio_caja, 25000)
  assert.equal(rows[1].precio_caja, 8500.5)
})

test('importación: la fila se valida y el costo de blíster y unidad sale de la caja', () => {
  const { rows } = parseInventarioRegistros(
    [
      ['codigo', 'nombre', 'cajas', 'precio_caja', 'blisters_por_caja', 'unidades_por_blister'],
      ['X1', 'Producto', 4, 10000, 2, 10],
    ],
    1
  )
  const ok = prepararFilaImportacion(rows[0], '7e570000-0000-4000-8000-000000000999')
  assert.equal(ok.ok, true)
  if (ok.ok) {
    assert.equal(ok.args.p_precio_blister, 5000)
    assert.equal(ok.args.p_precio_unidad, 500)
    assert.equal(ok.args.p_laboratorio_id, '7e570000-0000-4000-8000-000000000999')
    assert.equal(ok.args.p_producto_id, undefined)
  }
  const mala = prepararFilaImportacion({ ...rows[0], laboratorio: '', cajas: -1 }, 'no-es-uuid')
  assert.equal(mala.ok, false)
})

test('importación: ejecutarEnParalelo respeta el límite, el orden y la detención', async () => {
  let activas = 0
  let maximo = 0
  const resultados = await ejecutarEnParalelo([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    activas++
    maximo = Math.max(maximo, activas)
    await new Promise((r) => setTimeout(r, 5))
    activas--
    return n * 10
  })
  assert.equal(maximo, 3)
  assert.deepEqual(resultados, [10, 20, 30, 40, 50, 60, 70])

  let detener = false
  const avance: number[] = []
  const parcial = await ejecutarEnParalelo(
    [1, 2, 3, 4, 5],
    1,
    async (n) => {
      if (n === 2) detener = true
      return n
    },
    { detener: () => detener, alAvanzar: (hechos) => avance.push(hechos) }
  )
  assert.deepEqual(parcial, [1, 2, undefined, undefined, undefined])
  assert.deepEqual(avance, [1, 2])
})
