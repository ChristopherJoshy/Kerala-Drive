// Paint and symbols are fictional. Merchant names come from mapped tenants.
// Authentic muted Kerala fascia colorways: Malabar maroon, baker's terracotta,
// coastal medical teal, Travancore indigo, lush market green, textile plum, etc.
const trades:[string,string,string,string,string,string][]=[
 ['Cafe Restaurant','ചായ','TEA','#8d2825','#f2c15a','#591716'],
 ['Bakery','ബേക്കറി','BAKERY','#a84222','#f9d594','#6f2612'],
 ['Pharmacy Clinic','ആരോഗ്യം','CARE','#076860','#b4f7c8','#03453f'],
 ['Bank','ബാങ്ക്','BANK','#1a3975','#f2a341','#10244d'],
 ['Grocery Supermarket','പലചരക്ക്','GROCERY','#27582e','#f7dc5e','#18391d'],
 ['Clothing','വസ്ത്രം','TEXTILES','#7e234e','#f5cfb0','#4e132f'],
 ['Jewellery','സ്വർണം','GOLD','#4b182e','#f5c151','#2e0d1b'],
 ['Mobile shop Electronics','മൊബൈൽ','MOBILE','#1d3a5c','#67e4ec','#11243b'],
 ['Salon','സലൂൺ','SALON','#284158','#f28278','#172838'],
 ['Bookshop Library','പുസ്തകം','BOOKS','#15586e','#cfe6e2','#0c3847'],
 ['Optician','കണ്ണട','OPTICALS','#314275','#f6c297','#1d284a'],
 ['Hardware','ഹാർഡ്‌വെയർ','TOOLS','#2d323d','#f5aa38','#1b1f26'],
 ['Hotel','ഹോട്ടൽ','HOTEL','#5e273a','#f5b469','#3a1623'],
 ['Shop','കട','STORE','#125753','#f7d277','#0a3634']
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
 for(const [i,[,ml,label,ink,accent,deep]] of trades.entries()){
  c.save()
  c.translate(0,i*256)
  // Vertical enamel fascia gradient with richer lower trim band.
  const grad=c.createLinearGradient(0,0,0,256)
  grad.addColorStop(0,ink)
  grad.addColorStop(.55,ink)
  grad.addColorStop(1,deep)
  c.fillStyle=grad;c.fillRect(0,0,1024,256)
  // Subtle striped awning accent band along top edge for streetfront variety.
  c.fillStyle=accent;c.fillRect(0,0,1024,18);c.fillRect(0,238,1024,18)
  c.fillStyle='rgba(255,250,232,0.22)'
  for(let sx=0;sx<1024;sx+=48)c.fillRect(sx,0,24,18)
  // Crisp inner pinstripe border framing the painted sign face.
  c.strokeStyle='rgba(255,250,230,0.42)';c.lineWidth=3
  c.strokeRect(272,28,736,200)
  // Subtle diagonal satin-varnish sheen cue.
  const sheen=c.createLinearGradient(256,0,1024,256)
  sheen.addColorStop(0,'rgba(255,255,255,0.08)')
  sheen.addColorStop(.42,'rgba(255,255,255,0.02)')
  sheen.addColorStop(1,'rgba(0,0,0,0.12)')
  c.fillStyle=sheen;c.fillRect(256,18,768,220)
  // Emblem badge backing the vector icon for crisp high-speed silhouette reading.
  c.fillStyle=deep;c.fillRect(0,18,256,220)
  c.beginPath();c.arc(128,128,96,0,Math.PI*2)
  c.fillStyle='rgba(255,251,230,0.08)';c.fill()
  c.strokeStyle=accent;c.lineWidth=6;c.stroke()
  // Text with crisp subtle drop shadow for daylight & illuminated night legibility.
  c.textAlign='center'
  c.shadowColor='rgba(0,0,0,0.38)';c.shadowBlur=6;c.shadowOffsetY=3
  c.fillStyle='#fffbe6';c.font='800 81px "Noto Sans Malayalam", sans-serif'
  c.fillText(ml,640,124,686)
  c.fillStyle=accent;c.font='900 77px Manrope, sans-serif'
  c.fillText(label,640,210,682)
  c.shadowColor='transparent'
  c.translate(34,34)
  c.scale(1.88,1.88)
  c.lineWidth=7;c.strokeStyle='#fff9e7';c.lineCap='round';c.lineJoin='round'
  c.stroke(new Path2D(icons[i]))
  c.restore()
 }
}
