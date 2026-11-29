import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cursorTrasFormatear,
  formatearPesos,
  limpiarPesos,
  numeroDePesos,
  pesosDesdeValor,
} from '../src/lib/formato/pesos.ts'
import { celdaCsv, filaCsv, textoCsv } from '../src/lib/csv.ts'
import { diasEntreFechas, formatearFechaCorta, textoPlazo } from '../src/lib/date/bogota.ts'
import { porcentajeTamanoLetra, tamanoLetraValido } from '../src/lib/preferencias/tamano-letra.ts'

/** Lo que muestra el campo y el número que recibe la app al escribir `texto`. */
const digitar = (texto: string, decimales = false) => {
  const canonico = limpiarPesos(texto, decimales)
  return { mostrado: formatearPesos(canonico), numero: numeroDePesos(canonico) }
}

test('pesos: los puntos de miles no cambian el valor (un campo numérico leía 200.000 como 200)', () => {
  assert.deepEqual(digitar('200.000'), { mostrado: '200.000', numero: 200000 })
  assert.deepEqual(digitar('1.250.000'), { mostrado: '1.250.000', numero: 1250000 })
  assert.deepEqual(digitar('200000'), { mostrado: '200.000', numero: 200000 })
  assert.deepEqual(digitar('$ 15.000'), { mostrado: '15.000', numero: 15000 })
  assert.deepEqual(digitar('999'), { mostrado: '999', numero: 999 })
  assert.deepEqual(digitar(''), { mostrado: '', numero: null })
})

test('pesos: sin decimales la coma se ignora; con decimales es la coma de los centavos', () => {
  assert.deepEqual(digitar('12,5'), { mostrado: '125', numero: 125 })
  assert.deepEqual(digitar('12,5', true), { mostrado: '12,5', numero: 12.5 })
  assert.deepEqual(digitar('12.345,678', true), { mostrado: '12.345,67', numero: 12345.67 })
  assert.deepEqual(digitar('12,', true), { mostrado: '12,', numero: 12 })
  assert.deepEqual(digitar(',5', true), { mostrado: '0,5', numero: 0.5 })
  // Un punto digitado a mano nunca es decimal: "12.500" sigue siendo doce mil quinientos.
  assert.deepEqual(digitar('12.500', true), { mostrado: '12.500', numero: 12500 })
})

test('pesos: ceros a la izquierda, letras y límite de dígitos', () => {
  assert.deepEqual(digitar('0'), { mostrado: '0', numero: 0 })
  assert.deepEqual(digitar('05'), { mostrado: '5', numero: 5 })
  assert.deepEqual(digitar('abc'), { mostrado: '', numero: null })
  assert.equal(limpiarPesos('123456789012345'), '1234567890')
})

test('pesos: valor guardado a texto del campo', () => {
  assert.equal(pesosDesdeValor(1250000), '1250000')
  assert.equal(pesosDesdeValor('0'), '0')
  assert.equal(pesosDesdeValor(''), '')
  assert.equal(pesosDesdeValor(null), '')
  assert.equal(pesosDesdeValor(-5), '')
  assert.equal(pesosDesdeValor(1234.567), '1235')
  assert.equal(pesosDesdeValor(1234.567, true), '1234.57')
  assert.equal(formatearPesos(pesosDesdeValor(1234.5, true)), '1.234,5')
})

test('pesos: el cursor queda después del mismo dígito al reformatear', () => {
  // "1234|" → "1.234|"
  assert.equal(cursorTrasFormatear('1.234', 4), 5)
  // "12|500" (borrado del punto) → "12|.500"
  assert.equal(cursorTrasFormatear('12.500', 2), 2)
  assert.equal(cursorTrasFormatear('12.500', 0), 0)
  assert.equal(cursorTrasFormatear('12.500', 9), 6)
})

test('csv: punto y coma, coma decimal, comillas y marca UTF-8', () => {
  assert.equal(celdaCsv(1234.5), '1234,5')
  assert.equal(celdaCsv(1000), '1000')
  assert.equal(celdaCsv(null), '')
  assert.equal(celdaCsv('José; Pérez'), '"José; Pérez"')
  assert.equal(celdaCsv('Dijo "hola"'), '"Dijo ""hola"""')
  assert.equal(celdaCsv('27/11/2026, 3:04:00 p. m.'), '27/11/2026, 3:04:00 p. m.')
  assert.equal(filaCsv(['FV-00001', 'Ana', 5000]), 'FV-00001;Ana;5000')
  assert.equal(textoCsv([['a', 'b'], [1, 2]]), '\uFEFFa;b\r\n1;2')
})

test('csv: un texto que parece fórmula no se ejecuta en Excel', () => {
  assert.equal(celdaCsv('=HIPERVINCULO("x")'), `"'=HIPERVINCULO(""x"")"`)
  assert.equal(celdaCsv('+57 300'), "'+57 300")
  assert.equal(celdaCsv('@usuario'), "'@usuario")
  assert.equal(celdaCsv('-'), "'-")
  assert.equal(celdaCsv('-1500'), '-1500')
})

test('fechas sin hora: formato corto en español y sin correrse un día', () => {
  assert.equal(formatearFechaCorta('2026-12-15'), '15 dic 2026')
  assert.equal(formatearFechaCorta('2027-09-05'), '05 sep 2027')
  assert.equal(formatearFechaCorta('2026-01-01T00:00:00'), '01 ene 2026')
  assert.equal(formatearFechaCorta(null), '')
  assert.equal(formatearFechaCorta('mañana'), '')
})

test('plazo de crédito: días entre fechas y texto', () => {
  assert.equal(diasEntreFechas('2026-11-27', '2026-12-02'), 5)
  assert.equal(diasEntreFechas('2026-11-27', '2026-11-27'), 0)
  assert.equal(diasEntreFechas('2026-03-01', '2026-02-27'), -2)
  assert.equal(textoPlazo(5), 'Vence en 5 días')
  assert.equal(textoPlazo(1), 'Vence mañana')
  assert.equal(textoPlazo(0), 'Vence hoy')
  assert.equal(textoPlazo(-1), 'Venció hace 1 día')
  assert.equal(textoPlazo(-3), 'Venció hace 3 días')
})

test('tamaño de letra: solo valores conocidos', () => {
  assert.equal(tamanoLetraValido('grande'), 'grande')
  assert.equal(tamanoLetraValido('muy-grande'), 'muy-grande')
  assert.equal(tamanoLetraValido('enorme'), 'normal')
  assert.equal(tamanoLetraValido(null), 'normal')
  assert.equal(porcentajeTamanoLetra('normal'), '100%')
  assert.equal(porcentajeTamanoLetra('grande'), '112.5%')
  assert.equal(porcentajeTamanoLetra('muy-grande'), '125%')
})
