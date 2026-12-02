import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { ProjectStore } from '../../3d-maker/lib/store.js'
import { threeDExportModel } from '../../3d-maker/index.js'
import { resolveModelPublication } from '../lib/model-publication.js'
import { storeVerifiedGlb, decodePublishedClip } from '../lib/model-glb.js'
import { parseSpec } from '../lib/protocol.js'
import { renderFrame, renderVideo, runMediaTool } from '../lib/video-render.js'

const root = process.cwd()
const recipe = JSON.parse(await readFile(join(root, 'public/creative-canvas/apollo-descent-recipe.json'), 'utf8'))
const store = new ProjectStore(new URL('../../3d-maker/data/', import.meta.url).pathname)
const projects = store.list()
const findProject = name => projects.find(project => project.name === name)
const eagleProject = findProject(recipe.assets.eagle.name)
const actorProject = findProject(recipe.assets.astronaut.name)
if (!eagleProject || !actorProject) throw new Error('Publicação Apollo da receita indisponível no 3D Maker')

async function publication(project, identity) {
  const revision = project.versions.at(-1).number
  if (project.id !== identity.projectId || revision !== identity.revision) throw new Error(`Identidade/revisão mudou para ${project.name}; atualize a receita após conferir proveniência`)
  const result = await resolveModelPublication({ projectStore: store, exportModel: threeDExportModel, projectId: project.id, sourceId: project.document.id, revision })
  const assetId = await storeVerifiedGlb(result.glbBytes, result.publication)
  result.publication.glbAssetId = assetId
  return { ...result, revision, assetId }
}
const eagle = await publication(eagleProject, recipe.assets.eagle)
const actor = await publication(actorProject, recipe.assets.astronaut)
const clipId = recipe.actor.clip.id
const clip = decodePublishedClip(actor.glbBytes, actor.document, clipId)
if (Math.abs(clip.duration - recipe.actor.clip.duration) > .002) throw new Error('Duração do clipe Apollo diverge da receita')

const out = join(root, 'public/creative-canvas/apollo-multiasset')
await mkdir(out, { recursive: true })
const fps = 5, duration = clip.duration, sampleTimes = [0, duration / 2, duration - 1 / fps]
const frameRecords = []
const specs = []
for (const position of recipe.module.positions) {
  const dx = position.offset[0]
  const actorFrames = recipe.actor.trajectory.map(frame => ({ time: frame.time, x: frame.canvas.x + position.offset[0] * recipe.relationship.canvasUnitsPerModuleUnit, y: frame.canvas.y }))
  const spec = parseSpec({
    protocol: 'thinkiac.creative-spec', version: '2.1',
    document: { name: `Apollo multiasset ${position.id}`, width: 720, height: 720, duration, fps },
    canvas: { background: { type: 'solid', color: '#090d12' } },
    layers: [
      { id: 'eagle', type: 'model3d', value: 'Eagle', model3d: { projectId: eagle.projectId, revision: eagle.revision, document: eagle.document, publication: eagle.publication, pose: recipe.module.pose }, x: .50 + dx * recipe.relationship.canvasUnitsPerModuleUnit, y: .51, scale: .72, opacity: 1, timing: { start: 0, duration } },
      { id: 'a7l', type: 'model3d', value: 'A7L', model3d: { projectId: actor.projectId, revision: actor.revision, document: actor.document, publication: { ...actor.publication, clipId }, pose: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1 } }, keyframes: actorFrames, x: actorFrames[0].x, y: actorFrames[0].y, scale: recipe.actor.canvasScale, opacity: 1, timing: { start: 0, duration } },
    ],
  })
  specs.push({ position: position.id, spec, dx, actorFrames })
  for (const [i, time] of sampleTimes.entries()) {
    const png = await renderFrame(spec, time, 720)
    const name = `${position.id}-${['start','middle','end'][i]}.png`
    await writeFile(join(out, name), png)
    frameRecords.push({ position: position.id, time, filename: name, sha256: createHash('sha256').update(png).digest('hex'), pixels: createHash('sha256').update(await sharp(png).raw().toBuffer()).digest('hex'), actorCanvasTransform: { x: actorFrames[i].x, y: actorFrames[i].y } })
  }
}
const video = await renderVideo(specs[0].spec, 'mp4')
await writeFile(join(out, 'apollo-multiasset.mp4'), video)
const extracted = join(out, 'export-middle.png')
await runMediaTool('ffmpeg', ['-y','-v','error','-ss',String(sampleTimes[1]),'-i',join(out,'apollo-multiasset.mp4'),'-frames:v','1',extracted])
const exportMiddle = await readFile(extracted)
const previewMiddle = await renderFrame(specs[0].spec, sampleTimes[1], 720)
const previewRaw = await sharp(previewMiddle).resize(720,720).ensureAlpha().raw().toBuffer()
const exportRaw = await sharp(exportMiddle).resize(720,720).ensureAlpha().raw().toBuffer()
if (previewRaw.length !== exportRaw.length) throw new Error('Dimensões decodificadas diferem entre preview e exportação')
let absolute = 0
for (let i=0;i<previewRaw.length;i++) absolute += Math.abs(previewRaw[i]-exportRaw[i])
const comparison = { meanAbsoluteChannelDifference: absolute / previewRaw.length, note: 'A comparação inclui a compressão H.264 e eventual seleção do frame mais próximo no timestamp.' }
const hashesDifferByTimeAndPosition = specs.every(item => {
  const rows = frameRecords.filter(row => row.position === item.position)
  return new Set(rows.map(row=>row.pixels)).size === 3
})
assert.equal(hashesDifferByTimeAndPosition, true, 'Os estados renderizados devem diferir entre início, meio e fim')
const moduleFollows = specs[0].actorFrames.every((frame,i) => Math.abs(specs[1].actorFrames[i].x - frame.x - (recipe.module.positions[1].offset[0] - recipe.module.positions[0].offset[0]) * recipe.relationship.canvasUnitsPerModuleUnit) < 1e-12)
assert.equal(moduleFollows, true, 'A trajetória externa precisa acompanhar o deslocamento do Eagle')
const report = {
  recipe: 'public/creative-canvas/apollo-descent-recipe.json',
  publications: [eagle,actor].map(item=>({projectId:item.projectId,sourceId:item.sourceId,revision:item.revision,sourceSha256:item.publication.sourceSha256,assetSha256:item.publication.assetSha256,bytes:item.publication.bytes,glbAssetId:item.assetId})),
  clip: { id:clip.id,duration:clip.duration,channelCount:clip.tracks.length,nodes:clip.tracks.map(track=>track.node),keyTimes:clip.tracks[0].times },
  frames:frameRecords, statesDiffer:hashesDifferByTimeAndPosition,
  moduleTracking:{passed:moduleFollows, positions:recipe.module.positions, relation:recipe.relationship, actorPath:recipe.actor.trajectory, manualCorrections:recipe.actor.manualCorrections},
  previewVsExport:{time:sampleTimes[1],...comparison,exportBytes:video.length,fps},
  limitations:['Camadas são renderizadas como imagens separadas; a relação espacial é uma receita de offsets 2D/pose e não uma hierarquia 3D compartilhada.','O clipe publicado contém morph weights; a trajetória externa é interpolação de pose do Canvas, não o clipe completo.','Sem colisão por malha: contato, penetração e anchor ladder não são validados.','A posição do anchor eagle.ladder continua divergente do centro do ladder-rung-4 no experimento anterior; convenção do exportador não confirmada.']
}
await writeFile(join(out,'report.json'),JSON.stringify(report,null,2))
console.log(JSON.stringify(report,null,2))
