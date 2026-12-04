import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, writeFile, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'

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

export async function separateVideoAudio({ assetId, src, name } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'creative-separate-audio-'))
  try {
    let source, mime
    if (src) {
      const match = typeof src === 'string' && src.length <= 48 * 1024 * 1024 + 64
        && /^data:(video\/(?:mp4|webm|quicktime));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(src)
      if (!match) throw new Error('Use a valid MP4, WebM, or MOV source up to 36 MB.')
      mime = match[1].toLowerCase()
      source = join(directory, 'source')
      await writeFile(source, Buffer.from(match[2], 'base64'))
    } else {
      const asset = await readMedia(assetId)
      if (asset.type !== 'video' || asset.hasAudio === false) throw new Error('This video has no audio track.')
      mime = asset.mime
      source = mediaPath(asset.id)
    }
    const format = mime === 'video/webm' ? 'matroska' : 'mov'
    const streams = await runProcess('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file,pipe',
      '-f', format, '-select_streams', 'a:0', '-show_entries', 'stream=index', '-of', 'csv=p=0', source], 20000)
    if (!streams.trim()) throw new Error('This video has no audio track.')
    const output = join(directory, 'audio.mp3')
    await runProcess('ffmpeg', ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe',
      '-f', format, '-i', source, '-map', '0:a:0', '-af', 'aresample=async=1:first_pts=0',
      '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '64k', '-t', '3600', output])
    return await importMedia({ name, base64: (await readFile(output)).toString('base64') })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
