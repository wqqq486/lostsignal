import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
const port=39823;
const child=spawn(process.execPath,['server.mjs'],{cwd:process.cwd(),env:{...process.env,PORT:String(port),HOST:'127.0.0.1',APP_SECRET:'integration-test-secret-value-at-least-32-char'},stdio:'ignore'});
try {
 const base='http://127.0.0.1:'+port; let res;
 for(let i=0;i<40;i++){try{res=await fetch(base+'/healthz');if(res.ok)break}catch{}await delay(100)}
 assert.equal(res?.status,200,'server starts');
 for(const path of ['/','/style.css','/app.js','/story.js','/assets/lostsignal-key-visual.png','/README.md']) {
   const item=await fetch(base+path);
   assert.equal(item.status,200,path);
   assert.ok(Number(item.headers.get('content-length')||1)>0,path);
   if(path==='/app.js')assert.match(item.headers.get('content-type'),/javascript/);
   if(path==='/README.md')assert.match(item.headers.get('content-type'),/markdown/);
 }
 const config=await(await fetch(base+'/api/config')).json();
 assert.equal(config.liveVoiceEnabled,false);
 const sessionId='test-session-48392';
 const headers={'content-type':'application/json'};
 const post=async(path,body)=>fetch(base+path,{method:'POST',headers,body:JSON.stringify({sessionId,...body})});
 let s=await(await post('/api/session',{})).json();
 assert.equal(s.calls,1); assert.match(s.greeting,/one word/i);
 let turn=await(await post('/api/turn',{text:'Northstar'})).json();
 assert.match(turn.reply,/hang up and call me again/i); assert.equal(turn.phase,'signal_leaked');
 s=await(await post('/api/session',{newCall:true})).json();
 assert.equal(s.calls,2); assert.match(s.greeting,/came back/i);
 turn=await(await post('/api/turn',{text:'What happened before the line went quiet?'})).json();
 assert.match(turn.reply,/gave me the signal/i); assert.equal(turn.trust,1);
 turn=await(await post('/api/turn',{text:'Knock twice on the inside panel'})).json();
 assert.equal(turn.trust,2);
 turn=await(await post('/api/turn',{text:"Don't open the hatch"})).json();
 assert.equal(turn.ending,'safe','negative safety decision wins');
 const sid='test-session-rescue-48393';
 await fetch(base+'/api/session',{method:'POST',headers,body:JSON.stringify({sessionId:sid})});
 await fetch(base+'/api/turn',{method:'POST',headers,body:JSON.stringify({sessionId:sid,text:'Orion'})});
 await fetch(base+'/api/session',{method:'POST',headers,body:JSON.stringify({sessionId:sid,newCall:true})});
 await fetch(base+'/api/turn',{method:'POST',headers,body:JSON.stringify({sessionId:sid,text:'what happened before? '})});
 await fetch(base+'/api/turn',{method:'POST',headers,body:JSON.stringify({sessionId:sid,text:'knock twice'})});
 turn=await(await fetch(base+'/api/turn',{method:'POST',headers,body:JSON.stringify({sessionId:sid,text:'open the rescue hatch'})})).json();
 assert.equal(turn.ending,'rescued');
 console.log(JSON.stringify({status:'PASS',checks:['loopback server starts','all local assets return 200','safe Twilio configuration','signal word persists to callback','memory clue','double-knock clue','do-not-open safe ending','verified-clue rescue ending']},null,2));
} finally {child.kill();}
