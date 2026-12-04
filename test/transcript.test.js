import test from 'node:test'
import assert from 'node:assert/strict'
import { localWordTimings, transcribeAudioFile, transcribeLayers, wordTimings } from '../lib/transcript.js'
import { CREATIVE_CANVAS_HEADER_PROTOCOL, builtinHeaderActions } from '../lib/header-actions.js'
import { parseSpec } from '../lib/protocol.js'

test('normaliza palavras temporizadas do Whisper', () => {
  assert.deepEqual(wordTimings({ segments: [{ words: [{ word: ' Olá', start: 0, end: .4, probability: .98 }, { word: ' mundo', start: .41, end: .9 }] }] }), [{ id: 'word-1', word: 'Olá', start: 0, end: .4, confidence: .98 }, { id: 'word-2', word: 'mundo', start: .41, end: .9, confidence: null }])
})

test('normaliza palavras retornadas pelo motor local independente', () => {
  assert.deepEqual(localWordTimings({ words: [{ word: ' Olá', start: 0, end: .4, probability: .98 }, { word: ' mundo', start: .41, end: .9 }] }), [{ id: 'word-1', word: 'Olá', start: 0, end: .4, confidence: .98 }, { id: 'word-2', word: 'mundo', start: .41, end: .9, confidence: null }])
})

test('detecta automaticamente o idioma ao transcrever arquivo', async () => {
  const calls = []
  const result = await transcribeAudioFile('/tmp/english.wav', {
    runner: async (command, args) => {
      calls.push({ command, args })
      return JSON.stringify({ language: 'en', text: 'hello world', words: [{ word: ' hello', start: 0, end: .3 }, { word: ' world', start: .4, end: .8 }] })
    },
  })
  assert.equal(calls[0].command, 'python3')
  assert.deepEqual(calls[0].args.slice(-2), ['--language', 'auto'])
  assert.equal(result.text, 'hello world')
  assert.equal(result.words.length, 2)
})

test('transcrição usa o adaptador local e aplica o tempo da camada', async () => {
  const calls = []
  const result = await transcribeLayers([{ id: 'voice', type: 'audio', timing: { start: 2 }, src: 'data:audio/wav;base64,UklGRg==' }], {
    runner: async (command, args) => {
      calls.push({ command, args })
      return command === 'python3' ? JSON.stringify({ words: [{ word: ' teste', start: .1, end: .4, probability: .9 }] }) : ''
    },
  })
  assert.equal(calls[1].command, 'python3')
  assert.match(calls[1].args[0], /local-transcribe\.py$/)
  assert.deepEqual(result, { engine: 'faster-whisper-local', text: 'teste', words: [{ id: 'word-1', word: 'teste', start: 2.1, end: 2.4, confidence: .9, layerId: 'voice' }] })
})

test('ação de transcrição usa o protocolo de cabeçalho público', () => {
  assert.equal(CREATIVE_CANVAS_HEADER_PROTOCOL, 'thinkiac.creative-canvas.header-actions/v1')
  assert.deepEqual(builtinHeaderActions()[0], { id: 'audio-transcript', label: 'Analyze audio', title: 'Transcribe and timestamp words', endpoint: '/creative-canvas/api/transcript', method: 'POST', order: 40, requiresAudio: true })
})

test('transcreve mídia gerenciada e converte a posição com corte e velocidade', async () => {
  const assetId = 'c65c7a3e-0c75-436d-911c-86526ee99ffb'
  const calls = []
  const result = await transcribeLayers([
    { id: 'silent', type: 'video', assetId, muted: true },
    { id: 'voice', type: 'audio', assetId, timing: { start: 10, offset: 3, duration: 2 }, playbackRate: 2 },
  ], {
    duration: 11,
    readAsset: async id => {
      assert.equal(id, assetId)
      return { hasAudio: true, duration: 30 }
    },
    runner: async (command, args) => {
      calls.push({ command, args })
      return command === 'python3' ? JSON.stringify({ words: [{ word: 'teste', start: .4, end: 2.2 }] }) : ''
    },
  })
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0].args.slice(5, 7), ['-ss', '3'])
  assert.match(calls[0].args[8], new RegExp(`${assetId}\\.media$`))
  assert.deepEqual(calls[0].args.slice(9, 11), ['-t', '2'])
  assert.deepEqual(result.words, [{ id: 'word-1', word: 'teste', start: 10.2, end: 11, confidence: null, layerId: 'voice' }])
})

test('preserva a transcrição no documento ao salvar', () => {
  const spec = parseSpec({ protocol: 'thinkiac.creative-spec', version: '2.0', document: { width: 100, height: 100 }, canvas: {}, layers: [], metadata: { transcript: { text: 'Olá', words: [{ word: 'Olá', start: 0, end: .4 }] } } })
  assert.equal(spec.metadata.transcript.words[0].word, 'Olá')
})
