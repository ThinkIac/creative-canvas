import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'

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

export async function transcribeLayers(layers, { runner = run } = {}) {
  const sources = (Array.isArray(layers) ? layers : []).filter(layer => ['audio', 'video'].includes(layer?.type) && typeof layer.src === 'string').map(layer => ({ layer, match: DATA_AUDIO.exec(layer.src) })).filter(item => item.match)
  if (!sources.length) throw new Error('Este projeto não possui áudio importado para analisar')
  const work = await mkdtemp(join(tmpdir(), 'creative-canvas-transcript-'))
  try {
    const all = []
    for (const { layer, match } of sources) {
      const input = join(work, `input-${all.length}.${extension(match[1])}`), wav = join(work, `audio-${all.length}.wav`)
      await writeFile(input, Buffer.from(match[2], 'base64'), { mode: 0o600 })
      await runner('ffmpeg', ['-v', 'error', '-y', '-i', input, '-vn', '-ac', '1', '-ar', '16000', wav], 60000)
      const result = await transcribeAudioFile(wav, { runner })
      const offset = Number(layer.timing?.start || 0)
      all.push(...result.words.map(word => ({ ...word, start: Number((word.start + offset).toFixed(3)), end: Number((word.end + offset).toFixed(3)), layerId: layer.id })))
    }
    return { engine: 'faster-whisper-local', text: all.map(word => word.word).join(' '), words: all.sort((a, b) => a.start - b.start) }
  } catch (error) {
    if (error?.code === 'ENOENT' || /faster-whisper não está disponível/.test(error?.message || '')) throw new Error('O motor local faster-whisper não está disponível neste Runtime.')
    throw error
  } finally { await rm(work, { recursive: true, force: true }) }
}
