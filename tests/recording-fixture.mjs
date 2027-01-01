// A synthetic 440 Hz tone, 60 ms per Opus packet. The first cluster holds
// one silent packet. The two following clusters share the same clock jump.
export function webm(jump,includeLast=false) {
  const hex=(s)=>Buffer.from(s,'hex')
  function element(id,...body) {
    const bytes=Buffer.concat(body)
    const length=Buffer.alloc(2)
    length.writeUInt16BE(0x4000+bytes.length)
    return Buffer.concat([hex(id),length,bytes])
  }
  function ms(n) {
    const buf=Buffer.alloc(4)
    buf.writeUInt32BE(n)
    return buf
  }
  const tone=Buffer.from('W0ED4LiXWvaKF7BOdOdMVGgC+1nfD9Y11sSSu/3AIaDqHnPZsVX3CFxLIUWj6ANclAKHj6GyBslWFtW/J0C0z6ftRRKaotXNTjliOA0I3/g6ekzR996IAAAA','base64')
  const header=element('1a45dfa3',hex('4286810142f7810142f2810442f381084282847765626d4287810442858102'))
  const duration=Buffer.alloc(4)
  duration.writeFloatBE(jump+3420+(includeLast?60:0))
  const info=element('1549a966',hex('2ad7b1830f4240'),element('4489',duration),
    element('4d80',Buffer.from('Chrome')),element('5741',Buffer.from('Chrome')))
  const tracks=element('1654ae6b',element('ae',hex('d7810173c58101838102'),element('86',Buffer.from('A_OPUS')),
    element('63a2',Buffer.from('OpusHead'),hex('0101000080bb0000000000')),hex('e18db584473b80009f810162648120')))
  const clusters=[],points=[]
  let pos=info.length+tracks.length
  for(const [stamp,packets] of [[0,1],[jump+60,28],[jump+1740,29]]) {
    const blocks=Array.from({length:packets},(_,i)=>{
      const block=hex('81000080')
      block.writeInt16BE(i*60,1)
      return element('a3',block,stamp?tone:hex('fb03fffefffefffe'))
    })
    const cluster=element('1f43b675',element('e7',ms(stamp)),...blocks)
    clusters.push(cluster)
    points.push(element('bb',element('b3',ms(stamp)),element('b7',hex('f78101'),element('f1',ms(pos)))))
    pos+=cluster.length
  }
  return Buffer.concat([header,element('18538067',info,tracks,...clusters,element('1c53bb6b',...points))])
}
