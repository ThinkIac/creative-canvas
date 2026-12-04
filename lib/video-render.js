import { resolveModel3dLayers } from './model3d-render.js'
import { spawn } from 'node:child_process'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { parseSpec } from './protocol.js'
import { renderSvg } from './render.js'
import { mediaPath, readMedia } from './media.js'
import { videoLayerSize } from './video-layout.js'
import { audioFadeTiming, layerAtTime } from './time.js'
import { hasSourceCrop, sourceCropGeometry } from './media-crop.js'
import { resolveCompositionLayers, resolveMotionCanvasFrames } from './composition.js'
import { resolveWebSceneLayers, resolveWebSceneFrames } from './scene-render.js'
import { resolveModel3dSceneLayers } from './model3d-scene-render.js'

function videoFrameLayer(layer, frame, mime, source, document) {
  const cropped = hasSourceCrop(layer.crop)
  const size = cropped
    ? sourceCropGeometry(layer, document.width, document.height, source.width, source.height).referenceSize
    : videoLayerSize(layer, document.width, document.height, source.width, source.height)
  return {
    ...layer,
    type: 'image',
    fit: 'contain',
    // Image layers with explicit dimensions interpret scale .5 as 100%.
    scale: .5,
    width: size.width / document.width,
    height: size.height / document.height,
    ...(cropped ? { crop: { ...layer.crop, sourceWidth: source.width, sourceHeight: source.height } } : {}),
    src: `data:${mime};base64,${frame.toString('base64')}`,
  }
}

let rendering = false
export function runMediaTool(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let output = '', error = ''
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Tempo máximo de renderização excedido')) }, 180000)
    child.stdout.on('data', data => { output = (output + data).slice(-100000) })
    child.stderr.on('data', data => { error = (error + data).slice(-4000) })
    child.on('error', cause => { clearTimeout(timer); reject(cause) })
    child.on('close', code => { clearTimeout(timer); code === 0 ? resolve(output) : reject(new Error(`Falha em ${command}: ${error}`)) })
  })
}

// All media is embedded, written into an isolated directory, and decoded without
// network protocols. No document value is interpreted as a command or file path.
export async function renderVideo(input, format = 'mp4') {
  if (!['mp4', 'webm', 'gif'].includes(format)) throw new Error('Formato de vídeo inválido')
  const spec = parseSpec(input), duration = spec.document.duration
  if (!(duration > 0 && duration <= 120)) throw new Error('Exportação de vídeo aceita duração de 0 a 120 segundos')
  if (rendering) throw new Error('Uma exportação está em andamento. Tente novamente ao concluir.')
  rendering = true
  let directory
  try {
    directory = await mkdtemp(join(tmpdir(), 'creative-render-'))
    const fps = Math.round(spec.document.fps), count = Math.ceil(duration * fps)
    const ratio = Math.min(1, 720 / Math.max(spec.document.width, spec.document.height))
    const width = Math.max(16, Math.round(spec.document.width * ratio / 2) * 2)
    const height = Math.max(16, Math.round(spec.document.height * ratio / 2) * 2)
    const media = new Map(), audio = []
    let totalBytes = 0
    for (const [index, layer] of spec.layers.entries()) {
      if (!['video', 'audio'].includes(layer.type)) continue
      if (layer.assetId && !layer.src) { const asset = await readMedia(layer.assetId); if(asset.type !== layer.type) throw new Error('Tipo de mídia inválido'); layer.src = `data:${asset.mime};base64,${(await readFile(mediaPath(layer.assetId))).toString('base64')}` }
      if (!/^data:(video|audio)\/[a-z0-9+.-]+;base64,/i.test(layer.src)) throw new Error('Mídia incorporada inválida')
      const bytes = Buffer.from(layer.src.split(',')[1], 'base64')
      totalBytes += bytes.length
      if (totalBytes > 96 * 1024 * 1024) throw new Error('Mídias excedem 96 MB por exportação')
      const source = join(directory, `media-${index}`)
      await writeFile(source, bytes)
      const metadata = JSON.parse(await runMediaTool('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-show_streams', '-show_format', '-of', 'json', source]))
      const stream = metadata.streams.find(item => item.codec_type === 'video')
      const length = Math.min(layer.timing?.duration ?? duration, duration - (layer.timing?.start || 0))
      if (length <= 0) continue
      if (layer.type === 'video') {
        if (!stream) throw new Error('O clipe não contém vídeo')
        const pattern = join(directory, `clip-${index}-%06d.jpg`)
        const rate = layer.playbackRate || 1
        await runMediaTool('ffmpeg', ['-v', 'error', '-threads', '1', '-protocol_whitelist', 'file,pipe', '-ss', String(layer.timing?.offset || 0), '-t', String(length * rate), '-i', source, '-an', '-vf', `setpts=(PTS-STARTPTS)/${rate},fps=${fps},scale=${width}:${height}:force_original_aspect_ratio=decrease`, '-threads', '1', '-q:v', '3', pattern])
        media.set(layer.id, { index, last: null })
      }
      const audioStream = metadata.streams.find(item => item.codec_type === 'audio')
      if (!layer.muted && layer.volume > 0 && audioStream) {
        const sourceDuration = Number(audioStream.duration ?? metadata.format?.duration)
        audio.push({ source, layer, length, sourceDuration })
      }
    }
    const compositionFrames = await resolveMotionCanvasFrames(spec.layers, spec.document.width, spec.document.height, duration, Array.from({ length: count }, (_, frame) => frame / fps))
    const sceneFrames = await resolveWebSceneFrames(spec.layers, spec.document.width, spec.document.height, duration, Array.from({ length: count }, (_, frame) => frame / fps))
    for (let frame = 0; frame < count; frame++) {
      const time = frame / fps, layers = []
      for (const original of spec.layers) {
        const layer = layerAtTime(original, time, duration)
        if (!layer.visible || layer.type === 'audio') continue
        if (layer.type === 'video') {
          const entry = media.get(layer.id)
          if (!entry) continue
          const index = Math.floor((time - (layer.timing?.start || 0)) * fps + .00001) + 1
          try { entry.last = await readFile(join(directory, `clip-${entry.index}-${String(index).padStart(6, '0')}.jpg`)) } catch (error) { if (error.code !== 'ENOENT') throw error }
          if (!entry.last) continue
          entry.dimensions ??= await sharp(entry.last).metadata()
          Object.assign(layer, videoFrameLayer(layer, entry.last, 'image/jpeg', entry.dimensions, spec.document))
        }
        if (layer.type === 'composition') {
          const resolved = compositionFrames[frame].get(layer.id)
          if (resolved) Object.assign(layer, resolved)
        }
        if (layer.type === 'scene') {
          const resolved = sceneFrames[frame].find(item => item?.id === layer.id)
          if (!resolved) continue
          Object.assign(layer, {type:resolved.type,src:resolved.src,width:resolved.width,height:resolved.height})
        }
        if (layer.type === 'model3d-scene') {
          const resolved = (await resolveModel3dSceneLayers({ ...spec, layers: [layer] }, time))[0]
          if (!resolved || resolved.type === 'model3d-scene') continue
          Object.assign(layer, resolved)
        }
        layers.push(layer)
      }
      const resolved3d = await resolveModel3dLayers({ ...spec, layers }, time, { evaluated: true })
      const frameSpec = { ...spec, layers: resolved3d }
      await sharp(Buffer.from(renderSvg(frameSpec, 0, { resolvedLayers: true, zoomTime: time }))).resize(width, height).png().toFile(join(directory, `frame-${String(frame).padStart(6, '0')}.png`))
    }
    const target = join(directory, `output.${format}`)
    const args = ['-v', 'error', '-threads', '1', '-framerate', String(fps), '-i', join(directory, 'frame-%06d.png')]
    if (format !== 'gif') for (const item of audio) args.push('-i', item.source)
    if (format !== 'gif' && audio.length) {
      const filters = audio.map(({ layer, length, sourceDuration }, index) => {
        let rate = layer.playbackRate || 1
        const tempo = []
        while (rate > 2) { tempo.push('atempo=2'); rate /= 2 }
        while (rate < .5) { tempo.push('atempo=0.5'); rate *= 2 }
        if (rate !== 1) tempo.push(`atempo=${rate}`)
        const fade = audioFadeTiming(layer, duration, sourceDuration)
        const chain = [
          `atrim=start=${layer.timing?.offset || 0}:duration=${length * (layer.playbackRate || 1)}`,
          'asetpts=PTS-STARTPTS',
          ...tempo,
          `volume=${layer.volume}`,
        ]
        if (fade.fadeIn >= .000001) chain.push(`afade=t=in:d=${fade.fadeIn.toFixed(6)}`)
        if (fade.fadeOut >= .000001) chain.push(`afade=t=out:st=${(fade.length - fade.fadeOut).toFixed(6)}:d=${fade.fadeOut.toFixed(6)}`)
        // The leading silence is already in the samples. Rebuild timestamps
        // after adelay so delayed clips reach the mixer in sample order.
        chain.push(`adelay=${Math.round((layer.timing?.start || 0) * 1000)}:all=1`, 'asetpts=N/SR/TB')
        return `[${index + 1}:a]${chain.join(',')}[a${index}]`
      })
      filters.push(`${audio.map((_, index) => `[a${index}]`).join('')}amix=inputs=${audio.length}:normalize=0,apad[audio]`)
      args.push('-filter_complex_threads', '1', '-filter_complex', filters.join(';'), '-map', '0:v', '-map', '[audio]')
    }
    if (format === 'mp4') args.push('-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart')
    if (format === 'webm') args.push('-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus')
    args.push('-threads', '1', '-t', String(duration), target)
    await runMediaTool('ffmpeg', args)
    return await readFile(target)
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true })
    rendering = false
  }
}

export async function renderFrame(input, time = 0, size = 1080) {
  const spec = parseSpec(input)
  time = Math.max(0, Math.min(Number(time) || 0, Math.max(0, spec.document.duration - 1 / spec.document.fps)))
  const directory = await mkdtemp(join(tmpdir(), 'creative-frame-'))
  try {
    const layers = []
    for (const original of spec.layers) {
      const layer = layerAtTime(original, time, spec.document.duration)
      if (!layer.visible || layer.type === 'audio') continue
      if (layer.type === 'video') {
        let source
        if (layer.assetId && !layer.src) { await readMedia(layer.assetId); source = mediaPath(layer.assetId) }
        else { source = join(directory, 'source'); await writeFile(source, Buffer.from(layer.src.split(',')[1], 'base64')) }
        const target = join(directory, 'frame.png')
        await runMediaTool('ffmpeg', ['-y','-v','error','-threads','1','-protocol_whitelist','file,pipe','-ss',String(layer.mediaTime),'-i',source,'-frames:v','1','-threads','1',target])
        const frame = await readFile(target)
        Object.assign(layer, videoFrameLayer(layer, frame, 'image/png', await sharp(frame).metadata(), spec.document))
      }
      layers.push(layer)
    }
    const width = Math.round(Math.max(16, Math.min(2048, Number(size) || 1080)))
    const webResolved = await resolveWebSceneLayers({ ...spec, layers: await resolveCompositionLayers({ ...spec, layers }, time) }, time)
    const shared3d = await resolveModel3dSceneLayers({ ...spec, layers: webResolved }, time)
    const resolved = await resolveModel3dLayers({ ...spec, layers: shared3d }, time, { evaluated: true })
    return await sharp(Buffer.from(renderSvg({...spec, layers: resolved}, 0, { resolvedLayers: true, zoomTime: time }))).resize({width}).png().toBuffer()
  } finally { await rm(directory, {recursive:true, force:true}) }
}
