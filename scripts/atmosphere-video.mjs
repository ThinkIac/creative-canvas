import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { parseSpec } from '../lib/protocol.js'
import { renderVideo, renderFrame, runMediaTool } from '../lib/video-render.js'
const original=JSON.parse(await readFile(new URL('../../../public/creative-canvas/foguete-aurora-3d-20261128.creative.json',import.meta.url)))
const model=original.layers.find(l=>l.type==='model3d').model3d
const directory=new URL('../../../public/creative-canvas/',import.meta.url)
await mkdir(directory,{recursive:true})
const name='foguete-camadas-atmosfera-20261128'
const chapters=[
 ['01 / TROPOSFERA','0 a cerca de 12 km','Nuvens, chuva e a maior parte do ar.','#193c60','spin'],
 ['02 / ESTRATOSFERA','Cerca de 12 a 50 km','A camada de ozônio absorve radiação UV.','#172e50','swing'],
 ['03 / MESOSFERA','50 a 85 km','Muitos meteoros se desintegram aqui.','#16213d','spin'],
 ['04 / LINHA DE KÁRMÁN','100 km de altitude','Fronteira convencional do espaço.\nAinda estamos na termosfera.','#111c32','float'],
 ['05 / TERMOSFERA','85 a cerca de 600 km','Auroras e órbitas baixas.\nChegar ao espaço não é entrar em órbita.','#11182b','orbit'],
 ['06 / EXOSFERA','Acima de cerca de 600 km','O gás fica cada vez mais rarefeito.\nA transição para o espaço é gradual.','#111421','spin'],
 ['DA TERRA AO ESPAÇO','Uma viagem pelas cinco camadas','Limites aproximados e variáveis.\nAnimação ilustrativa, sem escala de voo.','#111827','spin']
]
const layers=[]
const text=(id,value,y,fontSize,color,timing)=>({id,type:'text',value,x:.5,y,fontSize,textWidth:.9,color,weight:500,timing,animation:{enter:'fade',exit:'fade',duration:.3}})
for(const [i,[title,altitude,description,color,motion]] of chapters.entries()){
 const timing={start:i*5,duration:5}
 layers.push({id:'bg'+i,type:'shape',shape:'square',x:.5,y:.5,scale:1,color,timing})
 // Small star field and the curvature of Earth provide a shared spatial reference.
 for(let j=0;j<5;j++)layers.push({id:'star'+i+'-'+j,type:'shape',shape:'circle',x:.12+j*.18,y:.32+(j%3)*.12,scale:.004,color:'#b9d6f2',opacity:.55,timing})
 layers.push({id:'earth'+i,type:'shape',shape:'circle',x:.5,y:1,scale:.95,color:i<2?'#315d79':'#203d5c',timing})
 layers.push(text('title'+i,title,.08,28,'#f5f5f5',timing),text('alt'+i,altitude,.15,20,'#acd6f5',timing),text('desc'+i,description,.79,21,'#f5f5f5',timing))
 const pose={...model.pose,rx:0,ry:0,rz:0}
 const frame=(time,y,rz)=>({time,x:.5,y,scale:.46,opacity:1,rotation:0,pose:{...pose,rz},ease:'inOutSine'})
 layers.push({id:'rocket'+i,type:'model3d',value:'Aurora',x:.5,y:.52,scale:.46,timing,model3d:{...model,pose,motion:{type:motion,axis:'z',period:5,intensity:.6}},keyframes:[frame(0,.60,0),frame(5,.43,180)]})
}
layers.push(text('footer','3D MAKER × CREATIVE CANVAS  /  FONTES: NASA · NOAA',.95,11,'#bed0df',{start:0,duration:35}))
const spec=parseSpec({protocol:'thinkiac.creative-spec',version:'2.1',document:{name:'Aurora: da Terra ao espaço',width:720,height:720,duration:35,fps:20},canvas:{shape:'square',background:{type:'solid',color:'#111827'}},metadata:{template:'custom'},layers})
await writeFile(new URL(name+'.creative.json',directory),JSON.stringify(spec,null,2))
await writeFile(new URL(name+'.preview.png',directory),await renderFrame(spec,2,720))
console.log('Projeto e prévia salvos. Renderizando 700 frames.')
await writeFile(new URL(name+'.mp4',directory),await renderVideo(spec,'mp4'))
console.log(await runMediaTool('ffprobe',['-v','error','-show_entries','format=duration,size:stream=codec_name,width,height,r_frame_rate,nb_frames','-of','json',new URL(name+'.mp4',directory).pathname]))
