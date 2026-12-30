// Paint and symbols are fictional. Merchant names come from mapped tenants.
const trades=[
 ['Cafe Restaurant','ചായ','TEA','#a53534','#ffca62'],
 ['Bakery','ബേക്കറി','BAKERY','#ba4327','#ffd798'],
 ['Pharmacy Clinic','ആരോഗ്യം','CARE','#00766b','#abffbf'],
 ['Bank','ബാങ്ക്','BANK','#21438a','#fc983e'],
 ['Grocery Supermarket','പലചരക്ക്','GROCERY','#376330','#fee455'],
 ['Clothing','വസ്ത്രം','TEXTILES','#942c5c','#f9ce9c'],
 ['Jewellery','സ്വർണം','GOLD','#63223e','#ffc452'],
 ['Mobile shop Electronics','മൊബൈൽ','MOBILE','#25446a','#58eff4'],
 ['Salon','സലൂൺ','SALON','#304b64','#fa7068'],
 ['Bookshop Library','പുസ്തകം','BOOKS','#196a81','#aadad9'],
 ['Optician','കണ്ണട','OPTICALS','#405390','#f9b889'],
 ['Hardware','ഹാർഡ്‌വെയർ','TOOLS','#353944','#ffad31'],
 ['Hotel','ഹോട്ടൽ','HOTEL','#703447','#fbad61'],
 ['Shop','കട','STORE','#146461','#ffd873']
]
export function trade(kind:string){
 const i=trades.findIndex(([types])=>types.split(' ').includes(kind)||types.startsWith(kind+' '))
 const index=i<0?13:i
 const [,,label,ink,accent]=trades[index]
 return {index,ink,accent,label}
}
// Two square faces per atlas row. Both use vector strokes so signs read in
// silhouette from a moving car without relying on installed symbol fonts.
const icons=[
 'M21 41H73V55Q73 76 47 76T21 55ZM74 45Q97 43 86 57L72 62M15 82H83M38 32C28 19 44 22 37 10M57 32C47 19 63 22 56 10',
 'M17 70Q7 59 18 42Q26 20 50 20Q74 20 82 42Q93 59 83 70Q50 87 17 70ZM28 30L39 47M48 23L59 40M69 26L78 41',
 'M38 14H62V38H86V62H62V86H38V62H14V38H38Z',
 'M11 38L50 15L89 38ZM17 82H83M26 48V72M50 48V72M74 48V72',
 'M13 42H87L75 80H25ZM27 42L43 19M73 42L57 19M40 54V67M60 54V67',
 'M35 16Q50 39 65 16L88 33L77 49L68 43V84H32V43L23 49L12 33Z',
 'M10 39L30 17H70L90 39L50 85ZM10 39H90M50 17L34 39L50 85L66 39Z',
 'M33 12H67Q74 12 74 19V81Q74 88 67 88H33Q26 88 26 81V19Q26 12 33 12ZM29 68H71M48 78H52',
 'M33 62L77 15M67 62L23 15M37 71A11 11 0 1 1 15 71A11 11 0 1 1 37 71M85 71A11 11 0 1 1 63 71A11 11 0 1 1 85 71',
 'M50 29Q35 17 12 22V72Q35 67 50 80Q65 67 88 72V22Q65 17 50 29V80',
 'M44 57A16 16 0 1 1 12 57A16 16 0 1 1 44 57M88 57A16 16 0 1 1 56 57A16 16 0 1 1 88 57M44 53Q50 47 56 53M12 57L22 30M88 57L78 30',
 'M43 46L15 74L26 85L54 57Q87 64 83 28L69 42L58 31L72 17Q38 10 43 46Z',
 'M27 17V83M73 17V83M27 50H73',
 'M24 42V81H76V42M23 18H77L87 42Q78 57 65 42Q50 57 35 42Q22 57 13 42ZM40 81V62H60V81'
]
export function paintShops(c:CanvasRenderingContext2D){
 for(const [i,[,ml,label,ink,accent]] of trades.entries()){
  c.save()
  c.translate(0,i*256)
  c.fillStyle=ink;c.fillRect(0,0,1024,256)
  c.fillStyle=accent;c.fillRect(0,0,1024,17);c.fillRect(0,239,1024,17)
  c.textAlign='center'
  c.fillStyle='#fffbe6';c.font='800 81px "Noto Sans Malayalam", sans-serif'
  c.fillText(ml,637,124,694)
  c.fillStyle=accent;c.font='900 77px Manrope, sans-serif'
  c.fillText(label,637,211,691)
  c.scale(2.56,2.56)
  c.lineWidth=6;c.strokeStyle='#fff9e7';c.lineCap='round';c.lineJoin='round'
  c.stroke(new Path2D(icons[i]))
  c.restore()
 }
}
