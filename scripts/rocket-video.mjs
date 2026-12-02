import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { parseSpec } from '../lib/protocol.js'
import { renderVideo, renderFrame, runMediaTool } from '../lib/video-render.js'
const projects = JSON.parse(await readFile(new URL('../../3d-maker/data/projects.json',import.meta.url)))
const rocket = projects.find(project=>project.id==='7a5377bc-f394-43f2-bb8f-685435197ee3')
if(!rocket) throw new Error('Foguete Aurora não encontrado')
const revision = rocket.versions.find(version=>version.number===3)
const pose = {x:0,y:0,z:0,rx:0,ry:0,rz:0,scale:1}
const frame = (time,y,rz) => ({time,x:.5,y,scale:.5,rotation:0,opacity:1,pose:{...pose,rz},ease:'linear'})
const spec = parseSpec({protocol:'thinkiac.creative-spec',version:'2.1',document:{name:'Foguete Aurora - Ascensao 3D',width:720,height:720,duration:6,fps:24},metadata:{template:'custom'},canvas:{shape:'square',background:{type:'solid',color:'#101b30'}},layers:[
{id:'title',type:'text',value:'AURORA',x:.5,y:.09,scale:.3,fontSize:34,color:'#f5f5f5'},
{id:'subtitle',type:'text',value:'VOO EXPERIMENTAL  /  001',x:.5,y:.15,scale:.2,fontSize:13,color:'#b6c6de'},
{id:'rocket',type:'model3d',value:'Foguete Aurora v3',x:.5,y:.76,scale:.5,opacity:1,model3d:{projectId:rocket.id,revision:3,document:revision.document,pose},timing:{start:0,duration:6},keyframes:[frame(0,.70,0),frame(3,.54,360),frame(6,.38,720)]},
{id:'footer',type:'text',value:'3D MAKER  ×  CREATIVE CANVAS',x:.5,y:.95,scale:.2,fontSize:12,color:'#b6c6de'}]})
const directory = new URL('../../../uploads/creative-canvas/exportados/',import.meta.url)
await mkdir(directory,{recursive:true})
await writeFile(new URL('foguete-aurora-3d.creative.json',directory),JSON.stringify(spec,null,2))
await writeFile(new URL('foguete-aurora-3d-preview.png',directory),await renderFrame(spec,2.2,720))
await writeFile(new URL('foguete-aurora-3d.mp4',directory),await renderVideo(spec,'mp4'))
console.log(await runMediaTool('ffprobe',['-v','error','-show_entries','format=duration,size:stream=codec_name,width,height,r_frame_rate,nb_frames','-of','json',new URL('foguete-aurora-3d.mp4',directory).pathname]))
