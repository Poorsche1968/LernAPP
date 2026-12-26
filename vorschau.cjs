const fs=require('node:fs/promises');
const {createServer}=require('node:http');
const {basename,extname,join}=require('node:path');
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json','.json':'application/json; charset=utf-8'};
function start(port=4173){
 const server=createServer(async (req,res)=>{
  try{
   const url=new URL(req.url,'http://127.0.0.1');
   const name=url.pathname==='/'?'index.html':decodeURIComponent(url.pathname.slice(1));
   const type=types[extname(name)];
   if(!type||name!==basename(name)){res.writeHead(404).end();return;}
   res.setHeader('Content-Type',type);
   res.end(await fs.readFile(join(__dirname,name)));
  }catch{res.writeHead(404).end();}
 });
 return new Promise((resolve,reject)=>{
  server.once('error',reject);
  server.listen(port,'127.0.0.1',()=>resolve(server));
 });
}
if(require.main===module){
 start(Number(process.argv[2]??4173)).then(server=>console.log('Lernzeit: http://127.0.0.1:'+server.address().port+'/')).catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports=start;
