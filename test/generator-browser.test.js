import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import puppeteer from 'puppeteer'
import { generateProject, generateScript } from '../../canvas-generator/generator.js'
const require=createRequire(import.meta.url)
const logosRequire=createRequire(path.resolve(path.dirname(require.resolve('logos')), '../../package.json'))
const {SvelteEngine}=logosRequire('./dist/src/modules/views/engine.js')
const express=logosRequire('express')
const root=path.resolve(import.meta.dirname,'..')

test('browser: gerador opcional, erro recuperável, geração única e projeto aberto no editor', {timeout:60000},async()=>{
 const directory=await mkdtemp(path.join(tmpdir(),'canvas-generator-browser-'))
 let browser,server,installed=false,fail=true,created=[]
 try {
  const html=await new SvelteEngine(directory).render(path.join(root,'views/Index.svelte'),'creative-canvas__GeneratorTest',{},path.resolve(root,'..'))
  const app=express();app.use(express.json());app.use('/svelte-cache',express.static(directory))
  app.get('/',(_,res)=>res.type('html').send(html))
  app.get('/creative-canvas/api/projects',(_,res)=>res.json({success:true,projects:created}))
  app.get('/canvas-generator/api/info',(_,res)=>installed?res.json({success:true,id:'canvas-generator',narrationAvailable:false}):res.status(404).json({success:false}))
  app.post('/canvas-generator/api/script',async(req,res)=>res.json({success:true,script:await generateScript(req.body)}))
  app.post('/canvas-generator/api/generate',async(req,res)=>{
   if(fail)return res.json({success:false,error:'Falha temporária de teste'})
   res.json(await generateProject(req.body,{save:async({body})=>{const project={id:'generated-project',name:body.spec.document.name,spec:body.spec,revision:1,updatedAt:new Date().toISOString()};created.push(project);return {success:true,project}}}))
  })
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))})
  browser=await puppeteer.launch({headless:true,args:['--no-sandbox']})
  const page=await browser.newPage();await page.setViewport({width:390,height:844});page.setDefaultTimeout(10000)
  const errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle0'})
  await page.click('.new-project')
  await page.click('.project-choices .primary')
  await page.click('.generator-action')
  await page.waitForSelector('form[aria-label="Canvas Generator"]')
  installed=true;await page.reload({waitUntil:'networkidle0'});await page.click('.new-project')
  await page.click('.project-choices .primary')
  await page.click('.generator-action')
  await page.waitForSelector('form[aria-label="Canvas Generator"]')
  await page.type('input[placeholder="What is the video about?"]','Meu vídeo gerado')
  await page.type('textarea','Uma ideia simples para criar um vídeo com texto editável.')
  await page.click('button.secondary');await page.waitForSelector('[aria-label="Script review"]')
  await page.click('button[type="submit"]');await page.waitForSelector('[role="alert"]')
  assert.match(await page.$eval('[role="alert"]',el=>el.textContent),/Falha temporária/)
  assert.equal(await page.$eval('textarea',el=>el.value),'Uma ideia simples para criar um vídeo com texto editável.')
  fail=false;await page.click('button[type="submit"]');await page.waitForSelector('.editor')
  await page.waitForSelector('.clip')
  assert.equal(created.length,1);assert.equal(created[0].spec.document.duration,30)
  assert.equal(await page.$eval('.project-title input',el=>el.value),'Meu vídeo gerado')
  assert.equal(await page.$eval('.actions select',el=>el.value),'mp4')
  assert.deepEqual(errors,[])
 } finally {await browser?.close();await new Promise(resolve=>server?server.close(resolve):resolve());await rm(directory,{recursive:true,force:true})}
})
