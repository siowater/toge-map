'use strict'
// Local file adapters. The caller decides which converted tracks to persist.
// Only the sport, positions, elevation, time and track breaks leave the FIT decoder.
window.rideFiles=(()=>{
  const MiB=1024**2, fileLimit=16*MiB, maxEntries=50000
  const utf8=new TextDecoder('utf-8',{fatal:true})
  const check=(ok,message)=>{if(!ok)throw Error(message)}
  const range=(b,off,n)=>off>=0&&n>=0&&off+n<=b.byteLength
  const u16=(b,off)=>b.getUint16(off,true)
  const u32=(b,off)=>b.getUint32(off,true)
  const base=path=>path.split(/[\\/]/).pop()
  const pause=()=>new Promise(done=>setTimeout(done,0))

  // FIT file CRC16 and ZIP entry CRC32 use different polynomials.
  function checksumTable(poly){
    return Uint32Array.from({length:256},(_,i)=>{
      for(let n=0;n<8;n++)i=(i>>>1)^((i&1)?poly:0)
      return i
    })
  }
  const fitTable=checksumTable(0xa001),zipTable=checksumTable(0xedb88320)
  function checksum(table,bytes,value=0){
    for(let i=0;i<bytes.length;i++)value=(value>>>8)^table[(value^bytes[i])&255]
    return value
  }

  // FIT Profile sport enum. Trail running is a running sub_sport.
  const fitSports={1:'running',2:'cycling',11:'walking',16:'hiking',17:'hiking',21:'cycling'}
  // FIT records reference local, re-definable message layouts. Keep only
  // needed fields, but consume all bytes including developer-defined data.
  async function toGpx(bytes){
    const b=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    const header=bytes[0],bad='FITの形式または長さが不正です。'
    check((header===12||header===14)&&bytes.length>=header+2&&u32(b,8)===0x5449462e,bad)
    const end=header+u32(b,4)
    check(end+2===bytes.length,bad)
    const crcError='FITのCRCが一致しません。元ファイルを確認してください。'
    if(header===14&&u16(b,12))check(!checksum(fitTable,bytes.subarray(0,14)),crcError)
    check(checksum(fitTable,bytes.subarray(0,end))===u16(b,end),crcError)
    const layouts=[],sports=new Set(),pieces=[]
    let offset=header,stamp,previousTime,count=0,fileType,split=true,n=0
    function beginMessage(id,developer){
      check(offset+5<=end,bad)
      const le=bytes[offset+1]===0
      check(bytes[offset+1]<=1,bad)
      const message=b.getUint16(offset+2,le),fieldCount=bytes[offset+4]
      offset+=5
      let size=0
      const fields=new Map()
      function consume(num,extra){
        check(offset+3*num<=end,bad)
        for(let i=0;i<num;i++,offset+=3){
          const field=bytes[offset],width=bytes[offset+1]
          if(!extra)fields.set(field,{pos:size,width})
          size+=width
        }
      }
      consume(fieldCount,false)
      if(developer)consume(bytes[offset++],true)
      layouts[id]={message,fields,size,le}
    }
    while(offset<end){
      if(++n%16384===0)await pause()
      const flag=bytes[offset++],short=!!(flag&128),id=short?(flag>>5)&3:flag&15
      if(!short&&(flag&64)){beginMessage(id,!!(flag&32));continue}
      const layout=layouts[id]
      check(layout,bad)
      const {message,fields,size,le}=layout
      const time=fields.get(253)
      const omit=short&&time?time.width:0
      check(offset+size-omit<=end,bad)
      const start=offset
      offset+=size-omit
      function field(index,width=1,signed=false){
        const spec=fields.get(index)
        if(!spec||spec.width!==width)return
        const pos=start+spec.pos-(omit&&spec.pos>time.pos?omit:0)
        const value=width===1?bytes[pos]:width===2?b.getUint16(pos,le):
          signed?b.getInt32(pos,le):b.getUint32(pos,le)
        if(value!==(signed?0x7fffffff:2**(width*8)-1))return value
      }
      let t
      if(short){
        check(stamp!==undefined,bad)
        t=stamp+(((flag&31)-(stamp&31)+32)%32)
      }else t=field(253,4)
      if(t!==undefined)stamp=t
      if(message===0){
        fileType=field(0)
        if(fileType!==4)return {skipped:'アクティビティ以外のFIT'}
      }
      if(message===18||message===12){
        const sport=field(message===18?5:0)
        if(sport!==undefined&&sport!==0)sports.add(fitSports[sport]||'unsupported')
      }
      if(message===21&&field(0)===0&&[0,1,4,8,9].includes(field(1)))split=true
      if(message!==20)continue
      const lat=field(0,4,true),lon=field(1,4,true)
      if(lat===undefined||lon===undefined||Math.abs(lat)>0x40000000){
        split=true
        continue
      }
      if(t!==undefined&&previousTime!==undefined&&(t-previousTime>120||t<previousTime))split=true
      previousTime=t
      if(split){
        if(count)pieces.push('</trkseg>')
        pieces.push('<trkseg>')
        split=false
      }
      check(++count<=120000,'FITの位置記録が12万点を超えています。')
      const degrees=v=>(v*180/0x80000000).toFixed(7)
      const alt=field(78,4)??field(2,2)
      const ele=alt===undefined?'':'<ele>'+(alt/5-500).toFixed(1)+'</ele>'
      const clock=t===undefined?'':'<time>'+new Date((t+631065600)*1000).toISOString()+'</time>'
      pieces.push('<trkpt lat="'+degrees(lat)+'" lon="'+degrees(lon)+'">'+ele+clock+'</trkpt>')
    }
    check(fileType===4,bad)
    if(sports.size!==1||sports.has('unsupported'))return {skipped:'競技不明・未対応または複合種目のFIT'}
    if(count<2)return {skipped:'GPS経路のないFIT'}
    const [sport]=sports
    const xml='<gpx version="1.1" creator="峠マップ" xmlns="http://www.topografix.com/GPX/1/1"><trk>'+
      pieces.join('')+'</trkseg></trk></gpx>'
    return {sport,xml}
  }

  // Wait to inflate until the caller requests an individual entry. No archive
  // path is ever used as a filesystem path, and unrelated export data is skipped.
  const badZip='ZIPの形式が不正です。展開してファイルを選び直してください。'
  async function part(blob,start,size){
    check(start>=0&&size>=0&&start+size<=blob.size,badZip)
    return new DataView(await blob.slice(start,start+size).arrayBuffer())
  }
  function u64(view,offset){
    const n=u32(view,offset)+u32(view,offset+4)*2**32
    check(Number.isSafeInteger(n),badZip)
    return n
  }
  async function* entries(blob,budget){
    const start=Math.max(0,blob.size-65557)
    const tail=await part(blob,start,blob.size-start)
    let i=tail.byteLength-22
    for(;i>=0;i--)if(u32(tail,i)===0x06054b50&&i+22+u16(tail,i+20)===tail.byteLength)break
    check(i>=0&&u32(tail,i+4)===0,badZip)
    let count=u16(tail,i+10),size=u32(tail,i+12),at=u32(tail,i+16)
    if(count===65535||size===0xffffffff||at===0xffffffff){
      const locator=await part(blob,start+i-20,20)
      check(u32(locator,0)===0x07064b50&&u32(locator,16)===1,badZip)
      const end=await part(blob,u64(locator,8),56)
      check(u32(end,0)===0x06064b50&&u64(end,16)===0,badZip)
      count=u64(end,32)
      size=u64(end,40)
      at=u64(end,48)
    }
    check(size<=32*MiB&&count<=maxEntries-budget.entries,'ZIPの項目が多すぎます。分けて選んでください。')
    budget.entries+=count
    const dir=await part(blob,at,size)
    let pos=0
    for(let j=0;j<count;j++){
      check(range(dir,pos,46)&&u32(dir,pos)===0x02014b50,badZip)
      const flags=u16(dir,pos+8),method=u16(dir,pos+10),crc=u32(dir,pos+16)
      let packed=u32(dir,pos+20),length=u32(dir,pos+24),off=u32(dir,pos+42)
      const file=pos+46,extra=file+u16(dir,pos+28),end=extra+u16(dir,pos+30)
      pos=end+u16(dir,pos+32)
      check(pos<=size,badZip)
      const raw=new Uint8Array(dir.buffer,file,extra-file)
      const path=new TextDecoder().decode(raw),name=base(path)
      if(!/\.(gpx|fit|zip)$/i.test(name)||name.startsWith('._')||path.startsWith('__MACOSX/'))continue
      for(let p=extra;p+4<=end;){
        const tag=u16(dir,p),next=p+4+u16(dir,p+2)
        check(next<=end,badZip)
        p+=4
        if(tag===1){
          const next64=()=>{check(p+8<=next,badZip);p+=8;return u64(dir,p-8)}
          if(length===0xffffffff)length=next64()
          if(packed===0xffffffff)packed=next64()
          if(off===0xffffffff)off=next64()
          break
        }
        p=next
      }
      yield {name,flags,method,crc,packed,length,off}
    }
  }
  async function extract(blob,item,budget){
    const {name,flags,method,crc,packed,length,off}=item
    check(!(flags&1),'暗号化されたZIPは展開後に選んでください。')
    check(method===0||method===8,'この圧縮形式は端末で展開してから選んでください。')
    const zip=/\.zip$/i.test(name)
    const max=zip?(method===0?2048:128)*MiB:fileLimit
    check(length<=max&&packed<=max+MiB,zip?'内側のZIPが大きすぎます。展開後に選んでください。':'ファイルが16 MiBを超えています。')
    check(length<=budget.left,'展開容量の上限です。分けて選んでください。')
    budget.left-=length
    const local=await part(blob,off,30)
    check(u32(local,0)===0x04034b50&&u16(local,8)===method,badZip)
    const start=off+30+u16(local,26)+u16(local,28)
    check(start+packed<=blob.size,badZip)
    const payload=blob.slice(start,start+packed)
    let stream=payload.stream()
    if(method===8){
      try{stream=stream.pipeThrough(new DecompressionStream('deflate-raw'))}
      catch{throw Error('この端末ではZIPを展開後に選んでください。')}
    }
    const reader=stream.getReader(),chunks=[]
    let total=0,hash=0xffffffff
    try{
      while(true){
        const {value,done}=await reader.read()
        if(done)break
        total+=value.byteLength
        check(total<=length,badZip)
        hash=checksum(zipTable,value,hash)
        if(method===8)chunks.push(value)
      }
    }finally{if(total>length)await reader.cancel()}
    check(total===length&&((hash^0xffffffff)>>>0)===crc,'ZIPのCRCが一致しません。元ファイルを確認してください。')
    return method===0?payload:new Blob(chunks)
  }
  async function* unpack(name,blob,depth,budget){
    try{
      if(/\.zip$/i.test(name)){
        check(depth<=2,'ZIPの階層が深すぎます。展開後に選んでください。')
        let found=false
        for await(const item of entries(blob,budget)){
          found=true
          try{
            const child=await extract(blob,item,budget)
            yield* unpack(item.name,child,depth+1,budget)
          }catch(e){yield {name:item.name,error:e.message||badZip}}
        }
        if(!found)yield {name,error:'ZIP内にGPX・FITがありません。'}
        return
      }
      check(/\.(fit|gpx)$/i.test(name),'GPX・FIT・ZIPを選んでください。')
      check(blob.size<=fileLimit,'ファイルが16 MiBを超えています。')
      const bytes=new Uint8Array(await blob.arrayBuffer())
      if(/\.fit$/i.test(name)){
        yield {name,...await toGpx(bytes)}
        return
      }
      const xml=utf8.decode(bytes)
      check(!/<!DOCTYPE/i.test(xml)&&/<(?:[\w.-]+:)?gpx[\s>]/i.test(xml),'GPXの内容が不正です。')
      yield {name,xml,sport:window.rideSports.detect(xml)}
    }catch(e){yield {name,error:e.message||'ファイルを読み込めません。'}}
  }
  async function* read(files){
    for(const file of files){
      yield* unpack(base(file.name),file,0,{left:8*1024*MiB,entries:0})
    }
  }
  return {read}
})()
