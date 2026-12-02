import {textToSpeech} from '../../elevenlabs/index.js';
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const dir='public/creative-canvas/foguete-vertical-v5/';
const story=JSON.parse(await readFile(dir+'story.json'));
story.chapters[0].text='Entre o chão e o espaço, existe um oceano de ar. Quais camadas um foguete precisa atravessar? Vamos seguir essa viagem, da decolagem até a escuridão do espaço.';
const r=await textToSpeech({text:story.chapters[0].text,voiceId:'SAz9YHcvj6GT2YYXdXww',options:{model_id:'eleven_multilingual_v2',voice_settings:{stability:.55,similarity_boost:.75}}});
await writeFile(dir+'voice-0.mp3',Buffer.from(r.audioBase64,'base64'));
let start=0;for(let i=0;i<7;i++){let c=story.chapters[i];c.start=start;c.duration=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',dir+`voice-${i}.mp3`]).toString().trim())+1.1;start+=c.duration;}
story.duration=start;await writeFile(dir+'story.json',JSON.stringify(story,null,2));console.log('New introduction generated; duration',start);
