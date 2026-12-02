import {textToSpeech} from '../../elevenlabs/index.js';
import {writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const dir='public/creative-canvas/foguete-vertical/';
const lines=[
['Até o espaço','Quais camadas um foguete atravessa para chegar ao espaço? Acompanhe esta subida. O foguete fica no centro, enquanto a Terra se afasta e a atmosfera muda ao redor.'],
['Troposfera','Primeiro, a troposfera: a camada onde vivemos. É aqui que se formam as nuvens, as chuvas e as tempestades. Conforme o foguete sobe, o ar fica menos denso.'],
['Estratosfera','Acima, vem a estratosfera. As nuvens ficam para trás, e o azul começa a escurecer. Nesta camada, o ozônio absorve grande parte da radiação ultravioleta do Sol.'],
['Mesosfera','Por volta de cinquenta quilômetros, começa a mesosfera. Muitos meteoros se desintegram nesta região. Repare: o céu escurece aos poucos, sem uma parede separando as camadas.'],
['Termosfera','Depois, a termosfera. Aos cem quilômetros, cruzamos a linha de Kármán, uma fronteira convencional do espaço. Já chegamos ao espaço, mesmo com atmosfera acima de nós. Auroras acontecem nas regiões polares.'],
['Exosfera','Se continuarmos subindo, chegamos à exosfera, a camada mais externa. Aqui, as partículas estão muito afastadas. A atmosfera vai se misturando ao espaço, sem terminar de repente.'],
['Espaço não é órbita','Então, para atingir a linha de Kármán, passamos pela troposfera, estratosfera, mesosfera e entramos na termosfera. E uma curiosidade: chegar ao espaço não basta para ficar em órbita. Também é preciso ganhar velocidade lateral.']
];
const chapters=[];let start=0;
for(let i=0;i<lines.length;i++){
 const [title,text]=lines[i];
 const r=await textToSpeech({text,voiceId:'SAz9YHcvj6GT2YYXdXww',options:{model_id:'eleven_multilingual_v2',voice_settings:{stability:.55,similarity_boost:.75}}});
 await writeFile(dir+`voice-${i}.mp3`,Buffer.from(r.audioBase64,'base64'));
 const duration=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',dir+`voice-${i}.mp3`]).toString().trim())+1.1;
 chapters.push({title,text,start,duration});start+=duration;console.log(i,title,duration);
}
await writeFile(dir+'story.json',JSON.stringify({title:'Quais camadas um foguete atravessa até o espaço?',duration:start,chapters},null,2));
