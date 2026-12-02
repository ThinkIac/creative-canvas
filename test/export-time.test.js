import test from 'node:test'
import assert from 'node:assert/strict'
import { validateFrameExportOptions } from '../index.js'

test('exportação temporal aceita frames nos limites do documento', () => {
  assert.deepEqual(validateFrameExportOptions({ time: 0, duration: 2.4 }), { time: 0 })
  assert.deepEqual(validateFrameExportOptions({ time: 1.2, duration: 2.4, size: 960 }), { time: 1.2, size: 960 })
  assert.deepEqual(validateFrameExportOptions({ time: 2.4, duration: 2.4 }), { time: 2.4 })
})

test('exportação temporal rejeita parâmetros inválidos com mensagem clara', () => {
  assert.throws(() => validateFrameExportOptions({ time: -0.1, duration: 2.4 }), /time deve ser um número finito maior ou igual a 0/)
  assert.throws(() => validateFrameExportOptions({ time: 2.41, duration: 2.4 }), /excede a duração do projeto/)
  assert.throws(() => validateFrameExportOptions({ time: 1, duration: 2.4, size: 15 }), /size deve estar entre 16 e 2048/)
  assert.throws(() => validateFrameExportOptions({ time: 'depois', duration: 2.4 }), /time deve ser um número finito/)
})
