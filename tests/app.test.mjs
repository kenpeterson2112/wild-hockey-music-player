// Regression tests for index.html: runs the real app script in a Node VM with a
// fake DOM. Run with: node tests/app.test.mjs   (exits non-zero on any failure)
import vm from 'node:vm'; import fs from 'node:fs';
const INDEX=new URL('../index.html', import.meta.url);
const code=[...fs.readFileSync(INDEX,'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n');

function makeEnv(seed={}) {
  const store=new Map(Object.entries({spotify_access_token:'tok',spotify_token_expiry:String(Date.now()+3600000),...seed}));
  const localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
  function mk(){const e={style:{},value:'',checked:false,children:[],textContent:'',className:'',title:'',onclick:null,
    classList:{add(){},remove(){},toggle(){},contains(){return false}},
    appendChild(c){this.children.push(c);return c},get childNodes(){return this.children},
    querySelector:()=>null,set innerHTML(v){this.children=[]},get innerHTML(){return ''}};return e;}
  const els={}; const gid=id=>els[id]||(els[id]=mk());
  const document={getElementById:gid,createElement:()=>mk(),createTextNode:t=>({textContent:t}),addEventListener(){},body:{appendChild(){},removeChild(){}}};
  const win={location:{origin:'x',pathname:'/'},history:{replaceState(){}},localStorage,addEventListener(){},crypto:{getRandomValues:a=>a,subtle:{digest:async()=>new ArrayBuffer(32)}}};
  const sb={window:win,document,localStorage,fetch:()=>Promise.resolve({ok:true,status:204,json:async()=>({})}),alert:m=>{sb.__alert=m},console:{log:console.log,error(){}},setInterval:()=>0,setTimeout:(f)=>{f&&f();return 0},clearTimeout(){},clearInterval(){},crypto:win.crypto,btoa:s=>Buffer.from(s,'binary').toString('base64'),TextEncoder,URL,URLSearchParams,encodeURIComponent,Blob:class{}};
  sb.globalThis=sb; vm.createContext(sb); vm.runInContext(code,sb); sb.accessToken='tok';
  // A device that has added every pack sees the whole built-in list (the old default),
  // unless the test brings its own song data.
  if (!('custom_songs' in seed) && !('custom_tracks' in seed) && !seed.__empty) vm.runInContext('addEveryPack()',sb);
  return {sb,store,gid,run:e=>vm.runInContext(e,sb)};
}
const chipTxt=b=>b.children.map(x=>x.textContent).join('');
let ok=0, bad=0; const check=(label,cond,extra='')=>{ (cond?ok++:bad++); console.log((cond?'PASS ':'FAIL ')+label+(extra?'  -> '+extra:'')); };

// ================= 1. repo songs and tags (expectations come from allPackSongs() itself,
// so adding songs or tags never breaks these checks)
{ const {sb,run}=makeEnv();
  const repo=run('allPackSongs()');
  const songs=sb.buildSongList();
  const N=repo.length;
  const counts=new Map(); repo.forEach(s=>(s.tags||[]).forEach(t=>counts.set(t,(counts.get(t)||0)+1)));
  const LAST=['Goal For','Power Play']; // pinned to the far right of the chips
  const byCount=[...counts.keys()].sort((a,b)=>(LAST.indexOf(a)-LAST.indexOf(b))||(counts.get(b)-counts.get(a))||a.localeCompare(b));
  const tagged=songs.filter(s=>s.tags.size>0);
  check('every repo song loads', songs.length===N, songs.length+' of '+N);
  check('tagged + untagged add up', tagged.length===repo.filter(s=>(s.tags||[]).length).length);
  check('list is alphabetical', songs.every((s,i)=>i===0||songs[i-1].name.localeCompare(s.name,undefined,{sensitivity:'base',numeric:true})<=0));

  run("openTrackSelector('Choose: Whistle 1')");
  const chips=run("document.getElementById('tag-chips').children").map(chipTxt);
  const LBL1=run('TAG_LABEL'); const shown=t=>LBL1[t.toLowerCase()]||t;
  check('chips: no All chip, no X yet, tags by song count, Goal For + Power Play last', chips.join(' | ')===byCount.map(t=>shown(t)+counts.get(t)).join(' | '), chips.join(' | '));
  check('no Between Whistles chip', !chips.some(c=>/whistle/i.test(c)));
  const rows=()=>run("document.getElementById('track-list').children.filter(r=>r.className!=='list-divider').length");
  const hasX=()=>!run("document.getElementById('chip-clear-btn').className").includes('off');
  const tap=(label)=>run("document.getElementById('tag-chips').children").find(b=>b.className.includes('chip') && !b.className.includes('chip-clear') && chipTxt(b)===shown(label)+counts.get(label)).onclick();
  const anyOf=ts=>repo.filter(s=>(s.tags||[]).some(t=>ts.includes(t))).length;
  check('everything shown by default', rows()===N);
  if (byCount.length) {
    const [t1,t2]=byCount;
    tap(t1); check('first chip = single filter + X shows on the right', rows()===counts.get(t1) && hasX(), rows());
    if (byCount.length>2) { // with exactly 2 tags, picking both = every tag = everything (checked below)
      tap(t2); check('second chip adds (any of)', rows()===anyOf([t1,t2]), rows());
      tap(t1); check('deselect one keeps the other', rows()===counts.get(t2));
      tap(t2);
    } else tap(t1);
    check('last chip off = everything, X gone', rows()===N && !hasX());
    if (byCount.length>1) {
      byCount.slice(0,-1).forEach(tap); check('all but one tag still filtering', rows()===anyOf(byCount.slice(0,-1)) && hasX(), rows());
      tap(byCount[byCount.length-1]); check('every tag selected = everything, X gone', rows()===N && !hasX());
    }
    tap(t1); run("document.getElementById('chip-clear-btn').onclick()"); check('X clears selection', rows()===N && !hasX());
  }
}

// ================= 2. old on-phone data converts once
{ const old={whistles:[{uri:'spotify:track:W1AAAAAAAAAAAAAAAAAA11',name:'Old Whistle'}],
              goalFor:[{uri:'spotify:track:G1AAAAAAAAAAAAAAAAAA11',name:'Old Goal',startSec:20}],
              penaltyFor:[{uri:'spotify:track:G1AAAAAAAAAAAAAAAAAA11',name:'Old Goal',startSec:20}],   // same song in two categories
              pregame:[{uri:'spotify:track:P1AAAAAAAAAAAAAAAAAA11',name:'Old Pregame'}],
              foo:[{uri:'spotify:track:F1AAAAAAAAAAAAAAAAAA11',name:'Junk Category'}]};
  const {sb,store,run}=makeEnv({custom_tracks:JSON.stringify(old)});
  const cs=JSON.parse(store.get('custom_songs'));
  check('old per-category data converts to a flat list', Array.isArray(cs) && cs.length===3, cs.map(s=>s.name).join(', '));
  const goal=cs.find(s=>s.name==='Old Goal');
  check('same song in two old categories is one song with both tags', goal && goal.tags.join(',')==='Goal For,Power Play' && goal.startSec===20, JSON.stringify(goal&&goal.tags));
  check('old Between Whistles songs become untagged', !cs.find(s=>s.name==='Old Whistle').tags);
  check('old Pregame songs keep a Pregame tag', cs.find(s=>s.name==='Old Pregame').tags[0]==='Pregame');
  check('unknown old category keys are ignored', !cs.some(s=>s.name==='Junk Category'));
  check('old custom_tracks entry left untouched', store.get('custom_tracks')===JSON.stringify(old));
  check('count shown is the flat length', run('customTrackCount()')===3);
  // second load does not re-migrate over later changes
  run("customSongs=[]; saveCustomSongs()");
  const again=makeEnv({custom_tracks:JSON.stringify(old),custom_songs:'[]'});
  check('once migrated, an emptied list is not re-filled from the old data', again.run('customSongs.length')===0);
}

// ================= 3. Song Manager: search, add, edit, delete
{ const {sb,store,gid,run}=makeEnv({custom_songs:JSON.stringify([{uri:'spotify:track:HAVEAAAAAAAAAAAAAAAAA1',name:'Have It',startSec:30,tags:['Goal For']}])});
  run('openSongManager()');
  check('manager lists my songs', gid('song-manager-modal').style.display==='flex' && gid('sm-list').children.length===1 && gid('sm-count').textContent==='My songs (1)');
  // search with a fake Spotify response
  const items=[{uri:'spotify:track:NEWAAAAAAAAAAAAAAAAAA1',name:'Brand New',artists:[{name:'Band A'},{name:'Band B'}]},
               {uri:'spotify:track:HAVEAAAAAAAAAAAAAAAAA1',name:'Have It',artists:[{name:'X'}]}];
  let lastUrl=''; sb.fetch=(u)=>{lastUrl=u; return Promise.resolve({ok:true,status:200,json:async()=>(/\/tracks\//.test(u)?items[0]:{tracks:{items}})});};
  vm.runInContext('fetch=globalThis.fetch',sb);
  gid('sm-search-input').value='brand new';
  await run('runSongSearch()');
  check('search calls Spotify search', /\/v1\/search\?type=track&limit=10&q=brand%20new/.test(lastUrl), lastUrl);
  const res=gid('sm-results').children;
  check('results show add vs already in list', res.length===2 && res[0].children[1].textContent==='+ Add' && res[1].children[1].textContent==='In list ›');
  gid('sm-search-input').value='https://open.spotify.com/track/NEWAAAAAAAAAAAAAAAAAA1?si=zz';
  await run('runSongSearch()');
  check('a pasted link looks the track up directly', /\/v1\/tracks\/NEWAAAAAAAAAAAAAAAAAA1$/.test(lastUrl) && gid('sm-results').children.length===1, lastUrl);
  gid('sm-results').children[0].onclick();
  let cs=JSON.parse(store.get('custom_songs'));
  check('tapping a result adds it with its artist', cs.length===2 && cs[1].name==='Brand New' && cs[1].artist==='Band A, Band B' && !cs[1].tags);
  check('...and opens the editor on it', gid('song-editor-modal').style.display==='flex' && gid('ed-name').value==='Brand New' && gid('ed-start').value==='0:00');
  // edit: start time nudges, tags, name
  gid('ed-start').value='1:05'; run('nudgeStart(0.5)'); run('nudgeStart(-5)');
  check('nudge buttons move the start time', gid('ed-start').value==='1:00.5', gid('ed-start').value);
  run('nudgeStart(-100)'); check('start time never goes below zero', gid('ed-start').value==='0:00');
  gid('ed-start').value='1:00.5';
  gid('ed-tag-chips').children.find(b=>b.textContent==='Goal For').onclick();
  gid('ed-tag-chips').children.find(b=>b.textContent==='Power Play').onclick();
  gid('ed-newtag').value='Hype, goal for'; gid('ed-name').value='Brand New (Edit)';
  let played=null; sb.playTrack=(u,n,ms)=>{played=[u,n,ms]}; vm.runInContext('playTrack=globalThis.playTrack',sb);
  run('previewEdit()');
  check('preview plays from the edited start time', played && played[0]==='spotify:track:NEWAAAAAAAAAAAAAAAAAA1' && played[2]===60500, JSON.stringify(played));
  run('saveSongEdit()');
  cs=JSON.parse(store.get('custom_songs'));
  check('save keeps name, start time and combined tags', cs[1].name==='Brand New (Edit)' && cs[1].startSec===60.5 && cs[1].tags.join(',')==='Goal For,Power Play,Hype', JSON.stringify(cs[1]));
  check('editor closes and the list updates', gid('song-editor-modal').style.display==='none' && gid('sm-list').children.length===2);
  // clearing start time and tags
  run("openSongEditor('spotify:track:HAVEAAAAAAAAAAAAAAAAA1')");
  check('editor shows saved start time', gid('ed-start').value==='0:30');
  gid('ed-start').value=''; gid('ed-tag-chips').children.find(b=>b.textContent==='Goal For').onclick(); run('saveSongEdit()');
  cs=JSON.parse(store.get('custom_songs'));
  check('blank start and no tags = start at the top, between whistles', !('startSec' in cs[0]) && !cs[0].tags, JSON.stringify(cs[0]));
  run("openSongEditor('spotify:track:HAVEAAAAAAAAAAAAAAAAA1')"); gid('ed-name').value='  '; run('saveSongEdit()');
  check('blank name refused', /name/.test(gid('ed-status').textContent) && gid('song-editor-modal').style.display==='flex');
  // delete needs two taps
  run('deleteEditedSong()');
  check('first delete tap only arms', JSON.parse(store.get('custom_songs')).length===2 && /again/.test(gid('ed-delete-btn').textContent));
  run('deleteEditedSong()');
  check('second tap deletes', JSON.parse(store.get('custom_songs')).length===1 && gid('song-editor-modal').style.display==='none');
  // filter
  gid('sm-filter').value='band b'; run('renderManagerList()');
  check('filter matches artist', gid('sm-list').children.length===1);
  gid('sm-filter').value='zzz'; run('renderManagerList()');
  check('filter with no match says so', gid('sm-list').children.length===0);
  check('fmtStart formats tenths', run("[fmtStart(92.5),fmtStart(8),fmtStart(0),fmtStart(600)].join(' ')")==='1:32.5 0:08 0:00 10:00');
  check('old Add a song entry opens the Song Manager', (run('closeSongManager(); openAddSong()'), gid('song-manager-modal').style.display==='flex'));
}

// ================= 4. export / import
{ const {sb,store,gid,run}=makeEnv({custom_songs:JSON.stringify([{uri:'spotify:track:EXPAAAAAAAAAAAAAAAAAA1',name:'Exp',tags:['Goal For']}])});
  const exp=JSON.parse(run('buildExportJson()'));
  check('export is the flat v2 format', exp.version===2 && exp.type==='custom-songs' && exp.customSongs.length===1 && exp.customSongs[0].tags[0]==='Goal For');

  const imp=(obj)=>run(`sanitizeImported(${JSON.stringify(obj)})`);
  check('imports a v2 file', imp(exp).count===1);
  check('imports a bare list', imp(exp.customSongs).count===1);
  const v1={app:'x',type:'custom-songs',version:1,customTracks:{whistles:[{uri:'spotify:track:V1AAAAAAAAAAAAAAAAAA11',name:'V1 Whistle'}],goalAgainst:[{uri:'spotify:track:V1BBBBBBBBBBBBBBBBBB22',name:'V1 Against',startSec:9}],bogus:[{uri:'spotify:track:V1CCCCCCCCCCCCCCCCCC33',name:'Nope'}]}};
  const r1=imp(v1);
  check('imports an OLD per-category file', r1.count===2 && r1.clean.find(s=>s.name==='V1 Against').tags[0]==='Goal Against' && !r1.clean.find(s=>s.name==='V1 Whistle').tags, JSON.stringify(r1.clean.map(s=>[s.name,s.tags])));
  check('bare old-style dict also works', imp({goalFor:[{uri:'spotify:track:V1DDDDDDDDDDDDDDDDDD44',name:'Bare'}]}).count===1);
  check('junk is rejected', imp({hello:'world'}).count===0 && imp([1,'x',{name:'no uri'}]).count===0 && imp(null).count===0);
  check('duplicates inside a file merge their tags', imp([{uri:'spotify:track:DUPAAAAAAAAAAAAAAAAAA1',name:'D',tags:['Goal For']},{uri:'spotify:track:DUPAAAAAAAAAAAAAAAAAA1',name:'D',tags:['Power Play']}]).clean[0].tags.join(',')==='Goal For,Power Play');

  // add vs replace via the real handlers
  const load=(obj)=>{ sb.FileReader=class{readAsText(){this.onload({target:{result:JSON.stringify(obj)}});}}; vm.runInContext('FileReader=globalThis.FileReader',sb); gid('import-file-input').files=[{name:'f.json'}]; run('handleImportFileSelect()'); };
  load([{uri:'spotify:track:EXPAAAAAAAAAAAAAAAAAA1',name:'Exp'},{uri:'spotify:track:ADDAAAAAAAAAAAAAAAAAA1',name:'Added'}]);
  run("applyImport('add')");
  check('Add skips the duplicate and appends the new song', gid('import-status').textContent.includes('Added 1 song, skipped 1 duplicate') && run('customSongs.length')===2, gid('import-status').textContent);
  load(v1); run("applyImport('replace')");
  check('Replace swaps the whole list', run('customSongs.length')===2 && /Replaced/.test(gid('import-status').textContent));
  check('everything persisted as the flat list', JSON.parse(store.get('custom_songs')).length===2);

  // reset
  sb.setTimeout=()=>0; run('resetOnDeviceSongs()'); run('resetOnDeviceSongs()');
  check('reset clears the on-device songs', run('customSongs.length')===0 && store.get('custom_songs')==='[]');
}

// ================= 5. queue unaffected
{ const {sb,store,gid,run}=makeEnv();
  run("assignSlot('gf',{uri:'spotify:track:57bgtoPSgt236HzfBOd8kj',name:'Thunderstruck',startSec:158})");
  check('queue slots keep working', JSON.parse(store.get('queue_slots')).gf.name==='Thunderstruck');
  check('tiles use the new spellings', run('QUEUE_SLOTS.map(s=>s.label).join(",")')==='Whistle 1,Whistle 2,Whistle 3,Whistle 4,Goal For,Goal Against,Power Play,Penalty Kill');
  run("editSlot('pp')");
  check('a tile opens the picker with its title', gid('track-modal-title').textContent==='Choose: Power Play');
  run("closeTrackSelector()"); run("editSlot('w2')"); // whistle tile: full list, so the queued group is visible
  const names=run("document.getElementById('track-list').children.filter(r=>r.className!=='list-divider').map(r=>r.children[0].children[0].textContent)");
  check('queued song is in the queued group, the rest still listed', run("document.getElementById('track-list').children.some(r=>r.className==='list-divider')") && names.length===run('allPackSongs().length'));
}
// ================= start times to the tenth of a second
{ const {run}=makeEnv();
  const cases=[['1:32',92],['1:32.5',92.5],['92.5',92.5],['0:08.25',8.3],['1:2.5',62.5],['',0],['abc',0],['-3',0]];
  const got=cases.map(([v])=>run(`parseStartTime(${JSON.stringify(v)})`));
  check('parseStartTime accepts tenths (m:ss.s and plain seconds)', cases.every(([,want],i)=>got[i]===want), JSON.stringify(got));
}
// ================= situation tiles open pre-filtered to their tag
{ const {gid,run}=makeEnv();
  const rows=()=>run("document.getElementById('track-list').children.filter(r=>r.className!=='list-divider').length");
  const n=tg=>run(`allPackSongs().filter(s=>(s.tags||[]).includes('${tg}')).length`);
  run("editSlot('w1')"); check('whistle tile opens the full list', rows()===run('allPackSongs().length') && run('pickerTags.size')===0);
  run("closeTrackSelector()");
  for (const [id,tg] of [['gf','Goal For'],['ga','Goal Against'],['pp','Power Play'],['pk','Penalty Kill']]) {
    run(`editSlot('${id}')`);
    const want=n(tg);
    check(`${tg} tile opens filtered to ${tg}`, want ? (rows()===want && run(`pickerTags.has('${tg.toLowerCase()}')`)) : rows()===run('allPackSongs().length'), rows()+' vs '+want);
    run("closeTrackSelector()");
  }
}

// ================= A-Z jump bar
{ const {gid,run}=makeEnv();
  run("openTrackSelector('x')");
  check('A-Z bar has # plus 26 letters', gid('az-bar').children.length===27, gid('az-bar').children.length);
  const first=run("(()=>{const r=azRowFor('M'); return r&&r.azLetter})()");
  const names=run("allPackSongs().map(s=>s.name)");
  const expect=names.map(n=>run(`azLetterOf(${JSON.stringify(n)})`)).filter(l=>l>='M'&&l!=='#').sort()[0];
  check('tapping M jumps to the first song at or after M', first===expect, first+' vs '+expect);
  check('digits file under #', run("azLetterOf('9 to 5')")==='#' && run("azLetterOf(\"'Til Tuesday\")")==='T');
}

// ================= Clear (🧹) button and modal
{ const A='spotify:track:AAAAAAAAAAAAAAAAAAAAA1';
  { const {gid,run}=makeEnv();
    check('Clear songs button dimmed with nothing to clear', gid('clear-btn').disabled===true);
    run('openClearModal()'); check('dimmed Clear songs does not open the modal', gid('clear-modal').style.display!=='flex');
    run(`incrementPlayCount('${A}')`); check('Clear songs button wakes up once a song is played', gid('clear-btn').disabled===false);
  }
  { const {gid,run,store}=makeEnv({play_counts:JSON.stringify({[A]:2}),queue_slots:JSON.stringify({w1:{uri:A,name:'A'},gf:{uri:'spotify:track:BBBBBBBBBBBBBBBBBBBBB1',name:'B'}})});
    check('Clear songs button active at startup when there is something to clear', gid('clear-btn').disabled===false);
    run('openClearModal()');
    check('modal: both options live', gid('clear-modal').style.display==='flex' && !gid('clear-opt-played').disabled && !gid('clear-opt-board').disabled);
    check('modal: counts shown', gid('clear-played-n').textContent==='1 song played this game' && gid('clear-board-n').textContent==='2 of 8 tiles filled', gid('clear-board-n').textContent);
    gid('clear-opt-played').onclick ? gid('clear-opt-played').onclick() : run("applyClear('played')");
    check('tapping played clears it at once, modal stays open', store.get('play_counts')==='{}' && gid('clear-modal').style.display==='flex');
    check('played option now dimmed with 0 count', gid('clear-opt-played').disabled===true && gid('clear-played-n').textContent==='0 songs played this game');
    check('soundboard untouched', Object.keys(JSON.parse(store.get('queue_slots'))).length===2);
    run("applyClear('board')");
    check('last thing cleared: soundboard empty and modal closes itself', store.get('queue_slots')==='{}' && gid('clear-modal').style.display==='none');
    check('Clear songs button dims again', gid('clear-btn').disabled===true);
  }
  { const {gid,run}=makeEnv({queue_slots:JSON.stringify({w1:{uri:A,name:'A'}})});
    run('openClearModal()');
    check('only tiles filled: played option dimmed, board live', gid('clear-opt-played').disabled===true && gid('clear-opt-board').disabled===false);
    run('resetPlayCounts()'); check('Settings reset play counter keeps Clear songs live while tiles remain', gid('clear-btn').disabled===false);
  }
}

// ================= Soundboard layout: two decks of four tiles
{ const A='spotify:track:AAAAAAAAAAAAAAAAAAAAA1';
  const {gid,run}=makeEnv({queue_slots:JSON.stringify({w2:{uri:A,name:'Song A'}})});
  const decks=gid('queue-grid').children;
  const pads=d=>d.children[1].children;
  check('two decks: Between whistles and Game moments', decks.length===2 && decks[0].children[0].textContent==='Between whistles' && decks[1].children[0].textContent==='Game moments');
  check('four tiles in each deck', pads(decks[0]).length===4 && pads(decks[1]).length===4);
  const top=sl=>sl.children[0].children[0].children[0];
  check('whistle tiles show their number', pads(decks[0]).map(sl=>top(sl).textContent).join('')==='1234' && top(pads(decks[0])[0]).className==='slot-num');
  check('game-moment tiles show their name', pads(decks[1]).map(sl=>top(sl).textContent).join('|')==='Goal For|Goal Against|Power Play|Penalty Kill');
  const w2=pads(decks[0])[1], w1=pads(decks[0])[0];
  check('filled tile shows its song and a swap button; empty tile invites a pick', w2.children[0].children[1].textContent==='Song A' && w2.children.length===2 && w1.className.includes('empty') && w1.children[0].children[1].textContent==='+ Choose song');
  run("activeSlotId='w2'; renderQueue()");
  check('playing tile is marked active', pads(gid('queue-grid').children[0])[1].className.includes('active'));
}

// ================= Startup splash: checks Spotify before the soundboard shows
{ const devices=list=>()=>Promise.resolve({ok:true,status:200,json:async()=>({devices:list})});
  const setup=(seed,fetchImpl)=>{ const env=makeEnv(seed); const timers=[];
    env.sb.fetch=fetchImpl; env.sb.setTimeout=(f,ms)=>{timers.push({f,ms});return timers.length}; return {...env,timers}; };
  { const {gid,run,timers}=setup({},devices([{id:'d1',name:'Rink Phone',is_active:true}]));
    await run('runStartupCheck()');
    check('splash: device found -> Connection successful!', gid('splash').className==='splash ok' && gid('splash').style.display==='flex' && gid('splash-msg').textContent==='Connection successful!', gid('splash-msg').textContent);
    check('splash: names the device it will play on', gid('splash-detail').textContent==='Ready to play on Rink Phone');
    const t=timers.find(x=>x.ms===1500);
    check('splash: success stays up for 1.5 seconds', !!t && gid('splash').style.display==='flex');
    t&&t.f(); check('splash: then opens the soundboard', gid('splash').style.display==='none' && gid('app-screen').style.display==='flex');
  }
  { const {gid,run,timers}=setup({},devices([]));
    await run('runStartupCheck()');
    check('splash: no device -> pauses and says to play a song in Spotify', gid('splash').className==='splash fail' && gid('splash').style.display==='flex' && /play any song/.test(gid('splash-detail').textContent) && !timers.some(x=>x.ms===1500), gid('splash-detail').textContent);
    check('splash: main button offers to check again', gid('splash-primary').textContent==='Check again');
    run('hideSplash()'); check('splash: Continue without Spotify gets past it', gid('splash').style.display==='none');
  }
  { const {gid,run}=setup({},()=>Promise.reject(new Error('offline')));
    await run('runStartupCheck()');
    check('splash: no signal -> pauses with a clear message', gid('splash').className==='splash fail' && gid('splash-msg').textContent==="Can't reach Spotify");
  }
  { const {gid,run}=setup({spotify_token_expiry:String(Date.now()-1000)},devices([{id:'d1',name:'x'}]));
    await run('runStartupCheck()');
    check('splash: expired sign-in -> offers Reconnect Spotify', gid('splash-msg').textContent==='Spotify sign-in expired' && gid('splash-primary').textContent==='Reconnect Spotify');
  }
  { const {gid,run,timers,store}=setup({spotify_device_id:'d2',spotify_device_name:'Booth iPad'},devices([{id:'d1',name:'Other',is_active:true,type:'Computer'},{id:'d2',name:'Booth iPad',type:'Tablet'}]));
    await run('runStartupCheck()');
    const rows=gid('splash-devices').children;
    check('splash: several devices -> asks which one should play', gid('splash').className==='splash choose' && gid('splash-msg').textContent==='Which device should play?' && rows.length===2 && !timers.some(x=>x.ms===1500));
    check('splash: marks the pinned device as the current pick', rows[1].className==='splash-device current' && rows[0].className==='splash-device');
    rows[0].onclick();
    check('splash: tapping a device pins it and says ready', store.get('spotify_device_id')==='d1' && store.get('spotify_device_name')==='Other' && gid('splash-detail').textContent==='Ready to play on Other' && gid('splash').className==='splash ok');
    const t=timers.find(x=>x.ms===1500); t&&t.f();
    check('splash: then opens the soundboard', gid('splash').style.display==='none');
  }
  { const {gid,run}=setup({},devices([{id:'d1',name:'Laptop'},{id:'d2',name:'Phone',is_active:true}]));
    await run('runStartupCheck()');
    check('splash: with no pin, the active device is the marked pick', gid('splash-devices').children[1].className==='splash-device current');
  }
}

// ================= All-time most played (survives game resets)
{ const {sb,gid,run,store}=makeEnv();
  const [s1,s2]=run('allPackSongs()').slice(0,2);
  run(`incrementPlayCount('${s1.uri}','x'); incrementPlayCount('${s2.uri}','y'); incrementPlayCount('${s2.uri}','y')`);
  run("applyClear('played'); resetPlayCounts()");
  const at=JSON.parse(store.get('play_counts_all_time'));
  check('all-time counts survive Clear and Reset play counter', store.get('play_counts')==='{}' && at[s1.uri].n===1 && at[s2.uri].n===2);
  run('renderMostPlayed()');
  const li=gid('most-played-list').children;
  check('most played: sorted by plays, uses repo song names', li.length===2 && li[0].children[1].textContent===s2.name && li[0].children[2].textContent==='×2', li.map(l=>l.children.map(c=>c.textContent).join(' ')).join(' | '));
  sb.confirm=()=>false; run('resetAllTimeCounts()');
  check('cancelled reset keeps all-time counts', Object.keys(JSON.parse(store.get('play_counts_all_time'))).length===2);
  sb.confirm=()=>true; run('resetAllTimeCounts()');
  check('confirmed reset clears all-time counts', store.get('play_counts_all_time')==='{}' && gid('most-played-list').children.length===0);
}

// ================= Track packs: explicit lists, not tied to tags
{ const {sb,store,gid,run}=makeEnv({__empty:true});
  const raw=run('window.PACKS'); const packs=run('listPacks()');
  check('a fresh device starts with no songs', run('buildSongList().length')===0);
  check('every pack in window.PACKS is listed, in order', packs.map(p=>p.id).join()===raw.map(p=>p.id).join() && packs.every((p,i)=>p.starter===(raw[i].starter===true)));
  const starters=packs.filter(p=>p.starter), extras=packs.filter(p=>!p.starter);
  run("hideSplash()");
  check('first launch offers the packs after the splash', gid('packs-modal').style.display==='flex' && store.get('packs_offered')==='1');
  gid('packs-modal').style.display='none'; run("hideSplash()");
  check('...only once', gid('packs-modal').style.display==='none');
  const p0=packs.find(p=>p.songs.some(s=>(s.tags||[]).length>1)) || packs[0];
  run(`addPack(${JSON.stringify(p0.id)})`);
  const mine=run('customSongs');
  check('adding a pack copies its songs with their own tags', mine.length===p0.songs.length && p0.songs.every(s=>{const m=mine.find(x=>x.uri===s.uri); return m && (m.tags||[]).length===(s.tags||[]).length;}));
  const withStart=p0.songs.find(s=>s.startSec>0);
  check('pack songs keep their start times', !withStart || mine.find(s=>s.uri===withStart.uri).startSec===withStart.startSec);
  run(`customSongs[0].startSec=1.5; customSongs[0].name='My Edit'; saveCustomSongs()`);
  run(`addPack(${JSON.stringify(p0.id)},{extraTags:['Spooky']})`);
  check('re-adding never overwrites edits, only adds tags', run('customSongs[0].name')==='My Edit' && run('customSongs[0].startSec')===1.5 && run('customSongs.length')===p0.songs.length && run('customSongs.every(s=>s.tags.includes("Spooky"))'));
  // packs come from window.PACKS, not from tags: a made-up pack works with any songs and no tag
  run(`window.PACKS=[{id:'mix',name:'My Mix',starter:false,tag:'Party',songs:[{uri:'spotify:track:MIXAAAAAAAAAAAAAAAAAA1',name:'One'},{uri:'spotify:track:MIXBBBBBBBBBBBBBBBBBB2',name:'Two',tags:['Goal For']}]},{id:'mix',name:'Dup id',starter:true,songs:[]}]`);
  check('duplicate pack ids are ignored', run('listPacks().length')===1);
  run(`confirmPacks(['mix'],'My Mix')`);
  check("confirm step pre-selects the pack's suggested tag", run('pcExtraTags().join()')==='Party');
  gid('pc-tag-chips').children.find(b=>b.textContent==='Party').onclick();
  check('...which can be dropped', run('pcExtraTags().length')===0);
  gid('pc-newtag').value='Brand New Tag'; run('renderPackConfirm()');
  run('applyPackConfirm()');
  const one=run("customSongs.find(s=>s.name==='One')"), two=run("customSongs.find(s=>s.name==='Two')");
  check('a typed new tag goes on every song in the pack', one.tags.join()==='Brand New Tag' && two.tags.join()==='Goal For,Brand New Tag', JSON.stringify([one.tags,two.tags]));
  run(`window.PACKS=${JSON.stringify(raw)}`);
  run('addEveryPack()');
  const all=run('allPackSongs()');
  check('every pack = the whole built-in catalog', all.every(s=>run(`customSongs.some(x=>x.uri===${JSON.stringify(s.uri)})`)));
  run('renderPacks()');
  check('pack screen lists starter and track packs', gid('starter-pack-list').children.length===starters.length && (extras.length===0 || gid('track-pack-list').children.length===extras.length));
}

// ================= Adding a pack always asks first
{ const {gid,run}=makeEnv({__empty:true});
  const packs=run('listPacks()'); const first=packs[0];
  run('renderPacks()');
  gid('starter-pack-list').children[0].onclick();
  check('tapping a pack only opens the confirm step', run('customSongs.length')===0 && gid('pack-confirm-modal').style.display==='flex');
  check('confirm lists the songs and the count', gid('pc-list').children.length===first.songs.length && gid('pc-add-btn').textContent==='Add '+first.songs.length+' song'+(first.songs.length===1?'':'s'), gid('pc-add-btn').textContent);
  run('closePackConfirm()');
  check('cancel adds nothing', run('customSongs.length')===0 && gid('pack-confirm-modal').style.display==='none');
  gid('starter-pack-list').children[0].onclick(); run('applyPackConfirm()');
  check('confirm adds the pack', run('customSongs.length')===first.songs.length && gid('pack-confirm-modal').style.display==='none');
  const second=packs[1];
  if (second) {
    const pv=run(`previewPacks([${JSON.stringify(second.id)}])`);
    check('preview covers every song in the pack', pv.songs.length===new Set(second.songs.map(s=>s.uri)).size);
  }
  run("confirmPacks(starterPackIds(), 'All starter packs')");
  check('Add all starter packs also asks first', gid('pack-confirm-modal').style.display==='flex' && run('pendingPackIds.length')===packs.filter(p=>p.starter).length);
  run('applyPackConfirm()');
  const starterUris=new Set(packs.filter(p=>p.starter).flatMap(p=>p.songs.map(s=>s.uri)));
  check('...and confirming adds them all', run('customSongs.length')===starterUris.size);
  run(`confirmPacks(${JSON.stringify(packs.filter(p=>p.starter).map(p=>p.id))},'All starter packs')`);
  check('nothing left to add hides the Add button', gid('pc-add-btn').style.display==='none' && /already have everything/.test(gid('pc-summary').textContent));
}

// ================= Playlist import: paste a playlist link, tag them all, skip some, add
{ const {sb,gid,run}=makeEnv({custom_songs:JSON.stringify([{uri:'spotify:track:HAVEAAAAAAAAAAAAAAAAA1',name:'My Edited Name',startSec:12}])});
  check('playlist links are recognised', run("parseSpotifyPlaylistId('https://open.spotify.com/playlist/37i9dQZF1DX0Yxoavh5qJV?si=abc')")==='37i9dQZF1DX0Yxoavh5qJV'
    && run("parseSpotifyPlaylistId('spotify:playlist:PLAYLISTAAAAAAAAAAAAA1')")==='PLAYLISTAAAAAAAAAAAAA1'
    && run("parseSpotifyPlaylistId('https://open.spotify.com/track/57bgtoPSgt236HzfBOd8kj')")===null);
  const tr=(id,name,extra={})=>({item:{uri:'spotify:track:'+id,name,artists:[{name:'Artist '+name}],...extra}});
  const page1={items:[tr('XMASAAAAAAAAAAAAAAAAA1','Jingle'),tr('HAVEAAAAAAAAAAAAAAAAA1','Have It'),{item:{uri:'spotify:episode:EPAAAAAAAAAAAAAAAAAAA1',name:'A Podcast'}},{track:{uri:'spotify:local:x:y:z:1',name:'Local',is_local:true}}],next:'https://api.spotify.com/v1/playlists/PL1/items?offset=100'};
  const page2={items:[{track:{uri:'spotify:track:XMASBBBBBBBBBBBBBBBBB2',name:'Sleigh',artists:[{name:'S'}]}},tr('XMASAAAAAAAAAAAAAAAAA1','Jingle'),tr('XMASCCCCCCCCCCCCCCCCC3','Skip Me'),{item:null}],next:null};
  const urls=[];
  sb.fetch=(u)=>{urls.push(u); const body=/\?fields=name/.test(u)?{name:'Xmas Bangers'}:(/offset=100/.test(u)?page2:page1); return Promise.resolve({ok:true,status:200,json:async()=>body});};
  vm.runInContext('fetch=globalThis.fetch',sb);
  gid('sm-search-input').value='https://open.spotify.com/playlist/PL1?si=zz';
  await run('runSongSearch()');
  check('playlist link reads the playlist items, every page', urls.some(u=>/\/v1\/playlists\/PL1\/items\?limit=100/.test(u)) && urls.some(u=>/offset=100/.test(u)) && !urls.some(u=>/\/search\?/.test(u)), urls.join(' '));
  check('opens the confirm step without adding anything yet', gid('pack-confirm-modal').style.display==='flex' && run('customSongs.length')===1 && /Xmas Bangers/.test(gid('pc-title').textContent), gid('pc-title').textContent);
  check('podcasts, local files, blanks and repeats are left out', gid('pc-list').children.length===4 && /2 podcast or local files skipped|3 podcast or local files skipped/.test(gid('sm-search-status').textContent), gid('sm-search-status').textContent);
  check('confirm step offers to tag every song', /every song/.test(gid('pc-tag-label').textContent));
  gid('pc-newtag').value='Xmas'; run('renderPackConfirm()');
  const skipRow=gid('pc-list').children.find(r=>r.children[0].textContent==='Skip Me');
  skipRow.onclick();
  check('tapping a song marks it to skip', gid('pc-list').children.find(r=>r.children[0].textContent==='Skip Me').children[1].textContent==='Skip' && gid('pc-add-btn').textContent==='Add 2 songs', gid('pc-add-btn').textContent);
  run('applyPackConfirm()');
  const cs=run('customSongs'); const by=n=>cs.find(s=>s.name===n);
  check('adds the new songs with the tag and artist', by('Jingle') && by('Jingle').tags.join()==='Xmas' && by('Jingle').artist==='Artist Jingle' && by('Sleigh') && by('Sleigh').tags.join()==='Xmas', JSON.stringify(cs));
  check('skipped song is not added', !by('Skip Me') && cs.length===3);
  check('a song you already have keeps your edits and gains the tag', by('My Edited Name') && by('My Edited Name').startSec===12 && by('My Edited Name').tags.join()==='Xmas');
  check('closes and reports in the Song Manager', gid('pack-confirm-modal').style.display==='none' && /Added "Xmas Bangers": 2 new songs, tagged Xmas/.test(gid('sm-search-status').textContent) && run('pendingPlaylist')===null, gid('sm-search-status').textContent);
  check('the new tag is offered everywhere tags are', run("allTagsByCount().some(t=>t.name==='Xmas' && t.n===3)"));
  check('Xmas gets its red-and-green colour', run("tagColorClass(tagId('Xmas'))")===' tc-xmas' && run('DEFAULT_TAGS').includes('Xmas'));
  sb.fetch=()=>Promise.resolve({ok:false,status:403,json:async()=>({})}); vm.runInContext('fetch=globalThis.fetch',sb);
  gid('sm-search-input').value='spotify:playlist:BLOCKEDAAAAAAAAAAAAAA1';
  await run('runSongSearch()');
  check('a blocked playlist explains itself', /won't share/.test(gid('sm-search-status').textContent) && run('customSongs.length')===3, gid('sm-search-status').textContent);
}

// ================= Developer: Reset everything (temporary)
{ const {sb,store,gid,run}=makeEnv();
  run("assignSlot('gf',{uri:'spotify:track:57bgtoPSgt236HzfBOd8kj',name:'Thunderstruck'})");
  store.set('packs_offered','1'); store.set('spotify_device_id','dev1');
  const n=run('customSongs.length');
  sb.setTimeout=()=>0; vm.runInContext('setTimeout=globalThis.setTimeout',sb);
  run('devResetAll()');
  check('first tap only arms', run('customSongs.length')===n && n>0 && /again/.test(gid('dev-reset-btn').textContent));
  run('devResetAll()');
  check('second tap empties songs, soundboard and played list', run('customSongs.length')===0 && store.get('custom_songs')==='[]' && JSON.parse(store.get('queue_slots')||'{}').gf===undefined && store.get('play_counts')==='{}');
  check('...keeps the Spotify login and device', store.get('spotify_access_token')==='tok' && store.get('spotify_device_id')==='dev1');
  check('...and shows the packs welcome again', gid('packs-modal').style.display==='flex' && store.get('packs_offered')==='1' && /Welcome/.test(gid('packs-intro').textContent));
}

console.log(`\n${ok} passed, ${bad} failed`);
if (bad) process.exit(1);
