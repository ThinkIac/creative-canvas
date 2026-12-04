import { lookup } from 'node:dns/promises'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIP } from 'node:net'

// User-authored documents can import public assets, but must not be able to
// reach the host, local services or cloud metadata through the renderer.
const blocked = new BlockList()
for (const [network, prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]]) blocked.addSubnet(network,prefix,'ipv4')
for (const [network, prefix] of [['::',96],['64:ff9b::',96],['100::',64],['2001:db8::',32],['fc00::',7],['fe80::',10],['ff00::',8]]) blocked.addSubnet(network,prefix,'ipv6')
const mapped = new BlockList()
mapped.addSubnet('::ffff:0:0',96,'ipv6')
export function publicAddress(address) { const family=isIP(address);return !!family && !(family===6 && mapped.check(address,'ipv6')) && !blocked.check(address, family===4?'ipv4':'ipv6') }

export async function fetchHtmlResource(value, redirects=0) {
  const url=new URL(value)
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||redirects>3)throw new Error('Invalid external resource URL')
  const hostname=url.hostname.replace(/^\[|\]$/g,'')
  const addresses=isIP(hostname)?[{address:hostname,family:isIP(hostname)}]:await lookup(hostname,{all:true,verbatim:true})
  if(!addresses.length||addresses.some(item=>!publicAddress(item.address)))throw new Error('External resource address is not public')
  const address=addresses[0]
  return new Promise((resolve,reject)=>{
    const request=(url.protocol==='https:'?httpsRequest:httpRequest)(url,{method:'GET',family:address.family,lookup:(_name,options,callback)=>options?.all?callback(null,[address]):callback(null,address.address,address.family),headers:{'user-agent':'CreativeCanvas/1.0','accept':'*/*'}},response=>{
      const status=response.statusCode||0
      if(status>=300&&status<400&&response.headers.location){response.resume();fetchHtmlResource(new URL(response.headers.location,url).href,redirects+1).then(resolve,reject);return}
      if(status<200||status>=300){response.resume();reject(new Error(`External resource returned ${status}`));return}
      let size=0;const chunks=[]
      response.on('data',chunk=>{size+=chunk.length;if(size>6*1024*1024){request.destroy(new Error('External resource exceeds 6 MB'));return}chunks.push(chunk)})
      response.on('error',reject)
      response.on('end',()=>resolve({body:Buffer.concat(chunks),contentType:String(response.headers['content-type']||'application/octet-stream').slice(0,200)}))
    })
    request.setTimeout(10000,()=>request.destroy(new Error('External resource timed out')))
    request.on('error',reject);request.end()
  })
}
