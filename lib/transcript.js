import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { mediaPath, readMedia } from './media.js'
import { audioFadeTiming } from './time.js'

const DATA_AUDIO = /^data:(audio\/(?:mpeg|mp3|wav|ogg|webm|mp4)|video\/(?:mp4|webm|quicktime));base64,([a-z0-9+/=]+)$/i
const LOCAL_TRANSCRIBER = fileURLToPath(new URL('./local-transcribe.py', import.meta.url))

function run(command, args, timeout = 120000) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout)
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000) })
    child.on('error', error => { clearTimeout(timer); reject(error) })
    let stdout = ''
    child.stdout.on('data', chunk => { stdout = (stdout + chunk).slice(-2_000_000) })
    child.on('close', code => { clearTimeout(timer); code === 0 ? resolve(stdout) : reject(new Error(`${command}: ${stderr || 'falhou'}`)) })
  })
}

function extension(mime) { return mime.includes('wav') ? 'wav' : mime.includes('ogg') ? 'ogg' : mime.includes('webm') ? 'webm' : mime.includes('mp4') ? 'mp4' : 'mp3' }
export function wordTimings(payload) {
  const raw = payload?.segments?.flatMap(segment => segment.words || []) || []
  const words = raw.map((word, index) => ({ id: `word-${index + 1}`, word: String(word.word || word.text || '').trim(), start: Number(word.start), end: Number(word.end), confidence: Number.isFinite(Number(word.probability)) ? Number(word.probability) : null })).filter(word => word.word && Number.isFinite(word.start) && Number.isFinite(word.end) && word.end >= word.start)
  if (!words.length) throw new Error('A transcrição não retornou tempos por palavra')
  return words
}

export function localWordTimings(payload) {
  const words = (Array.isArray(payload?.words) ? payload.words : []).map((word, index) => ({
    id: `word-${index + 1}`,
    word: String(word.word || word.text || '').trim(),
    start: Number(word.start),
    end: Number(word.end),
    confidence: Number.isFinite(Number(word.probability)) ? Number(word.probability) : (Number.isFinite(Number(word.confidence)) ? Number(word.confidence) : null),
  })).filter(word => word.word && Number.isFinite(word.start) && Number.isFinite(word.end) && word.end >= word.start)
  if (!words.length) throw new Error('A transcrição local não retornou tempos por palavra')
  return words
}

// Kept separate from layer transcription so another creator can align an audio
// asset immediately after TTS, before it has been placed on a Canvas layer.
export async function transcribeAudioFile(file, { runner = run, language = 'auto' } = {}) {
  try {
    const stdout = await runner('python3', [LOCAL_TRANSCRIBER, file, '--language', language], 600000)
    const result = JSON.parse(String(stdout || ''))
    return { engine: result.engine || 'faster-whisper-local', text: result.text || '', words: localWordTimings(result) }
  } catch (error) {
    if (error?.code === 'ENOENT' || /faster-whisper não está disponível/.test(error?.message || '')) throw new Error('O motor local faster-whisper não está disponível neste Runtime.')
    throw error
  }
}

export async function transcribeLayers(layers, { runner = run, duration, readAsset = readMedia } = {}) {
  const sources = (Array.isArray(layers) ? layers : []).filter(layer =>
    ['audio', 'video'].includes(layer?.type) && !layer.muted && layer.volume !== 0 && (layer.src || layer.assetId))
  if (!sources.length) throw new Error('Este projeto não possui faixas de áudio ou vídeo audíveis para analisar')
  const work = await mkdtemp(join(tmpdir(), 'creative-canvas-transcript-'))
  try {
    const all = []
    for (const [index, layer] of sources.entries()) {
      const match = DATA_AUDIO.exec(layer.src || '')
      const asset = !match && layer.assetId ? await readAsset(layer.assetId) : null
      if ((!asset && !match) || asset?.hasAudio === false) continue
      const { length } = audioFadeTiming(layer, duration > 0 ? duration : Infinity, asset?.duration)
      if (!length) continue
      const input = asset ? mediaPath(layer.assetId) : join(work, `input-${index}.${extension(match[1])}`)
      const wav = join(work, `audio-${index}.wav`)
      const rate = layer.playbackRate || 1
      if (match) await writeFile(input, Buffer.from(match[2], 'base64'), { mode: 0o600 })
      const trim = Number.isFinite(length) ? ['-t', String(length * rate)] : []
      try {
        await runner('ffmpeg', ['-v', 'error', '-y', '-protocol_whitelist', 'file,pipe', '-ss', String(layer.timing?.offset || 0), '-i', input, ...trim, '-map', '0:a:0', '-ac', '1', '-ar', '16000', wav], 60000)
      } catch (error) {
        if (/matches no streams|does not contain any stream/.test(error.message)) continue
        if (error.code === 'ENOENT') throw new Error('FFmpeg não está disponível neste Runtime.')
        throw error
      }
      let result
      try { result = await transcribeAudioFile(wav, { runner }) }
      catch (error) {
        if (/não possui palavras reconhecíveis|não retornou tempos por palavra/.test(error.message)) continue
        throw error
      }
      const start = layer.timing?.start || 0
      for (const word of result.words) {
        const wordStart = Math.max(0, word.start / rate)
        const wordEnd = Math.min(length, word.end / rate)
        if (wordEnd < wordStart || wordStart >= length) continue
        all.push({ ...word, start: Number((start + wordStart).toFixed(3)), end: Number((start + wordEnd).toFixed(3)), layerId: layer.id })
      }
    }
    if (!all.length) throw new Error('Nenhuma palavra reconhecível nas faixas analisadas')
    const words = all.sort((a, b) => a.start - b.start).map((word, index) => ({ ...word, id: `word-${index + 1}` }))
    return { engine: 'faster-whisper-local', text: words.map(word => word.word).join(' '), words }
  } finally { await rm(work, { recursive: true, force: true }) }
}
