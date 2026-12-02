import { spawn } from 'node:child_process'
import { mkdir, writeFile, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

export const MEDIA_DIRECTORY = join(process.cwd(), 'uploads', 'creative-canvas', 'media')
const ID = /^[a-f0-9-]{36}$/
export function mediaPath(id) {
  if (!ID.test(String(id))) throw new Error('ID de mídia inválido')
  return join(MEDIA_DIRECTORY, `${id}.media`)
}
export function runProcess(command, args, timeout = 120000) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = '', stderr = ''
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout)
    child.stdout.on('data', chunk => { stdout = (stdout + chunk).slice(-1000000) })
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8000) })
    child.on('error', error => { clearTimeout(timer); reject(error) })
    child.on('close', code => { clearTimeout(timer); code === 0 ? resolve(stdout) : reject(new Error(`${command}: ${stderr || 'processo interrompido'}`)) })
  })
}
export async function importMedia({ name, base64 } = {}) {
  if (typeof base64 !== 'string' || base64.length > 48 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new Error('Mídia inválida ou maior que 36 MB')
  const buffer = Buffer.from(base64, 'base64'), id = randomUUID(), path = mediaPath(id), temporary = `${path}.upload`
  await mkdir(MEDIA_DIRECTORY, { recursive: true })
  try {
    await writeFile(temporary, buffer, { mode: 0o600, flag: 'wx' })
    const info = JSON.parse(await runProcess('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-show_streams', '-show_format', '-of', 'json', temporary], 20000))
    const video = info.streams?.find(s => s.codec_type === 'video'), audio = info.streams?.find(s => s.codec_type === 'audio')
    const duration = Number(info.format?.duration)
    const format = String(info.format?.format_name || '')
    if (!/^(mov,mp4,m4a,3gp,3g2,mj2|matroska,webm|mp3|wav|ogg|flac|aac)$/.test(format) || (!video && !audio) || !Number.isFinite(duration) || duration <= 0 || duration > 3600 || (video && (video.width > 4096 || video.height > 4096))) throw new Error('Use MP4, WebM ou áudio de até uma hora e 4096 px')
    const asset = { id, name: String(name || 'Mídia').replace(/[<>\x00-\x1f]/g, '').slice(0, 120), type: video ? 'video' : 'audio', duration, width: video?.width || 0, height: video?.height || 0, hasAudio: !!audio,
      mime: format.includes('mp4') ? (video ? 'video/mp4' : 'audio/mp4') : format === 'matroska,webm' ? 'video/webm' : format === 'mp3' ? 'audio/mpeg' : `audio/${format}` }
    await rename(temporary, path)
    await writeFile(`${path}.json`, JSON.stringify(asset), { mode: 0o600 })
    return asset
  } finally { await rm(temporary, { force: true }) }
}
export async function readMedia(id) { return JSON.parse(await readFile(`${mediaPath(id)}.json`, 'utf8')) }
