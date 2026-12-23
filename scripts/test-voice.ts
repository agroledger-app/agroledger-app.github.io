// The Uzbek sentences the microphone must understand. Run: node scripts/test-voice.ts
import { parseVoice } from '../src/lib/voice/parse.ts'
const ctx = {
  today: '2026-12-24',
  workers: [
    { id: 'w1', name: 'Karim' },
    { id: 'w2', name: 'Nodira opa' },
    { id: 'w3', name: 'Zuhra Aliyeva' },
  ],
  people: ['Akmal', 'Sobir aka'],
  items: ['Salfetka', "Ko'chat", 'Karbamid'],
  currency: 'UZS',
}
// [sentence, expected key=value ; | separates drafts]
const T: [string, string][] = [
  ["Salima yangi ishchi qo'shildi", 'section=worker person=Salima gender=female unsure=false'],
  ['salfetka ellikta akmaldan olindi', 'section=deal person=Akmal direction=got item=Salfetka quantity=50 unit=dona unsure=false'],
  ['Salfetka 50 ta Akmaldan olindi.', 'section=deal person=Akmal direction=got quantity=50'],
  ['Салфетка эллик та Акмалдан олинди', 'section=deal person=Akmal direction=got item=Salfetka quantity=50'],
  ['50 kilo oʻgʻit oldim 400 ming soʻm', "section=expense item=O'g'it quantity=50 unit=kg amount=400000 currency=UZS unsure=false"],
  ['bugun 120 quti terdik', 'section=harvest boxes=120 date=2026-12-24'],
  ['kecha yuz yigirma quti pomidor terdik 8 kilodan', 'section=harvest boxes=120 kgPerBox=8 date=2026-12-23'],
  ['Karim yigirma quti terdi', 'section=day workerId=w1 boxes=20'],
  ['Karim 20 quti Nodira 30 quti terdi', 'section=day workerId=w1 boxes=20|section=day workerId=w2 boxes=30'],
  ['Karim 20 quti terdi, Nodira opa 35 quti terdi', 'section=day workerId=w1 boxes=20|section=day workerId=w2 boxes=35'],
  ['Karim bugun kelmadi', 'section=day workerId=w1 status=off'],
  ['Nodira opa dam oldi', 'section=day workerId=w2 status=off'],
  ['Karim ishga keldi', 'section=day workerId=w1 status=on'],
  ['Karimga 200 ming berdim', 'section=pay workerId=w1 amount=200000'],
  ['Karim 200 ming oldi', 'section=pay workerId=w1 amount=200000'],
  ["Akmalga 500 ming so'm qarz berdim", 'section=deal person=Akmal direction=gave amount=500000 back=false'],
  ['Akmaldan ikki million qarz oldik', 'section=deal person=Akmal direction=got amount=2000000'],
  ['Akmal 50 ta salfetka berdi', 'section=deal direction=got quantity=50 item=Salfetka'],
  ['Akmal 50 ta salfetka olib ketdi', 'section=deal direction=gave quantity=50'],
  ['Akmal 500 ming qaytardi', 'section=deal direction=got back=true amount=500000'],
  ['Akmalga 500 ming qaytardim', 'section=deal direction=gave back=true amount=500000'],
  ['Akmaldan qaytarib oldim 20 ta salfetka', 'section=deal direction=got back=true quantity=20'],
  ['Sobir akadan bir yarim million oldim', 'section=deal person=Sobir_aka amount=1500000 direction=got'],
  ["Akmaldan 50 kilo o'g'it 400 mingga sotib oldim", "section=expense amount=400000 item=O'g'it note=Akmaldan"],
  ['bozordan 100 ta quti oldim donasi 5 mingdan', 'section=expense quantity=100 amount=500000 item=Quti note=Bozordan'],
  ["5000 ta ko'chat oldik 800 so'mdan", "section=expense quantity=5000 amount=4000000 item=Ko'chat"],
  ["svetga 300 ming to'ladim", 'section=expense item=Svet amount=300000'],
  ['benzinga 150 ming ketdi', 'section=expense item=Benzin amount=150000'],
  ['ishchilarga 1 million 200 ming berdim', 'section=expense forWorkers=true amount=1200000'],
  ['ustaga 300 ming berdim', 'section=expense item=Usta amount=300000'],
  ['pomidor sotdim 3 million', 'section=income item=Pomidor_sotuvi amount=3000000'],
  ["Akmalga 50 quti pomidor sotdim 2 million so'm", 'section=income person=Akmal amount=2000000 item=Pomidor_sotuvi'],
  ['Akmaldan 2 million pul tushdi', 'section=income person=Akmal amount=2000000'],
  ['100 dollarga shlang oldim', 'section=expense currency=USD amount=100 item=Shlang'],
  ['Dilshod degan yangi ishchi keldi', 'section=worker person=Dilshod gender=male'],
  ['yangi ishchi Zebuniso kunlik 120 ming', 'section=worker person=Zebuniso gender=female daily=120000'],
  ["Salima va Rustam yangi ishchi qo'shildi", 'section=worker person=Salima gender=female|section=worker person=Rustam gender=male'],
  ['Malika Karimova ishga olindi', 'section=worker person=Malika_Karimova gender=female'],
  ['Shoira opani ishga oldik', 'section=worker gender=female'],
  ["qo'shnidan 3 qop un oldik", "section=deal person=Qo'shni direction=got quantity=3 unit=qop item=Un unsure=true"],
  ['Bahodirdan 20 litr salyarka olindi', 'section=deal person=Bahodir quantity=20 unit=l item=Salyarka unsure=false'],
  ['3 kun oldin karbamid oldim 2 qop 600 ming', 'section=expense date=2026-12-21 quantity=2 unit=qop amount=600000 item=Karbamid'],
  ['20-dekabrda 80 quti terildi', 'section=harvest boxes=80 date=2026-12-20'],
  ["salfetka ellikta akmaldan olindi salima yangi ishchi qo'shildi", 'section=deal person=Akmal quantity=50|section=worker person=Salima'],
  [
    "50 kilo o'g'it oldim 400 ming so'm, Akmalga 2 million berdim",
    'section=expense amount=400000|section=deal person=Akmal amount=2000000 direction=gave',
  ],
  [
    'Kecha Akmaldan 50 ta salfetka oldim keyin Karimga 100 ming berdim',
    'section=deal date=2026-12-23|section=pay date=2026-12-23 amount=100000',
  ],
  ['nasiyaga 10 kilo dori oldim 250 ming', 'section=expense unpaid=true item=Dori amount=250000'],
  ['issiqxona uchun 50 metr plyonka oldim 700 ming', 'section=expense item=Plyonka quantity=50 unit=m amount=700000'],
  ['Karim yana 10 quti terdi', 'section=day boxes=10 more=true'],
  ['Akmalga 20 ta quti berildi', 'section=deal direction=gave quantity=20 item=Quti'],
  ['Akmalga yigirma quti berdik', 'section=deal direction=gave quantity=20 item=Quti'],
  ['olma 5 kilo oldim 60 ming', 'section=expense item=Olma quantity=5 amount=60000'],
  ['Karimga 5 kilo pomidor berdim', 'section=deal direction=gave quantity=5'],
  ["karbamit oldim ellik kilo besh yuz ming so'm", 'section=expense item=Karbamid quantity=50 amount=500000'],
  ['assalomu alaykum', ''],
  ['bugun havo yaxshi', ''],
  ["Lola yangi ishchi qo'shildi", 'section=worker person=Lola gender=female'],
  ['Akmaldan ellik ta salfetka', 'section=deal direction=got quantity=50'],
  ['Akmal akaga 1,5 million berdim', 'section=deal person=Akmal amount=1500000 direction=gave'],
  ['traktorga 2 yuz ming berdim', 'section=expense item=Traktor amount=200000'],
  ['salfetkadan 50 ta oldim 100 ming', 'section=expense item=Salfetka quantity=50 amount=100000'],
  ["Ulug'bekka 20 ta salfetka berdim", "section=deal person=Ulug'bek direction=gave quantity=20 item=Salfetka"],
  ['Akmal akadan qarzga 10 qop karbamid oldik', 'section=deal person=Akmal direction=got quantity=10 unit=qop item=Karbamid'],
  ['Gulnoradan 3 million qarz oldim', 'section=deal person=Gulnora amount=3000000 direction=got'],
  ['Akmal 20 ta salfetkani qaytarib berdi', 'section=deal direction=got back=true quantity=20 item=Salfetka'],
  ['Akmal bizdan 100 ta quti oldi', 'section=deal direction=gave quantity=100 item=Quti'],
  ["Akmaldan ellik ming so'mga salfetka oldim", 'section=expense amount=50000 item=Salfetka'],
  ['bugun salfetka oldim', 'section=expense amount=null unsure=true item=Salfetka'],
  ['Salima 25 quti terdi', 'section=day person=Salima workerId=null boxes=25 unsure=true'],
  ['Karim keldi Nodira kelmadi', 'section=day workerId=w1 status=on|section=day workerId=w2 status=off'],
  ['Nodira opaga avans 300 ming berdik', 'section=pay workerId=w2 amount=300000'],
  ['Karimaga 200 ming berdim', 'section=deal person=Karima amount=200000'],
  ['dushanba kuni 90 quti terdik', 'section=harvest date=2026-12-21 boxes=90'],
  ['5 ta yangi ishchi keldi', 'section=worker person= unsure=true'],
  ['mingta quti oldim 2 million 500 mingga', 'section=expense quantity=1000 amount=2500000 item=Quti'],
  ["elektrga to'rt yuz ellik ming so'm to'landi", 'section=expense amount=450000 item=Elektr'],
  ['Akmal bilan gaplashdim', ''],
  ['ayollarga 300 ming berildi', 'section=expense forWorkers=true amount=300000'],
  ["Zuhra Aliyevaga 150 ming to'ladim", 'section=pay workerId=w3 amount=150000'],
]
let bad = 0
for (const [s, e] of T) {
  const r = parseVoice(s, ctx)
  const ex = e ? e.split('|') : []
  const f: string[] = []
  if (r.length !== ex.length) f.push(`count ${r.length}`)
  ex.forEach((x, i) =>
    x.split(' ').forEach((kv) => {
      const [k, v] = kv.split('=')
      const got = String((r[i] as any)?.[k]).replace(/ /g, '_')
      if (got !== v) f.push(`${k}: ${got} ≠ ${v}`)
    }),
  )
  if (f.length) {
    bad++
    console.log('✗', s, '→', f.join('; '), '[' + r.map((x) => x.section).join() + ']')
  }
}
console.log(T.length - bad, '/', T.length)
if (bad) process.exit(1)
