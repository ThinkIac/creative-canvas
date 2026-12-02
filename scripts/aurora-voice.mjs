import {textToSpeech} from '../../elevenlabs/index.js';
import {writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const dir='public/creative-canvas/aurora-cinema/';
const lines=[
['A partida','Tudo começa aqui. Um pequeno mundo azul, cercado por uma fina atmosfera. Hoje, Aurora deixa a Terra para descobrir o que existe além das nuvens.'],
['Troposfera','Ignição. Na troposfera, atravessamos o reino das nuvens e das tempestades. A Terra fica para trás. A viagem está apenas começando.'],
['Estratosfera','Acima das nuvens, o céu muda de cor. É a estratosfera. Aqui, a camada de ozônio absorve parte da radiação ultravioleta do Sol.'],
['Mesosfera','O azul dá lugar à escuridão. Na mesosfera, muitos meteoros se desintegram. Riscos de luz lembram que nossa atmosfera também é um escudo.'],
['Termosfera','Cruzamos cem quilômetros: a linha de Kármán, uma fronteira convencional do espaço. Ainda estamos na termosfera, onde as auroras iluminam as regiões polares.'],
['Exosfera','Mais acima, a exosfera. As partículas ficam cada vez mais distantes. Não existe uma parede no fim da atmosfera: ela se mistura gradualmente ao espaço.'],
['Além do azul','Aurora segue adiante. Chegar ao espaço não significa entrar em órbita: isso também exige velocidade lateral. Atrás de nós, fica a casa que tornou esta viagem possível.']
];
const chapters=[];let start=0;
for(let i=0;i<lines.length;i++){
 const [title,text]=lines[i];
 const r=await textToSpeech({text,voiceId:'SAz9YHcvj6GT2YYXdXww',options:{model_id:'eleven_multilingual_v2',voice_settings:{stability:.55,similarity_boost:.75}}});
 await writeFile(dir+`voice-${i}.mp3`,Buffer.from(r.audioBase64,'base64'));
 const duration=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',dir+`voice-${i}.mp3`]).toString().trim())+1.1;
 chapters.push({title,text,start,duration});start+=duration;console.log(i,title,duration);
}
await writeFile(dir+'story.json',JSON.stringify({title:'Aurora: além do azul',duration:start,chapters},null,2));
