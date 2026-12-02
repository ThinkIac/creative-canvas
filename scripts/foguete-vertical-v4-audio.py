from pathlib import Path
import wave,math,random,struct,json
p=Path('public/creative-canvas/foguete-vertical-v4');story=json.loads((p/'story.json').read_text());sr=24000;duration=story['duration'];rng=random.Random(42);low=0.;buf=bytearray();starts=[x['start'] for x in story['chapters'][1:6]]
with wave.open(str(p/'sound-design.wav'),'wb') as w:
 w.setnchannels(2);w.setsampwidth(2);w.setframerate(sr)
 for n in range(math.ceil(duration*sr)):
  t=n/sr;fade=min(1,t/2)*max(0,min(1,(duration-t)/2));low=.96*low+.04*rng.uniform(-1,1)
  engine=(low*.32+math.sin(t*math.tau*43)*.012)*(1-.72*t/duration)
  chord=[130.8128,164.8138,195.9977,261.6256] if t<45.65 else [146.8324,174.6141,220,293.6648]
  pad=sum(math.sin(math.tau*f*t+.3*math.sin(t*.2+j))* (1+.1*math.sin(t*.31+j)) for j,f in enumerate(chord))*.012
  swell=sum(math.exp(-((t-s)/.55)**2) for s in starts)*low*.2
  exit=math.exp(-((t-(duration-7))/1.8)**2)*low*.13
  v=(engine+pad+swell+exit)*fade
  left=int(max(-.95,min(.95,v))*32767);right=int(max(-.95,min(.95,v+pad*.1*math.sin(t*.6)))*32767);buf.extend(struct.pack('<hh',left,right))
  if len(buf)>96000:w.writeframes(buf);buf.clear()
 w.writeframes(buf)
(p/'narracao.txt').write_text('\n\n'.join(c['title']+'\n'+c['text'] for c in story['chapters']))
print('Audio design generated:',duration,'seconds')
