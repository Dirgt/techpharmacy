import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calcularDevolucion,
  disponibleDevolver,
  lineaVendidaDesdeDetalle,
  repartirDevolucion,
  sumarDevuelto,
  type LineaVendida,
} from '../src/lib/pos/devoluciones.ts'
import {
  calcularEfectivoEsperadoCaja,
  calcularVentasEfectivoCaja,
  getFacturaEfectivoReal,
} from '../src/lib/pos/pago-mixto.ts'

// Mismos números que la prueba en vivo de devolver_items_tx (supabase/.temp/test_fase2.sql).
const lineaP1: LineaVendida = {
  id: 'd1',
  producto_id: 'p1',
  nombre: 'Producto Uno',
  cantidad_cajas: 1,
  cantidad_blisters: 1,
  cantidad_unidades: 3,
  precio_unitario: 20892,
  iva_porcentaje: 0,
  iva_monto: 0,
  precios: { c: 12500, b: 6250, u: 714 },
}
const lineaP2: LineaVendida = {
  id: 'd2',
  producto_id: 'p2',
  nombre: 'Producto Dos',
  cantidad_cajas: 2,
  cantidad_blisters: 0,
  cantidad_unidades: 0,
  precio_unitario: 6000,
  iva_porcentaje: 19,
  iva_monto: 1140,
  precios: { c: 3000 },
}
const base = { lineas: [lineaP1, lineaP2], descuentoPct: 0, totalFactura: 28032 }

test('devolución parcial: 2 unidades sueltas valen 2 × precio de la unidad', () => {
  const r = calcularDevolucion({ ...base, previos: new Map(), cantidades: { d1: { u: 2 } }, totalDevuelto: 0 })
  assert.equal(r.total, 1428)
  assert.equal(r.todoDevuelto, false)
  assert.equal(r.estimado, false)
  assert.deepEqual(r.items, [{ d: 'd1', c: 0, b: 0, u: 2 }])
})

test('completar una línea devuelve exactamente lo que faltaba de ella', () => {
  const previos = sumarDevuelto([{ items: [{ d: 'd1', c: 0, b: 0, u: 2, neto: 1428, iva: 0 }] }])
  assert.deepEqual(disponibleDevolver(lineaP1, previos.get('d1')), { c: 1, b: 1, u: 1 })
  const r = calcularDevolucion({ ...base, previos, cantidades: { d1: { c: 1, b: 1, u: 1 } }, totalDevuelto: 1428 })
  assert.equal(r.total, 19464)
  assert.equal(r.lineas[0].neto, 20892 - 1428)
})

test('completar la venta cuadra con lo que faltaba (incluye IVA)', () => {
  const previos = sumarDevuelto([
    { items: [{ d: 'd1', u: 2, neto: 1428, iva: 0 }] },
    { items: [{ d: 'd1', c: 1, b: 1, u: 1, neto: 19464, iva: 0 }] },
  ])
  const r = calcularDevolucion({ ...base, previos, cantidades: { d2: { c: 2 } }, totalDevuelto: 1428 + 19464 })
  assert.equal(r.todoDevuelto, true)
  assert.equal(r.total, 7140)
})

test('no se puede devolver más de lo que queda por devolver', () => {
  const r = calcularDevolucion({ ...base, previos: new Map(), cantidades: { d2: { c: 5 } }, totalDevuelto: 0 })
  assert.deepEqual(r.items, [{ d: 'd2', c: 2, b: 0, u: 0 }])
  assert.equal(r.total, 7140)
})

test('el descuento de la venta y el IVA se aplican igual que al vender', () => {
  const linea: LineaVendida = { ...lineaP2, id: 'x', cantidad_cajas: 3, precio_unitario: 27000, iva_monto: 5130, precios: { c: 10000 } }
  const r = calcularDevolucion({
    lineas: [linea],
    previos: new Map(),
    cantidades: { x: { c: 1 } },
    descuentoPct: 10,
    totalFactura: 32130,
    totalDevuelto: 0,
  })
  // 10.000 − 10 % = 9.000; IVA 19 % = 1.710.
  assert.equal(r.total, 10710)
})

test('ventas anteriores sin precios guardados: valor proporcional a las unidades (estimado)', () => {
  const linea: LineaVendida = { ...lineaP1, id: 'v', precios: null, cantidad_cajas: 2, cantidad_blisters: 0, cantidad_unidades: 0, precio_unitario: 20000 }
  const r = calcularDevolucion({
    lineas: [linea],
    previos: new Map(),
    cantidades: { v: { c: 1 } },
    descuentoPct: 0,
    totalFactura: 20000,
    totalDevuelto: 0,
    conversiones: { p1: { bpc: 2, upb: 10 } },
  })
  assert.equal(r.estimado, true)
  assert.equal(r.total, 10000)
})

test('crédito pendiente: la devolución baja primero la deuda y el excedente se entrega', () => {
  assert.deepEqual(
    repartirDevolucion({ total: 3570, estadoPago: 'pendiente', totalFactura: 3570, totalDevuelto: 0, montoAbonado: 1000 }),
    { abonoCredito: 2570, reembolso: 1000 }
  )
  assert.deepEqual(
    repartirDevolucion({ total: 3570, estadoPago: 'pendiente', totalFactura: 7140, totalDevuelto: 0, montoAbonado: 0 }),
    { abonoCredito: 3570, reembolso: 0 }
  )
  assert.deepEqual(
    repartirDevolucion({ total: 1428, estadoPago: 'pagado', totalFactura: 28032, totalDevuelto: 0, montoAbonado: 0 }),
    { abonoCredito: 0, reembolso: 1428 }
  )
})

test('lineaVendidaDesdeDetalle toma los campos de VENTAS_SELECT', () => {
  const l = lineaVendidaDesdeDetalle({
    id: 'd9',
    producto_id: 'p9',
    cantidad_cajas: 1,
    cantidad_blisters: null,
    cantidad_unidades: 2,
    precio_unitario: '5000',
    iva_porcentaje: 0,
    iva_monto: 0,
    precios: { c: 4000, u: 500 },
    producto: { nombre: 'Gasas' },
  })
  assert.equal(l?.nombre, 'Gasas')
  assert.equal(l?.cantidad_blisters, 0)
  assert.equal(l?.precio_unitario, 5000)
  assert.equal(lineaVendidaDesdeDetalle({ producto_id: 'sin-id' }), null)
})

test('cierre de caja: crédito saldado con devolución no cuenta como efectivo y se restan reembolsos', () => {
  const creditoDevuelto = { estado_pago: 'pagado', tipo_venta: 'credito', metodo_pago: 'efectivo', total: 3570, pago_efectivo: 0, monto_abonado: 0, total_devuelto: 3570 }
  const contado = { estado_pago: 'pagado', tipo_venta: 'contado', metodo_pago: 'efectivo', total: 28032, pago_efectivo: 28032, monto_abonado: 0, total_devuelto: 28032 }
  assert.equal(getFacturaEfectivoReal(creditoDevuelto), 0)
  assert.equal(getFacturaEfectivoReal(contado), 28032)
  assert.equal(calcularVentasEfectivoCaja([creditoDevuelto, contado]), 28032)
  // Mismo cierre que la prueba en vivo: 100.000 + 28.032 + 4.570 − 21.892 = 110.710.
  assert.equal(
    calcularEfectivoEsperadoCaja({
      montoApertura: 100000,
      facturasSesion: [creditoDevuelto, contado],
      abonosEfectivoTotal: 4570,
      gastosEfectivoTotal: 0,
      comprasEfectivoTotal: 0,
      devolucionesEfectivoTotal: 21892,
    }),
    110710
  )
})
