import test from 'node:test'
import { possibleCalls, targetKey } from '../src/location.js'
import assert from 'node:assert/strict'
import { compactLabel, laneLabel, messageRoute, family, readFamily, readMessage, rootOf, swimlanes } from '../src/model.js'

const previewAt = async (...args) => (await readMessage(...args)).text

const tree = {
  summaries: { a: { title: 'Main' } },
  parents: new Map([['b','a'], ['c','a'], ['d','b']]),
  children: new Map([
    ['a', [{ id:'b', mode:'continuable' }, { id:'c', mode:'one-shot' }]],
    ['b', [{ id:'d', mode:'continuable' }]],
  ]),
}
const members = family(tree, 'a', key => key)
const signal = new AbortController().signal
const row = (seq, from, extra = {}, type = 'user/message') => ({
  seq, time: seq, type, surfaceOp:'append', data:{
    source:{kind:'agent-message', senderSessionId:from, ...extra}, content:[{type:'text',text:'example'}],
  },
})
const page = (...events) => ({ ok:true, value:{ records:events.map(event=>({event})) } })
const settlement = (seq,from,body='Done',label='Its closing message:') => {
  const e = row(seq,from,{kind:'subagent-settled',summary:'Ended'})
  e.data.content = ['Ended',label,body].map(text=>({type:'text',text}))
  return e
}
const descriptor = row(1, null, {}, 'subagent/descriptor')
const call = (seq,callId,name) => ({type:'tool/call',seq,time:seq,data:{turn:1,step:2,name:'subagent',callId,
  arguments:JSON.stringify({name,prompt:'Check it'})}})
const catalog = (seq,childId,name) => ({type:'subagent/catalog',seq,time:seq,data:{childId,name}})
const result = (seq,toolCallId,name,isError=false) => ({type:'tool/result',seq,time:seq,data:{turn:1,step:2,
  meta:{kind:'activation',name},message:{isError,toolCallId}}})
const {apply,inject} = await import('../index.js')
let def
await apply({sessionProjections:{register:async unit=>{def=unit}}})
const start = (parentSession,cut=0) => def.init(parentSession ? {origin:'subagent',parentSession} : {},cut)
const fold = (state,...events) => events.reduce(def.apply,state)
const view = state => def.wire.viewSchema.parse(def.wire.view(state))
const restore = state => def.stateSchema.parse(JSON.parse(JSON.stringify(state)))
const snapshot = rows => ({ok:true,value:{kind:'sequenced',values:{[def.key]:rows}}})
const collect = entries => readFamily(async ({sessionId})=>snapshot(entries[sessionId] ?? []),members,signal,()=>{})

test('both levels resolve to the same root with direct-parent navigation', () => {
  assert.equal(rootOf(tree,'d'),'a')
  assert.deepEqual(members.get('d').address,{parentSessionId:'b',childSessionId:'d',mode:'continuable'})
  assert.equal(members.get('a').row,0.5)
  assert.equal(rootOf({...tree, parents:new Map([['a','b'],['b','a']])},'a'),undefined)
})

test('registration is required, propagates failures and excludes the index from summaries',async () => {
  assert.deepEqual(inject,['sessionProjections'])
  assert.equal(def.key,'localSubagentTraffic')
  assert.equal(def.stateVersion,4)
  assert.equal(def.wire.summary,false)
  await assert.rejects(apply({sessionProjections:{register:async()=>{throw Error('conflict')}}}),/conflict/)
})

test('ignores inherited events, descriptors from ancestors, queued or rewritten inputs and foreign peers',async () => {
  const inherited = fold(start('a',2),row(0,'a'),descriptor,row(2,'a'))
  assert.equal(view(inherited),null)
  const state = fold(inherited,{...descriptor,seq:3},row(4,'a'),row(5,'c'),
    settlement(6,'d'),row(7,'d',{kind:'subagent-report'}),
    row(8,'d',{kind:'team-message',senderId:'d'}),row(9,'c',{},'agent/inbox/spliced'),
    {...row(10,'c'),surfaceOp:{op:'replace'}},row(11,'z'),row(12,'a',{kind:'user'}),
    row(13,'b'),row(14,'a',{kind:'coordinator'}),settlement(15,'c'))
  const {items} = await collect({b:view(state)})
  assert.deepEqual(items.map(r=>r.seq),[4,5,6,7,8,14])
  assert.deepEqual(items.map(r=>r.kind),['direct','direct','result','direct','direct','direct'])
  assert.equal(items[4].team,true)
  assert.equal(fold(state,row(16,'a',{},'assistant/message')),state)
  assert.deepEqual(view(fold(start(undefined,3),row(0,'b'),row(2,'c'))),[])
  assert.deepEqual(restore(state),state)
  assert.doesNotMatch(JSON.stringify(state),/example|Done/)
})

test('restoring at each event preserves parallel handoffs and matches call IDs even with reversed results',async () => {
  const events = [call(1,'abc','dev'),call(2,'xyz'),catalog(3,'c','auto'),catalog(4,'b','dev'),
    result(5,'xyz','auto'),result(6,'abc','dev'),{type:'step/end',seq:7}]
  const state = fold(start(),...events)
  for(let i=0;i<=events.length;i++) {
    const before = fold(start(),...events.slice(0,i))
    assert.doesNotMatch(JSON.stringify(before),/Check it/)
    assert.deepEqual(fold(restore(before),...events.slice(i)),state)
  }
  assert.deepEqual(state.calls,[])
  assert.deepEqual(state.children,[])
  assert.throws(()=>restore({...state,rows:[{peer:'c'}]}))
  const initial = fold(start('a'),descriptor,row(2,'a'),row(8,'a'))
  const legacy = fold(start('a'),descriptor,row(2,'a',{kind:'user'}),row(9,'a'))
  const {items} = await collect({a:view(state),b:view(initial),c:view(legacy)})
  assert.deepEqual(items.map(i=>[i.kind,i.seq,i.to]),[
    ['dispatch',1,'b'],['dispatch',2,'c'],['direct',8,'b'],['direct',9,'c'],
  ])
  assert.equal((await collect({b:view(initial)})).items.length,2)
})

test('older parallel calls match exact child IDs across checkpoint recovery without relying on catalog order', () => {
  const old = (id, peer) => ({ type:'tool/result', seq:5, time:5, data:{ turn:1,step:2,message:{
    role:'tool',source:{kind:'tool',callId:id},toolCallId:id,isError:false,
    content:[{type:'text',text:'started subagent '+peer}],
  } } })
  const pending = fold(start(),call(1,'a'),call(2,'b'),catalog(3,'child-2'),catalog(4,'child-1'))
  const completed = fold(restore(pending),old('a','child-1'),old('b','child-2'))
  assert.deepEqual(view(completed).map(r=>[r.kind,r.seq,r.peer]),[['dispatch',1,'child-1'],['dispatch',2,'child-2']])
  assert.deepEqual(completed,fold(pending,old('a','child-1'),old('b','child-2')))
  const bad = old('a','child-1')
  bad.data.message.source.callId = 'b'
  const failed = old('a','child-1')
  failed.data.message.isError = true
  for (const receipt of [bad,failed,old('a','child-10'),old('a','child-1 extra'),old('x','child-2')]) {
    assert.deepEqual(view(fold(pending,receipt)),[])
  }
})

test('failed, unmatched, external, malformed and stale task calls do not become dispatches',() => {
  const req = call(1,'abc','dev'), child = catalog(2,'b','dev'), ok = result(3,'abc','dev')
  const state = start()
  assert.equal(def.wire.view(fold(state,req,child)),def.wire.view(state))
  for(const seq of [
    [req,child,result(3,'abc','dev',true)], [req,child,result(3,'xyz','dev')],
    [req,catalog(2,'b','other'),result(3,'abc','other')],
    [req,{...child,data:{...child.data,mode:'external'}},ok],
    [{...req,data:{...req.data,arguments:'{'}},child,ok],
    [req,child,{...ok,data:{...ok.data,step:3}}],
    [req,child,{...ok,data:{...ok.data,turn:2}}],
    [req,child,{type:'turn/end',seq:3},ok],
  ]) assert.deepEqual(view(fold(state,...seq)),[])
})

test('one index read per local session, bounded concurrency and partial results on absent indexes',async () => {
  const visited = [],progress = []
  let active = 0, peak = 0
  const read = async ({sessionId}) => {
    visited.push(sessionId)
    peak = Math.max(peak,++active)
    await new Promise(resolve=>setImmediate(resolve))
    active--
    if(sessionId==='c') return {ok:false,error:{code:'denied'}}
    if(sessionId==='d') return snapshot(null)
    return snapshot(view(fold(start(),row(4,'b'))))
  }
  const list = new Map(members)
  list.set('b',{...members.get('b'),migration:true})
  list.set('e',{id:'e',mode:'external'})
  const {items,failed} = await readFamily(read,list,signal,i=>progress.push(i))
  assert.deepEqual(visited,['a','d','c'])
  assert.equal(peak,2)
  assert.deepEqual(progress,[1,2,3,4,5])
  assert.deepEqual(items.map(r=>r.seq),[4])
  assert.deepEqual(failed,['b','d','c'].map(id=>members.get(id).label))
  const missing = await readFamily(async()=>snapshot(undefined),members,signal,()=>{})
  assert.equal(missing.failed.length,4)
})

test('closing during an index read or preview propagates cancellation',async () => {
  const c = new AbortController()
  await assert.rejects(readFamily(async()=>{c.abort();return snapshot([])},members,c.signal,()=>{}),{name:'AbortError'})
  const preview = new AbortController()
  await assert.rejects(previewAt(async()=>{preview.abort();return page()},members.get('a'),{},preview.signal),{name:'AbortError'})
})

test('preview reads one anchored window from the original owner and rejects stale or misattributed records',async () => {
  const read = (owner,item,record) => previewAt(async req=>{
    const address = owner==='a' ? {kind:'session',sessionId:'a'} : {kind:'subagent',...members.get(owner).address}
    assert.deepEqual(req,{address,throughSeq:item.seq,maxMessages:1})
    return page(record)
  },members.get(owner),item,signal)
  assert.equal(await read('a',{seq:1,time:1,kind:'dispatch'},call(1,'abc','dev')),'Check it')
  assert.equal(await read('a',{seq:2,time:2,kind:'result',from:'b'},settlement(2,'b')),'Done')
  const direct = {seq:3,time:3,kind:'direct',from:'c'}
  const long = row(3,'c')
  long.data.content.push({type:'text',text:'x'.repeat(300)})
  assert.equal(await read('b',direct,long),'example'+'x'.repeat(300))
  await assert.rejects(read('b',direct,row(2,'c')),/available/)
  await assert.rejects(read('b',direct,row(3,'a')),/changed/)
  await assert.rejects(read('b',direct,row(3,'a',{kind:'user'})),/changed/)
})

test('results keep the actual reply and skip empty, omitted or summary-only events',async () => {
  const events = [
    settlement(1,'b','diagnostic','It left no closing message.'),
    settlement(2,'c','diagnostic','It sent you a message just before finishing, so its closing message is omitted.'),
    settlement(3,'b','   '),row(4,'b',{kind:'subagent-settled',summary:'Ended'}),
    row(5,'b'),settlement(6,'c','first '.repeat(200)),
  ]
  events.at(-1).data.content.push({type:'text',text:'last'})
  const state = fold(start(),...events)
  assert.deepEqual(restore(state),state)
  assert.doesNotMatch(JSON.stringify(state),/first |diagnostic|Ended/)
  const {items} = await collect({a:view(state)})
  assert.deepEqual(items.map(i=>[i.seq,i.kind]),[[5,'direct'],[6,'result']])
  assert.equal(await previewAt(async()=>page(events.at(-1)),members.get('a'),items[1],signal),'first '.repeat(200)+'last')
})

test('team messages and delegations preserve the complete text across blocks',async () => {
  const full = 'a'.repeat(219)+'🚦'+'正文'.repeat(50000)+'末尾'
  const request = call(1,'id','dev')
  request.data.arguments = JSON.stringify({name:'dev',prompt:full})
  const item = {kind:'dispatch',seq:1,time:1}
  const read = async(record,i) => previewAt(async()=>page(record),members.get('a'),i,signal)
  assert.equal(await read(request,item),full)
  const team = row(1,'b',{kind:'team-message',senderId:'b'})
  team.data.content = [{type:'text',text:full.slice(0,200)},{type:'image'},{type:'text',text:full.slice(200)}]
  assert.equal(await read(team,{...item,kind:'direct',from:'b'}),full)
})

test('the reader loads the original event and opens the child or either peer in a filtered diagram', () => {
  for (const [kind, sender, recipient, owner, child] of [
    ['dispatch', 'b', 'd', 'b', 'd'], ['result', 'd', 'b', 'b', 'd'], ['direct', 'b', 'c', 'c', null],
  ]) {
    const item = { kind, from: sender, to: recipient }
    const diagram = swimlanes(members, [item], sender, kind)
    const route = messageRoute(diagram, item)
    assert.deepEqual(route, { from: members.get(sender), to: members.get(recipient),
      owner: members.get(owner), child: child && members.get(child) })
  }
})

test('lanes keep family order, repeated messages, both directions and peer traffic', () => {
  const items = [
    {from:'a',to:'b',kind:'dispatch'},
    {from:'c',to:'b',kind:'direct'},
    {from:'c',to:'b',kind:'direct'},
    {from:'b',to:'a',kind:'result'},
  ]
  const all = swimlanes(members,items,'','all')
  assert.deepEqual(all.lanes.map(n => n.id),['a','b','d','c'])
  assert.deepEqual(all.rows,items)
  assert.deepEqual(all.rows.map(i=>[all.index.get(i.from),all.index.get(i.to)]),[[0,1],[3,1],[3,1],[1,0]])
  const focused = swimlanes(members,items,'a','all')
  assert.deepEqual(focused.rows,[items[0],items[3]])
  assert.deepEqual(focused.lanes.map(n=>n.id),['a','b'])
  const peer = swimlanes(members,items,'b','direct')
  assert.deepEqual(peer.counts,{all:4,dispatch:1,direct:2,result:1})
  assert.deepEqual(peer.lanes.map(n=>n.id),['b','c'])
  assert.equal(swimlanes(members,items,'d','all').rows.length,0)
})

test('extreme lane names preserve the identifying end and keep fitting work bounded', () => {
  const tail = '👩🏽‍💻甲01'
  const long = '智能体团队泳道图' + 'ContinuousUnbrokenName'.repeat(500) + tail
  const segments = new Intl.Segmenter()
  let measures = 0
  const name = laneLabel(long, 8, 2, text => {
    measures++
    return [...segments.segment(text)].length
  })
  assert.ok(measures < 32)
  assert.ok(name.endsWith(tail))
  assert.equal(compactLabel(tail, 4), tail)
  assert.equal(compactLabel(long, 4), '智能体团…' + tail)
  assert.equal(compactLabel('reviewer'), 'reviewer')
  assert.notEqual(compactLabel(long), compactLabel(long.slice(0, -1) + '2'))
})

test('narrow lane headings keep shared-prefix suffixes and emoji intact', () => {
  const segments = new Intl.Segmenter()
  const measure = text => [...segments.segment(text)].length
  const short = name => laneLabel(name, 3, 3, measure)
  assert.equal(short('日志复核'), '日志复核')
  assert.equal(laneLabel('Review contracts docs and prompts', 32, 2, measure), 'Review contracts docs and prompts')
  for (const suffix of ['01', '02', '👩🏽‍💻3']) {
    const label = '协议栈重连场景跟踪分析任务组' + suffix
    const rows = short(label).split('\n')
    assert.equal(rows.length, 3)
    assert.equal(rows[0], '协议栈')
    assert.ok(rows[1].startsWith('…'))
    assert.ok(rows.at(-1).endsWith(suffix))
    assert.ok(rows.every(row => measure(row) <= 3))
    assert.equal(laneLabel(label, 80, 2, measure), label)
  }
  assert.equal(laneLabel('temperature-probe-agent-013', 6, 2, measure), 'temper\n…t-013')
  assert.equal(laneLabel('原名', 0, 2, measure), '原名')
})

test('only receipts draw arrows and a successful unique send matches the native chat node', async () => {
  const send = (seq, to) => ({type:'tool/call',seq,time:seq,data:{name:'send_message',
    arguments:JSON.stringify({agent_id:to,message:'one private message'})}})
  const arrived = row(4,'b')
  arrived.data.id = 'received-id'
  arrived.data.content = [{type:'text',text:'Agent b sent a message: '},{type:'text',text:'one private message'}]
  const outgoing = fold(start('a'),descriptor,send(2,'c'),send(3,'d'),send(5,'c'))
  const rows = view(restore(outgoing))
  assert.doesNotMatch(JSON.stringify(rows),/one private message/)
  const {items} = await collect({b:rows,c:view(fold(start('a'),descriptor,arrived))})
  assert.equal(items.length,1)
  const item = items[0], to = members.get('c')
  const receipt = await readMessage(async()=>page(arrived),to,item,signal)
  const query = { item, to, receipt }, hints = possibleCalls(query)
  assert.deepEqual(hints.map(r=>r.seq),[2])
  const tool = {kind:'tool-result',isError:false,call:{name:'send_message',argsRaw:send(2,'c').data.arguments}}
  const nodes = new Map([
    ['send',{kind:'tool-call',anchorSeq:2,data:{root:tool}}],
    ['receive',{kind:'context',anchorSeq:4,id:'received-id',data:{time:4}}],
  ])
  const chat = { order:[...nodes.keys()], nodes }
  assert.equal(targetKey(chat,'b',query,hints),'send')
  assert.equal(targetKey(chat,'c',query,[]),'receive')
  assert.equal(targetKey(chat,'c',{...query,receipt:{...receipt,messageId:'wrong'}},[]),undefined)
  assert.equal(targetKey(chat,'b',{...query,receipt:{...receipt,payload:'wrong'}},hints),undefined)
  tool.isError=true
  assert.equal(targetKey(chat,'b',query,hints),undefined)
  tool.isError=false
  nodes.set('another',{kind:'tool-call',anchorSeq:1,data:{root:tool}})
  chat.order.push('another')
  assert.equal(targetKey(chat,'b',query,[...hints,{...hints[0],seq:1}]),undefined)
})
